#!/usr/bin/env bun
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { compare } from "./skill_inventory.ts";
import {
  detectSkillsFromEntries,
  renderTranscript,
  setMessagesOnly,
  type Parsed,
} from "./transcript.ts";
import * as files from "./file_sessions.ts";
import { canonical, expand, iso } from "./session_files.ts";

const help = `Usage: collect_sessions.bun.ts [options]

Collect local skill usage in inventory.json and sampled Markdown transcripts.

  --harness auto|all|claude|codex|pi|grok  (default auto)
  --claude-home PATH   CLAUDE_CONFIG_DIR or ~/.claude
  --codex-home PATH    CODEX_HOME or ~/.codex
  --pi-home PATH       ~/.pi/agent
  --grok-home PATH     ~/.grok
  --repo PATH          project to include (repeatable, defaults to Git root or cwd)
  --all-conversations  include every project
  --include-global-skills
  --skills-dir PATH    extra skills directory (repeatable)
  --include-subagents
  --messages-only      keep messages, shorten tool calls and omit outputs
  --days N             window in days (45)
  --max-sessions N     sampling limit (12)
  --per-skill N        sampling limit per skill (3)
  --no-skill N         sampling limit without skills (4)
  --out PATH           output directory (./skill-doctor-report)
  -h, --help           show help`;
function fail(message: string, status = 1): never {
  console.error("error: " + message);
  process.exit(status);
}
function options() {
  const string = { type: "string" } as const,
    flag = { type: "boolean", default: false } as const,
    many = { ...string, multiple: true, default: [] as string[] } as const;
  const args: string[] = [];
  for (const arg of process.argv.slice(2)) {
    if (/^-\d+$/.test(arg) && /^--(days|max-sessions|per-skill|no-skill)$/.test(args.at(-1) ?? ""))
      args[args.length - 1] += "=" + arg;
    else args.push(arg);
  }
  const parse = () =>
    parseArgs({
      args,
      options: {
        help: { ...flag, short: "h" },
        harness: string,
        "claude-home": string,
        "codex-home": string,
        "pi-home": string,
        "grok-home": string,
        repo: many,
        "all-conversations": flag,
        "include-global-skills": flag,
        "skills-dir": many,
        "include-subagents": flag,
        "messages-only": flag,
        days: string,
        "max-sessions": string,
        "per-skill": string,
        "no-skill": string,
        out: string,
      },
    }).values;
  let v: ReturnType<typeof parse>;
  try {
    v = parse();
  } catch (error) {
    return fail((error as Error).message, 2);
  }
  if (v.help) {
    console.log(help);
    process.exit(0);
  }
  const harness = v.harness ?? "auto";
  if (!["auto", "all", "claude", "codex", "pi", "grok"].includes(harness))
    fail(`argument --harness: invalid choice: '${harness}'`, 2);
  if (v["all-conversations"] && v.repo.length)
    fail("--all-conversations cannot be combined with --repo", 2);
  function number(key: "days" | "max-sessions" | "per-skill" | "no-skill", fallback: number) {
    const value = v[key];
    if (value === undefined) return fallback;
    if (!/^[+-]?\d+$/.test(value.trim()))
      fail(`argument --${key}: invalid int value: '${value}'`, 2);
    return Number(value);
  }
  return {
    ...v,
    harness,
    days: number("days", 45),
    max: number("max-sessions", 12),
    perSkill: number("per-skill", 3),
    noSkill: number("no-skill", 4),
  };
}

function directory(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory();
}
function gitRoot(cwd: string) {
  try {
    const result = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], {
      cwd,
      timeout: 10000,
      stderr: "ignore",
    });
    const root = result.stdout.toString().trim();
    if (result.success && root) return canonical(root);
  } catch {
    /* Git is optional outside a checkout. */
  }
}
export function sessionMatchesRepos(cwd: string | null, repos: string[]) {
  if (!cwd) return false;
  const path = canonical(cwd);
  return repos.some((repo) => {
    const rel = relative(repo, path);
    return (rel !== ".." && !rel.startsWith(".." + sep)) || cwd.split(sep).includes(basename(repo));
  });
}
interface Skill {
  name: string;
  path: string;
  description: string;
  bytes: number;
  modified_at: string;
}
export function discoverSkills(
  repos: string[],
  codex: string,
  extra: string[],
  global: boolean,
  ...homes: (string | undefined)[]
) {
  const roots = repos.flatMap((repo) =>
    [".agents", ".claude", ".codex"].map((dir) => join(repo, dir, "skills")),
  );
  if (global)
    for (const home of [codex, join(homedir(), ".agents"), join(homedir(), ".claude"), ...homes])
      if (home) roots.push(join(home, "skills"));
  roots.push(...extra.map(expand));
  const skills = new Map<string, Skill>();
  for (const root of roots) {
    if (!directory(root)) continue;
    for (const name of readdirSync(root).sort(compare)) {
      if (skills.has(name)) continue;
      const path = join(root, name, "SKILL.md");
      try {
        const stat = statSync(path);
        const desc = /^description:\s*(.+)$/m.exec(readFileSync(path, "utf8"))?.[1] ?? "";
        const description = Array.from(desc.trim().replace(/^["']+|["']+$/g, ""))
          .slice(0, 300)
          .join("");
        skills.set(name, {
          name,
          path,
          description,
          bytes: stat.size,
          modified_at: iso(stat.mtimeMs / 1000),
        });
      } catch {
        continue;
      }
    }
  }
  return skills;
}
interface Session {
  harness: string;
  file: string;
  modified_at: string;
  parsed: Parsed;
}
function sample(sessions: Session[], args: ReturnType<typeof options>) {
  const key = (s: Session) => s.harness + ":" + s.parsed[0].id;
  const selected = new Set<string>(),
    counts = new Map<string, number>();
  for (const session of sessions) {
    if (selected.size >= args.max) break;
    for (const name of session.parsed[3]) {
      const count = counts.get(name) ?? 0;
      if (count < args.perSkill) {
        counts.set(name, count + 1);
        selected.add(key(session));
        break;
      }
    }
  }
  let empty = 0;
  for (const session of sessions) {
    if (selected.size >= args.max || empty >= args.noSkill) break;
    if (!session.parsed[3].length && !selected.has(key(session))) {
      selected.add(key(session));
      empty++;
    }
  }
  return { count: selected.size, has: (s: Session) => selected.has(key(s)) };
}

async function main() {
  const args = options();
  setMessagesOnly(args["messages-only"]);
  const all = args["all-conversations"],
    subagents = args["include-subagents"];
  const homes = {
    claude: expand(args["claude-home"] ?? process.env.CLAUDE_CONFIG_DIR ?? "~/.claude"),
    codex: expand(args["codex-home"] ?? process.env.CODEX_HOME ?? "~/.codex"),
    pi: expand(args["pi-home"] ?? "~/.pi/agent"),
    grok: expand(args["grok-home"] ?? "~/.grok"),
  };
  const out = expand(args.out ?? "./skill-doctor-report");
  const transcripts = join(out, "transcripts");
  mkdirSync(transcripts, { recursive: true });
  let repos = all
    ? []
    : args.repo.length
      ? [...new Set(args.repo.map(expand).map(canonical))]
      : [gitRoot(process.cwd()) ?? process.cwd()];
  const discover = () =>
    discoverSkills(
      repos,
      homes.codex,
      args["skills-dir"],
      args["include-global-skills"],
      homes.pi,
      homes.grok,
    );
  let skills = discover();
  const names = new Set(skills.keys());
  const cutoff = new Date(Date.now() - args.days * 86400000);
  const sessions: Session[] = [];
  let scanned = 0,
    inScope = 0;
  const sources: Record<string, unknown> = {};
  const requested = (source: string) => ["all", "auto", source].includes(args.harness);
  function add(harness: string, file: string, modified: string, parsed: Parsed | null) {
    if (!parsed || (!all && !sessionMatchesRepos(parsed[0].cwd, repos))) return;
    inScope++;
    if (parsed[1].assistant_turns && parsed[1].tool_calls)
      sessions.push({ harness, file, modified_at: modified, parsed });
  }
  async function scan(
    source: keyof typeof homes,
    suffix: string,
    label: string,
    find: typeof files.findClaudeSessionFiles,
    parse: typeof files.parseCodexSession,
  ) {
    if (!requested(source)) return;
    const home = homes[source],
      dir = join(home, suffix);
    if (!directory(dir)) {
      if (args.harness === source) fail(`${label} not found at ${dir}`);
      return;
    }
    const items = find(home, cutoff, subagents);
    sources[source] = { home, records_in_window: items.length };
    scanned += items.length;
    const effort = source === "codex" ? files.codexDefaultEffort(home) : null;
    for (const [mtime, path] of items) {
      const seconds = mtime / 1000;
      add(source, path, iso(seconds), await parse(path, names, subagents, effort));
    }
  }
  await scan(
    "claude",
    "projects",
    "Claude Code project history",
    files.findClaudeSessionFiles,
    files.parseClaudeSession,
  );
  await scan("codex", "", "Codex home", files.findCodexSessionFiles, files.parseCodexSession);
  await scan("pi", "sessions", "Pi session home", files.findPiSessionFiles, files.parsePiSession);
  await scan(
    "grok",
    "sessions",
    "Grok Build session home",
    files.findGrokSessionFiles,
    files.parseGrokSession,
  );
  const keys = Object.keys(sources);
  if (!keys.length)
    fail("no supported session source found (Claude Code, Codex, Pi, or Grok Build)");
  if (all) {
    const dirs = new Set(
      sessions
        .map((s) => s.parsed[0].cwd)
        .filter((cwd): cwd is string => !!cwd)
        .map(expand),
    );
    repos = [
      ...new Set(
        [...dirs]
          .filter(directory)
          .map(gitRoot)
          .filter((p): p is string => !!p),
      ),
    ];
    skills = discover();
  }
  const usage = Object.fromEntries([...skills.keys()].map((name) => [name, 0]));
  for (const { parsed } of sessions) {
    const detected = detectSkillsFromEntries(parsed[2], skills.keys());
    for (const name of parsed[3]) if (skills.has(name)) detected.add(name);
    parsed[3] = [...detected].sort(compare);
    for (const name of detected) usage[name]++;
  }
  sessions.sort((a, b) => compare(b.modified_at, a.modified_at));
  const selected = sample(sessions, args);
  const records = sessions.map((session) => {
    const { harness, file, modified_at, parsed } = session;
    const [meta, stats, entries, skills_used] = parsed;
    const sampled = selected.has(session);
    let transcript_path;
    if (sampled) {
      transcript_path = join(transcripts, harness + "-" + meta.id.replace(/[/\\]/g, "_") + ".md");
      writeFileSync(transcript_path, renderTranscript(parsed));
    }
    return {
      harness,
      meta,
      stats,
      skills_used,
      file,
      modified_at,
      sampled,
      transcript_path,
      commits: entries.commits,
    };
  });
  const stats = {
    session_files_in_window: scanned,
    session_records_in_window: scanned,
    sessions_in_repo: inScope,
    sessions_in_scope: inScope,
    sessions_considered: sessions.length,
    sessions_sampled: selected.count,
    skills_found: skills.size,
    skills_used: Object.values(usage).filter(Boolean).length,
  };
  const inventory = {
    generated_at: iso(Date.now() / 1000),
    harness: keys.length === 1 ? keys[0] : "mixed",
    sources,
    ...Object.fromEntries(
      Object.entries(homes).map(([k, v]) => [k + "_home", sources[k] ? v : null]),
    ),
    conversation_scope: all ? "all" : "projects",
    repo: repos.length === 1 ? repos[0] : null,
    repos,
    repo_name: all
      ? "all-conversations"
      : repos.length === 1
        ? basename(repos[0])
        : "multiple-projects",
    repo_names: repos.map((p) => basename(p)),
    window_days: args.days,
    skills: [...skills.values()].sort((a, b) => compare(a.name, b.name)),
    skill_usage: usage,
    stats,
    sessions: records,
  };
  const path = join(out, "inventory.json");
  writeFileSync(path, JSON.stringify(inventory, null, 2));
  console.log(`scope:             ${all ? "all conversations" : repos.join(", ")}
sources:           ${keys.join(", ")}
skills found:      ${skills.size} (${stats.skills_used} used in window)
sessions in window: ${scanned} records, ${inScope} in scope, ${sessions.length} scoreable
sessions sampled:  ${selected.count} -> ${transcripts}
inventory:         ${path}`);
}

if (import.meta.main) await main();
