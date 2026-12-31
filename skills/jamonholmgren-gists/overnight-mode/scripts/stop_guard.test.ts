import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "stop_guard.bun.ts");
const block = '{"decision": "block", "reason": "Overnight mode is active. Continue with the best reversible step within scope and record debatable choices for the morning. If human action is required, state it as a NEEDS INPUT item without asking a question."}\n';
let home: string;
let marker: string;
let state: string;
let counter: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "overnight mode-"));
  mkdirSync(join(home, ".agents"));
  marker = join(home, ".agents", "OVERNIGHT");
  writeFileSync(marker, "");
  state = join(home, ".agents", "overnight-stop-state");
  counter = join(state, new Bun.CryptoHasher("sha256").update("abc").digest("hex"));
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function check(input: string, stdout = "") {
  const result = Bun.spawnSync(["bun", `--config=${join(import.meta.dir, "bunfig.toml")}`, "--no-env-file", script], {
    cwd: home,
    env: { ...process.env, HOME: home, USERPROFILE: home },
    stdin: Buffer.from(input),
    timeout: 5000,
  });
  expect(result.exitCode).toBe(0);
  expect(result.stderr.toString()).toBe("");
  expect(result.stdout.toString()).toBe(stdout);
}

function event(message: unknown, active = false, session = "abc") {
  return JSON.stringify({ session_id: session, last_assistant_message: message, stop_hook_active: active });
}

test("disabled guard ignores questions", () => {
  rmSync(marker);
  check(event("?"));
  expect(existsSync(state)).toBe(false);
});

test("empty, malformed and sessionless stdin leaves state untouched", () => {
  for (const input of ["", "{", "null", "[]", "42", "{}", event("?", false, ""), '{"session_id":1,"last_assistant_message":"?"}']) {
    check(input);
  }
  expect(existsSync(state)).toBe(false);
});

test("only the last 500 code points outside fenced code count", () => {
  check(event("Done.\n```ts\nshould I?\n```"));
  check(event("éyour call"));
  check(event("?" + "a".repeat(500)));
  check(event("?" + "\u0085".repeat(500)), block);
  check(event("?" + "🙂".repeat(499) + "  \n"), block);
  check(event("LET ME KNOW WHETHER to proceed."), block);
  check(event("LET ME KNOW İF you want changes."), block);
  check(event("Should ı proceed"), block);
});

test("two blocks per session, then allow and reset", () => {
  check(event("Should I proceed"), block);
  if (process.platform !== "win32") expect(statSync(state).mode & 0o777).toBe(0o700);
  expect(readFileSync(counter, "utf8")).toBe("1");
  check(event("?", true), block);
  expect(readFileSync(counter, "utf8")).toBe("2");
  check(event("?", true, "../other"), block);
  check(event("?", true));
  expect(existsSync(counter)).toBe(false);
  check(event("?", true), block);
});

test("new turns restart the count and answers clear it", () => {
  check(event("?"), block);
  check(event("?"), block);
  expect(readFileSync(counter, "utf8")).toBe("1");
  check(event("Done.", true));
  expect(existsSync(counter)).toBe(false);
  check(event("?"), block);
  check(event(null, true));
  expect(existsSync(counter)).toBe(false);
});

test("invalid or inaccessible state allows the turn to end", () => {
  mkdirSync(state);
  writeFileSync(counter, "1x");
  check(event("?", true));
  expect(readFileSync(counter, "utf8")).toBe("1x");
  rmSync(state, { recursive: true });
  writeFileSync(state, "");
  check(event("?"));
});

test("the hook ignores project Bun preloads and environment files", () => {
  writeFileSync(join(home, "bunfig.toml"), 'preload = ["./preload.ts"]');
  writeFileSync(join(home, "preload.ts"), 'console.log("unexpected preload")');
  writeFileSync(join(home, ".env"), "BUN_OPTIONS=--version");
  check(event("?"), block);
});
