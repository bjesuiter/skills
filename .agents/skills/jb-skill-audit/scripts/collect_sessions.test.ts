import { afterEach, beforeEach, test, expect } from "bun:test";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdirSync,
  mkdtempSync,
  utimesSync,
  writeFileSync,
  rmSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import {
  parseCodexSession,
  parseClaudeSession,
  parsePiSession,
  parseGrokSession,
  codexDefaultEffort,
  findClaudeSessionFiles,
  findCodexSessionFiles,
  findGrokSessionFiles,
  findPiSessionFiles,
} from "./file_sessions.ts";
import { detectSkillsFromEntries, setMessagesOnly, findGitCommits } from "./transcript.ts";
import { discoverSkills, sessionMatchesRepos } from "./collect_sessions.bun.ts";

let root: string;
let path: string;
const cutoff = new Date(Date.now() - 86400000);
const update = new Set(["update-skill"]);
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "collector-")));
  path = join(root, "session.jsonl");
});
afterEach(() => {
  setMessagesOnly(false);
  rmSync(root, { recursive: true, force: true });
});
function write(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}
function jsonl(records: unknown[], file = path) {
  return write(file, records.map((r) => JSON.stringify(r) + "\n").join(""));
}
// Bun caches HOME and PATH at startup. Isolate discovery from the developer's environment.
function isolated(script: string) {
  const result = Bun.spawnSync([process.execPath, "-e", script], {
    cwd: import.meta.dir,
    env: { HOME: root, PATH: root },
  });
  expect(result.exitCode).toBe(0);
  return result;
}
test("discovers project skills and matches sessions across repositories", () => {
  const repos = [join(root, "first"), join(root, "second")];
  write(join(repos[0], ".agents/skills/alpha/SKILL.md"), "---\ndescription: Alpha\n---\n");
  write(join(repos[1], ".claude/skills/beta/SKILL.md"), "---\ndescription: Beta\n---\n");
  expect(new Set(discoverSkills(repos, join(root, "codex-home"), [], false).keys())).toEqual(
    new Set(["alpha", "beta"]),
  );
  expect(sessionMatchesRepos(join(repos[1], "src"), repos)).toBeTrue();
  expect(sessionMatchesRepos(join(root, "elsewhere"), repos)).toBeFalse();
});
test("discovers global skills without repositories", () => {
  const names = ["codex", "pi", "grok"];
  const homes = names.map((n) => join(root, n + "-home"));
  names.forEach((name, i) =>
    write(
      join(homes[i], "skills", name + "-skill", "SKILL.md"),
      "---\ndescription: " + name + " skill\n---\n",
    ),
  );
  const result = isolated(`import {discoverSkills} from "./collect_sessions.bun.ts"
    const [codex,...others]=${JSON.stringify(homes)}
    console.log(JSON.stringify([...discoverSkills([],codex,[],true,...others).keys()]))`);
  expect(JSON.parse(result.stdout.toString()).sort()).toEqual(
    names.map((name) => name + "-skill").sort(),
  );
});
test("detects deferred tool skills and ignores assistant mentions", () => {
  expect(
    detectSkillsFromEntries(
      [
        ["tool:Skill", '{"skill": "alpha"}'],
        ["tool:read", '{"path": "/repo/.agents/skills/beta/SKILL.md"}'],
        ["assistant", "Mentioning gamma here does not count."],
      ],
      new Set(["alpha", "beta", "gamma"]),
    ),
  ).toEqual(new Set(["alpha", "beta"]));
});
test("Claude finds recent parents and optional subagents", () => {
  const dir = join(root, "projects/-repo");
  const parent = join(dir, "parent.jsonl"),
    sub = join(dir, "parent/subagents/agent-child.jsonl"),
    old = join(dir, "old.jsonl");
  for (const f of [parent, sub, old]) jsonl([{ type: "user" }], f);
  utimesSync(old, 1, 1);
  expect(findClaudeSessionFiles(root, cutoff, false).map((x) => x[1])).toEqual([parent]);
  expect(new Set(findClaudeSessionFiles(root, cutoff, true).map((x) => x[1]))).toEqual(
    new Set([parent, sub]),
  );
});
test("Claude counts assistant IDs once and tracks edits, skills and errors", async () => {
  jsonl([
    {
      sessionId: "session-1",
      cwd: "/tmp/repo",
      timestamp: "2026-08-20T10:00:00Z",
      version: "1.0.0",
      type: "user",
      uuid: "user-1",
      message: { role: "user", content: "Improve my skill" },
    },
    {
      sessionId: "session-1",
      cwd: "/tmp/repo",
      timestamp: "2026-08-20T10:00:00Z",
      version: "1.0.0",
      type: "assistant",
      uuid: "assistant-1",
      message: {
        id: "message-1",
        role: "assistant",
        content: [
          { type: "text", text: "I will inspect it." },
          { type: "tool_use", name: "Skill", input: { skill: "update-skill" } },
        ],
      },
    },
    {
      sessionId: "session-1",
      cwd: "/tmp/repo",
      timestamp: "2026-08-20T10:00:00Z",
      version: "1.0.0",
      type: "assistant",
      uuid: "assistant-2",
      message: {
        id: "message-1",
        role: "assistant",
        content: [{ type: "tool_use", name: "Edit", input: { file_path: "/tmp/repo/SKILL.md" } }],
      },
    },
    {
      sessionId: "session-1",
      cwd: "/tmp/repo",
      timestamp: "2026-08-20T10:00:00Z",
      version: "1.0.0",
      type: "user",
      uuid: "result-1",
      message: {
        role: "user",
        content: [{ type: "tool_result", is_error: true, content: "permission denied" }],
      },
    },
  ]);
  const [meta, stats, entries, skills] = (await parseClaudeSession(path, update, false))!;
  expect(meta).toMatchObject({ id: "session-1", cwd: "/tmp/repo" });
  expect(stats).toMatchObject({
    user_turns: 1,
    assistant_turns: 1,
    tool_calls: 2,
    error_outputs: 1,
    has_code_edits: true,
  });
  expect(skills).toEqual(["update-skill"]);
  expect(entries).toContainEqual(["user", "Improve my skill"]);
  expect(entries).toContainEqual(["assistant", "I will inspect it."]);
});
test("Claude excludes sidechains by default", async () => {
  jsonl([
    {
      type: "user",
      sessionId: "session-1",
      agentId: "child-1",
      isSidechain: true,
      cwd: "/tmp/repo",
      timestamp: "2026-08-20T10:00:00Z",
      message: { role: "user", content: "Investigate" },
    },
  ]);
  expect(await parseClaudeSession(path, new Set(), false)).toBeNull();
  expect((await parseClaudeSession(path, new Set(), true))?.[0]).toMatchObject({
    id: "session-1-child-1",
    thread_source: "subagent",
  });
});
test("Pi extracts messages, skills, tool results and timestamps", async () => {
  jsonl([
    { type: "session", id: "session-1", cwd: "/tmp/repo", timestamp: "2026-08-20T10:00:00.000Z" },
    { type: "model_change", provider: "zai", modelId: "glm" },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:01.000Z",
      message: { role: "user", content: [{ type: "text", text: "Improve my skill" }] },
    },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:02.000Z",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "plan the edit" },
          { type: "text", text: "I will inspect it." },
          {
            type: "toolCall",
            name: "read",
            arguments: { path: "/repo/.agents/skills/update-skill/SKILL.md" },
          },
        ],
      },
    },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:03.000Z",
      message: {
        role: "toolResult",
        toolName: "read",
        content: [{ type: "text", text: "--- description: alpha" }],
      },
    },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:04.000Z",
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            name: "edit",
            arguments: { path: "/tmp/repo/SKILL.md", oldText: "a", newText: "b" },
          },
        ],
      },
    },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:05.000Z",
      message: {
        role: "toolResult",
        toolName: "edit",
        content: [{ type: "text", text: "oldText not found", isError: true }],
      },
    },
  ]);
  const [meta, stats, entries, skills] = (await parsePiSession(path, update, false))!;
  expect(meta).toMatchObject({ id: "session-1", cwd: "/tmp/repo", originator: "pi" });
  expect(stats).toMatchObject({
    user_turns: 1,
    assistant_turns: 2,
    tool_calls: 2,
    repeated_tool_calls: 0,
    error_outputs: 1,
    has_code_edits: true,
    first_ts: "2026-08-20T10:00:00.000Z",
    last_ts: "2026-08-20T10:00:05.000Z",
  });
  expect(skills).toEqual(["update-skill"]);
  expect(entries).toContainEqual(["user", "Improve my skill"]);
  expect(entries).toContainEqual(["assistant", "I will inspect it."]);
  expect(entries).toContainEqual(["output", "--- description: alpha"]);
  expect(entries.some(([role]) => role === "thinking")).toBeFalse();
});
test("Pi accepts the subagent flag without changing the result", async () => {
  jsonl([
    { type: "session", id: "session-2", cwd: "/tmp/repo", timestamp: "2026-08-20T10:00:00.000Z" },
    {
      type: "message",
      timestamp: "2026-08-20T10:00:01.000Z",
      message: { role: "user", content: "Hello there" },
    },
  ]);
  const parsed = await parsePiSession(path, new Set(), true);
  expect(parsed).toEqual(await parsePiSession(path, new Set(), false));
  expect(parsed?.[0].originator).toBe("pi");
});
test("Pi finds only recent sessions", () => {
  const dir = join(root, "sessions/--tmp-repo");
  const recent = jsonl([{ type: "session", id: "x" }], join(dir, "recent.jsonl"));
  const old = jsonl([{ type: "session", id: "x" }], join(dir, "old.jsonl"));
  utimesSync(old, 1, 1);
  expect(findPiSessionFiles(root, cutoff).map((x) => x[1])).toEqual([recent]);
});
test("Grok skips synthetic messages and records tool calls", async () => {
  const file = jsonl(
    [
      { type: "system", content: "You are Grok." },
      {
        type: "user",
        synthetic_reason: "system_reminder",
        content: [{ type: "text", text: "<system-reminder>skills</system-reminder>" }],
      },
      { type: "user", content: "Fix the collector" },
      {
        type: "reasoning",
        id: "rs-1",
        summary: "[]",
        encrypted_content: "xx",
        status: "completed",
      },
      {
        type: "assistant",
        content: "I will read the skill.",
        tool_calls: [
          {
            id: "call-1",
            name: "read_file",
            arguments: '{"path": "/repo/.grok/skills/update-skill/SKILL.md"}',
          },
        ],
      },
      { type: "tool_result", tool_call_id: "call-1", content: "file body" },
      {
        type: "assistant",
        content: "Now writing the file.",
        tool_calls: [
          {
            id: "call-2",
            name: "write",
            arguments: '{"path": "/tmp/repo/out.txt", "content": "hi"}',
          },
        ],
      },
    ],
    join(root, "sessions/%2Ftmp%2Frepo/abc-123/chat_history.jsonl"),
  );
  expect(findGrokSessionFiles(root, cutoff).map((x) => x[1])).toEqual([file]);
  const [meta, stats, entries, skills] = (await parseGrokSession(file, update, false))!;
  expect(meta).toMatchObject({ id: "abc-123", cwd: "/tmp/repo", originator: "grok" });
  expect(stats).toMatchObject({
    user_turns: 1,
    assistant_turns: 2,
    tool_calls: 2,
    error_outputs: 0,
    has_code_edits: true,
  });
  expect(skills).toEqual(["update-skill"]);
  expect(entries[0]).toEqual(["user", "Fix the collector"]);
  expect(JSON.stringify(entries)).not.toContain("system-reminder");
});
test("Claude and Codex process messages beyond 8 MiB", async () => {
  const filler = (JSON.stringify({ type: "ignored", padding: "x".repeat(1024) }) + "\n").repeat(
    8192,
  );
  const late = new Set(["late-skill"]);
  const claude = {
    sessionId: "claude-session",
    cwd: "/tmp/repo",
    timestamp: "2026-08-30T10:00:00Z",
  };
  write(
    path,
    JSON.stringify({ ...claude, type: "user", message: { role: "user", content: "hello" } }) +
      "\n" +
      filler +
      JSON.stringify({
        ...claude,
        type: "assistant",
        message: {
          id: "late-message",
          role: "assistant",
          content: [
            { type: "text", text: "late claude message" },
            {
              type: "tool_use",
              name: "Read",
              input: { file_path: "/tmp/.agents/skills/late-skill/SKILL.md" },
            },
          ],
        },
      }),
  );
  const [, stats, entries, skills] = (await parseClaudeSession(path, late, false))!;
  expect(stats).toMatchObject({ assistant_turns: 1, tool_calls: 1 });
  expect(skills).toEqual(["late-skill"]);
  expect(entries).toContainEqual(["assistant", "late claude message"]);
  write(
    path,
    JSON.stringify(sessionMeta) +
      "\n" +
      filler +
      JSON.stringify(
        response({
          type: "function_call",
          name: "read_file",
          arguments: { path: "/tmp/.codex/skills/late-skill/SKILL.md", operation: "apply_patch" },
        }),
      ) +
      "\n" +
      JSON.stringify(
        response({
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: "late codex message" }],
        }),
      ),
  );
  const codex = (await parseCodexSession(path, late, false))!;
  expect(codex[1]).toMatchObject({ tool_calls: 1, has_code_edits: true });
  expect(codex[3]).toEqual(["late-skill"]);
  expect(codex[2]).toContainEqual(["assistant", "late codex message"]);
});
const sessionMeta = { type: "session_meta", payload: { id: "app-server", cwd: "/tmp/repo" } };
function response(payload: object) {
  return { type: "response_item", payload };
}
test("Codex retains only the transcript head and tail", async () => {
  jsonl([
    sessionMeta,
    ...Array.from({ length: 201 }, (_, i) => [
      { type: "event_msg", payload: { type: "agent_message" } },
      response({
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "message-" + i }],
      }),
    ]).flat(),
  ]);
  const [, stats, entries] = (await parseCodexSession(path, new Set(), false))!;
  expect(stats.assistant_turns).toBe(201);
  expect(entries).toHaveLength(141);
  expect(entries[0]).toEqual(["assistant", "message-0"]);
  expect(entries[99]).toEqual(["assistant", "message-99"]);
  expect(entries[100]).toEqual(["note", "[... 61 entries omitted ...]"]);
  expect(entries[101]).toEqual(["assistant", "message-161"]);
  expect(entries.at(-1)).toEqual(["assistant", "message-200"]);
});
const prompt = "Implement it. " + "x".repeat(3000);
function appServer(count: number) {
  const turn = (type: string) => ({
    type: "event_msg",
    payload: { type: "item_completed", item: { type } },
  });
  return [
    sessionMeta,
    turn("UserMessage"),
    response({ type: "message", role: "user", content: [{ type: "input_text", text: prompt }] }),
    ...Array.from({ length: count }, (_, i) => [
      response({
        type: "custom_tool_call",
        name: "exec",
        input: "run   step-" + i + "\n" + "y".repeat(400),
      }),
      response({
        type: "custom_tool_call_output",
        output: "z".repeat(900) + "[t3/feature abc1234] Add read state\n 2 files changed",
      }),
    ]).flat(),
    turn("AgentMessage"),
    response({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "Done." }],
    }),
  ];
}
test("Codex counts item_completed turns", async () => {
  const parsed = await parseCodexSession(jsonl(appServer(1)), new Set(), false);
  expect(parsed?.[1]).toMatchObject({ user_turns: 1, assistant_turns: 1 });
});
test("Codex finds commits beyond truncated output", async () => {
  const [, , entries] = (await parseCodexSession(jsonl(appServer(2)), new Set(), false))!;
  expect(entries.commits).toEqual([
    { sha: "abc1234", branch: "t3/feature", subject: "Add read state" },
  ]);
  expect(entries[2][1]).not.toContain("abc1234");
});
test("messages-only keeps messages and shortens tool calls", async () => {
  setMessagesOnly(true);
  const [, stats, entries] = (await parseCodexSession(jsonl(appServer(200)), new Set(), false))!;
  expect(stats.tool_calls).toBe(200);
  expect(entries).toHaveLength(202);
  expect(entries.some(([role]) => role === "output" || role === "note")).toBeFalse();
  expect(entries[0][1]).toBe(prompt);
  expect(entries[1][1]).toStartWith("run step-0 yyy");
  expect(entries[1][1].split(" …[truncated")[0].length).toBeLessThanOrEqual(160);
  expect(entries.at(-1)).toEqual(["assistant", "Done."]);
  expect(entries.commits).toHaveLength(1);
});
test("Codex records model and effort changes using the top-level default", async () => {
  write(
    join(root, "config.toml"),
    'model = "gpt-6.2-sol"\nmodel_reasoning_effort = "low"\n\n[profiles.deep]\nmodel_reasoning_effort = "high"\n',
  );
  const turn = (model: string, effort: string | null) => ({
    type: "turn_context",
    payload: {
      model,
      collaboration_mode: { mode: "default", settings: { model, reasoning_effort: effort } },
    },
  });
  jsonl([
    sessionMeta,
    turn("gpt-6.1-terra", "medium"),
    turn("gpt-6.1-terra", "medium"),
    turn("gpt-6.2-sol", null),
    ...appServer(1).slice(1),
  ]);
  const [meta, , entries] = (await parseCodexSession(
    path,
    new Set(),
    false,
    codexDefaultEffort(root),
  ))!;
  expect(meta.turn_settings).toEqual([
    { model: "gpt-6.1-terra", effort: "medium", turns: 2 },
    { model: "gpt-6.2-sol", effort: "low (current config default)", turns: 1 },
  ]);
  expect(entries.filter(([role]) => role === "settings").map((x) => x[1])).toEqual([
    "model gpt-6.1-terra, effort medium",
    "model gpt-6.2-sol, effort low (current config default)",
  ]);
});
test("Codex keeps the first session meta of a subagent rollout", async () => {
  jsonl([
    { type: "session_meta", payload: { id: "child", cwd: "/tmp/repo", thread_source: "subagent" } },
    ...appServer(1),
  ]);
  expect(await parseCodexSession(path, new Set(), false)).toBeNull();
  expect((await parseCodexSession(path, new Set(), true))?.[0].id).toBe("child");
});
test("finds root and detached commits", () => {
  expect(
    findGitCommits("[main (root-commit) 1234abcd] init\n[detached HEAD 89abcdef0] fix it").map(
      (c) => [c.branch, c.sha],
    ),
  ).toEqual([
    ["main", "1234abcd"],
    ["detached HEAD", "89abcdef0"],
  ]);
});
test.skipIf(!Bun.which("zstd"))("compressed Codex sessions parse like plain JSONL", async () => {
  const session = jsonl(
    [
      sessionMeta,
      { type: "event_msg", payload: { type: "user_message" } },
      response({ type: "message", role: "user", content: [{ text: "Grüße" }] }),
    ],
    join(root, "sessions/rollout-a.jsonl"),
  );
  const plain = await parseCodexSession(session, new Set(), false);
  writeFileSync(session + ".zst", Bun.zstdCompressSync(await Bun.file(session).bytes()));
  unlinkSync(session);
  const files = findCodexSessionFiles(root, cutoff);
  expect(files.map((x) => x[1])).toEqual([session + ".zst"]);
  expect(await parseCodexSession(files[0][1], new Set(), false)).toEqual(plain);
});
test("missing zstd skips compressed sessions with a warning", () => {
  write(join(root, "sessions/rollout-a.jsonl.zst"), "");
  const result = isolated(`import {findCodexSessionFiles} from "./file_sessions.ts"
    console.log(JSON.stringify(findCodexSessionFiles(process.env.HOME,new Date(0))))`);
  expect(JSON.parse(result.stdout.toString())).toEqual([]);
  expect(result.stderr.toString()).toContain("skipped 1 compressed");
});
