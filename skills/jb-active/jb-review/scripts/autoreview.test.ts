import { test, expect } from "bun:test";
import { chmodSync, existsSync, mkdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planted, setup } from "./test-support";

const umlaut = "größe.js".normalize();
function fixture() {
  const f = setup();
  function review(name: string, ...args: string[]) {
    f.env.REPORT = JSON.stringify(planted(name));
    return f.cli("--engine", "claude", ...args);
  }
  function kept(name: string, reported = name, ...args: string[]) {
    const r = review(reported, ...args);
    expect(r.code, r.err).toBe(1);
    expect(r.out, r.err).toContain(`[P1] Planted defect\n${name}:1\n`);
    expect(r.out).toContain(
      args.includes("--path") ? "reviewed scope is incorrect" : "overall: patch is incorrect",
    );
  }
  return { ...f, kept, review, prompt: () => f.read("claude.prompt") };
}
test("local diff keeps the real umlaut spelling", () => {
  const f = fixture();
  f.write(umlaut, "old\n");
  f.commit();
  f.write(umlaut);
  f.kept(umlaut, umlaut, "--mode", "local");
  expect(f.prompt()).toContain("+++ b/" + umlaut);
});
test("branch diff keeps umlauts", () => {
  const f = fixture();
  f.git("checkout", "-q", "-b", "feature");
  f.write(umlaut);
  f.commit();
  f.kept(umlaut, umlaut, "--mode", "branch", "--base", "main");
});
test("commit accepts both Unicode normalizations", () => {
  const f = fixture();
  f.write("a.js");
  f.write(umlaut);
  f.commit();
  for (const name of [umlaut, umlaut.normalize("NFD")])
    f.kept(umlaut, name, "--mode", "commit", "--commit", "HEAD");
});
test("external diff cannot replace local or branch patches", () => {
  const f = fixture();
  f.git("config", "diff.external", "echo external-tool");
  f.git("checkout", "-q", "-b", "feature");
  f.write("staged.js", "staged\n");
  f.git("add", "staged.js");
  f.write("base.js", "unstaged\n");
  for (const mode of ["local", "branch"]) {
    if (mode === "branch") f.commit();
    f.kept("base.js", "base.js", "--mode", mode, "--base", "main");
    expect(f.prompt()).toContain("\n+staged");
    expect(f.prompt()).toContain("\n-base\n+unstaged");
    expect(f.prompt()).not.toContain("external-tool");
  }
});
test("annotated tag message leaves the first path intact", () => {
  const f = fixture();
  f.write("a.js");
  f.commit();
  f.git("tag", "-a", "v1", "-m", "release");
  f.kept("a.js", "a.js", "--mode", "commit", "--commit", "v1");
});
test("merge commit lists all resolutions", () => {
  const f = fixture();
  for (const branch of ["left", "right"]) {
    f.git("checkout", "-q", "-b", branch, "main");
    for (const name of ["a.js", umlaut]) f.write(name, branch + "\n");
    f.commit();
  }
  f.git("merge", "-q", "-s", "ours", "--no-commit", "left");
  for (const name of ["a.js", umlaut]) f.write(name, "resolved\n");
  f.commit();
  for (const name of ["a.js", umlaut]) f.kept(name, name, "--mode", "commit");
});
test("local inventory reports only metadata and never starts a reviewer", () => {
  const f = fixture();
  f.write("note", "personal");
  f.write("ignored.txt", "secret");
  f.write(".gitignore", "ignored.txt");
  f.git("add", ".gitignore");
  symlinkSync("../hidden", join(f.repo, "link"));
  const r = f.cli("--list-untracked", "--prompt-file", "missing", "--dataset", ".");
  expect(r.code, r.err).toBe(0);
  expect(JSON.parse(r.out)).toEqual([
    { path: "link", type: "symlink", bytes: 9 },
    { path: "note", type: "file", bytes: 8 },
  ]);
  expect(JSON.parse(f.cli("--list-untracked", "--path", "note").out)).toEqual([
    { path: "note", type: "file", bytes: 8 },
  ]);
  expect(f.cli("--mode", "branch", "--list-untracked").code).toBe(1);
  expect(existsSync(join(f.root, "codex.prompt"))).toBeFalse();
});

test("untracked-only auto mode needs a selection before starting a review", () => {
  const f = fixture();
  f.write("notes", "private");
  f.git("config", "status.showUntrackedFiles", "no");
  for (const args of [[], ["--mode", "uncommitted"], ["--path", "."]]) {
    const r = f.cli(...args);
    expect(r.code).toBe(1);
    expect(r.err).toContain("--list-untracked");
  }
  expect(existsSync(join(f.root, "codex.prompt"))).toBeFalse();
});

test("only exact untracked selections enter the prompt, including under a selected directory", () => {
  const f = fixture();
  mkdirSync(join(f.repo, "src"));
  f.write("src/app.js", "before");
  f.commit();
  f.write("src/app.js", "tracked-marker");
  f.write("src/new.js", "new-marker");
  f.write("src/personal.txt", "private-marker");
  for (const args of [[], ["--path", "src"], ["--path", ".", "--path", "src/new.js"]]) {
    const r = f.cli("--panel", "--json-output", join(f.root, "result"), ...args);
    expect(r.code, r.err).toBe(0);
    expect(f.prompt()).toBe(f.read("codex.prompt"));
    expect(f.prompt()).toContain("tracked-marker");
    expect(f.prompt().includes("new-marker")).toBe(args.includes("src/new.js"));
    expect(f.prompt()).not.toContain("private-marker");
    expect(f.prompt()).not.toContain("personal.txt");
    expect(JSON.parse(f.read("result")).scope_correctness).toBe("reviewed scope is correct");
  }
  expect(f.review("src/personal.txt").err).toContain("ignored out-of-scope");
});

test("selected links show the raw destination even if missing, without loading its contents", () => {
  const f = fixture();
  writeFileSync(join(f.root, "outside"), "outside-secret");
  for (const dest of ["../outside", "base.js", "missing"]) {
    symlinkSync(dest, join(f.repo, "link"));
    f.kept("link", "link", "--path", "link");
    expect(f.prompt()).toContain("Symlink → " + JSON.stringify(dest));
    expect(f.prompt()).not.toContain("outside-secret");
    unlinkSync(join(f.repo, "link"));
  }
});

test("a local review never sends unselected link names or destinations", () => {
  const f = fixture();
  f.write("base.js", "changed");
  symlinkSync("../private-target", join(f.repo, "local-link"));
  const result = f.cli("--mode", "local");
  expect(result.code, result.err).toBe(0);
  expect(result.out).toContain("1 untracked excluded");
  expect(f.read("codex.prompt")).not.toContain("local-link");
  expect(f.read("codex.prompt")).not.toContain("private-target");
});

test("selected untracked file contents reach the engine", () => {
  const f = fixture();
  f.write(umlaut, "untracked-marker\n");
  f.kept(umlaut, umlaut, "--path", umlaut);
  expect(f.prompt().split("# Untracked Files").at(-1)?.trim()).toBe(
    `## ${umlaut}\nuntracked-marker`,
  );
});
test("raw, trimmed, git-quoted and relative paths", () => {
  const f = fixture();
  for (const [name, reported] of [
    [" lead and trail ", " lead and trail "],
    [" lead and trail ", "lead and trail"],
    ["new\nline.js", "new\nline.js"],
    ['tab\t"quote".js', '"tab\\t\\"quote\\".js"'],
    ["plain.js", "./plain.js"],
  ]) {
    f.write(name, "special-marker\n");
    f.kept(name, reported, "--path", name);
    expect(f.prompt()).toContain("special-marker");
    unlinkSync(join(f.repo, name));
  }
});
test("invalid UTF-8 in the index", () => {
  const f = fixture();
  f.write("base.js");
  f.git("add", "base.js");
  const input = Buffer.from(
    "100644 " + f.git("rev-parse", ":base.js") + "\tgr\xf6sse.js\n",
    "latin1",
  );
  expect(f.command(["git", "update-index", "--index-info"], input).code).toBe(0);
  f.git("commit", "-q", "-m", "latin-1 name");
  for (const path of ["base.js", "gr\ufffdsse.js"]) f.kept(path, path, "--mode", "commit");
  expect(f.prompt()).toContain("+++ b/gr\ufffdsse.js");
});
test("ignores unchanged files and corrects verdict", () => {
  const f = fixture();
  f.write("plain.js");
  f.git("add", "plain.js");
  const r = f.review("base.js");
  expect(r.code).toBe(0);
  expect(r.err).toContain("ignored out-of-scope finding 0: Planted defect (base.js:1)");
  expect(r.out).toContain("overall: patch is correct");
});
test("rejects paths outside the repository", () => {
  const f = fixture();
  f.write("plain.js");
  f.git("add", "plain.js");
  for (const path of ["/plain.js", "./../plain.js"]) {
    const r = f.review(path);
    expect(r.code).toBe(1);
    expect(r.err).toContain("finding 0 uses invalid file path: " + path);
  }
});

test("ambiguous UTF-8 replacement spelling cannot identify a changed file", () => {
  const f = fixture();
  const blob = f.git("rev-parse", ":base.js");
  const input = Buffer.from(
    ["\xf6", "\xff"].map((byte) => "100644 " + blob + "\tgr" + byte + "sse.js\n").join(""),
    "latin1",
  );
  expect(f.command(["git", "update-index", "--index-info"], input).code).toBe(0);
  f.git("commit", "-q", "-m", "two distinct names");
  const result = f.review("gr\ufffdsse.js", "--mode", "commit");
  expect(result.err).toContain("ignored out-of-scope");
  expect(result.code).toBe(0);
});

test("release compares the shipped and candidate trees even when both differ from HEAD", () => {
  const f = fixture();
  f.git("checkout", "-q", "-b", "stable");
  f.write("hotfix.js", "shipped fix\n");
  f.commit();
  f.git("tag", "-a", "v1", "-m", "published");
  const released = f.git("rev-parse", "HEAD");
  f.git("checkout", "-q", "main");
  f.write("feature.js", "candidate feature\n");
  f.commit();
  const candidate = f.git("rev-parse", "HEAD");
  f.write("later.js", "after candidate\n");
  f.commit();
  f.write("local.js", "dirty worktree\n");

  f.kept("hotfix.js", "hotfix.js", "--mode", "release", "--base", "v1", "--commit", candidate);
  const prompt = f.prompt();
  expect(prompt).toContain(released);
  expect(prompt).toContain(candidate);
  expect(prompt).toContain("-shipped fix");
  expect(prompt).toContain("+candidate feature");
  expect(prompt).not.toContain("after candidate");
  expect(prompt).not.toContain("dirty worktree");

  const branch = f.review("hotfix.js", "--mode", "branch", "--base", "v1");
  expect(branch.err).toContain("ignored out-of-scope");
  expect(f.prompt()).not.toContain("shipped fix");
});
test("release requires explicit, resolvable endpoints even in a dry run", () => {
  const f = fixture();
  for (const args of [[], ["--base", "missing"], ["--base", "HEAD", "--commit", "missing"]]) {
    const r = f.cli("--mode", "release", "--dry-run", ...args);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(args.length ? "rev-parse" : "--base");
  }
});
test("large releases never certify a truncated diff and accept literal file groups", () => {
  const f = fixture();
  f.write("a.js", "a".repeat(95000) + "\n");
  f.write("b.js", "b".repeat(95000) + "\n");
  f.write("z[1].js", "tail marker\n");
  f.write("z1.js", "different file\n");
  f.commit();
  const args = ["--mode", "release", "--base", "HEAD^"];
  const preview = f.cli(...args, "--dry-run");
  expect(preview.code, preview.err).toBe(0);
  expect(preview.out).toContain("part 1 of 2");
  expect(existsSync(join(f.root, "codex.prompt"))).toBeFalse();
  const full = f.cli(...args);
  expect(full.code).toBe(3);
  expect(full.out).toContain("--path");
  expect(full.out).not.toContain("clean");
  expect(full.out).toContain("part 1 of 2");
  expect(f.read("codex.prompt")).not.toContain("+tail marker");
  const token = continuation(full.out);
  const rest = f.cli(...args, "--continue", token);
  expect(rest.code, rest.err).toBe(3);
  expect(rest.out).toContain("part 2 of 2");
  expect(rest.out).not.toContain("--continue");
  expect(f.read("codex.prompt")).toContain("+tail marker");
  expect(f.read("codex.prompt")).not.toContain("+++ b/a.js");
  f.kept("z[1].js", "z[1].js", ...args, "--path", "b.js", "--path", "z[1].js");
  expect(f.prompt()).toContain("+tail marker");
  expect(f.prompt()).toContain("+++ b/b.js");
  expect(f.prompt()).not.toContain("+++ b/a.js");
  expect(f.prompt()).not.toContain("different file");
  expect(f.cli(...args, "--path", "typo").code).not.toBe(0);
});
test("scoped local review covers staged, unstaged and untracked changes in scope only", () => {
  const f = fixture();
  f.write("base.js", "staged marker\n");
  f.git("add", "base.js");
  f.write("base.js", "unstaged marker\n");
  f.write("notes", "notes marker\n");
  f.write("excluded", "unrelated marker\n");
  f.kept("notes", "notes", "--path", "base.js", "--path", "notes");
  for (const marker of ["+staged marker", "+unstaged marker", "notes marker"])
    expect(f.prompt()).toContain(marker);
  expect(f.prompt()).not.toContain("unrelated marker");
  expect(f.prompt()).not.toContain("excluded");
});

function continuation(output: string) {
  const match = output.match(/^next part: repeat with --continue (\S+)$/m);
  expect(match, output).not.toBeNull();
  return match![1];
}

test("continuations preserve long Unicode lines, report findings and reject stale inputs", () => {
  const f = fixture();
  f.write("note", "a".repeat(39999) + "🙂" + "b".repeat(40000) + "end-marker");
  const args = ["--path", "note", "--json-output", join(f.root, "result")];
  const first = f.cli(...args);
  const cursor = continuation(first.out);
  expect(first.code).toBe(3);
  expect(f.read("codex.prompt")).not.toContain("�");
  expect(JSON.parse(f.read("result")).next).toBe(cursor);
  const second = f.cli(...args, "--continue", cursor);
  expect(f.read("codex.prompt")).toContain("🙂");
  const last = continuation(second.out);
  const third = f.review("note", ...args, "--continue", last);
  expect(third.code).toBe(3);
  expect(third.out).toContain("Planted defect");
  expect(third.out).not.toContain("--continue");
  expect(f.prompt()).toContain("end-marker");
  expect(JSON.parse(f.read("result")).scope).toBe("part 3 of 3 only, selected paths only");
  f.write("note", "a".repeat(90000));
  const stale = f.cli(...args, "--continue", cursor);
  expect(stale.code).toBe(1);
  expect(stale.err).toContain("review input changed");
  expect(f.read("codex.prompt")).toContain("🙂");
});

test("one oversized file keeps its path and every changed line across a panel review", () => {
  const f = fixture();
  const lines = Array.from({ length: 10000 }, (_, i) => `const value${i} = ${i};`);
  f.write("base.js", lines.join("\n") + "\n");
  const first = f.cli("--panel");
  const head = f.prompt();
  expect(f.read("codex.prompt")).toBe(head);
  const rest = f.cli("--panel", "--continue", continuation(first.out));
  expect(rest.code, rest.err).toBe(3);
  const tail = f.prompt();
  expect(f.read("codex.prompt")).toBe(tail);
  expect(tail).toContain("diff --git a/base.js b/base.js");
  expect(tail).toContain("part 2 of 2");
  const received = [head, tail].flatMap((prompt) =>
    prompt
      .split("\n")
      .filter((line) => line.startsWith("+const "))
      .map((line) => line.slice(1)),
  );
  expect(received).toEqual(lines);
});

test("many small files share one input budget and partial reports never certify the patch", () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) f.write("file-" + i, "x".repeat(39000) + "marker-" + i);
  const selected = Array.from({ length: 10 }, (_, i) => ["--path", "file-" + i]).flat();
  const seen: string[] = [];
  let args: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = f.cli("--json-output", join(f.root, "result"), ...selected, ...args);
    expect(r.code, r.err).toBe(3);
    const prompt = f.read("codex.prompt");
    expect(prompt.length).toBeLessThanOrEqual(180000);
    seen.push(...(prompt.match(/marker-\d/g) ?? []));
    const result = JSON.parse(f.read("result"));
    expect(result.overall_correctness).toBeUndefined();
    expect(result.scope_correctness).toBe("reviewed scope is correct");
    expect(r.out).not.toContain("patch is correct");
    if (!result.next) break;
    args = ["--continue", result.next];
  }
  expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => "marker-" + i));
});

test("a path group must match each path and retain findings across the change", () => {
  const f = fixture();
  f.git("mv", "base.js", "renamed.js");
  f.write("other.js");
  f.commit();
  const args = ["--mode", "release", "--base", "HEAD^", "--path", "renamed.js"];
  const typo = f.cli(...args, "--path", "missing.js");
  expect(typo.code).toBe(1);
  expect(typo.err).toContain("missing.js");
  f.kept("other.js", "other.js", ...args, "--path", "base.js");
  expect(f.prompt()).not.toContain("other.js");
});

test("release reviewer reads the candidate and cleanup preserves the dirty checkout", () => {
  const f = fixture();
  f.write("base.js", "candidate version");
  f.commit();
  f.write("base.js", "local version");
  f.env.REVIEW_TEST_PROBE = "base.js";
  const result = f.cli(
    "--mode",
    "release",
    "--base",
    "HEAD^",
    "--parallel-tests",
    'cat base.js > "$TRACE/seen"',
  );
  expect(result.code, result.err).toBe(0);
  expect(f.read("seen")).toBe("candidate version");
  expect(f.read("codex.probe")).toBe("candidate version");
  expect(f.read("repo/base.js")).toBe("local version");
  const reviewed = f.read("codex.prompt").match(/Repository: (.*)/)![1];
  expect(existsSync(reviewed)).toBeFalse();
  f.env.FAIL = "codex";
  const failed = f.cli("--mode", "release", "--base", "HEAD^");
  expect(failed.code).toBe(1);
  const retry = f.read("codex.prompt").match(/Repository: (.*)/)![1];
  expect(retry).not.toBe(reviewed);
  expect(existsSync(retry)).toBeFalse();
});

test("committed reviews isolate Git state, tracked edits and hidden untracked files", () => {
  const f = fixture();
  f.git("checkout", "-q", "-b", "feature");
  f.write("base.js", "committed");
  f.commit();
  f.git("config", "status.showUntrackedFiles", "no");
  f.write("local-only", "private");
  f.env.REVIEW_TEST_PROBE = "base.js";
  f.env.GIT_INDEX_FILE = join(f.repo, ".git", "index");
  const check = ["--parallel-tests", 'test ! -e local-only && test -z "$GIT_INDEX_FILE"'];
  const release = f.cli("--mode", "release", "--base", "main", ...check);
  expect(release.code, release.err + release.out).toBe(0);
  f.write("base.js", "staged");
  f.git("add", "base.js");
  const before = f.git("write-tree");
  for (const [mode, flag, expected] of [
    ["commit", "--commit", "base\n"],
    ["branch", "--base", "committed"],
  ]) {
    const result = f.cli("--mode", mode, flag, "main", ...check);
    expect(result.code, result.err + result.out).toBe(0);
    expect(f.read("codex.probe")).toBe(expected);
    expect(f.git("write-tree")).toBe(before);
  }
});

test("dataset continuations include the change and reuse small evidence without extra parts", () => {
  const f = fixture();
  f.write("base.js", "updated behavior");
  const data = join(f.root, "evidence");
  const args = ["--dataset", data];
  writeFileSync(data, "x".repeat(64000));
  expect(f.cli(...args).code).toBe(0);
  writeFileSync(data, "x".repeat(190000) + "tail");
  let next: string[] = [];
  for (let i = 0; i < 10; i++) {
    const result = f.cli(...args, ...next);
    expect(result.code, result.err).toBe(3);
    const prompt = f.read("codex.prompt");
    expect(prompt).toContain("+updated behavior");
    expect(prompt.length).toBeLessThanOrEqual(180000);
    if (!result.out.includes("--continue")) break;
    next = ["--continue", continuation(result.out)];
  }
  expect(f.read("codex.prompt")).toContain("tail");
});

test("snapshot test shells still exclude the original checkout from PATH", () => {
  const f = fixture();
  f.write("base.js", "candidate");
  f.commit();
  f.write("pwsh", "#!/bin/sh\nexit 42\n");
  chmodSync(join(f.repo, "pwsh"), 0o755);
  writeFileSync(join(f.root, "pwsh"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  f.env.PATH = [f.repo, f.root, f.env.PATH].join(":");
  const result = f.cli(
    "--mode",
    "release",
    "--base",
    "HEAD^",
    "--parallel-tests",
    "true",
    "--parallel-tests-shell",
    "pwsh",
  );
  expect(result.code, result.err + result.out).toBe(0);
  expect(result.out).toContain("tests exit: 0");
});

test("snapshot checks use the source's remote base even when local main is behind", () => {
  const f = fixture();
  f.git("checkout", "-q", "-b", "feature");
  f.write("already-merged");
  f.commit();
  const base = f.git("rev-parse", "HEAD");
  f.git("update-ref", "refs/remotes/origin/main", base);
  f.write("feature");
  f.commit();
  f.write("dirty");
  const result = f.cli(
    "--mode",
    "branch",
    "--base",
    "origin/main",
    "--parallel-tests",
    'git diff --name-only origin/main...HEAD > "$TRACE/paths"',
  );
  expect(result.code, result.err).toBe(0);
  expect(f.read("paths")).toBe("feature\n");
  expect(f.read("codex.prompt")).toContain("Review target: branch " + base);
});

test("merge reviews include changes brought in from the second parent", () => {
  const f = fixture();
  f.git("switch", "-c", "feature");
  f.write("added.js", "merged-marker");
  f.commit();
  f.git("switch", "main");
  f.git("merge", "--no-ff", "-m", "clean merge", "feature");
  f.kept("added.js", "added.js", "--mode", "commit");
  expect(f.prompt()).toContain("+merged-marker");
});

test("empty committed targets stop before reviewers and parallel checks", () => {
  const f = fixture();
  f.git("commit", "--allow-empty", "-m", "empty");
  for (const args of [["commit"], ["branch", "--base", "HEAD"], ["release", "--base", "HEAD"]]) {
    const r = f.cli("--mode", ...args, "--parallel-tests", 'touch "$TRACE/ran"');
    expect(r.code, r.out).toBe(1);
    expect(r.err).toContain("no changes");
  }
  expect(existsSync(join(f.root, "codex.prompt"))).toBeFalse();
  expect(existsSync(join(f.root, "ran"))).toBeFalse();
});

test("shallow snapshots keep remote-only refs and the right candidate", () => {
  const f = fixture();
  f.git("switch", "-c", "feature");
  f.write("remote-only");
  f.commit();
  f.git("switch", "main");
  const remote = join(f.root, "upstream.git");
  f.git("clone", "--bare", ".", remote);
  f.git("branch", "-D", "feature");
  f.git("remote", "add", "origin", remote);
  f.git("fetch", "--depth=1", "origin");
  expect(f.git("rev-parse", "--is-shallow-repository")).toBe("true");
  f.write("base.js", "candidate");
  f.commit();
  f.write("base.js", "dirty");
  const boundary = f.cli("--mode", "commit", "--commit", "origin/feature");
  expect(boundary.err).toContain("missing first parent");
  expect(existsSync(join(f.root, "codex.prompt"))).toBeFalse();
  const check = [
    "--parallel-tests",
    "git rev-parse --verify origin/feature^{commit} && grep -q candidate base.js",
  ];
  for (const args of [
    ["commit"],
    ["release", "--base", "origin/feature"],
    ["branch", "--base", "origin/main"],
  ]) {
    const r = f.cli("--mode", ...args, ...check);
    expect(r.code, r.err + r.out).toBe(0);
  }
  const r = f.cli(
    "--mode",
    "release",
    "--base",
    "main",
    "--commit",
    "origin/feature",
    "--parallel-tests",
    "test -e remote-only",
  );
  expect(r.code, r.err + r.out).toBe(0);
});

test("invalid UTF-8 untracked names cannot block or impersonate a selected file", () => {
  const f = fixture();
  const raw = Buffer.concat([Buffer.from(f.repo + "/bad"), Buffer.from([255])]);
  writeFileSync(raw, "never-send");
  f.write("bad�", "selected-marker");
  f.write("base.js", "tracked-marker");
  const inventory = f.cli("--list-untracked");
  expect(inventory.code, inventory.err).toBe(0);
  expect(JSON.parse(inventory.out)).toContainEqual({ pathHex: "626164ff", selectable: false });
  for (const args of [[], ["--path", "."], ["--path", ".", "--path", "bad�"]]) {
    const r = f.cli("--mode", "local", ...args);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("untracked excluded");
    const prompt = f.read("codex.prompt");
    expect(prompt).toContain("tracked-marker");
    expect(prompt).not.toContain("never-send");
    expect(prompt.includes("selected-marker")).toBe(args.includes("bad�"));
  }
});
