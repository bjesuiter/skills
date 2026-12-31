import { accessSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { haveZstd, openLines } from "./session_files.ts";
import {
  dump,
  extract,
  injected,
  Transcript,
  type Meta,
  type Row,
  type Parsed,
} from "./transcript.ts";

function recent(home: string, cutoff: Date, patterns: string[]) {
  const files: [number, string][] = [];
  if (!statSync(home, { throwIfNoEntry: false })?.isDirectory()) return files;
  let skipped = 0;
  const zstd = haveZstd();
  for (const pattern of patterns) {
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: home, dot: true })) {
      const path = join(home, file);
      const stat = statSync(path, { throwIfNoEntry: false });
      if (!stat || stat.mtimeMs < cutoff.getTime()) continue;
      if (path.endsWith(".zst") && !zstd) {
        skipped++;
        continue;
      }
      files.push([stat.mtimeMs, path]);
    }
  }
  if (skipped)
    console.error(`warning: zstd not found; skipped ${skipped} compressed Codex sessions`);
  return files.sort(([a], [b]) => b - a);
}
export function findCodexSessionFiles(home: string, cutoff: Date) {
  return recent(
    home,
    cutoff,
    ["sessions", "archived_sessions"].flatMap((dir) =>
      ["", ".zst"].map((ext) => dir + "/**/rollout-*.jsonl" + ext),
    ),
  );
}
export function findClaudeSessionFiles(home: string, cutoff: Date, subagents: boolean) {
  return recent(home, cutoff, [
    "projects/*/*.jsonl",
    ...(subagents ? ["projects/*/*/subagents/*.jsonl"] : []),
  ]);
}
export function findPiSessionFiles(home: string, cutoff: Date) {
  return recent(home, cutoff, ["sessions/*/*.jsonl"]);
}
export function findGrokSessionFiles(home: string, cutoff: Date) {
  return recent(home, cutoff, ["sessions/*/*/chat_history.jsonl"]);
}

async function* records(path: string): AsyncGenerator<Row> {
  try {
    for await (const line of openLines(path)) {
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) yield obj;
      } catch {
        continue;
      }
    }
  } catch (error) {
    console.error(
      "warning: session only partly read: " +
        (error instanceof Error ? error.message : String(error)),
    );
  }
}
function readable(path: string) {
  try {
    accessSync(path);
    return true;
  } catch {
    return false;
  }
}

export function codexDefaultEffort(home: string) {
  try {
    return (
      /^model_reasoning_effort\s*=\s*["']([\w-]+)["']/m.exec(
        readFileSync(join(home, "config.toml"), "utf8").split("\n[", 1)[0],
      )?.[1] ?? null
    );
  } catch {
    return null;
  }
}
export async function parseCodexSession(
  path: string,
  _names: Set<string>,
  subagents: boolean,
  defaultEffort?: string | null,
): Promise<Parsed | null> {
  if (!readable(path)) return null;
  const log = new Transcript();
  const settings = new Map<string, { model: string; effort: string; turns: number }>();
  let last = "",
    meta: Meta | undefined;
  for await (const obj of records(path)) {
    const p = obj.payload || {};
    if (typeof p !== "object" || Array.isArray(p)) continue;
    log.timestamp(obj.timestamp);
    if (obj.type === "turn_context") {
      const mode = p.collaboration_mode?.settings;
      const model = p.model || mode?.model || "unknown";
      const effort =
        mode?.reasoning_effort ||
        p.effort ||
        (defaultEffort ? defaultEffort + " (current config default)" : "unset");
      const key = JSON.stringify([model, effort]);
      const setting = settings.get(key) ?? { model, effort, turns: 0 };
      setting.turns++;
      settings.set(key, setting);
      if (last !== key) log.append("settings", `model ${model}, effort ${effort}`);
      last = key;
    } else if (obj.type === "session_meta" && !meta) {
      // Forks can repeat the parent's metadata after their own.
      if (
        !subagents &&
        (p.thread_source === "subagent" || Object.hasOwn(p.source ?? {}, "subagent"))
      )
        return null;
      meta = {
        id: p.id || p.session_id || parse(path).name,
        cwd: p.cwd ?? null,
        started_at: p.timestamp ?? null,
        originator: p.originator ?? null,
        thread_source: p.thread_source ?? null,
        cli_version: p.cli_version ?? null,
      };
    } else if (obj.type === "event_msg") {
      const item = p.type === "item_completed" ? p.item?.type : null;
      if (p.type === "user_message" || item === "UserMessage") log.stats.user_turns++;
      if (p.type === "agent_message" || item === "AgentMessage") log.stats.assistant_turns++;
    } else if (obj.type === "response_item") {
      if (p.type === "message") {
        const text = extract(p.content);
        if (text && (p.role === "assistant" || (p.role === "user" && !injected(text))))
          log.message(p.role, text);
      } else if (["function_call", "custom_tool_call", "local_shell_call"].includes(p.type)) {
        const args = p.arguments || p.input || "";
        log.tool(p.name || p.type, typeof args === "string" ? args : dump(args, true), "codex");
      } else if (["function_call_output", "custom_tool_call_output"].includes(p.type)) {
        const out = p.output || "";
        log.output(typeof out === "string" ? out : dump(out, true));
      }
    }
  }
  meta ??= { id: parse(path).name, cwd: null, started_at: log.stats.first_ts };
  if (settings.size) meta.turn_settings = [...settings.values()];
  return log.finish(meta);
}

async function parseBlocks(
  path: string,
  names: Set<string>,
  subagents: boolean,
  claude: boolean,
): Promise<Parsed | null> {
  if (!readable(path)) return null;
  const log = new Transcript(),
    seen = new Set<string>();
  const originator = claude ? "claude-code" : "pi";
  let meta: Meta | undefined,
    sidechain = false;
  for await (const obj of records(path)) {
    log.timestamp(obj.timestamp);
    if (claude && obj.isSidechain) {
      if (!subagents) return null;
      sidechain = true;
    }
    if (claude ? obj.sessionId || meta : obj.type === "session") {
      meta ??= {
        id: (claude ? obj.sessionId : obj.id) || parse(path).name,
        cwd: null,
        started_at: null,
        originator,
        thread_source: null,
      };
      meta.cwd ||= obj.cwd ?? null;
      meta.started_at ||= obj.timestamp ?? null;
      if (claude) {
        meta.cli_version ||= obj.version ?? null;
        meta.entrypoint ||= obj.entrypoint ?? null;
        if (obj.agentId && !meta.id.endsWith("-" + obj.agentId))
          meta.id = (obj.sessionId || meta.id) + "-" + obj.agentId;
      }
    }
    if (claude ? !["user", "assistant"].includes(obj.type) : obj.type !== "message") continue;
    const m = obj.message;
    if (!m) continue;
    const role = m.role || obj.type;
    const blocks = Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }];
    const id = m.id || obj.uuid;
    if (role === "assistant" && (!claude || (id && !seen.has(id)))) {
      log.stats.assistant_turns++;
      if (claude) seen.add(id);
    }
    let user = false;
    for (const block of blocks) {
      if (!block) continue;
      const text = block.text;
      if (!claude && role === "toolResult") {
        if (typeof text === "string" && text) log.output(text, m.isError || block.isError);
      } else if (block.type === "text") {
        if (typeof text !== "string" || !text || injected(text)) continue;
        if (role === "user") user = true;
        if (role === "assistant" || role === "user") log.message(role, text);
      } else if (block.type === (claude ? "tool_use" : "toolCall")) {
        const args = (claude ? block.input : block.arguments) || {};
        log.tool(
          block.name || "unknown",
          typeof args === "string" ? args : dump(args),
          claude ? "claude" : "generic",
        );
        if (claude && block.name === "Skill" && args.skill) log.skills.add(args.skill);
      } else if (claude && block.type === "tool_result")
        log.output(extract(block.content), block.is_error);
    }
    if (user) log.stats.user_turns++;
  }
  meta ??= {
    id: parse(path).name,
    cwd: null,
    started_at: log.stats.first_ts,
    originator,
    thread_source: null,
  };
  if (sidechain) meta.thread_source = "subagent";
  return log.finish(meta, claude ? undefined : names);
}
export function parseClaudeSession(path: string, names: Set<string>, subagents: boolean) {
  return parseBlocks(path, names, subagents, true);
}
export function parsePiSession(path: string, names: Set<string>, subagents: boolean) {
  return parseBlocks(path, names, subagents, false);
}

function grokMessage(log: Transcript, m: Row) {
  const role = m.type;
  const text = extract(m.content);
  if (role === "user" && text && !injected(text)) {
    log.stats.user_turns++;
    log.message(role, text);
  } else if (role === "assistant") {
    if (text) {
      log.stats.assistant_turns++;
      log.message(role, text);
    }
    log.toolCalls(m.tool_calls);
  } else if (role === "tool_result" && text) log.output(text);
}
export async function parseGrokSession(path: string, names: Set<string>, _subagents: boolean) {
  if (!readable(path)) return null;
  const log = new Transcript();
  for await (const m of records(path)) if (!m.synthetic_reason) grokMessage(log, m);
  let cwd = basename(dirname(dirname(path)));
  try {
    cwd = decodeURIComponent(cwd);
  } catch {
    /* Keep malformed paths verbatim. */
  }
  return log.finish(
    { id: basename(dirname(path)), cwd, started_at: null, originator: "grok", thread_source: null },
    names,
  );
}
