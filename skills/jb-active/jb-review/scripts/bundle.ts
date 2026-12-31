import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readlinkSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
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
      (mode === "auto" && text("status", "--porcelain", "--untracked-files=normal").trim())
    )
      return { mode: "local", ref: "" };
    if (mode === "commit") {
      const ref = pin(commit);
      // A shallow boundary looks like a root commit to git show, exposing the entire tree.
      if (
        text("rev-parse", "--is-shallow-repository").trim() === "true" &&
        !run(["rev-parse", "--verify", "--quiet", ref + "^1"], false).length &&
        text("cat-file", "commit", ref).split("\n")[1]?.startsWith("parent ")
      )
        throw Error(
          "missing first parent at shallow boundary. Deepen the checkout before reviewing this commit.",
        );
      return { mode, ref };
    }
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
  function checkout(candidate: string, dir: string, base: string) {
    const shallow = text("rev-parse", "--is-shallow-repository").trim() === "true";
    const originRefs = shallow
      ? undefined
      : run(["for-each-ref", "--format=update %(refname) %(objectname)", "refs/remotes/origin/"]);
    // This CLI has finished reading the source repo. Keep its index and worktree
    // overrides out of the clone, reviewer processes and parallel checks.
    for (const key of text("rev-parse", "--local-env-vars").trim().split("\n"))
      delete process.env[key];
    // Keep origin/main distinct from a potentially stale local main.
    run(["clone", "--quiet", "--shared", "--no-checkout", "--origin", "source", "--", repo, dir]);
    if (shallow) {
      // Git skips shared object storage for shallow sources. Copy the pinned
      // objects and remote branches with their shallow boundaries from this checkout.
      run([
        "-C",
        dir,
        "fetch",
        "--quiet",
        "--update-shallow",
        "--no-tags",
        "--no-write-fetch-head",
        "source",
        "+refs/remotes/origin/*:refs/remotes/origin/*",
        candidate,
        ...(base === candidate ? [] : [base]),
      ]);
    } else if (originRefs?.length) run(["-C", dir, "update-ref", "--stdin"], true, originRefs);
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
  function normalizePaths(paths: string[]) {
    return paths.map((path) => {
      if (!path || isAbsolute(path) || path.split("/").includes(".."))
        throw Error("expected a repo-relative --path: " + JSON.stringify(path));
      return (
        path
          .split("/")
          .filter((part) => part && part !== ".")
          .join("/") || "."
      );
    });
  }
  function untracked(scope: string[]) {
    const data = run([
      "--literal-pathspecs",
      "ls-files",
      "-z",
      "--others",
      "--exclude-standard",
      "--",
      ...scope,
    ]);
    return splitPaths(data);
  }
  function inventory(paths: string[]) {
    return untracked(normalizePaths(paths)).map((raw) => {
      const path = raw.toString();
      if (!raw.equals(Buffer.from(path)))
        return { pathHex: raw.toString("hex"), selectable: false };
      const info = lstatSync(join(repo, path));
      const type = info.isSymbolicLink() ? "symlink" : info.isFile() ? "file" : "other";
      return { path, type, bytes: info.size };
    });
  }
  function bundle(
    { mode, ref, candidate }: Target,
    extra: string,
    options: Pick<Options, "dataset" | "path" | "continue">,
    reviewRoot: string,
  ) {
    const scope = normalizePaths(options.path);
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
      if (!value) return;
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
    function fileParts(title: string, content: string) {
      const limit = Math.min(40000, budget - title.length - 1);
      if (limit < 2) throw Error("file name exceeds review input budget");
      parts.push(splitText(content, limit).map((chunk) => title + "\n" + chunk));
    }
    const rawPaths = new Map<string, string>();
    function paths(...args: string[]) {
      for (const entry of splitPaths(run([...args, "--"])))
        rawPaths.set(entry.toString("hex"), entry.toString());
    }
    const patchOptions = ["--no-ext-diff", "--no-textconv", "--patch", "--find-renames"];
    function diff(title: string, ...refs: string[]) {
      patch(title, scoped("diff", ...refs, ...patchOptions));
      paths("diff", "-z", "--name-only", "--no-renames", ...refs);
    }
    let omitted = 0;
    if (mode === "local") {
      diff("# Staged Diff", "--cached");
      diff("# Unstaged Diff");
      const files = untracked(scope);
      for (const raw of files) {
        const name = raw.toString();
        if (!scope.includes(name) || !raw.equals(Buffer.from(name))) {
          omitted++;
          continue;
        }
        fileParts("# Untracked Files\n## " + quoted(name), readUntracked(repo, name));
        rawPaths.set(raw.toString("hex"), name);
      }
      if (!parts.length) {
        throw Error(
          "no selected local changes. Use --list-untracked and repeat --path for each new file.",
        );
      }
    } else if (mode === "release" && candidate) {
      diff("# Release Diff", ref, candidate);
    } else if (mode === "branch") {
      diff("# Branch Diff", ref + "..." + candidate);
    } else {
      const mergeDiff = "--diff-merges=first-parent";
      patch("# Commit Diff", scoped("show", mergeDiff, ...patchOptions, "--format=fuller", ref));
      // git show prepends annotated tag messages to the first path.
      paths(
        "log",
        "--no-walk",
        mergeDiff,
        "--no-show-signature",
        "-z",
        "--name-only",
        "--no-renames",
        "--format=",
        ref,
      );
    }
    if (!rawPaths.size) throw Error("no changes to review for the selected " + mode + " target");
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
      omitted,
      page,
      coverage,
      prompt: buildPrompt(
        reviewRoot,
        [target, coverage, omitted ? "unselected new files excluded" : ""]
          .filter(Boolean)
          .join(" "),
        page.text,
        extra,
        page.evidence,
      ),
    };
  }
  return { repo, branch, target, inventory, bundle, needsSnapshot, checkout };
}

function splitPaths(bytes: Buffer) {
  const entries: Buffer[] = [];
  let start = 0;
  for (let end = bytes.indexOf(0); end >= 0; end = bytes.indexOf(0, start)) {
    if (end > start) entries.push(bytes.subarray(start, end));
    start = end + 1;
  }
  return entries;
}

function includesPath(path: string, name: string) {
  return path === "." || name === path || name.startsWith(path + "/");
}

function readUntracked(repo: string, name: string) {
  const path = join(repo, name);
  if (!within(realpathSync(dirname(path)), repo)) throw Error("untracked path leaves repository");
  const info = lstatSync(path);
  if (info.isSymbolicLink()) return "Symlink → " + JSON.stringify(readlinkSync(path));
  if (!info.isFile()) throw Error("expected a regular file or symlink: " + JSON.stringify(name));
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino)
      throw Error("untracked file changed during selection");
    return asText(readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}
function asText(data: Buffer) {
  return data.includes(0) ? "[binary file omitted]" : data.toString();
}
function read(file: string) {
  try {
    return asText(readFileSync(file));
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
