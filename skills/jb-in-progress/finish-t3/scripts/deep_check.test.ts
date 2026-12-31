import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

let fixture: string;
let main: string;
let work: string;

function put(base: string, name: string, data: string | Buffer = "") {
  const path = join(base, "ignored", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

beforeEach(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), "deep-check-")));
  main = join(fixture, "main");
  work = join(fixture, "test work");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", main, ...args], { env, stdio: "pipe" });
  mkdirSync(main);
  git("init");
  writeFileSync(join(main, ".gitignore"), "ignored/\n");
  put(main, "tracked");
  git("add", "-f", ".gitignore", "ignored/tracked");
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "fixture");
  git("worktree", "add", "-b", "test-work", work);
});

afterEach(() => rmSync(fixture, { recursive: true, force: true }));

function run(code: number, root = work, checkout = main) {
  const args = ["--worktree", root, "--main-checkout", checkout];
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dir, "deep_check.bun.ts"), ...args],
    { env, encoding: "utf8" },
  );
  expect(result.stderr).toBe("");
  expect(result.status).toBe(code);
  return JSON.parse(result.stdout);
}

test("excludes tracked and ordinary untracked files and compares binary files across chunks", () => {
  writeFileSync(join(work, "ordinary-untracked"), "excluded");
  expect(run(0)).toEqual({
    schema_version: 1,
    worktree: work,
    main_checkout: main,
    ignored_files: [],
    review_required: 0,
    inspection_errors: 0,
  });
  const bytes = Buffer.alloc(1024 * 1024 + 1, 0xff);
  bytes[0] = 0;
  for (const base of [work, main]) put(base, "same", bytes);
  expect(run(0).ignored_files).toEqual([{ path: "ignored/same", status: "identical" }]);
  put(main, "different", bytes);
  bytes[bytes.length - 1] = 1;
  put(work, "different", bytes);
  put(work, "odd\nNäme", "unique");
  put(work, "dist/manual.db", "irreplaceable");
  const review = { disposition: "review_required" };
  const result = run(1);
  expect(result.ignored_files).toEqual([
    { path: "ignored/different", status: "different", ...review },
    {
      path: "ignored/dist/manual.db",
      status: "missing",
      ...review,
      hint: "possible_reproducible_output; verify inputs and recipe",
    },
    { path: "ignored/odd\nNäme", status: "missing", ...review },
    { path: "ignored/same", status: "identical" },
  ]);
  expect(result.review_required).toBe(3);
});

test("does not follow links or open FIFOs", () => {
  put(work, "nested/data", "local");
  symlinkSync(join(work, "ignored/nested"), join(main, "ignored/nested"));
  symlinkSync(join(fixture, "missing"), join(work, "ignored/link"));
  symlinkSync(join(work, "ignored/nested"), join(work, "ignored/dirlink"));
  put(work, "regular");
  symlinkSync(join(work, "ignored/regular"), join(main, "ignored/regular"));
  execFileSync("mkfifo", [join(work, "ignored/pipe")]);
  expect(run(1).ignored_files).toEqual(
    [
      ["dirlink", "symlink"],
      ["link", "symlink"],
      ["nested/data", "symlink_parent"],
      ["pipe", "special_file"],
      ["regular", "type_mismatch"],
    ].map(([name, status]) => ({
      path: "ignored/" + name,
      status,
      disposition: "review_required",
    })),
  );
});

test("reports blocked paths as inspection errors without revealing contents", () => {
  put(work, "blocked/data", "secret");
  put(main, "blocked", "secret");
  const result = run(2);
  expect(result.ignored_files).toEqual([
    { path: "ignored/blocked/data", status: "inspection_error", disposition: "review_required" },
  ]);
  expect(result.inspection_errors).toBe(1);
  expect(result.review_required).toBe(1);
});

test("rejects identical roots, subdirectories, missing and unrelated checkouts", () => {
  const other = join(fixture, "other");
  execFileSync("git", ["init", "-q", other], { env });
  for (const root of [main, join(work, "ignored"), join(fixture, "missing"), other]) {
    expect(run(2, root)).toEqual({
      error: "Cannot inventory checkouts; verify roots and Git access",
    });
  }
});

test("prints help to stdout and usage errors to stderr", () => {
  const script = join(import.meta.dir, "deep_check.bun.ts");
  const help = spawnSync(process.execPath, [script, "-h"], { env, encoding: "utf8" });
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("--worktree WORKTREE --main-checkout MAIN_CHECKOUT");
  expect(help.stderr).toBe("");
  const missing = spawnSync(process.execPath, [script, "--worktree", work], {
    env,
    encoding: "utf8",
  });
  expect(missing.status).toBe(2);
  expect(missing.stdout).toBe("");
  expect(missing.stderr).toContain("required: --main-checkout");
});
