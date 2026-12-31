#!/usr/bin/env bun
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { auditScope, compare, type Skill } from "./skill_inventory";
import { haveZstd, openLines } from "./session_files";

const bulkLimit = 6;
const needles = /skills\/|SKILL\.md|"Skill"|<skill|Base directory for this skill/;
// Start at a path boundary and only split after slashes. Trying every split
// inside a long shell argument makes large tool calls prohibitively slow.
const skillFile =
  /(?:(?<=\/SKILL\.md)|(?<![^\s"'`=:(\\]))((?:[^\s"'`=:(\\]*?\/)??)([^/\s"'`\\]+)\/SKILL\.md/g;
const skillDir = /skills\/(?:\.system\/)?([^/\s"'`\\]+)\//g;
const installedRoot =
  /(?:^|\/)\.(?:agents|claude|codex|pi|pi\/agent|config\/opencode|opencode)\/skills\/(?:\.system\/)?$/;
const injected = [
  /^\s*<skill>\s*<name>([^<]+)<\/name>/,
  /^\s*<skill name="([^"]+)"/,
  /^\s*Base directory for this skill: \S*?([^/\s]+)\/?(?:\s|$)/,
];
// Count a command at shell boundaries, including quoted sh -c arguments, but exclude sed -i.
const reader =
  /(?:^\s*["'`]?|[({]|(?:[:([,]|\s-\w*c)\s*["'`]|\b(?:do|then|else|xargs|sudo|command)\s)\s*(?:\w+=\S*\s+)*(?:\/\S*\/)?(?:cat|head|tail|less|more|bat|nl|awk|sed(?!\s+-i))\s|\b(?:read_file|readFile\w*|read_text)\b/;
const printed = /\b(echo|printf)((?:\s+-\w+)*)\s+(?:"[^"$]*"|'[^']*')/g;
const edits = new Set(["edit", "multiedit", "write", "apply_patch"]);

type Level = "loaded" | "touched";
type Evidence = Record<string, Level>;
type Known = Pick<Set<string>, "has">;
const baseName = (name: string) => name.trim().split(":").at(-1)!;

function expandName(name: string, text: string, known: Known) {
  if (name.startsWith("{") && name.endsWith("}"))
    return name
      .slice(1, -1)
      .split(",")
      .map((s) => s.trim());
  if (!name.includes("$")) return [name];
  const values = [...text.matchAll(/\bfor \w+ in ([^;]+?)(?:;|\sdo\b)/g)].flatMap((match) =>
    match[1].split(/\s+/),
  );
  for (const match of text.matchAll(/["'`]([\p{L}\p{N}_.-]+)["'`]/gu)) values.push(match[1]);
  return values.filter((s) => known.has(s));
}

function namesRead(tool: string, text: string, known: Known) {
  const names = new Set<string>();
  // Drop printed strings and quoted scripts such as '1,5p;9p' before splitting commands.
  const commands = text.replace(printed, "$1$2").replace(/'[^'/\n]*'/g, "''");
  for (const command of commands.split(/[;|&\n]+/)) {
    for (const match of command.matchAll(skillFile)) {
      const before = command.slice(0, match.index);
      if (
        installedRoot.test(match[1]) &&
        !/>\s*["']?$/.test(before) &&
        (/read|view/i.test(tool) || reader.test(before))
      ) {
        for (const name of expandName(match[2], text, known)) names.add(name);
      }
    }
  }
  return names;
}

export function evidenceFromCall(
  tool: string,
  args: unknown,
  known: Known = new Set<string>(),
): Evidence {
  if (
    tool === "Skill" &&
    args &&
    typeof args === "object" &&
    "skill" in args &&
    typeof args.skill === "string" &&
    args.skill
  ) {
    return { [baseName(String(args.skill))]: "loaded" };
  }
  const raw =
    typeof args === "object" && args ? JSON.stringify(args) : typeof args === "string" ? args : "";
  const text = raw.replace(/\\+n/g, "\n").replaceAll("\\", "");
  const mentioned = new Set<string>();
  const elsewhere = new Set<string>();
  for (const [, prefix, part] of text.matchAll(skillFile)) {
    for (const name of expandName(part, text, known)) {
      mentioned.add(name);
      if (!installedRoot.test(prefix)) elsewhere.add(name);
    }
  }
  for (const [, part] of text.matchAll(skillDir)) {
    for (const name of expandName(part, text, known)) if (known.has(name)) mentioned.add(name);
  }
  // Comparing copies, editing and bulk inventories are maintenance.
  const editing = edits.has(tool.toLowerCase()) || text.includes("*** Begin Patch");
  const loaded =
    editing || mentioned.size > bulkLimit
      ? new Set<string>()
      : namesRead(tool, text, known).difference(elsewhere);
  return Object.fromEntries(
    [...mentioned].map((name) => [name, loaded.has(name) ? "loaded" : "touched"]),
  );
}

type Block = { type?: string; text?: string; name?: string; input?: unknown; arguments?: unknown };
type Message = Block & { role?: string; content?: string | Block[]; action?: unknown };
type Event = { type: string; timestamp?: string; payload?: Message; message?: Message };

function recordEvidence(source: string, record: Event, known: Known) {
  const found = new Map<string, Level>();
  const codex = source === "codex";
  const message = codex ? record.payload : record.message;
  if (!message) return found;
  if (codex) {
    if (record.type !== "response_item") return found;
    const kind = message.type ?? "";
    if (["function_call", "custom_tool_call", "local_shell_call"].includes(kind)) {
      const args = message.arguments || message.input || message.action;
      return new Map(Object.entries(evidenceFromCall(message.name || kind, args, known)));
    }
    if (kind !== "message" || message.role !== "user") return found;
  } else if (!["user", "assistant", "message"].includes(record.type)) return found;
  const content = message.content;
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
  if (!Array.isArray(blocks)) return found;
  for (const block of blocks) {
    if (!block) continue;
    if ((codex || block.type === "text") && message.role === "user") {
      for (const pattern of injected) {
        const match = pattern.exec(block.text ?? "");
        if (match) found.set(baseName(match[1]), "loaded");
      }
    } else if (block.type === "tool_use" || block.type === "toolCall") {
      const args = block.type === "tool_use" ? block.input : block.arguments;
      for (const [name, level] of Object.entries(
        evidenceFromCall(String(block.name), args, known),
      )) {
        if (found.get(name) !== "loaded") found.set(name, level);
      }
    }
  }
  return found;
}

// Compare instants but report the source-local day, like datetime.date().
function parseTime(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d/.test(value)) return;
  if (value.length > 10 && !/(?:Z|[+-]\d\d:?\d\d)$/.test(value)) value += "Z";
  const when = Date.parse(value);
  if (!Number.isFinite(when)) return;
  const date = value.slice(0, 10);
  if (new Date(date).toISOString().slice(0, 10) !== date) return;
  return { when, date };
}

async function scanFile(
  source: string,
  path: string,
  cutoff: number,
  aliases: Map<string, string>,
) {
  const session = new Map<string, { level: Level; when: number; date: string }>();
  let badLines = 0;
  for await (const line of openLines(path)) {
    if (!needles.test(line)) continue;
    let record: Event;
    try {
      record = JSON.parse(line);
    } catch {
      badLines++;
      continue;
    }
    const time = parseTime(record?.timestamp);
    if (!time || time.when < cutoff) continue;
    for (const [alias, level] of recordEvidence(source, record, aliases)) {
      const name = aliases.get(alias) ?? alias;
      const previous = session.get(name);
      if (previous?.level === "loaded" && level === "touched") continue;
      if (previous?.level !== level || time.when > previous.when)
        session.set(name, { level, ...time });
    }
  }
  return { session, badLines };
}

const roots = {
  codex: [".codex/sessions", ".codex/archived_sessions"],
  claude: [".claude/projects"],
  pi: [".pi/agent/sessions"],
};

function sessionFiles(source: string, home: string, dirs: string[]) {
  const glob = new Bun.Glob(source === "codex" ? "**/rollout-*.jsonl{,.zst}" : "**/*.jsonl");
  return dirs.flatMap((dir) => {
    const cwd = join(home, dir);
    if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return [];
    return [...glob.scanSync({ cwd, absolute: true, dot: true })];
  });
}

type Usage = {
  loaded: number;
  touched: number;
  last_loaded: { when: number; date: string } | null;
  by_source: Record<string, number>;
};
type Coverage = {
  files_found: number;
  files_scanned: number;
  files_failed: number;
  files_skipped_no_zstd: number;
  undecodable_lines: number;
  oldest_file: string | null;
};
const day = (time: number) => new Date(time).toISOString().slice(0, 10);

export async function scan(
  home: string,
  cutoff: number,
  canUnzip: boolean,
  aliases: Map<string, string>,
  workers = 4,
) {
  const usage = new Map<string, Usage>();
  const sources: Record<string, Coverage> = {};
  for (const [source, dirs] of Object.entries(roots)) {
    const files = sessionFiles(source, home, dirs);
    const info: Coverage = {
      files_found: files.length,
      files_scanned: 0,
      files_failed: 0,
      files_skipped_no_zstd: 0,
      undecodable_lines: 0,
      oldest_file: null,
    };
    sources[source] = info;
    const jobs = files
      .filter((path) => {
        const modified = statSync(path).mtimeMs;
        if (!info.oldest_file || day(modified) < info.oldest_file) info.oldest_file = day(modified);
        if (modified < cutoff) return false;
        if (!canUnzip && path.endsWith(".zst")) {
          info.files_skipped_no_zstd++;
          return false;
        }
        return true;
      })
      .values();
    async function worker() {
      for (const path of jobs) {
        const result = await scanFile(source, path, cutoff, aliases).catch(() => null);
        if (!result) {
          info.files_failed++;
          continue;
        }
        info.files_scanned++;
        info.undecodable_lines += result.badLines;
        for (const [name, { level, when, date }] of result.session) {
          const entry: Usage = usage.get(name) ?? {
            loaded: 0,
            touched: 0,
            last_loaded: null,
            by_source: {},
          };
          entry[level]++;
          if (level === "loaded") {
            entry.by_source[source] = (entry.by_source[source] ?? 0) + 1;
            if (!entry.last_loaded || when > entry.last_loaded.when)
              entry.last_loaded = { when, date };
          }
          usage.set(name, entry);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, workers) }, worker));
  }
  return { usage, sources };
}

export function unreadSources(home: string) {
  const candidates = {
    opencode: [".local/share/opencode/opencode.db", ".local/share/opencode/storage"],
    openclaw: [".openclaw/agents"],
    grok: [".grok/sessions"],
  };
  return Object.entries(candidates)
    .filter(([, paths]) => paths.some((p) => existsSync(join(home, p))))
    .map(([name]) => name);
}

export function dependents(name: string, skills: Skill[]) {
  const prefix = name.includes("-") ? "(?<![\\p{L}\\p{N}_-])" : "[`/$]";
  const pattern = new RegExp(prefix + RegExp.escape(name) + "(?![\\p{L}\\p{N}_-])", "u");
  return [
    ...new Set(skills.filter((s) => s.name !== name && pattern.test(s.text)).map((s) => s.name)),
  ].sort(compare);
}

export function aliasMap(skills: Skill[]) {
  const aliases = new Map<string, string>();
  for (const skill of skills) for (const alias of skill.aliases) aliases.set(alias, skill.name);
  for (const skill of skills) aliases.set(skill.name, skill.name);
  return aliases;
}

export function summarize(skills: Skill[], usage: Map<string, Usage>, cutoff: number) {
  const rows = [];
  for (const [name, copies] of Map.groupBy(skills, (s) => s.name)) {
    const installed = Math.max(...copies.map((s) => s.installedAt));
    const found = usage.get(name);
    rows.push({
      name,
      status: found?.loaded ? "used" : found?.touched ? "touched-only" : "no-evidence",
      loaded_sessions: found?.loaded ?? 0,
      touched_sessions: found?.touched ?? 0,
      last_loaded: found?.last_loaded?.date ?? null,
      by_source: found?.by_source ?? {},
      copy_created: day(installed),
      copy_newer_than_window: installed > cutoff,
      manual_only: copies[0].manualOnly,
      named_by: dependents(name, skills),
      paths: copies.flatMap((s) => s.paths),
    });
  }
  return rows.sort(
    (a, b) =>
      a.loaded_sessions - b.loaded_sessions ||
      a.touched_sessions - b.touched_sessions ||
      compare(a.name, b.name),
  );
}

if (import.meta.main) {
  const { home, json, numeric, skills, problems } = auditScope(
    `Count in how many local sessions each installed skill was used.

Streams every Codex, Claude Code, and Pi session in the window, including
subagent sessions and Codex rollouts compressed to .jsonl.zst. Prints counts
and dates only, never conversation text. Read-only; nothing is uploaded.

Evidence levels per session:
  loaded   the skill was invoked, injected, or its installed SKILL.md was read
  touched  only its files were referenced: listed, edited, compared, named in
           bulk, or read from a source checkout`,
    { days: { default: 90, help: "lookback window (default 90)" } },
  );
  const cutoff = Date.now() - numeric.days * 86400000;
  const { usage, sources } = await scan(home, cutoff, haveZstd(), aliasMap(skills));
  const rows = summarize(skills, usage, cutoff);
  const unread = unreadSources(home);
  console.log(`window: ${numeric.days} days, since ${day(cutoff)}`);
  for (const [source, info] of Object.entries(sources)) {
    if (!info.oldest_file) {
      console.log(`source ${source}: no history found`);
      continue;
    }
    const late = info.oldest_file > day(cutoff) ? " (HISTORY STARTS INSIDE WINDOW)" : "";
    console.log(
      `source ${source}: ${info.files_scanned} sessions scanned, oldest file ${info.oldest_file}${late}`,
    );
    for (const key of ["files_failed", "files_skipped_no_zstd", "undecodable_lines"] as const) {
      if (info[key]) console.log(`  MISSING ${key}: ${info[key]}`);
    }
  }
  if (unread.length) console.log("MISSING present but not read: " + unread.join(", "));
  for (const problem of problems) console.log(problem);
  for (const status of ["no-evidence", "touched-only", "used"]) {
    const group = rows.filter((row) => row.status === status);
    console.log(`\n## ${status} (${group.length})`);
    for (const row of group) {
      const counts = Object.entries(row.by_source)
        .sort(([a], [b]) => compare(a, b))
        .map(([k, v]) => k + "=" + v)
        .join(" ");
      console.log(
        `${row.name}: loaded ${row.loaded_sessions}, touched ${row.touched_sessions}, last ${row.last_loaded ?? "-"}, copy from ${row.copy_created}` +
          (counts ? ", " + counts : "") +
          (row.manual_only ? ", manual-only" : "") +
          (row.named_by.length ? ", named by " + row.named_by.join(" ") : ""),
      );
    }
  }
  if (json)
    writeFileSync(
      json,
      JSON.stringify(
        {
          window_days: numeric.days,
          since: new Date(cutoff).toISOString().replace("Z", "000+00:00"),
          sources,
          unread_sources: unread,
          problems,
          skills: rows,
        },
        null,
        2,
      ) + "\n",
    );
}
