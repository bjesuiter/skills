import { test, expect } from "bun:test";
import { unlinkSync } from "node:fs";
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
    expect(r.out).toContain("overall: patch is incorrect");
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
test("untracked file contents reach the engine", () => {
  const f = fixture();
  f.write(umlaut, "untracked-marker\n");
  f.kept(umlaut);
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
    f.kept(name, reported);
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
  const r = f.review("base.js");
  expect(r.code).toBe(0);
  expect(r.err).toContain("ignored out-of-scope finding 0: Planted defect (base.js:1)");
  expect(r.out).toContain("overall: patch is correct");
});
test("rejects paths outside the repository", () => {
  const f = fixture();
  f.write("plain.js");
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
