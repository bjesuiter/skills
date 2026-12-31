import { compare } from "./skill_inventory.ts";

export type Row = Record<string, any>;
export type Entry = [string, string];
type Commit = { sha: string; branch: string; subject: string };
type Entries = Entry[] & { commits: Commit[] };
export interface Meta {
  id: string;
  cwd: string | null;
  started_at?: string | null;
  originator?: string | null;
  thread_source?: string | null;
  cli_version?: string | null;
  entrypoint?: string | null;
  turn_settings?: { model: string; effort: string; turns: number }[];
}
export type Parsed = [Meta, Transcript["stats"], Entries, string[]];
let messagesOnly = false;
export function setMessagesOnly(enabled: boolean) {
  messagesOnly = enabled;
}

export function truncate(text: string, limit: number) {
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  const chars = Array.from(trimmed);
  return chars.length <= limit
    ? trimmed
    : chars.slice(0, limit).join("") + ` …[truncated ${chars.length - limit} chars]`;
}

export function extract(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) => (typeof b === "string" ? b : b?.text || b?.content))
    .filter((x) => typeof x === "string" && x)
    .join("\n");
}

// Match the spaced JSON in stored transcripts without changing punctuation inside strings.
export function dump(value: unknown, ascii = false) {
  const text = JSON.stringify(value ?? null).replace(/"(?:[^"\\]|\\.)*"|[:,]/g, (m) =>
    m.length === 1 ? m + " " : m,
  );
  return ascii
    ? text.replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))
    : text;
}
export function injected(text: string) {
  const head = text.trimStart().slice(0, 80);
  return (
    head.startsWith("<") &&
    /environment_context|user_instructions|ENVIRONMENT|system-reminder|permissions|collaboration_mode|recommended_plugins|turn_context|user_info/.test(
      head,
    )
  );
}
export function findGitCommits(text: string): Commit[] {
  return Array.from(
    text.matchAll(
      /\[(detached HEAD|[^\s[\]]+)(?: \(root-commit\))? ([0-9a-f]{7,40})\] ([^\n\\"]{1,200})/gu,
    ),
    ([, branch, sha, subject]) => ({ sha, branch, subject: subject.trim() }),
  );
}

const hints = [
  "apply_patch",
  "*** Begin Patch",
  "edit_file",
  "create_file",
  "str_replace",
  "write_file",
];
const edits = new Set([
  "edit",
  "write",
  "apply_patch",
  "edit_file",
  "write_file",
  "str_replace",
  "search_replace",
]);
const claudeEdits = new Set(["Edit", "MultiEdit", "NotebookEdit", "Write"]);
export class Transcript {
  stats = {
    user_turns: 0,
    assistant_turns: 0,
    tool_calls: 0,
    repeated_tool_calls: 0,
    error_outputs: 0,
    first_ts: null as string | null,
    last_ts: null as string | null,
    has_code_edits: false,
  };
  skills = new Set<string>();
  private calls = new Set<string>();
  private commits = new Map<string, Commit>();
  private entries: Entry[] = [];
  private count = 0;

  timestamp(ts: string | null) {
    if (ts) {
      this.stats.first_ts ||= ts;
      this.stats.last_ts = ts;
    }
  }
  append(role: string, text: string) {
    if (messagesOnly) {
      if (role === "output") return;
      if (role.startsWith("tool:")) text = truncate(text.replace(/\s+/g, " "), 160);
    }
    this.entries.push([role, text]);
    // Once the short transcript overflows, retain its first 100 and last 40 entries.
    if (++this.count > 160 && !messagesOnly) this.entries.splice(100, this.entries.length - 140);
  }
  message(role: string, text: string) {
    this.append(role, truncate(text, messagesOnly ? 20000 : 1500));
  }
  detect(text: string) {
    const normalized = text.replaceAll("\\", "/");
    for (const [, name] of normalized.matchAll(/(?:^|\/)skills\/+([^/]+)\/+/g))
      this.skills.add(name);
    for (const [, name] of normalized.matchAll(/"(?:skill|name)"\s*:\s*"([^"]+)"/g))
      this.skills.add(name);
  }
  tool(name: string, args: string, source = "generic") {
    this.stats.tool_calls++;
    const key = Bun.SHA1.hash(name + args, "hex");
    if (this.calls.has(key)) this.stats.repeated_tool_calls++;
    this.calls.add(key);
    this.detect(args);
    this.stats.has_code_edits ||=
      hints.some((hint) => args.includes(hint)) ||
      (source === "claude" ? claudeEdits.has(name) : source !== "codex" && edits.has(name));
    this.append("tool:" + name, truncate(args, 500));
  }
  output(text: string, error = false) {
    if (error || /error|failed|traceback/i.test(text.slice(0, 2000))) this.stats.error_outputs++;
    for (const c of findGitCommits(text)) if (!this.commits.has(c.sha)) this.commits.set(c.sha, c);
    this.append("output", truncate(text, 500));
  }
  toolCalls(calls: unknown) {
    if (!Array.isArray(calls)) return;
    for (const call of calls) {
      if (!call || typeof call !== "object") continue;
      const name = call.name || call.function?.name || "unknown";
      const args = call.arguments ?? call.function?.arguments;
      this.tool(name, typeof args === "string" ? args : dump(args));
    }
  }
  finish(meta: Meta, installed?: Set<string>): Parsed {
    if (this.count > this.entries.length)
      this.entries.splice(100, 0, ["note", `[... ${this.count - 140} entries omitted ...]`]);
    const entries = Object.assign(this.entries, { commits: [...this.commits.values()] });
    return [
      meta,
      this.stats,
      entries,
      [...this.skills].filter((name) => !installed || installed.has(name)).sort(compare),
    ];
  }
}

export function detectSkillsFromEntries(entries: Entry[], names: Iterable<string>) {
  const text = entries
    .filter(([role]) => role.startsWith("tool:"))
    .map(([, s]) => s)
    .join("\n")
    .replaceAll("\\", "/");
  return new Set(
    [...names].filter((n) =>
      [`skills/${n}/`, `${n}/SKILL.md`, ...["skill", "name"].map((k) => `"${k}": "${n}"`)].some(
        (m) => text.includes(m),
      ),
    ),
  );
}

export function renderTranscript([meta, s, entries, skills]: Parsed) {
  const lines = [
    `# Session ${meta.id}`,
    `- cwd: ${meta.cwd ?? "None"}`,
    `- started: ${meta.started_at || s.first_ts || "None"}`,
    `- skills detected: ${skills.join(", ") || "(none)"}`,
    `- stats: ${s.user_turns} user turns, ${s.assistant_turns} assistant turns, ${s.tool_calls} tool calls (${s.repeated_tool_calls} repeated), ${s.error_outputs} error-ish outputs, code edits: ${s.has_code_edits ? "True" : "False"}`,
  ];
  if (meta.turn_settings)
    lines.push(
      "- model and effort per turn: " +
        meta.turn_settings.map((t) => `${t.model} / ${t.effort} (${t.turns} turns)`).join(", "),
    );
  if (entries.commits.length)
    lines.push("- commits: " + entries.commits.map((c) => `${c.sha} (${c.branch})`).join(", "));
  lines.push("", messagesOnly ? "## Messages-only transcript" : "## Condensed transcript", "");
  for (const [role, text] of entries) lines.push(`[${role}] ${text}`, "");
  return lines.join("\n");
}
