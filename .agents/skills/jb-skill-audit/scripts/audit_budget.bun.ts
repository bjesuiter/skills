#!/usr/bin/env bun
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { auditScope, compare, type Skill } from "./skill_inventory";
import { openLines } from "./session_files";

type Descriptions = Map<string, string>;
type Listing = { text: string; shown: Descriptions };
type Attachment = { content?: string; names?: string[] };
const tokens = (s: string) => Math.ceil(Buffer.byteLength(s) / 4);
const flat = (s: string) => s.trim().replace(/\s+/g, " ");

export function parseCodex(prompt: unknown): Listing | undefined {
  if (typeof prompt === "string" && prompt.includes("<skills_instructions>")) {
    const shown: Descriptions = new Map();
    for (const line of prompt.split(/\r?\n/)) {
      const match = /^- (\S+):(?: (.*?))? ?\(file: [^()]*\)$/.exec(line);
      if (match) shown.set(match[1], match[2] ?? "");
    }
    return { text: prompt, shown };
  }
  if (prompt && typeof prompt === "object") {
    for (const child of Object.values(prompt)) {
      const found = parseCodex(child);
      if (found) return found;
    }
  }
}

export function parseClaude({ content: text = "", names = [] }: Attachment) {
  const starts = [];
  let position = 0;
  for (const name of names) {
    const pattern = new RegExp("^- " + RegExp.escape(name) + "(?=:|$)", "gm");
    pattern.lastIndex = position;
    const match = pattern.exec(text);
    if (match) {
      position = pattern.lastIndex;
      starts.push({ name, start: match.index, end: position });
    }
  }
  const shown: Descriptions = new Map();
  for (const [i, { name, end }] of starts.entries()) {
    shown.set(name, flat(text.slice(end, starts[i + 1]?.start).replace(/^:/, "")));
  }
  return { text, shown };
}

async function codexListing(cwd: string, ...flags: string[]): Promise<Listing | string> {
  if (!Bun.which("codex")) return "codex is not installed";
  try {
    const child = Bun.spawn(["codex", "debug", "prompt-input", ...flags, "hi"], {
      cwd,
      stdout: "pipe",
      stderr: "ignore",
      timeout: 60_000,
    });
    const [data] = await Promise.all([new Response(child.stdout).json(), child.exited]);
    return parseCodex(data) ?? "no skill list in the prompt";
  } catch {
    return "`codex debug prompt-input` failed";
  }
}

export async function newestClaudeListing(home: string) {
  let newest: { timestamp: string; version: string; attachment: Attachment } | undefined;
  const cwd = join(home, ".claude/projects");
  if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return;
  const paths = [...new Bun.Glob("*/*.jsonl").scanSync({ cwd, absolute: true, dot: true })]
    .map((path) => ({ path, mtime: statSync(path).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  // A resumed session has a new file date but an old list.
  for (const { path, mtime } of paths) {
    if (newest && new Date(mtime).toISOString().slice(0, 19) < newest.timestamp.slice(0, 19)) break;
    for await (const line of openLines(path)) {
      if (!line.includes('"skill_listing"')) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      const attachment = record?.attachment;
      if (attachment?.type !== "skill_listing" || !attachment.isInitial) continue;
      const timestamp = record.timestamp ?? "";
      if (!newest || timestamp > newest.timestamp)
        newest = { timestamp, version: record.version ?? "?", attachment };
    }
  }
  return newest;
}

export function state(shown: string, full: string) {
  if (!shown) return "none";
  if (/(?:…|\.\.\.)$/.test(shown) && !full.endsWith(Array.from(shown).slice(-3).join("")))
    return "shortened";
  return shown.length < full.length && full.startsWith(shown) ? "shortened" : "full";
}

function summarize(
  source: string,
  { text, shown }: Listing,
  full: Descriptions,
  estimated = false,
) {
  const states = Object.fromEntries(
    [...shown].map(([name, value]) => [name, state(value, full.get(name) ?? "")]),
  );
  return { source, tokens: tokens(text), skills: shown.size, states, estimated };
}

export function rankDescriptions(skills: Skill[]) {
  const costs = new Map<string, number>();
  for (const skill of skills) {
    if (!skill.manualOnly)
      costs.set(skill.name, Math.max(costs.get(skill.name) ?? 0, tokens(flat(skill.description))));
  }
  return [...costs].sort(([a, x], [b, y]) => y - x || compare(a, b));
}

if (import.meta.main) {
  const { skills, problems, cwd, home, json, numeric } = auditScope(
    `Show how much context the skill list costs and how much of it survives.

Codex: asks the installed CLI for the list it sends, as configured and with
descriptions switched the other way. Claude Code: reads the list saved in the newest
session. Pi and opencode: estimated from the installed files. Read-only; prints
skill names, sizes, and dates only.`,
    { top: { default: 25, help: "how many descriptions to list" } },
  );
  const full: Descriptions = new Map();
  for (const skill of skills)
    if (!full.has(skill.name)) full.set(skill.name, flat(skill.description));
  const listings = [];
  const seen = new Set<string>();
  const variants = {
    "codex, as configured": codexListing(cwd),
    "codex, names only": codexListing(cwd, "--enable", "omit_skill_descriptions"),
    "codex, with descriptions": codexListing(cwd, "--disable", "omit_skill_descriptions"),
  };
  for (const [source, promise] of Object.entries(variants)) {
    const result = await promise;
    if (typeof result === "string") problems.push(`MISSING ${source}: ${result}`);
    else if (!seen.has(result.text)) {
      seen.add(result.text);
      listings.push(summarize(source, result, full));
    }
  }
  const claude = await newestClaudeListing(home);
  if (claude) {
    const source = `claude ${claude.version}, session of ${claude.timestamp.slice(0, 10)}`;
    listings.push(summarize(source, parseClaude(claude.attachment), full));
  } else problems.push("MISSING claude: no saved session has a skill list");
  for (const harness of ["pi", "opencode"]) {
    const shown: Descriptions = new Map();
    for (const skill of skills) {
      if (skill.harnesses.has(harness) && !(harness === "pi" && skill.manualOnly))
        shown.set(skill.name, flat(skill.description));
    }
    if (shown.size) {
      const text = [...shown].map(([name, value]) => `- ${name}: ${value}`).join("\n");
      listings.push(summarize(harness, { text, shown }, full, true));
    }
  }

  for (const problem of problems) console.log(problem);
  console.log("## skill list per harness (approximate tokens)");
  for (const listing of listings) {
    const [complete, shortened, missing] = ["full", "shortened", "none"].map(
      (kind) => Object.values(listing.states).filter((s) => s === kind).length,
    );
    const note = listing.estimated ? " (estimate: all descriptions in full)" : "";
    console.log(
      `${listing.source}${note}: ${listing.tokens} tokens, ${listing.skills} skills; descriptions ${complete} full, ${shortened} shortened, ${missing} missing`,
    );
  }
  const ranked = rankDescriptions(skills);
  const total = ranked.reduce((sum, [, n]) => sum + n, 0);
  console.log(
    `\n## longest descriptions (all ${ranked.length} model-invoked skills: ${total} tokens)`,
  );
  for (const [name, cost] of ranked.slice(0, numeric.top)) console.log(`${cost}\t${name}`);
  if (json)
    writeFileSync(
      json,
      JSON.stringify({ problems, listings, descriptions: Object.fromEntries(ranked) }, null, 2) +
        "\n",
    );
}
