#!/usr/bin/env bun
/** Render a skill-doctor report.json into a self-contained HTML report. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

interface Report {
  title?: string;
  generated_at?: string;
  harness?: string;
  handle?: string;
  grade?: string;
  scores: {
    overall: number;
    efficiency?: number;
    code_quality?: number;
    procedure_compliance?: number;
    verbosity?: number;
    skill_coverage?: number;
  };
  stats?: {
    sessions_analyzed?: number;
    sessions_scanned?: number;
    skills_found?: number;
    skills_used?: number;
    window_days?: number;
  };
  top_findings?: string[];
  suggestions?: {
    skill?: string;
    change?: string;
    evidence?: string;
    proposed_path?: string;
    diff?: string;
  }[];
}

const grades = [
  [0.97, "A+"],
  [0.93, "A"],
  [0.9, "A-"],
  [0.87, "B+"],
  [0.83, "B"],
  [0.8, "B-"],
  [0.77, "C+"],
  [0.73, "C"],
  [0.7, "C-"],
  [0.6, "D"],
] as const;
const assets = join(import.meta.dir, "../assets");
const clamp = 320;

function pct(score: number): number {
  const value = Number(score) * 100;
  if (score == null || !Number.isFinite(value)) throw new Error("expected a numeric score");
  // Halfway percentages round to the nearest even integer.
  const floor = Math.floor(value);
  return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
}

export function formatGeneratedAt(value?: string) {
  if (!value) return "";
  const parts =
    /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?)(Z|[+-]\d\d(?::?\d\d)?)?)?$/.exec(
      value,
    );
  if (!parts) return value;
  const [, day, time = "00:00", zone] = parts;
  const midnight = new Date(day + "T00:00Z");
  if (
    Number.isNaN(midnight.getTime()) ||
    !midnight.toISOString().startsWith(day) ||
    time.startsWith("24")
  )
    return value;
  const date = new Date(
    `${day}T${time.replace(",", ".")}${zone?.replace(/^([+-]\d\d)$/, "$1:00") ?? "Z"}`,
  );
  if (Number.isNaN(date.getTime())) return value;
  const month = date.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const hours = date.getUTCHours();
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()} at ${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}${zone ? " UTC" : ""}`;
}

function esc(value: string | undefined) {
  return Bun.escapeHTML(String(value ?? ""));
}

function renderDiff(text?: string, path?: string) {
  if (!text) return "";
  const encoded = Buffer.from(text).toString("base64");
  return `<div class="diff-wrap" data-collapsed="true"><div class="diff-view" data-pierre-diff data-diff="${encoded}" data-filename="${esc(path ? basename(path) : "SKILL.md")}"><pre class="diff-fallback">${esc(text)}</pre></div><button class="diff-toggle" type="button" hidden>show more</button></div>`;
}

export function embeddedDiffsScript() {
  const path = join(assets, "pierre-diffs.js");
  if (!existsSync(path))
    throw new Error(
      `Missing @pierre/diffs bundle at ${path}. Restore the file from the repository.`,
    );
  return readFileSync(path, "utf8").replace(/<\/script/gi, "<\\/script");
}

const pageCss = `
* { box-sizing: border-box; }
body {
  --mono-font: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --fg: #1a1522; --muted: #5d5966; --muted-2: #918d9a; --accent: #2a1eff;
  --line: rgba(13, 10, 61, 0.16); --line-soft: rgba(13, 10, 61, 0.07);
  --page-bg: #fff; --surface: #fff; --bg-panel: #f6f5fb; --yellow: #eef17c;
  --button-fg: #1a1522;
  font-family: var(--mono-font);
  background: radial-gradient(circle at 1px 1px, var(--line-soft) 1px, transparent 0) 0 0 / 22px 22px, var(--page-bg);
  color: var(--fg); max-width: 900px; margin: 0 auto; padding: 48px 24px;
  line-height: 1.65; font-size: 13px; color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  body {
    --fg: #f4f1f8; --muted: #bbb5c2; --muted-2: #928b9b; --accent: #9188ff;
    --line: rgba(239, 235, 255, 0.2); --line-soft: rgba(239, 235, 255, 0.08);
    --page-bg: #0f0d14; --surface: #17141d; --bg-panel: #211d29;
    color-scheme: dark;
  }
}
::selection { background: var(--accent); color: #fff; }
h1 { font-weight: 500; letter-spacing: -2px; font-size: 34px; margin: 4px 0 0; }
h2 { font-weight: 500; letter-spacing: -1px; font-size: 20px; margin: 40px 0 8px; }
p { color: var(--muted); font-weight: 500; }
a { color: var(--accent); }
code { background: var(--bg-panel); border: 1px solid var(--line-soft); padding: 1px 5px; }
li { margin-bottom: 10px; }
.tag { font-size: 11px; color: var(--accent); text-transform: lowercase; }
.tag::before { content: "# "; }
.muted { color: var(--muted-2); font-size: 12px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.title-row { margin-top: 4px; }
.title-row h1 { margin: 0; }
.cta-button { font-family: inherit; font-size: 13px; font-weight: 600; color: var(--button-fg);
  background: var(--yellow); border: 1px solid var(--button-fg); padding: 8px 14px;
  text-decoration: none; white-space: nowrap; flex: none; cursor: pointer; }
.cta-button:hover { background: #f4f79f; }
.cta-button[disabled] { cursor: default; opacity: 0.65; }
.scorecard { display: flex; align-items: center; gap: 48px; border: 1px solid var(--line);
  background: var(--surface); padding: 26px 28px; margin-top: 20px; }
.grade-col { text-align: center; flex: none; width: 170px; }
.grade { font-size: 96px; font-weight: 600; line-height: 1; letter-spacing: -5px; color: var(--accent); }
.grade-label { font-size: 11px; color: var(--muted-2); margin-top: 8px; text-transform: uppercase; letter-spacing: 0.14em; }
.bars { flex: 1; display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.bar-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 7px; font-weight: 500; }
.bar-name { text-transform: lowercase; }
.bar-val { font-weight: 600; font-variant-numeric: tabular-nums; }
.bar-track { height: 8px; background: var(--line-soft); box-shadow: inset 0 0 0 1px var(--line); }
.bar-fill { height: 100%; background: var(--accent);
  animation: skill-doctor-fill 700ms cubic-bezier(0.22, 1, 0.36, 1) var(--metric-delay) both;
  transform-origin: left; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line);
  border-top: none; background: var(--bg-panel); }
.stat { padding: 16px 24px 14px; border-left: 1px solid var(--line); }
.stat:first-child { border-left: none; }
.stat .num { font-size: 34px; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.stat .lbl { font-size: 12px; color: var(--muted); margin-top: 2px; text-transform: lowercase; }
.diff-wrap { margin: 10px 0 4px; }
.diff-view { display: grid; gap: 10px; max-width: 100%;
  --diffs-font-family: var(--mono-font); --diffs-header-font-family: var(--mono-font); }
.diff-view > * { min-width: 0; }
.diff-fallback { background: var(--bg-panel); border: 1px solid var(--line); padding: 13px 16px;
  color: var(--muted); font-size: 12px; line-height: 1.7; overflow-x: auto; margin: 0; white-space: pre; }
.diff-wrap[data-overflowing="true"][data-collapsed="true"] .diff-view {
  max-height: ${clamp}px; overflow: hidden;
  -webkit-mask-image: linear-gradient(#000 calc(100% - 72px), transparent);
  mask-image: linear-gradient(#000 calc(100% - 72px), transparent);
}
.diff-toggle { font-family: inherit; font-size: 10px; font-weight: 600; letter-spacing: 0.1em;
  text-transform: uppercase; color: var(--accent); background: var(--surface);
  border: 1px solid var(--line); padding: 5px 10px; margin-top: 6px; cursor: pointer; }
.diff-toggle:hover { border-color: var(--accent); }
@keyframes skill-doctor-fill {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}
@media (prefers-reduced-motion: reduce) {
  .bar-fill { animation: none; }
}
`;

// Keep the exported card JSON on one line and escape HTML end tags in user text.
function cardJson(data: object) {
  return JSON.stringify(data, null, 1)
    .replace(/,\n */g, ", ")
    .replace(/\n */g, "")
    .replaceAll("</", "<\\/")
    .replace(/[\x7f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

export function renderPage(report: Report) {
  const { scores, stats = {}, title = "Agent Skill Report", harness = "codex" } = report;
  const grade =
    report.grade || grades.find(([threshold]) => scores.overall >= threshold)?.[1] || "F";
  const overall = pct(scores.overall);
  const metrics = [
    ["Efficiency", pct(scores.efficiency ?? 0)],
    ["Code Quality", pct(scores.code_quality ?? 0)],
    ["Procedure Compliance", pct(scores.procedure_compliance ?? 0)],
    ["Verbosity", pct(scores.verbosity ?? 0)],
    ["Skill Coverage", pct(scores.skill_coverage ?? 0)],
  ];
  const cells = [
    [String(stats.sessions_analyzed ?? 0), "conversations scored"],
    [String(stats.skills_found ?? 0), "skills installed"],
    [String(stats.skills_used ?? 0), "skills used"],
  ];
  const bars = metrics
    .map(
      ([name, value], index) =>
        `<div class="bar-row"><div class="bar-head"><span class="bar-name">${name}</span><span class="bar-val">${value}</span></div><div class="bar-track"><div class="bar-fill" style="width:${value}%;--metric-delay:${180 + index * 110}ms"></div></div></div>`,
    )
    .join("");
  const statCells = cells
    .map(
      ([value, label]) =>
        `<div class="stat"><div class="num">${esc(value)}</div><div class="lbl">${label}</div></div>`,
    )
    .join("");
  const findings = report.top_findings?.map((finding) => `<li>${esc(finding)}</li>`).join("") ?? "";
  const suggestions =
    report.suggestions
      ?.map(
        (s) =>
          `<li><b><code>${esc(s.skill)}</code></b> — ${esc(s.change)}
        ${s.evidence ? `<div class="muted">Evidence: ${esc(s.evidence)}</div>` : ""}
        ${renderDiff(s.diff, s.proposed_path)}</li>`,
      )
      .join("") || "<li>No skill change cleared the bar for this window.</li>";
  const card = cardJson({
    title,
    eyebrow: "jb-skill-audit",
    handle: report.handle || "agent skill report",
    harness,
    grade,
    grade_label: `overall ${overall}`,
    bars: metrics,
    meta: `${stats.sessions_scanned ?? 0} conversations found · last ${stats.window_days ?? 45} days`,
    stats: cells,
  });

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>${pageCss}</style></head><body>
<div class="tag">jb-skill-audit</div>
<div class="row title-row">
  <h1>${esc(title)}</h1>
  <button class="cta-button" id="share-png" type="button">Share</button>
</div>
<p class="muted">Generated ${esc(formatGeneratedAt(report.generated_at))} &middot; harness: ${esc(harness)}</p>
<div class="scorecard">
  <div class="grade-col"><div class="grade">${esc(grade)}</div>
    <div class="grade-label">overall ${overall}</div></div>
  <div class="bars">${bars}</div>
</div>
<div class="stats">${statCells}</div>
<h2>Findings</h2><ul>${findings}</ul>
<h2>Suggested skill changes</h2><ol>${suggestions}</ol>
<script>${embeddedDiffsScript()}</script>
<script>${pageScript(card)}</script>
</body></html>`;
}

function pageScript(card: string) {
  return String.raw`
(function () {
  var CARD = ${card};
  var CLAMP = ${clamp};

  // --- collapsible diffs -------------------------------------------------
  // scrollHeight is the full content height whether or not the view is
  // currently clamped, so this measures the same either way. Only diffs that
  // actually overflow get clamped, so short ones never pick up the fade.
  function syncToggle(wrap, button) {
    var view = wrap.querySelector('.diff-view');
    if (!view) return;
    var overflowing = view.scrollHeight > CLAMP + 24;
    wrap.dataset.overflowing = overflowing ? 'true' : 'false';
    button.hidden = !overflowing;
  }

  document.querySelectorAll('.diff-wrap').forEach(function (wrap) {
    var button = wrap.querySelector('.diff-toggle');
    var view = wrap.querySelector('.diff-view');
    if (!button || !view) return;
    button.addEventListener('click', function () {
      var collapsed = wrap.dataset.collapsed === 'true';
      wrap.dataset.collapsed = collapsed ? 'false' : 'true';
      button.textContent = collapsed ? 'show less' : 'show more';
      if (!collapsed) wrap.scrollIntoView({ block: 'nearest' });
    });
    syncToggle(wrap, button);
    if (window.ResizeObserver) {
      new ResizeObserver(function () { syncToggle(wrap, button); }).observe(view);
    }
  });

  // --- share image -------------------------------------------------------
  var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var FG = '#1a1522', MUTED = '#5d5966', MUTED2 = '#918d9a', ACCENT = '#2a1eff';
  var LINE = 'rgba(13,10,61,0.16)', LINE_SOFT = 'rgba(13,10,61,0.07)';
  var PANEL = '#f6f5fb';
  var W = 1200, H = 675;

  function drawCard(scale) {
    var canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    var c = canvas.getContext('2d');
    c.scale(scale, scale);

    function font(weight, size) { c.font = weight + ' ' + size + 'px ' + MONO; }
    function track(value) { try { c.letterSpacing = value; } catch (e) {} }
    function rule(x, y, w, h) { c.fillStyle = LINE; c.fillRect(x, y, w, h); }
    function text(str, x, y, align) {
      c.textAlign = align || 'left';
      c.textBaseline = 'middle';
      c.fillText(str, x, y);
      c.textAlign = 'left';
    }
    function dots(x, y, w, h, step) {
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      c.fillStyle = LINE_SOFT;
      for (var i = x; i < x + w; i += step) {
        for (var j = y; j < y + h; j += step) {
          c.beginPath();
          c.arc(i + 1, j + 1, 1, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }

    c.fillStyle = '#fff';
    c.fillRect(0, 0, W, H);
    dots(0, 0, W, H, 22);

    var fx = 48, fy = 40, fw = 1104, fh = 595;
    c.fillStyle = '#fff';
    c.fillRect(fx, fy, fw, fh);
    rule(fx, fy, fw, 1);
    rule(fx, fy + fh - 1, fw, 1);
    rule(fx, fy, 1, fh);
    rule(fx + fw - 1, fy, 1, fh);

    // meta bar
    var barBottom = fy + 38;
    rule(fx, barBottom, fw, 1);
    font('400', 11);
    track('1.1px');
    c.fillStyle = MUTED2;
    var handle = CARD.handle.toUpperCase();
    text(handle, fx + 16, fy + 19);
    var handleEnd = fx + 16 + c.measureText(handle).width + 14;
    var harness = CARD.harness.toUpperCase();
    var harnessW = c.measureText(harness).width + 12;
    var harnessX = fx + fw - 16 - harnessW;
    c.strokeStyle = LINE;
    c.lineWidth = 1;
    c.strokeRect(harnessX + 0.5, fy + 8.5, harnessW - 1, 21);
    text(harness, harnessX + 6, fy + 19);
    var meta = CARD.meta.toUpperCase();
    var metaX = harnessX - 14 - c.measureText(meta).width;
    text(meta, metaX, fy + 19);
    rule(handleEnd, fy + 19, Math.max(0, metaX - 14 - handleEnd), 1);
    track('normal');

    // body
    dots(fx + 1, barBottom + 1, fw - 2, 404, 26);
    font('400', 11);
    track('0.4px');
    c.fillStyle = ACCENT;
    text('# ' + CARD.eyebrow, fx + 36, barBottom + 18);
    font('500', 34);
    track('-2px');
    c.fillStyle = FG;
    text(CARD.title, fx + 36, barBottom + 52);
    track('normal');

    var mainMid = barBottom + 74 + (405 - 74) / 2;

    font('600', 170);
    track('-8px');
    c.fillStyle = ACCENT;
    text(CARD.grade, fx + 186, mainMid - 15, 'center');
    track('normal');
    font('400', 11);
    track('1.5px');
    c.fillStyle = MUTED2;
    text(CARD.grade_label.toUpperCase(), fx + 186, mainMid + 88, 'center');
    track('normal');

    var bx = fx + 392;
    var bw = fx + fw - 36 - bx;
    var rowH = 35, gap = CARD.bars.length > 3 ? 12 : 28;
    var top = mainMid - (CARD.bars.length * rowH + (CARD.bars.length - 1) * gap) / 2;
    CARD.bars.forEach(function (bar, index) {
      var y = top + index * (rowH + gap);
      font('500', 14);
      c.fillStyle = FG;
      text(bar[0].toLowerCase(), bx, y + 9);
      font('600', 14);
      text(String(bar[1]), bx + bw, y + 9, 'right');
      c.fillStyle = LINE_SOFT;
      c.fillRect(bx, y + 27, bw, 8);
      c.strokeStyle = LINE;
      c.strokeRect(bx + 0.5, y + 27.5, bw - 1, 7);
      c.fillStyle = ACCENT;
      c.fillRect(bx, y + 27, bw * Math.max(0, Math.min(100, bar[1])) / 100, 8);
    });

    // stats
    var sy = barBottom + 405;
    var statsHeight = fy + fh - sy - 1;
    c.fillStyle = PANEL;
    c.fillRect(fx + 1, sy, fw - 2, statsHeight);
    rule(fx, sy, fw, 1);
    var colW = (fw - 2) / 3;
    CARD.stats.forEach(function (stat, index) {
      var cx = fx + 1 + index * colW;
      if (index) rule(cx, sy, 1, statsHeight);
      font('600', 40);
      c.fillStyle = FG;
      text(stat[0], cx + 24, sy + statsHeight / 2 - 10);
      font('400', 12);
      c.fillStyle = MUTED;
      text(stat[1], cx + 24, sy + statsHeight / 2 + 22);
    });

    return canvas;
  }

  function slug(value) {
    return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'agent';
  }

  var button = document.getElementById('share-png');
  button.addEventListener('click', function () {
    var label = button.textContent;
    button.disabled = true;
    var ready = (document.fonts && document.fonts.ready) || Promise.resolve();
    ready.then(function () {
      drawCard(2).toBlob(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = slug(CARD.handle) + '-skill-report.png';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        button.disabled = false;
        button.textContent = 'saved \u2713';
        setTimeout(function () { button.textContent = label; }, 2000);
      }, 'image/png');
    });
  });
})();
`;
}

const usage = "usage: render_report.bun.ts [-h] [--open] [report_path]";

function parseReportArgs(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, open: { type: "boolean" } },
  });
  if (values.help) {
    console.log(`${usage}

Render report.json into a self-contained HTML page with a scorecard, findings,
suggested edits and a 1200x675 share image export.

positional arguments:
  report_path  Path to the report.json file (default: ./skill-doctor-report/report.json)

options:
  -h, --help   show this help message and exit
  --open       Open the generated report in the default browser`);
    process.exit(0);
  }
  if (positionals.length > 1)
    throw new Error(`unrecognized arguments: ${positionals.slice(1).join(" ")}`);
  const path = positionals[0] ?? "skill-doctor-report/report.json";
  return { path: normalize(path.replace(/^~(?=\/|$)/, () => homedir())), open: values.open };
}

function openReport(url: string) {
  const opener =
    process.env.BROWSER ||
    (process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer.exe"
        : "xdg-open");
  try {
    return Bun.spawnSync([opener, url], { stdout: "ignore", stderr: "ignore" }).success;
  } catch {
    return false;
  }
}

function main() {
  let args;
  try {
    args = parseReportArgs(process.argv.slice(2));
  } catch (error) {
    console.error(usage);
    console.error("render_report.bun.ts: error:", error instanceof Error ? error.message : error);
    return 2;
  }
  if (!existsSync(args.path)) {
    console.error(`error: ${args.path} not found`);
    return 1;
  }
  const output = join(dirname(args.path), "report.html");
  try {
    const report: Report = JSON.parse(readFileSync(args.path, "utf8"));
    writeFileSync(output, renderPage(report));
  } catch (error) {
    console.error("error:", error instanceof Error ? error.message : error);
    return 1;
  }
  const uri = pathToFileURL(output).href;
  console.log(`report: ${uri}`);
  if (args.open) {
    if (openReport(uri)) console.log("        opened in the default browser");
    else console.error("warning: could not open the report in the default browser");
  }
  console.log('        use "share as png" for a 1200x675 share image');
  return 0;
}

if (import.meta.main) process.exitCode = main();
