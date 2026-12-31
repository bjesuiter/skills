import { isAbsolute, sep } from "node:path";
import { matchPath } from "./bundle";
import { schema } from "./prompt";

type Finding = {
  title: string;
  body: string;
  priority: string;
  confidence: number;
  category: string;
  code_location: { file_path: string; line: number };
};
export type Report = {
  findings: Finding[];
  overall_correctness: string;
  overall_explanation: string;
  overall_confidence: number;
};
export function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
function candidate(value: unknown) {
  while (typeof value === "string") {
    const next = parse(value.trim().replace(/^\x60{3}[^\n]*\n([\s\S]*)\n\s*\x60{3}$/, "$1"));
    if (next === value) break;
    value = next;
  }
  if (object(value) && "findings" in value) return value;
}
export function extract(raw: string) {
  const text = raw.trim();
  if (!text) throw Error("review engine returned empty output");
  const value = parse(text);
  if (object(value)) {
    if ("findings" in value) return value;
    if (object(value.structured_output)) return value.structured_output;
    if (typeof value.result === "string") {
      const report = candidate(value.result);
      if (report) return report;
      throw Error("review engine result was not structured JSON:\n" + value.result.slice(0, 2000));
    }
  }
  if (value === undefined) {
    const report = candidate(text);
    if (report) return report;
  }
  for (const line of text.split("\n").reverse()) {
    const event = parse(line);
    if (!object(event)) continue;
    const report =
      candidate(event.structured_output) ??
      candidate(event.result) ??
      candidate(object(event.data) && event.data.content) ??
      candidate(object(event.part) && event.part.text);
    if (report) return report;
  }
  throw Error(
    (value === undefined
      ? "review engine returned non-JSON output:"
      : "review engine returned unexpected JSON shape:") +
      "\n" +
      text.slice(0, 2000),
  );
}
function field(text: string, max: number) {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max - 13).join("") + "\n\n[truncated]";
}
function keys(value: Record<string, unknown>, required: string[], label: string) {
  const extra = Object.keys(value)
    .filter((k) => !required.includes(k))
    .sort();
  if (extra.length)
    throw Error(
      `${label} has unexpected ${label === "review JSON" ? "top-level " : ""}keys: ['${extra.join("', '")}']`,
    );
  for (const key of required)
    if (!(key in value)) throw Error(`${label} missing required key: ${key}`);
}
function confidence(x: unknown): x is number {
  return typeof x === "number" && x >= 0 && x <= 1;
}
function checkFinding(f: unknown, index: number): asserts f is Finding {
  const label = "finding " + index;
  if (!object(f)) throw Error(label + " must be an object");
  const item = schema.properties.findings.items;
  keys(f, item.required, label);
  for (const key of ["title", "body"] as const) {
    const v = f[key];
    if (typeof v !== "string" || !v || Array.from(v).length > item.properties[key].maxLength)
      throw Error(label + " has invalid " + key);
  }
  if (typeof f.priority !== "string" || !item.properties.priority.enum.includes(f.priority))
    throw Error(label + " has invalid priority: " + String(f.priority));
  if (!confidence(f.confidence)) throw Error(label + " has invalid confidence");
  if (typeof f.category !== "string" || !item.properties.category.enum.includes(f.category))
    throw Error(label + " has invalid category: " + String(f.category));
  const loc = f.code_location;
  if (!object(loc)) throw Error(label + " missing code_location");
  const rel = typeof loc.file_path === "string" ? loc.file_path.trim() : "";
  if (!rel || typeof loc.line !== "number" || !Number.isInteger(loc.line) || loc.line < 1)
    throw Error(label + " has invalid location: " + JSON.stringify(loc));
  if (isAbsolute(rel) || rel.split("/").includes("..") || rel.split(sep).includes(".."))
    throw Error(label + " uses invalid file path: " + rel);
}
export function validate(
  data: Record<string, unknown>,
  changed: string[],
  required: string[],
): Report {
  keys(data, schema.required, "review JSON");
  const { findings, overall_correctness, overall_explanation, overall_confidence } = data;
  if (!Array.isArray(findings)) throw Error("review JSON findings must be an array");
  if (
    typeof overall_correctness !== "string" ||
    !schema.properties.overall_correctness.enum.includes(overall_correctness)
  )
    throw Error("review JSON has invalid overall_correctness: " + String(overall_correctness));
  if (typeof overall_explanation !== "string" || !overall_explanation)
    throw Error("review JSON overall_explanation must be a non-empty string");
  if (Array.from(overall_explanation).length > 3000)
    throw Error("review JSON overall_explanation is too long");
  if (!confidence(overall_confidence))
    throw Error("review JSON overall_confidence must be numeric");
  const kept: Finding[] = [];
  const ignored: string[] = [];
  findings.forEach((f: unknown, i) => {
    checkFinding(f, i);
    const loc = f.code_location;
    const path = matchPath(loc.file_path, changed);
    if (!path) {
      ignored.push(
        `autoreview ignored out-of-scope finding ${i}: ${f.title} (${loc.file_path.trim()}:${loc.line})\n${field(f.body, 500)}`,
      );
    } else {
      loc.file_path = path;
      kept.push(f);
    }
  });
  for (const message of ignored) console.error(message);
  const corrected = ignored.length && !kept.length && overall_correctness === "patch is incorrect";
  const text = kept
    .map((f) => JSON.stringify(f))
    .join("\n")
    .toLowerCase();
  for (const needle of required)
    if (!text.includes(needle.toLowerCase()))
      throw Error("required finding text not found: " + needle);
  return {
    findings: kept,
    overall_correctness: corrected ? "patch is correct" : overall_correctness,
    overall_explanation: corrected
      ? field(
          `${overall_explanation.trimEnd()}\n\nIgnored ${ignored.length} out-of-scope finding(s) outside the reviewed change.`,
          3000,
        )
      : overall_explanation,
    overall_confidence,
  };
}
export function merge(reports: { label: string; report: Report }[]): Report {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  reports.sort((a, b) => (a.label < b.label ? -1 : 1));
  for (const { label, report } of reports)
    for (const f of report.findings) {
      const key = JSON.stringify([
        f.code_location.file_path,
        f.code_location.line,
        f.category,
        f.title.trim().toLowerCase().replace(/\s+/g, " "),
      ]);
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ ...f, body: field(`Reviewer: ${label}\n\n${f.body}`, 2000) });
    }
  const summary = reports
    .map(({ label, report }) => `${label}: ${report.findings.length} finding(s)`)
    .join(", ");
  return {
    findings,
    overall_correctness:
      findings.length || reports.some((r) => r.report.overall_correctness === "patch is incorrect")
        ? "patch is incorrect"
        : "patch is correct",
    overall_explanation: `Panel review complete. ${summary}.`,
    overall_confidence: Math.max(...reports.map((r) => r.report.overall_confidence)),
  };
}
export function render(report: Report, panel: boolean, scope = "") {
  const { findings, overall_correctness, overall_confidence, overall_explanation } = report;
  const label = (panel ? "autoreview panel" : "autoreview") + (scope ? ` (${scope})` : "");
  const status = findings.length
    ? "findings: " + findings.length
    : overall_correctness === "patch is incorrect"
      ? "verdict: patch is incorrect without discrete findings"
      : scope
        ? "no findings in this scope"
        : "clean: no accepted/actionable findings reported";
  return [
    label + " " + status,
    ...findings.map(
      (f) =>
        `[${f.priority}] ${f.title}\n${f.code_location.file_path}:${f.code_location.line}\n${f.body}\n`,
    ),
    scope
      ? `${overall_correctness.replace("patch", "reviewed scope")} (${overall_confidence})`
      : `overall: ${overall_correctness} (${overall_confidence})`,
    overall_explanation,
    "",
  ].join("\n");
}
