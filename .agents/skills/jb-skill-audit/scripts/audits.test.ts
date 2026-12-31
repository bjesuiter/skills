import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { discover, readFrontmatter, scopeRoots } from "./skill_inventory";
import { sameNameGroups, similarPairs } from "./audit_duplicates.bun";
import {
  evidenceFromCall,
  aliasMap,
  dependents,
  scan,
  summarize,
  unreadSources,
} from "./audit_usage.bun";
import {
  newestClaudeListing,
  parseClaude,
  parseCodex,
  rankDescriptions,
  state,
} from "./audit_budget.bun";
import { haveZstd } from "./session_files";

const now = Date.now();
const recent = new Date(now - 86400000).toISOString();
const old = new Date(now - 200 * 86400000);
const cutoff = now - 90 * 86400000;
let home: string;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "audits-")));
});
afterEach(() => rmSync(home, { force: true, recursive: true }));

const agents = ".agents/skills";
const claude = ".claude/skills";
const pi = ".pi/agent/skills";
const rollout = ".codex/sessions/rollout-a.jsonl";
const path = "~/.agents/skills/tdd/SKILL.md";
const read = "cat " + path;
const loaded = { tdd: "loaded" } as const;
const touched = { tdd: "touched" } as const;

function directory(...parts: string[]) {
  const dir = join(home, ...parts);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function skill(root: string, name: string, description = "", body = "Body") {
  const dir = directory(root, name);
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`,
  );
  return dir;
}

function jsonl(file: string, ...records: unknown[]) {
  directory(dirname(file));
  writeFileSync(join(home, file), records.map((item) => JSON.stringify(item) + "\n").join(""));
  return join(home, file);
}

function call(cmd: string, timestamp = recent) {
  return {
    type: "response_item",
    timestamp,
    payload: { type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd }) },
  };
}
const inventory = () => discover(scopeRoots(home));
const inspect = (canUnzip = true, aliases = new Map<string, string>()) =>
  scan(home, cutoff, canUnzip, aliases, 1);
const levels = (cmd: string) =>
  evidenceFromCall("exec_command", JSON.stringify({ cmd }), new Set(["tdd", "pr"]));

test("links to one directory count once and broken links are reported", () => {
  const links = directory(claude);
  symlinkSync(skill(agents, "alpha"), join(links, "alpha"));
  symlinkSync(join(home, "missing"), join(links, "gone"));
  const { skills, problems } = inventory();
  expect(skills).toHaveLength(1);
  expect(skills[0].paths).toHaveLength(2);
  expect(skills[0].harnesses.has("claude")).toBeTrue();
  expect(problems).toEqual(["broken link: " + join(links, "gone")]);
  expect(sameNameGroups(skills)).toEqual([]);
});

test("frontmatter handles folded and quoted scalars", () => {
  const { fields, body } = readFrontmatter(
    '---\nname: "a"\ndescription: >-\n  First line\n  second line\nmetadata:\n  internal: true\n---\nBody',
  );
  expect(fields.name).toBe("a");
  expect(fields.description).toBe("First line second line");
  expect(body).toBe("Body");
});

test("copies classify content drift and name harness collisions", () => {
  skill(agents, "same");
  skill(".codex/skills", "same");
  skill(claude, "drift", "", "Old");
  skill(pi, "drift", "", "New");
  writeFileSync(join(skill(claude, "helper"), "run.sh"), "1");
  writeFileSync(join(skill(pi, "helper"), "run.sh"), "2");
  const groups = Object.fromEntries(sameNameGroups(inventory().skills).map((g) => [g.name, g]));
  expect(groups.same.state).toBe("identical");
  expect(groups.same.collides_in).toEqual(["codex"]);
  expect(groups.drift.state).toBe("different content");
  expect(groups.drift.collides_in).toEqual([]);
  expect(groups.helper.state).toBe("same SKILL.md, other files differ");
});

test("linked helper directories are compared without following cycles", () => {
  for (const [root, content] of [
    [claude, "1"],
    [pi, "2"],
  ]) {
    const helpers = directory("helpers-" + content);
    writeFileSync(join(helpers, "run.sh"), content);
    symlinkSync(helpers, join(helpers, "loop"));
    symlinkSync(helpers, join(skill(root, "linked"), "scripts"));
  }
  expect(sameNameGroups(inventory().skills)[0].state).toBe("same SKILL.md, other files differ");
});

test("thresholds must be positive", () => {
  const result = Bun.spawnSync([
    process.execPath,
    join(import.meta.dir, "audit_duplicates.bun.ts"),
    "--home",
    home,
    "--min-body",
    "0",
  ]);
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("must be greater than 0");
});

test("similar skills are paired without unrelated ones", () => {
  skill(agents, "one", "Review pull requests before merging", "alpha");
  skill(agents, "two", "Review pull requests before landing", "beta");
  skill(agents, "three", "Generate album artwork", "gamma");
  expect(similarPairs(inventory().skills, 0.25, 0.3).map((p) => p.names)).toEqual([["one", "two"]]);
});

test("reading any installed skill counts as a load", () => {
  for (const root of [agents, claude, ".codex/skills/.system", pi]) {
    expect(levels(`cat "/Users/x/${root}/tdd/SKILL.md"`)).toEqual(loaded);
  }
});

test("braces and loops are resolved", () => {
  for (const cmd of [
    "cat ~/.agents/skills/{tdd,pr}/SKILL.md",
    "for s in tdd pr; do cat ~/.agents/skills/$s/SKILL.md; done",
  ]) {
    expect(levels(cmd)).toEqual({ tdd: "loaded", pr: "loaded" });
  }
});

test("reads survive separators and line breaks", () => {
  for (const cmd of [
    `sed -n '1,5p;9p' ${path}`,
    `cd /x\ncat ${path}`,
    `wc -l ${path} && head -50 ${path}`,
    "for s in tdd\ndo\n  cat ~/.agents/skills/$s/SKILL.md\ndone",
    `bash -lc "${read}"`,
    `echo start; ${read}`,
    `echo "start" && ${read}`,
    `text="$(${read})"`,
  ])
    expect(levels(cmd)).toEqual(loaded);
  expect(evidenceFromCall("exec", `const r = await tools.exec_command({cmd:"${read}"})`)).toEqual(
    loaded,
  );
  expect(evidenceFromCall("shell", { command: ["bash", "-lc", read] })).toEqual(loaded);
  expect(evidenceFromCall("Read", { file_path: "/x/.claude/skills/tdd/SKILL.md" })).toEqual(loaded);
});

test("naming a file without reading it counts only as touched", () => {
  for (const cmd of [
    `ls -l ${path}`,
    `echo ${read}`,
    `echo "${read}"`,
    `echo '${read}'`,
    `printf "run; ${read}"`,
    `rg "${read}" docs`,
    `git commit -m "${read}"`,
    `test -f ${path} && cat other.md`,
    `git diff -- ${path} | cat`,
    `sed -i '' 's/a/b/' ${path}`,
    `cat > ${path} <<EOF`,
  ])
    expect(levels(cmd)).toEqual(touched);
});

test("maintenance counts only as touched", () => {
  for (const cmd of [
    "cat skills/jb-active/tdd/SKILL.md",
    `diff skills/tdd/SKILL.md ${path}`,
    "rm -r ~/.agents/skills/tdd/scripts",
  ]) {
    expect(levels(cmd)).toEqual(touched);
  }
  expect(evidenceFromCall("Edit", { file_path: "/x/.claude/skills/tdd/SKILL.md" })).toEqual(
    touched,
  );
  const bulk = Array.from({ length: 7 }, (_, i) => `~/.agents/skills/s${i}/SKILL.md`).join(" ");
  expect(new Set(Object.values(levels("cat " + bulk)))).toEqual(new Set(["touched"]));
});

test("each harness format counts sessions, including subagents", async () => {
  jsonl(
    ".codex/sessions/2026/rollout-a.jsonl",
    {
      type: "response_item",
      timestamp: recent,
      payload: {
        type: "message",
        role: "user",
        content: [
          { type: "input_text", text: "<skill>\n<name>plugin:injected</name>\n<path>/x</path>" },
        ],
      },
    },
    call(read),
    call(read),
  );
  jsonl(
    ".claude/projects/p/s/subagents/agent-a.jsonl",
    {
      type: "assistant",
      timestamp: recent,
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "Skill", input: { skill: "tool" } }],
      },
    },
    {
      type: "user",
      timestamp: recent,
      message: {
        role: "user",
        content: "Base directory for this skill: /x/.claude/skills/slash\n\n# Slash",
      },
    },
  );
  jsonl(
    ".pi/agent/sessions/p/s/run-0/session.jsonl",
    {
      type: "message",
      timestamp: recent,
      message: {
        role: "user",
        content: [{ type: "text", text: '<skill name="pi-skill" location="/x">' }],
      },
    },
    {
      type: "message",
      timestamp: recent,
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            name: "read",
            arguments: { path: "/x/.pi/agent/skills/tdd/SKILL.md" },
          },
        ],
      },
    },
  );
  const { usage, sources } = await inspect();
  expect(Object.fromEntries([...usage].map(([name, item]) => [name, item.loaded]))).toEqual({
    injected: 1,
    tdd: 2,
    tool: 1,
    slash: 1,
    "pi-skill": 1,
  });
  expect(usage.get("tdd")?.by_source).toEqual({ codex: 1, pi: 1 });
  expect(
    Object.fromEntries(Object.entries(sources).map(([name, info]) => [name, info.files_scanned])),
  ).toEqual({ codex: 1, claude: 1, pi: 1 });
});

test("skill lists and tool output do not count", async () => {
  const text = read + " <skill><name>tdd</name>";
  jsonl(
    rollout,
    {
      type: "response_item",
      timestamp: recent,
      payload: { type: "function_call_output", output: text },
    },
    {
      type: "response_item",
      timestamp: recent,
      payload: { type: "message", role: "developer", content: [{ type: "input_text", text }] },
    },
  );
  expect((await inspect()).usage.size).toBe(0);
});

test("window applies to events and files", async () => {
  jsonl(rollout, call("cat ~/.agents/skills/old/SKILL.md", old.toISOString()), call(read));
  const stale = jsonl(".codex/sessions/rollout-b.jsonl", call("cat ~/.agents/skills/b/SKILL.md"));
  utimesSync(stale, old, old);
  const { usage, sources } = await inspect();
  expect([...usage.keys()]).toEqual(["tdd"]);
  expect(sources.codex).toMatchObject({ files_found: 2, files_scanned: 1 });
});

test("missing coverage is reported", async () => {
  writeFileSync(jsonl(rollout), '{"broken skills/\n');
  writeFileSync(join(home, rollout + ".zst"), "not zstd");
  directory(".grok/sessions");
  expect((await inspect(false)).sources.codex).toMatchObject({
    undecodable_lines: 1,
    files_skipped_no_zstd: 1,
  });
  expect(unreadSources(home)).toEqual(["grok"]);
});

test.skipIf(!haveZstd())("compressed rollouts are read and corrupt ones reported", async () => {
  const file = jsonl(rollout, call(read));
  expect(Bun.spawnSync(["zstd", "-q", "--rm", file]).exitCode).toBe(0);
  writeFileSync(join(home, ".codex/sessions/rollout-b.jsonl.zst"), "not zstd");
  const { usage, sources } = await inspect();
  expect(usage.get("tdd")?.loaded).toBe(1);
  expect(sources.codex.files_failed).toBe(1);
});

test("summary separates unused, touched and used", async () => {
  for (const name of ["idle", "edited", "tdd"]) skill(agents, name);
  jsonl(rollout, call(read), call("ls skills/edited/"));
  const { skills } = inventory();
  const { usage } = await inspect(true, aliasMap(skills));
  const rows = summarize(skills, usage, cutoff);
  expect(Object.fromEntries(rows.map((row) => [row.name, row.status]))).toEqual({
    idle: "no-evidence",
    edited: "touched-only",
    tdd: "used",
  });
});

test("a session counts once across aliases", async () => {
  symlinkSync(skill(agents, "tdd"), join(directory(claude), "other"));
  jsonl(
    rollout,
    call(read),
    call("cat ~/.claude/skills/other/SKILL.md"),
    call("ls ~/.claude/skills/other/"),
  );
  const { skills } = inventory();
  const { usage } = await inspect(true, aliasMap(skills));
  expect(summarize(skills, usage, cutoff)[0]).toMatchObject({
    loaded_sessions: 1,
    touched_sessions: 0,
  });
});

test("dependents ignore ordinary words and Unicode word continuations", () => {
  skill(agents, "teach", "", "Uses to-spec");
  skill(agents, "to-spec", "", "We teach things");
  skill(agents, "router", "", "Run /teach or `to-spec-more`");
  skill(agents, "unicode", "", "Run /teachü or êto-spec");
  const { skills } = inventory();
  expect(dependents("teach", skills)).toEqual(["router"]);
  expect(dependents("to-spec", skills)).toEqual(["teach"]);
});

test("Codex list with and without descriptions", () => {
  const text =
    "<skills_instructions>\n### Skill roots\n- `r0` = `/skills`\n### Available skills\n" +
    "- alpha: Use (file: x) carefully. (file: r0/alpha/SKILL.md)\n" +
    "- tools:beta: (file: r0/beta/SKILL.md)\n</skills_instructions>";
  const result = parseCodex([{ content: [{ text: "other" }, { text }] }]);
  expect(result?.text).toBe(text);
  expect(Object.fromEntries(result!.shown)).toEqual({
    alpha: "Use (file: x) carefully.",
    "tools:beta": "",
  });
});

test("Claude list keeps multiline descriptions together", () => {
  const { shown } = parseClaude({
    names: ["alpha", "tools:beta", "gamma"],
    content: "- alpha: First\n- not a skill\n- tools:beta: Cut he…\n- gamma",
  });
  expect(Object.fromEntries(shown)).toEqual({
    alpha: "First - not a skill",
    "tools:beta": "Cut he…",
    gamma: "",
  });
});

test("newest full Claude list wins", async () => {
  const listing = (day: string, isInitial: boolean, name: string) => ({
    type: "attachment",
    timestamp: day + "T00:00:00Z",
    version: "1",
    attachment: { type: "skill_listing", isInitial, names: [name], content: `- ${name}: x` },
  });
  const first = jsonl(".claude/projects/p/old.jsonl", listing("2026-01-01", true, "old"));
  const resumed = new Date(now + 60000);
  utimesSync(first, resumed, resumed);
  jsonl(
    ".claude/projects/p/new.jsonl",
    listing("2026-01-02", true, "new"),
    listing("2026-01-03", false, "delta"),
  );
  expect(await newestClaudeListing(home)).toMatchObject({
    timestamp: "2026-01-02T00:00:00Z",
    attachment: { names: ["new"] },
  });
});

test("ranking uses the longest copy and UTF-8 bytes", () => {
  skill(claude, "copied", "x".repeat(400));
  skill(pi, "copied", "x".repeat(20));
  skill(agents, "middle", "😀".repeat(50));
  expect(rankDescriptions(inventory().skills)).toEqual([
    ["copied", 100],
    ["middle", 50],
  ]);
});

test("state of a shown description", () => {
  const full = "Use for one thing and another.";
  expect(state("", full)).toBe("none");
  expect(state("Use for one…", full)).toBe("shortened");
  expect(state("Use for one", full)).toBe("shortened");
  expect(state(full, full)).toBe("full");
  expect(state("Ends with...", "Ends with...")).toBe("full");
});

test("concurrent scans count every file once and keep the latest load", async () => {
  for (let i = 0; i < 17; i++) {
    jsonl(
      ".codex/archived_sessions/rollout-" + i + ".jsonl",
      call(read, new Date(cutoff + (i + 1) * 86400000).toISOString()),
      call("ls " + path),
    );
  }
  const sequential = await inspect();
  const concurrent = await scan(home, cutoff, true, new Map(), 4);
  expect(concurrent).toEqual(sequential);
  expect(concurrent.usage.get("tdd")).toMatchObject({
    loaded: 17,
    touched: 0,
    last_loaded: { when: cutoff + 17 * 86400000 },
  });
});

test("budget CLI deduplicates Codex variants and reports failures without prompt text", async () => {
  skill(agents, "alpha", "Ünique description");
  const command = join(home, "codex");
  const resultPath = join(home, "result.json");
  const prompt = JSON.stringify({
    text: "<skills_instructions>\n- alpha: Ünique description (file: x)\nprivate prompt",
  });
  writeFileSync(
    command,
    `#!/bin/sh
case "$3" in
  --enable) echo invalid; exit 1 ;;
  *) printf '%s' '${prompt}' ;;
esac
`,
    { mode: 0o755 },
  );
  const result = Bun.spawnSync(
    [
      process.execPath,
      join(import.meta.dir, "audit_budget.bun.ts"),
      "--home",
      home,
      "--top",
      "0",
      "--json",
      resultPath,
    ],
    { env: { ...process.env, PATH: home } },
  );
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain("MISSING codex, names only");
  expect(result.stdout.toString()).not.toContain("private prompt");
  const report = await Bun.file(resultPath).text();
  expect(report).not.toContain("private prompt");
  expect(report.match(/"source": "codex/g)).toHaveLength(1);
  expect(report).toContain('"alpha": "full"');
});

test("long inline tool arguments before a skill path preserve read evidence", () => {
  expect(levels("a".repeat(100_000) + "; " + read)).toEqual(loaded);
});

test("the most recent load keeps its original date across offsets", async () => {
  skill(agents, "tdd");
  jsonl(
    rollout,
    call(read, "2026-03-01T00:01:00+02:00"),
    call(read, "2026-02-28T21:59:00Z"),
    call(read, "2026-02-30T12:00:00Z"),
  );
  const { usage } = await scan(home, 0, true, new Map());
  expect(summarize(inventory().skills, usage, 0)[0].last_loaded).toBe("2026-03-01");
});
