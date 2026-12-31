import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep, extname } from "node:path";
import type { Options } from "./options";
import { selectPage, splitText } from "./pages";
import { buildPrompt } from "./prompt";

function within(path: string, root: string) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
function find(name: string, repo: string) {
  const explicit =
    isAbsolute(name) || name.includes("/") || (process.platform === "win32" && name.includes("\\"));
  const dirs = explicit ? [repo] : (process.env.PATH ?? "").split(delimiter).filter(isAbsolute);
  const extensions =
    process.platform === "win32" && !extname(name)
      ? [...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";"), ""]
      : [""];
  for (const dir of dirs) {
    for (const ext of extensions) {
      try {
        const base = realpathSync(dir);
        if (!explicit && within(base, repo)) continue;
        const file = resolve(base, name + ext);
        if (!statSync(file).isFile() || (!explicit && within(realpathSync(file), repo))) continue;
        accessSync(file, constants.X_OK);
        return file;
      } catch {
        continue;
      }
    }
  }
}
export function executable(name: string, repo: string) {
  const found = find(name, repo);
  if (!found)
    throw Error(
      `executable not found: ${name}. Install it or pass an explicit trusted path when supported.`,
    );
  return found;
}
type Target = { mode: string; ref: string; candidate?: string };

export function repository() {
  let root = realpathSync(".");
  for (let dir = root; dirname(dir) !== dir; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) root = dir;
  }
  const git = find("git", root);
  if (!git) throw Error("git executable not found. Install Git or add it to PATH.");
  const result = Bun.spawnSync([git, "rev-parse", "--show-toplevel"]);
  if (result.exitCode) throw Error("autoreview must run inside a git repository");
  const repo = realpathSync(result.stdout.toString().trim());
  function run(args: string[], check = true, stdin?: Buffer) {
    const cmd = [git!, "-c", "core.quotePath=false", ...args];
    const r = Bun.spawnSync(cmd, {
      cwd: repo,
      stdin: stdin ?? "ignore",
      env: process.env,
      maxBuffer: 1024 ** 3,
    });
    if (check && r.exitCode)
      throw Error(
        `command failed (${r.exitCode}): ${cmd.join(" ")}\n${r.stderr.toString() || r.stdout.toString()}`,
      );
    return r.stdout;
  }
  function text(...args: string[]) {
    return run(args).toString().replace(/\r\n?/g, "\n");
  }
  const branch = run(["branch", "--show-current"], false).toString().trim() || "detached";
  function target(mode: string, base: string | undefined, commit: string, dryRun = false): Target {
    const pin = (rev: string) =>
      text("rev-parse", "--verify", "--end-of-options", rev + "^{commit}").trim();
    if (mode === "release") {
      if (!base) throw Error("release review requires --base <shipped revision>");
      return { mode, ref: pin(base), candidate: pin(commit) };
    }
    if (
      mode === "local" ||
      mode === "uncommitted" ||
      (mode === "auto" && text("status", "--porcelain").trim())
    )
      return { mode: "local", ref: "" };
    if (mode === "commit") return { mode, ref: pin(commit) };
    if (mode === "branch" || (mode === "auto" && branch !== "main")) {
      const gh = !base && find("gh", repo);
      if (gh) {
        const r = Bun.spawnSync(
          [gh, "pr", "view", "--json", "baseRefName", "--jq", ".baseRefName"],
          { cwd: repo },
        );
        if (!r.exitCode && r.stdout.toString().trim())
          base = "origin/" + r.stdout.toString().trim();
      }
      if (!dryRun) run(["fetch", "origin", "--quiet"], false);
      return { mode: "branch", ref: pin(base || "origin/main"), candidate: pin("HEAD") };
    }
    throw Error("no review target: clean main checkout and no forced mode");
  }
  function needsSnapshot(candidate: string) {
    return (
      text("rev-parse", "HEAD").trim() !== candidate ||
      !!text("status", "--porcelain", "--untracked-files=normal").trim()
    );
  }
  function checkout(candidate: string, dir: string) {
    const originRefs = run([
      "for-each-ref",
      "--format=update %(refname) %(objectname)",
      "refs/remotes/origin/",
    ]);
    // This CLI has finished reading the source repo. Keep its index and worktree
    // overrides out of the clone, reviewer processes and parallel checks.
    for (const key of text("rev-parse", "--local-env-vars").trim().split("\n"))
      delete process.env[key];
    // Keep origin/main distinct from a potentially stale local main.
    run(["clone", "--quiet", "--shared", "--no-checkout", "--origin", "source", "--", repo, dir]);
    if (originRefs.length) run(["-C", dir, "update-ref", "--stdin"], true, originRefs);
    run([
      "-C",
      dir,
      "-c",
      "core.hooksPath=" + join(dir, ".git", "disabled-hooks"),
      "--git-dir=" + join(dir, ".git"),
      "--work-tree=" + dir,
      "checkout",
      "--quiet",
      "--detach",
      candidate,
    ]);
  }
  function bundle(
    { mode, ref, candidate }: Target,
    extra: string,
    options: Pick<Options, "dataset" | "path" | "continue">,
    reviewRoot: string,
  ) {
    const scope = options.path.map((path) => {
      if (!path || isAbsolute(path) || path.split("/").includes(".."))
        throw Error("expected a repo-relative --path: " + JSON.stringify(path));
      return (
        path
          .split("/")
          .filter((part) => part && part !== ".")
          .join("/") || "."
      );
    });
    const filter = ["--", ...scope];
    const scoped = (...args: string[]) => text("--literal-pathspecs", ...args, ...filter);
    const target = [mode, ref, candidate, scope.length ? "(selected paths only)" : ""]
      .filter(Boolean)
      .join(" ");
    // Allow room for the part number and a continued file's path.
    const overhead = buildPrompt(reviewRoot, target, "", extra).length;
    const available = 180000 - overhead - 128;
    if (available < 16384)
      throw Error("review instructions too large. Shorten --prompt or --prompt-file.");
    const evidence = options.dataset
      .map((file) => {
        if (statSync(file, { throwIfNoEntry: false })?.isDirectory())
          throw Error("--dataset must be a file, got directory: " + file);
        return "# Dataset: " + file + "\n" + read(file);
      })
      .join("\n\n");
    const datasets = splitText(evidence, Math.floor(available / 2));
    const budget = available - datasets.reduce((n, data) => Math.max(n, data.length), 0);
    const parts: string[][] = [];
    function patch(title: string, value: string) {
      let file = "";
      parts.push(
        splitText(value, budget - 4096, true).map((chunk, index) => {
          const prefix =
            index && file && !chunk.startsWith("diff --") ? `[continued patch: ${file}]\n` : "";
          for (const match of chunk.matchAll(/^diff --(?:git|cc|combined) .+$/gm)) file = match[0];
          return title + "\n" + prefix + chunk;
        }),
      );
    }
    function fileParts(title: string, path: string | Buffer) {
      const limit = Math.min(40000, budget - title.length - 1);
      if (limit < 2) throw Error("file name exceeds review input budget");
      parts.push(splitText(read(path), limit).map((chunk) => title + "\n" + chunk));
    }
    const rawPaths = new Map<string, string>();
    function paths(...args: string[]) {
      const bytes = run([...args, "--"]);
      const entries: Buffer[] = [];
      let start = 0;
      for (let end = bytes.indexOf(0); end >= 0; end = bytes.indexOf(0, start)) {
        const entry = bytes.subarray(start, end);
        if (entry.length) {
          entries.push(entry);
          rawPaths.set(entry.toString("hex"), entry.toString());
        }
        start = end + 1;
      }
      return entries;
    }
    const patchOptions = ["--no-ext-diff", "--no-textconv", "--patch", "--find-renames"];
    function diff(title: string, ...refs: string[]) {
      patch(title, scoped("diff", ...refs, ...patchOptions));
      paths("diff", "-z", "--name-only", "--no-renames", ...refs);
    }
    if (mode === "local") {
      diff("# Staged Diff", "--cached");
      diff("# Unstaged Diff");
      const files = paths("ls-files", "-z", "--others", "--exclude-standard");
      for (const file of files) {
        const name = file.toString();
        if (scope.length && !scope.some((path) => includesPath(path, name))) continue;
        const path = Buffer.concat([Buffer.from(repo + sep), file]);
        fileParts("# Untracked Files\n## " + quoted(name), path);
      }
    } else if (mode === "release" && candidate) {
      diff("# Release Diff", ref, candidate);
    } else if (mode === "branch") {
      diff("# Branch Diff", ref + "..." + candidate);
    } else {
      patch("# Commit Diff", scoped("show", ...patchOptions, "--format=fuller", ref));
      // git show prepends annotated tag messages to the first path.
      paths(
        "log",
        "--no-walk",
        "--cc",
        "--no-show-signature",
        "-z",
        "--name-only",
        "--no-renames",
        "--format=",
        ref,
      );
    }
    const changed = Array.from(rawPaths.values());
    for (const path of scope)
      if (!changed.some((name) => includesPath(path, name)))
        throw Error("no changes match --path " + JSON.stringify(path));
    const identity = JSON.stringify([
      repo,
      target,
      scope,
      extra,
      run(["rev-parse", "--verify", "HEAD"], false).toString(),
    ]);
    const page = selectPage(parts, datasets, budget, identity, options.continue);
    const coverage = page.total > 1 ? `part ${page.index + 1} of ${page.total} only` : "";
    return {
      changed,
      page,
      coverage,
      prompt: buildPrompt(
        reviewRoot,
        [target, coverage].filter(Boolean).join(" "),
        page.text,
        extra,
        page.evidence,
      ),
    };
  }
  return { repo, branch, target, bundle, needsSnapshot, checkout };
}

function includesPath(path: string, name: string) {
  return path === "." || name === path || name.startsWith(path + "/");
}

function read(file: string | Buffer) {
  try {
    const data = readFileSync(file);
    return data.includes(0) ? "[binary file omitted]" : data.toString();
  } catch (e) {
    return `[unreadable: ${String(e)}]`;
  }
}
function quoted(name: string) {
  const escapes: Record<string, string> = {
    "\x07": "a",
    "\b": "b",
    "\t": "t",
    "\n": "n",
    "\v": "v",
    "\f": "f",
    "\r": "r",
    '"': '"',
    "\\": "\\",
  };
  const escaped = name.replace(
    // oxlint-disable-next-line no-control-regex -- Git quotes ASCII control bytes.
    /[\x00-\x1f\x7f"\\]/g,
    (c) => "\\" + (escapes[c] ?? c.charCodeAt(0).toString(8).padStart(3, "0")),
  );
  return escaped === name ? name : '"' + escaped + '"';
}
export function matchPath(name: string, paths: string[]) {
  const clean = (s: string) =>
    s
      .split("/")
      .filter((p) => p && p !== ".")
      .join("/") || ".";
  for (const s of [name, name.trim(), clean(name), clean(name.trim())]) {
    const exact = paths.filter((path) => path === s);
    if (exact.length) return exact.length === 1 ? s : undefined;
  }
  const wanted = clean(name.trim()).normalize();
  const matches = paths.filter((p) =>
    [p, p.trim(), quoted(p)].some((s) => s.normalize() === wanted),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
