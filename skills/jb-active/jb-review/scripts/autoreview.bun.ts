#!/usr/bin/env bun
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { repository, executable } from "./bundle";
import { parseOptions, reviewers, usageError, type Reviewer } from "./options";
import { review } from "./engines";
import { extract, merge, render, validate, type Report } from "./report";

function tests(
  command: string,
  repo: string,
  sourceRepo: string,
  shell = process.env.AUTOREVIEW_PARALLEL_TESTS_SHELL ?? "default",
) {
  console.log("tests: " + command);
  let cmd: string[];
  if (shell === "default" || shell === "cmd")
    cmd =
      process.platform === "win32"
        ? [process.env.ComSpec ?? "cmd.exe", "/c", command]
        : ["/bin/sh", "-c", command];
  else if (shell === "powershell" || shell === "pwsh")
    cmd = [
      executable(shell, sourceRepo),
      "-NoProfile",
      ...(shell === "powershell" ? ["-ExecutionPolicy", "Bypass"] : []),
      "-Command",
      command,
    ];
  else throw Error("invalid --parallel-tests-shell/AUTOREVIEW_PARALLEL_TESTS_SHELL: " + shell);
  const proc = Bun.spawn(cmd, {
    cwd: repo,
    env: process.env,
    stdio: ["inherit", "inherit", "inherit"],
  });
  const start = performance.now();
  return async () => {
    const code = await proc.exited;
    console.log(`tests exit: ${code} after ${Math.floor((performance.now() - start) / 1000)}s`);
    return code;
  };
}
function message(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
async function main() {
  const v = parseOptions();
  const people = reviewers(v);
  const git = repository();
  if (v["list-untracked"]) {
    if (!["auto", "local", "uncommitted"].includes(v.mode))
      throw Error("--list-untracked requires a local target");
    console.log(JSON.stringify(git.inventory(v.path)));
    return 0;
  }
  const target = git.target(v.mode, v.base, v.commit, v["dry-run"]);
  console.log("autoreview target: " + target.mode);
  console.log("branch: " + git.branch);
  const panel = people.length > 1;
  if (panel || v.reviewers || v.panel)
    console.log("reviewers: " + people.map((p) => p.label).join(", "));
  else {
    const p = people[0];
    console.log("engine: " + p.engine);
    if (p.model) console.log("model: " + p.model);
    if (p.thinking) console.log("thinking: " + p.thinking);
  }
  console.log("tools: " + (v["no-tools"] ? "off" : "on"));
  console.log("web_search: " + (v["no-web-search"] ? "off" : "on"));
  if (target.ref) console.log("ref: " + target.ref);
  if (target.candidate) console.log("candidate: " + target.candidate);
  if (v.path.length) console.log("review scope: selected paths only " + JSON.stringify(v.path));
  const extra = [
    ...v.prompt,
    ...v["prompt-file"].map((file) => readFileSync(file, "utf8").replace(/\r\n?/g, "\n")),
  ].join("\n\n");
  const revision = target.mode === "commit" ? target.ref : target.candidate;
  using snapshot =
    revision && !v["dry-run"] && git.needsSnapshot(revision)
      ? mkdtempDisposableSync(join(tmpdir(), "jb-review-"))
      : undefined;
  const reviewRoot = snapshot?.path ?? git.repo;
  const { changed, prompt, page, coverage, omitted } = git.bundle(target, extra, v, reviewRoot);
  const exclusions = omitted ? omitted + " untracked excluded" : "";
  if (omitted)
    console.log("review scope: " + exclusions + ". Use --list-untracked to select new files.");
  if (coverage)
    console.log(`review scope: ${coverage}. Use --path to review related files together.`);
  console.log(`bundle: ${Array.from(prompt).length} chars`);
  if (v["dry-run"]) return 0;
  if (snapshot && revision) git.checkout(revision, snapshot.path, target.ref);
  const required = v["require-finding"];
  async function one(p: Reviewer) {
    return validate(
      extract(await review(v, p, reviewRoot, prompt, git.repo)),
      changed,
      panel ? [] : required,
    );
  }
  async function all() {
    const reports: { label: string; report: Report }[] = [],
      failures: string[] = [];
    await Promise.all(
      people.map(async (p) => {
        try {
          reports.push({ label: p.label, report: await one(p) });
        } catch (e) {
          failures.push(p.label + ": " + message(e));
        }
      }),
    );
    if (failures.length && !v["allow-partial-panel"])
      throw Error("autoreview panel failed\n" + failures.join("\n"));
    for (const failure of failures) console.log("panel reviewer failed: " + failure);
    if (!reports.length) throw Error("autoreview panel produced no reports");
    return validate(merge(reports), changed, required);
  }
  const finish = v["parallel-tests"]
    ? tests(v["parallel-tests"], reviewRoot, git.repo, v["parallel-tests-shell"])
    : undefined;
  let report: Report,
    status = 0;
  try {
    report = panel ? await all() : await one(people[0]);
    const scope = [coverage, v.path.length ? "selected paths only" : "", exclusions]
      .filter(Boolean)
      .join(", ");
    const { overall_correctness, ...details } = report;
    const result = scope
      ? {
          ...details,
          scope,
          scope_correctness: overall_correctness.replace("patch", "reviewed scope"),
          next: page.next,
        }
      : report;
    if (v["json-output"]) writeFileSync(v["json-output"], JSON.stringify(result, null, 2) + "\n");
    const text =
      render(report, panel, scope) +
      (page.next ? `next part: repeat with --continue ${page.next}\n` : "");
    if (v.output) writeFileSync(v.output, text);
    process.stdout.write(text);
  } finally {
    if (finish) status = await finish();
  }
  if (status) return 1;
  if (coverage) return 3;
  if (v["expect-findings"]) return report.findings.length ? 0 : 1;
  return report.findings.length || report.overall_correctness === "patch is incorrect" ? 1 : 0;
}
try {
  process.exitCode = await main();
} catch (e) {
  if (e instanceof TypeError && "code" in e && String(e.code).startsWith("ERR_PARSE_ARGS"))
    usageError(e.message);
  console.error(message(e));
  process.exitCode = 1;
}
