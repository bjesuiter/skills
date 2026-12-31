import { test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLines, haveZstd } from "./session_files.ts";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "collector-cli-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function collect(...args: string[]) {
  return Bun.spawnSync(
    [process.execPath, join(import.meta.dir, "collect_sessions.bun.ts"), "--out", root, ...args],
    {
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    },
  );
}

test("collector distinguishes invalid usage from missing sources", () => {
  expect(collect("--all-conversations", "--repo", root).exitCode).toBe(2);
  expect(collect("--days", "invalid").exitCode).toBe(2);
  expect(collect("--harness", "pi").exitCode).toBe(1);
});
test.skipIf(!haveZstd())(
  "compressed UTF-8 lines survive chunk boundaries and early termination",
  async () => {
    const path = join(root, "stream.jsonl");
    const long = "a".repeat(65535) + "😀";
    writeFileSync(path, long + "\n" + "short\n".repeat(100000) + "end");
    expect(Bun.spawnSync(["zstd", "-q", path]).exitCode).toBe(0);
    for await (const line of openLines(path + ".zst")) {
      expect(line).toBe(long);
      break;
    }
    let last = "";
    for await (const line of openLines(path + ".zst")) last = line;
    expect(last).toBe("end");
  },
);
