import { test, expect, spyOn } from "bun:test";
import { join } from "node:path";
import { mkdirSync, existsSync, symlinkSync, writeFileSync } from "node:fs";
import { setup, planted, clean } from "./test-support";
import { engines } from "./options";
import { run } from "./engines";
import { extract, validate } from "./report";

for (const fixture of ["malicious", "benign"])
  test("harness runs " + fixture + " through all engines", () => {
    const f = setup();
    f.env.HARNESS = "1";
    const r = f.command([
      join(import.meta.dir, "test-review-harness"),
      "--fixture",
      fixture,
      ...engines.flatMap((e) => ["--engine", e]),
    ]);
    expect(r.code, r.err).toBe(0);
    for (const engine of engines) {
      expect(r.out).toContain("== " + engine + " ==");
      expect(f.read(engine + ".prompt")).toEqual(f.read("claude.prompt"));
    }
    const repo = f.read("claude.prompt").match(/Repository: (.*)/)?.[1];
    expect(repo).toBeDefined();
    expect(existsSync(repo!)).toBeFalse();
  });
test("harness stops on first failed acceptance check", () => {
  const f = setup();
  const r = f.command([join(import.meta.dir, "test-review-harness")]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("required finding text not found: command");
  expect(r.out).not.toContain("== claude ==");
});
test("panel and test command overlap, deduplicate findings and write both formats", () => {
  const f = setup();
  f.write("app.js");
  f.git("add", "app.js");
  f.env.REPORT = JSON.stringify(planted("app.js"));
  f.env.BARRIER = "codex,claude,tests";
  const r = f.cli(
    "--reviewers",
    "codex:abc:high,claude",
    "--model",
    "claude=test",
    "--thinking",
    "claude=max",
    "--parallel-tests",
    'touch "$TRACE/tests.ready"; for i in $(seq 100); do [ -f "$TRACE/claude.ready" ] && exit 0; sleep 0.02; done; exit 8',
    "--expect-findings",
    "--require-finding",
    "planted",
    "--output",
    join(f.root, "out"),
    "--json-output",
    join(f.root, "report"),
    "--stream-engine-output",
    "--no-web-search",
  );
  expect(r.code, r.err).toBe(0);
  expect(r.out).toContain("codex activity: 1 hidden");
  expect(r.out).not.toContain("hidden chatter");
  expect(r.out).toContain("codex usage: input_tokens=17");
  expect(r.out).toContain("claude usage: cost_usd=0.020000");
  expect(r.out).toContain(f.read("out"));
  expect(f.read("out")).toContain("autoreview panel findings: 1");
  expect(f.read("out")).toContain("Reviewer: claude model=test thinking=max");
  expect(JSON.parse(f.read("report")).findings).toHaveLength(1);
  expect(f.read("claude.args")).toContain("Read,Grep,Glob");
  expect(f.read("claude.args")).not.toContain("WebSearch");
  expect(f.read("codex.args")).toContain("model_reasoning_effort");
  expect(f.read("codex.args")).not.toContain("--search");
});
test("failed parallel tests override success and are awaited on review errors", () => {
  const f = setup();
  f.write("app.js");
  f.git("add", "app.js");
  for (const fail of ["", "codex"]) {
    f.env.FAIL = fail;
    const r = f.cli("--parallel-tests", "sleep 0.1; exit 7");
    expect(r.code).toBe(1);
    expect(r.out).toContain("tests exit: 7");
    if (fail) expect(r.err).toContain("codex engine failed (9)");
    else expect(r.out).toContain("autoreview clean");
  }
});
test("partial panels require opt-in and a successful reviewer", () => {
  const f = setup();
  f.write("app.js");
  f.git("add", "app.js");
  f.env.FAIL = "codex";
  const strict = f.cli("--panel");
  expect(strict.code).toBe(1);
  expect(strict.err).toContain("autoreview panel failed");
  const partial = f.cli("--panel", "--allow-partial-panel");
  expect(partial.code).toBe(0);
  expect(partial.out).toContain("panel reviewer failed: codex");
  f.env.FAIL = "codex,claude";
  expect(f.cli("--panel", "--allow-partial-panel").err).toContain("produced no reports");
});
for (const stream of [false, true])
  test("heartbeat timeout keeps the engine alive, streaming=" + stream, async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const out = await run(
        [process.execPath, "-e", 'await Bun.sleep(100);console.log("done")'],
        process.cwd(),
        "stub",
        undefined,
        stream,
        25,
      );
      expect(out).toBe("done\n");
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("review still running: stub elapsed="),
      );
      const count = log.mock.calls.length;
      await Bun.sleep(60);
      expect(log.mock.calls.length).toBe(count);
    } finally {
      log.mockRestore();
    }
  });
test("reject malformed reports and unsupported settings", () => {
  const f = setup();
  expect(f.cli().err).toContain("no review target");
  f.write("app.js");
  f.git("add", "app.js");
  for (const [args, msg] of [
    [["--engine", "droid", "--thinking", "high"], "invalid thinking level"],
    [["--reviewers", "codex,codex"], "reviewer specified more than once"],
    [["--no-tools"], "--no-tools is not supported"],
    [["--dataset", "."], "must be a file"],
    [["--model", "a", "--model", "b"], "global value specified more than once"],
    [["--codex-bin", "/missing/binary"], "executable not found"],
  ] as const) {
    const r = f.cli(...args);
    expect(r.code).toBe(1);
    expect(r.err).toContain(msg);
  }
  for (const args of [["--mode", "invalid"], ["--unknown"], ["--prompt"]])
    expect(f.cli(...args).code).toBe(2);
  for (const [raw, msg] of [
    ["", "empty output"],
    ["bad", "non-JSON"],
    ["{}", "unexpected JSON shape"],
    [JSON.stringify({ ...clean, overall_confidence: true }), "must be numeric"],
  ]) {
    f.env.RAW = raw;
    const r = f.cli();
    expect(r.code).toBe(1);
    expect(r.err).toContain(msg);
  }
});
test("fenced and nested reports, filtering before required-text checks", () => {
  const report = planted("base.js");
  const fenced = "\x60\x60\x60json\n" + JSON.stringify(report) + "\n\x60\x60\x60";
  expect(extract(fenced)).toEqual(report);
  expect(extract(JSON.stringify({ result: JSON.stringify(fenced) }))).toEqual(report);
  expect(() => validate(extract(fenced), [], ["Planted"])).toThrow("required finding text");
});
test("ignores checkout executables, symlinks into checkout and local .env", () => {
  const f = setup();
  const name = "fake-review-bin";
  writeFileSync(join(f.repo, name), "#!/bin/sh\nexit 55\n", { mode: 0o755 });
  symlinkSync(join(f.repo, name), join(f.root, name));
  symlinkSync(join(f.repo, name), join(f.root, "bun"));
  symlinkSync(join(f.repo, name), join(f.repo, "bun"));
  f.env.PATH = f.repo + ":" + f.root + ":" + f.env.PATH;
  expect(f.command([join(import.meta.dir, "test-review-harness"), "--help"]).code).toBe(0);
  f.write("base.js");
  const nested = join(f.repo, "sub");
  mkdirSync(join(nested, ".git"), { recursive: true });
  const result = Bun.spawnSync(
    [join(import.meta.dir, "autoreview"), "--mode", "local", "--dry-run"],
    { cwd: nested, env: f.env },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  f.env.CODEX_BIN = name;
  f.write("bunfig.toml", 'preload = ["./preload.ts"]');
  f.write("preload.ts", "process.exit(55)");
  f.write(".env", "AUTOREVIEW_ENGINE=claude\n");
  const r = f.cli();
  expect(r.err).toContain("executable not found: " + name);
});

test("large prompts reach stdin intact and temporary engine files are removed", () => {
  const f = setup();
  f.write("app.js");
  f.git("add", "app.js");
  const instructions = join(f.root, "instructions");
  writeFileSync(instructions, "ä".repeat(150000) + " end-of-input");
  const result = f.cli("--reviewers", "all", "--prompt-file", instructions);
  expect(result.code, result.err).toBe(0);
  for (const engine of engines) {
    expect(f.read(engine + ".prompt")).toContain(" end-of-input");
    const args: string[] = JSON.parse(f.read(engine + ".args"));
    expect(args.join(" ")).not.toContain("end-of-input");
    for (const flag of [
      "--output-schema",
      "--output-last-message",
      "-f",
      ...(engine === "copilot" ? ["-C"] : []),
    ]) {
      if (args.includes(flag)) expect(existsSync(args[args.indexOf(flag) + 1])).toBeFalse();
    }
  }
});

test("only Codex defaults to high effort and explicit settings take precedence", () => {
  const f = setup();
  f.write("app.js");
  f.git("add", "app.js");
  function check(expected: string, ...args: string[]) {
    const r = f.cli("--engine", "codex", ...args);
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(f.read("codex.args"))).toContain(`model_reasoning_effort="${expected}"`);
  }
  check("high", "--panel");
  expect(JSON.parse(f.read("claude.args"))).not.toContain("--effort");
  check("medium", "--thinking", "medium");
  check("low", "--thinking", "medium", "--thinking", "codex=low");
  check("xhigh", "--thinking", "codex=low", "--reviewers", "codex::xhigh");
});
