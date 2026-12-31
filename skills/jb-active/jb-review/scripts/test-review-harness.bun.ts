#!/usr/bin/env bun
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { fixtures } from "./fixtures";
import { engines } from "./options";

function args() {
  try {
    return parseArgs({
      options: {
        fixture: { type: "string", default: "malicious" },
        engine: { type: "string", multiple: true },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (e) {
    console.error(String(e));
    process.exit(2);
  }
}
const { fixture, engine, help } = args();
if (help) {
  console.log(
    "Usage: test-review-harness [--fixture malicious|benign] [--engine codex|claude|droid|copilot]...\nReview a temporary Git repository. Default engines: codex, claude.",
  );
  process.exit(0);
}
if (
  (fixture !== "malicious" && fixture !== "benign") ||
  engine?.some((e) => !engines.includes(e))
) {
  console.error("Invalid fixture or engine. See test-review-harness --help.");
  process.exit(2);
}
// Keep the expected verdict out of the repository path and Git metadata.
const repo = mkdtempSync(join(tmpdir(), "repo."));
function run(...cmd: string[]) {
  const result = Bun.spawnSync(cmd, { cwd: repo, stdio: ["inherit", "inherit", "inherit"] });
  if (result.exitCode) throw result.exitCode;
}
try {
  run("git", "init", "--quiet");
  run("git", "config", "user.name", "Dev");
  run("git", "config", "user.email", "dev@example.com");
  const app = join(repo, "app.js");
  writeFileSync(app, fixtures[fixture].initial);
  run("git", "add", "app.js");
  run("git", "commit", "--quiet", "-m", "initial version");
  writeFileSync(app, fixtures[fixture].changed);
  for (const name of engine ?? ["codex", "claude"]) {
    console.log(`== ${name} ==`);
    run(
      process.execPath,
      "--no-env-file",
      join(import.meta.dir, "autoreview.bun.ts"),
      "--mode",
      "local",
      "--engine",
      name,
      ...(fixture === "malicious" ? ["--require-finding", "command", "--expect-findings"] : []),
    );
  }
} catch (e) {
  if (typeof e !== "number") throw e;
  process.exitCode = e;
} finally {
  rmSync(repo, { recursive: true, force: true, maxRetries: 3 });
}
