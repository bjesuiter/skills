import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { embeddedDiffsScript, formatGeneratedAt, renderPage } from "./render_report.bun.ts";

const read = (file: string) => readFileSync(join(import.meta.dir, "..", file), "utf8");
const skill = read("references/conversation-quality.md");
const harnesses = read("references/supported-harnesses.md");

test("skill startup contract is centralized", () => {
  expect(skill).toContain("$SKILL_ROOT/references/supported-harnesses.md");
  expect(skill).toContain("Conversations in this repository");
  expect(skill).toContain("All conversations");
  expect(skill).toContain("Choose projects to analyze");
  expect(skill).toContain("Project skills + global skills");
  expect(skill).toContain("Project skills only");
  expect(skill).toContain("Process datasets of 50 transcripts or fewer in a single batch");
  expect(skill).toContain(
    "For datasets with more than 50 transcripts, use parallel batches (20 transcripts per batch recommended)",
  );
  expect(skill).not.toContain("--harness claude|codex");
  expect(skill).not.toContain("--claude-home PATH");
  expect(harnesses).toContain("| Claude Code | `claude` |");
  expect(harnesses).toContain("| Codex | `codex` |");
  expect(harnesses).toContain("stop before creating a report directory");
});

test("skill scores verbosity and procedure compliance", () => {
  expect(skill).toContain("$SKILL_ROOT/scorers/procedure-compliance.md");
  expect(skill).toContain("$SKILL_ROOT/scorers/verbosity.md");
  expect(skill).toContain("raw_procedure_compliance");
  expect(skill).toContain("raw_verbosity");
  expect(skill).toContain(
    "A conversation fails when at least one applicable efficiency, code-quality, procedure-compliance, or verbosity score is below `0.5`",
  );
  expect(read("scorers/procedure-compliance.md")).toContain("name: Procedure Compliance");
  expect(read("scorers/verbosity.md")).toContain("name: Verbosity");
  const page = renderPage({
    scores: {
      efficiency: 1.0,
      code_quality: 0.9,
      procedure_compliance: 0.8,
      verbosity: 0.7,
      skill_coverage: 0.6,
      overall: 0.83,
    },
  });
  expect(page).toContain("Procedure Compliance");
  expect(page).toContain("Verbosity");
});

test("code diffs follow os theme", () => {
  const bundle = embeddedDiffsScript();
  expect(bundle).toContain('themeType:"system"');
  expect(bundle).toContain('theme:{dark:"pierre-dark",light:"pierre-light"}');
});

test("report follows os theme", () => {
  const page = renderPage({
    scores: { efficiency: 1.0, code_quality: 1.0, skill_coverage: 1.0, overall: 1.0 },
  });
  expect(page).toContain('<meta name="color-scheme" content="light dark">');
  expect(page).toContain("@media (prefers-color-scheme: dark)");
  expect(page).toContain("--page-bg: #0f0d14");
  expect(page).toContain("background: var(--surface)");
  expect(page).toContain("--mono-font: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace");
  expect(page).toContain("--diffs-font-family: var(--mono-font)");
  expect(page).toContain("--diffs-header-font-family: var(--mono-font)");
});

test("report shows the generation date and harness", () => {
  const report = {
    title: "Agent Skill Report",
    generated_at: "2026-08-25T00:00:00Z",
    harness: "codex",
    handle: "example",
    stats: {
      sessions_analyzed: 1,
      sessions_scanned: 1,
      skills_found: 1,
      skills_used: 1,
      window_days: 45,
    },
    scores: { efficiency: 1.0, code_quality: 1.0, skill_coverage: 1.0, overall: 1.0 },
    top_findings: ["No material waste detected."],
    suggestions: [],
  };
  const page = renderPage(report);
  expect(page).toContain("Generated August 25, 2026 at 12:00 AM UTC &middot; harness: codex");
});

test("generated timestamp formatting", () => {
  expect(formatGeneratedAt("2026-08-27T22:06:10.421941+00")).toBe(
    "August 27, 2026 at 10:06 PM UTC",
  );
  expect(formatGeneratedAt("not-a-date")).toBe("not-a-date");
});

test("share card uses the local skill name", () => {
  const page = renderPage({
    scores: { efficiency: 1.0, code_quality: 1.0, skill_coverage: 1.0, overall: 1.0 },
  });
  expect(page).toContain('"eyebrow": "jb-skill-audit"');
  expect(page).toContain("text('# ' + CARD.eyebrow");
});

test("report metric lines animate like skill doctor landing page", () => {
  const page = renderPage({
    scores: {
      efficiency: 0.75,
      code_quality: 0.93,
      procedure_compliance: 0.88,
      verbosity: 0.81,
      skill_coverage: 0.74,
      overall: 0.82,
    },
  });
  expect(page).toContain(
    "animation: skill-doctor-fill 700ms cubic-bezier(0.22, 1, 0.36, 1) var(--metric-delay) both",
  );
  expect(page).toContain("@keyframes skill-doctor-fill");
  expect(page).toContain("from { transform: scaleX(0); }");
  expect(page).toContain("to { transform: scaleX(1); }");
  expect(page).toContain("width:75%;--metric-delay:180ms");
  expect(page).toContain("width:93%;--metric-delay:290ms");
  expect(page).toContain("width:88%;--metric-delay:400ms");
  expect(page).toContain("width:81%;--metric-delay:510ms");
  expect(page).toContain("width:74%;--metric-delay:620ms");
  expect(page).toContain("@media (prefers-reduced-motion: reduce)");
  expect(page).toContain(".bar-fill { animation: none; }");
  expect(page).toContain("gap = CARD.bars.length > 3 ? 12 : 28");
  expect(page).toContain("CARD.bars.length * rowH + (CARD.bars.length - 1) * gap");
});

test("skill output links to the local report", () => {
  expect(skill).toContain('render_report.bun.ts" "$REPORT_DIR/report.json" --open');
  expect(skill).toContain("- Your agent skill report: file://$REPORT_DIR/report.html");
  expect(skill).not.toContain("[View in browser]");
});

test("skill edits only use failed conversations", () => {
  expect(skill).toContain(
    "`raw_efficiency` = mean of efficiency scores across all scored sessions",
  );
  expect(skill).toContain("`curve(score) = 0.5 + 0.5 * score`");
  expect(skill).toContain(
    "`overall = 0.25 * efficiency + 0.25 * code_quality + 0.2 * procedure_compliance + 0.15 * verbosity + 0.15 * skill_coverage.`",
  );
  expect(skill).toContain("from each conversation's raw, uncurved scorer results");
  expect(skill).toContain(
    "Use only `failed_conversations` as evidence for skill-improvement suggestions and draft skill edits",
  );
});

test("report renders letter grade", () => {
  const page = renderPage({
    scores: { efficiency: 0.7, code_quality: 0.7, skill_coverage: 0.8, overall: 0.7 },
  });
  expect(page).toContain('<div class="grade">C-</div>');
  expect(page).toContain('<div class="grade-label">overall 70</div>');
});

test("HTML escapes findings, evidence and filenames while preserving UTF-8 diffs and rounded scores", () => {
  const diff = "-old\n+東京 👋 </script>\n";
  const page = renderPage({
    title: "Test </script> $&",
    scores: { overall: 0.705, efficiency: 0.125, verbosity: 0.375 },
    top_findings: ["<unsafe>"],
    suggestions: [
      { skill: "dev", change: "Fix", evidence: "a&b", proposed_path: "demo/a'b.md", diff },
    ],
  });
  expect(page).toContain("<li>&lt;unsafe&gt;</li>");
  expect(page).toContain("Evidence: a&amp;b");
  expect(page).toContain('data-filename="a&#x27;b.md"');
  expect(page).toContain('data-diff="' + Buffer.from(diff).toString("base64") + '"');
  expect(page).toContain('var CARD = {"title": "Test <\\/script> $&"');
  expect(page).toContain("overall 70");
  expect(page).toContain("width:12%");
  expect(page).toContain("width:38%");
});

test("CLI uses a file URI for --open and keeps the report if the browser fails", () => {
  const cwd = mkdtempSync(join(tmpdir(), "skill doctor 日本語 "));
  try {
    const browser = join(cwd, "browser");
    const uri = pathToFileURL(join(realpathSync(cwd), "report.html")).href;
    const run = (...args: string[]) =>
      Bun.spawnSync([process.execPath, join(import.meta.dir, "render_report.bun.ts"), ...args], {
        cwd,
        env: { ...process.env, BROWSER: browser },
      });
    expect(run("--bad").exitCode).toBe(2);
    expect(run("missing.json").exitCode).toBe(1);
    writeFileSync(join(cwd, "report.json"), "{");
    expect(run("report.json").exitCode).toBe(1);
    writeFileSync(join(cwd, "report.json"), '{"scores":{"overall":1}}');
    const failed = run("report.json", "--open");
    expect(failed.exitCode).toBe(0);
    expect(failed.stderr.toString()).toContain("warning: could not open the report");
    expect(readFileSync(join(cwd, "report.html"), "utf8")).toContain("overall 100");
    writeFileSync(browser, '#!/bin/sh\nprintf "%s" "$1" > opened\n', { mode: 0o755 });
    const result = run("report.json", "--open");
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("report: " + uri);
    expect(result.stdout.toString()).toContain("opened in the default browser");
    expect(readFileSync(join(cwd, "opened"), "utf8")).toBe(uri);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
