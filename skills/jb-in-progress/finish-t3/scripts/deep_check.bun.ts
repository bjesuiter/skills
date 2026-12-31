#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  type BigIntStats,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";

function git(root: string, args: string[], input?: string) {
  const result = spawnSync("git", ["-C", root, ...args], {
    input,
    encoding: "utf8",
    maxBuffer: Infinity,
  });
  // check-ignore returns 1 for an empty match set.
  if (result.error || (result.status !== 0 && !(input !== undefined && result.status === 1))) {
    throw new Error("Git failed");
  }
  return result.stdout;
}

function checkout(value: string) {
  const root = realpathSync(value);
  if (root !== realpathSync(git(root, ["rev-parse", "--show-toplevel"]).trimEnd())) {
    throw new Error("Specify checkout roots, not subdirectories");
  }
  const common = git(root, ["rev-parse", "--git-common-dir"]).trimEnd();
  return { root, common: realpathSync(resolve(root, common)) };
}

function unchanged(a: BigIntStats, b: BigIntStats) {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

const chunkSize = 1024 * 1024;
const leftChunk = Buffer.allocUnsafe(chunkSize);
const rightChunk = Buffer.allocUnsafe(chunkSize);

function sameBytes(left: number, right: number) {
  while (true) {
    const count = readSync(left, leftChunk);
    if (
      count !== readSync(right, rightChunk) ||
      !leftChunk.subarray(0, count).equals(rightChunk.subarray(0, count))
    ) {
      return false;
    }
    if (!count) return true;
  }
}

function compare(source: string, destination: string) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const left = openSync(source, flags);
  try {
    const right = openSync(destination, flags);
    try {
      const a = fstatSync(left, { bigint: true });
      const b = fstatSync(right, { bigint: true });
      if (!a.isFile() || !b.isFile()) throw new Error("Not regular files");
      const same = a.size === b.size && sameBytes(left, right);
      // Check both descriptors and paths to catch edits and replacements.
      if (
        !unchanged(a, fstatSync(left, { bigint: true })) ||
        !unchanged(b, fstatSync(right, { bigint: true })) ||
        !unchanged(a, lstatSync(source, { bigint: true })) ||
        !unchanged(b, lstatSync(destination, { bigint: true }))
      ) {
        throw new Error("File changed during comparison");
      }
      return same ? "identical" : "different";
    } finally {
      closeSync(right);
    }
  } finally {
    closeSync(left);
  }
}

function inspect(root: string, main: string, relative: string) {
  const parts = relative.split("/");
  if (isAbsolute(relative) || parts.includes("..")) throw new Error("Unsafe Git path");
  for (const base of [root, main]) {
    let parent = base;
    for (const part of parts.slice(0, -1)) {
      parent = join(parent, part);
      if (lstatSync(parent, { throwIfNoEntry: false })?.isSymbolicLink()) return "symlink_parent";
    }
  }
  const source = join(root, relative);
  const destination = join(main, relative);
  const info = lstatSync(source);
  if (!info.isFile()) return info.isSymbolicLink() ? "symlink" : "special_file";
  const other = lstatSync(destination, { throwIfNoEntry: false });
  if (!other) return "missing";
  if (!other.isFile()) return "type_mismatch";
  return compare(source, destination);
}

// ls-files skips FIFOs. Walk without following links and let Git filter tracked paths.
function ignoredPaths(root: string) {
  const paths: string[] = [];
  function walk(directory: string) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (entry.name === ".git" && (!directory || entry.isDirectory())) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else paths.push(path + "\0");
    }
  }
  walk("");
  const names = git(root, ["check-ignore", "--stdin", "-z"], paths.join(""));
  return [...new Set(names.split("\0").filter(Boolean))]
    .map((name) => Buffer.from(name))
    .sort((a, b) => a.compare(b))
    .map((name) => name.toString());
}

const outputs = new Set(["dist", "build", "node_modules", ".cache", "__pycache__"]);

function scan(worktree: string, mainCheckout: string) {
  const work = checkout(worktree);
  const main = checkout(mainCheckout);
  if (work.root === main.root || work.common !== main.common) {
    throw new Error("Expected distinct checkouts of the same repository");
  }
  const findings = ignoredPaths(work.root).map((path) => {
    let status;
    try {
      status = inspect(work.root, main.root, path);
    } catch {
      // Exception text may disclose link targets or file contents.
      status = "inspection_error";
    }
    if (status === "identical") return { path, status };
    const generated = path
      .split("/")
      .slice(0, -1)
      .some((part) => outputs.has(part));
    return {
      path,
      status,
      disposition: "review_required",
      hint: generated ? "possible_reproducible_output; verify inputs and recipe" : undefined,
    };
  });
  return {
    schema_version: 1,
    worktree: work.root,
    main_checkout: main.root,
    ignored_files: findings,
    review_required: findings.filter((item) => item.status !== "identical").length,
    inspection_errors: findings.filter((item) => item.status === "inspection_error").length,
  };
}

const usage = "usage: deep_check.bun.ts [-h] --worktree WORKTREE --main-checkout MAIN_CHECKOUT";

function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        help: { type: "boolean", short: "h" },
        worktree: { type: "string" },
        "main-checkout": { type: "string" },
      },
    }));
    if (values.help) {
      console.log(`${usage}

Read-only inventory of ignored worktree files.

options:
  -h, --help            show this help message and exit
  --worktree WORKTREE
  --main-checkout MAIN_CHECKOUT`);
      return 0;
    }
    if (!values.worktree || !values["main-checkout"]) {
      throw new Error(
        "the following arguments are required: " +
          [!values.worktree && "--worktree", !values["main-checkout"] && "--main-checkout"]
            .filter(Boolean)
            .join(", "),
      );
    }
  } catch (error) {
    console.error(
      usage +
        "\ndeep_check.bun.ts: error: " +
        (error instanceof Error ? error.message : "invalid arguments"),
    );
    return 2;
  }
  try {
    const result = scan(values.worktree, values["main-checkout"]);
    console.log(
      JSON.stringify(result, null, 2).replace(
        /[\u007f-\uffff]/g,
        (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
      ),
    );
    return result.inspection_errors ? 2 : Number(result.review_required > 0);
  } catch {
    console.log('{"error": "Cannot inventory checkouts; verify roots and Git access"}');
    return 2;
  }
}

process.exitCode = main();
