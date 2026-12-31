import { parseArgs } from "node:util";
export const engines = ["codex", "claude", "droid", "copilot"];
const levels: Record<string, string[]> = {
  codex: ["high", "low", "medium", "xhigh"],
  claude: ["high", "low", "max", "medium", "xhigh"],
  copilot: [],
  droid: [],
};
const flag = { type: "boolean" } as const;
const string = { type: "string" } as const;
const repeat = { ...string, multiple: true as const, default: [] as string[] };
const env = process.env;
const options = {
  help: { ...flag, short: "h" },
  mode: { ...string, default: "auto" },
  base: string,
  path: repeat,
  "list-untracked": flag,
  continue: string,
  commit: { ...string, default: "HEAD" },
  engine: string,
  reviewers: string,
  panel: flag,
  model: repeat,
  thinking: repeat,
  "allow-partial-panel": flag,
  "codex-bin": string,
  "claude-bin": string,
  "copilot-bin": string,
  "droid-bin": string,
  "no-tools": flag,
  "no-web-search": flag,
  "claude-allowed-tools": string,
  prompt: repeat,
  "prompt-file": repeat,
  dataset: repeat,
  output: string,
  "json-output": string,
  "stream-engine-output": { ...flag, default: env.AUTOREVIEW_STREAM_ENGINE_OUTPUT === "1" },
  "parallel-tests": string,
  "parallel-tests-shell": string,
  "require-finding": repeat,
  "expect-findings": flag,
  "dry-run": flag,
};
export function usageError(message: string): never {
  console.error("autoreview: error: " + message);
  process.exit(2);
}
export function parseOptions() {
  const { values: v } = parseArgs({ options });
  if (v.help) {
    console.log(help);
    process.exit(0);
  }
  function choice(key: string, value: string | undefined, choices: string[]) {
    if (value !== undefined && !choices.includes(value))
      usageError(
        `argument --${key}: invalid choice: '${value}' (choose from '${choices.join("', '")}')`,
      );
  }
  choice("engine", v.engine, engines);
  choice("mode", v.mode, ["auto", "local", "uncommitted", "branch", "commit", "release"]);
  choice("parallel-tests-shell", v["parallel-tests-shell"], [
    "default",
    "cmd",
    "powershell",
    "pwsh",
  ]);
  const engine = v.engine ?? env.AUTOREVIEW_ENGINE ?? "codex";
  if (!engines.includes(engine)) throw Error("invalid --engine/AUTOREVIEW_ENGINE: " + engine);
  return { ...v, engine };
}
export type Options = ReturnType<typeof parseOptions>;
export type Reviewer = { engine: string; model?: string; thinking?: string; label: string };
function keyed(values: string[], key: string) {
  const map = new Map<string, string>();
  for (const raw of values) {
    const value = raw.trim();
    const i = value.indexOf("=");
    if (!value) throw Error(`--${key} cannot be empty`);
    if (i < 0) {
      if (map.has("")) throw Error(`--${key} global value specified more than once`);
      map.set("", value);
    } else {
      const engine = value.slice(0, i).trim(),
        setting = value.slice(i + 1).trim();
      if (!engines.includes(engine)) throw Error(`--${key} uses unknown engine: ${engine}`);
      if (!setting) throw Error(`--${key} for ${engine} cannot be empty`);
      if (map.has(engine)) throw Error(`--${key} specified more than once for ${engine}`);
      map.set(engine, setting);
    }
  }
  return (engine: string) => map.get(engine) ?? map.get("");
}
export function reviewers(v: Options): Reviewer[] {
  const models = keyed(v.model, "model"),
    efforts = keyed(v.thinking, "thinking");
  const specs = v.reviewers
    ? v.reviewers
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [...new Set([v.engine, ...(v.panel ? ["codex", "claude"] : [])])];
  const seen = new Set<string>();
  if (!specs.length) throw Error("autoreview panel produced no reports");
  return (specs.length === 1 && specs[0] === "all" ? engines : specs).map((spec) => {
    const [engine, m, t, ...tail] = spec.split(":").map((s) => s.trim());
    if (!engine || tail.length) throw Error("invalid reviewer spec: " + spec);
    if (!engines.includes(engine)) throw Error("unknown reviewer engine: " + engine);
    if (seen.has(engine)) throw Error("reviewer specified more than once: " + engine);
    seen.add(engine);
    const model = m || models(engine),
      thinking = t || efforts(engine) || (engine === "codex" ? "high" : undefined);
    if (thinking && !levels[engine].includes(thinking))
      throw Error(
        `invalid thinking level for ${engine}: ${thinking} (valid: ${levels[engine].join(", ") || "none"})`,
      );
    const label = [engine, model && "model=" + model, thinking && "thinking=" + thinking]
      .filter(Boolean)
      .join(" ");
    return { engine, model, thinking, label };
  });
}
const help = `
usage: autoreview [-h] [--mode {auto,local,uncommitted,branch,commit,release}]
                  [--base BASE] [--commit COMMIT] [--path PATH] [--list-untracked] [--continue TOKEN]
                  [--engine {codex,claude,droid,copilot}]
                  [--reviewers REVIEWERS] [--panel] [--model MODEL]
                  [--thinking THINKING] [--allow-partial-panel]
                  [--codex-bin CODEX_BIN] [--claude-bin CLAUDE_BIN]
                  [--droid-bin DROID_BIN] [--copilot-bin COPILOT_BIN]
                  [--no-tools] [--no-web-search]
                  [--claude-allowed-tools CLAUDE_ALLOWED_TOOLS]
                  [--prompt PROMPT] [--prompt-file PROMPT_FILE]
                  [--dataset DATASET] [--output OUTPUT]
                  [--json-output JSON_OUTPUT] [--stream-engine-output]
                  [--parallel-tests PARALLEL_TESTS]
                  [--parallel-tests-shell {default,cmd,powershell,pwsh}]
                  [--require-finding REQUIRE_FINDING] [--expect-findings]
                  [--dry-run]

Bundle-driven AI code review.

options:
  -h, --help            show this help message and exit
  --mode {auto,local,uncommitted,branch,commit,release}
  --base BASE           Branch base, or required shipped revision in release mode.
  --commit COMMIT       Single commit or release candidate (default HEAD).
                        Merge commits compare against the first parent.
                        Release compares the two trees directly.
  --path PATH           Limit to a literal repo-relative file or directory.
                        New untracked files require exact paths, even under a
                        selected directory. Use --path . to keep all tracked edits.
  --list-untracked      List local candidates as JSON (path, type, bytes) and exit.
                        Honors --path. Reads no file contents or link targets.
  --continue TOKEN      Review the next part of the same input. Repeat with
                        each new token for the rest. Partial reviews exit 3.
  --engine {codex,claude,droid,copilot}
  --reviewers REVIEWERS
                        Comma-separated review panel, e.g. codex,claude or
                        codex:gpt-6.3-astra:high.
  --panel               Run a Codex/Claude review panel unless --engine
                        changes the first reviewer.
  --model MODEL         Model for all reviewers or engine=model. Repeatable.
  --thinking THINKING   Thinking/effort for all reviewers or engine=level.
                        Repeatable. Codex: low, medium, high (default), xhigh.
                        Claude: low, medium, high, xhigh, max.
  --allow-partial-panel
                        Continue panel output when one reviewer fails.
  --codex-bin CODEX_BIN
  --claude-bin CLAUDE_BIN
  --droid-bin DROID_BIN
  --copilot-bin COPILOT_BIN
  --no-tools            Disable tools for engines that support it. Codex and
                        copilot reject no-tools review.
  --no-web-search
  --claude-allowed-tools CLAUDE_ALLOWED_TOOLS
  --prompt PROMPT       Additional review instruction text.
  --prompt-file PROMPT_FILE
                        Additional review instruction file.
  --dataset DATASET     Extra evidence file to include in the review bundle.
  --output OUTPUT       Write human output to a file as well as stdout.
  --json-output JSON_OUTPUT
                        Write validated structured review JSON.
  --stream-engine-output
                        Stream review engine output while preserving buffered
                        output for validation. Codex output is filtered to
                        hide tool/file chatter.
  --parallel-tests PARALLEL_TESTS
                        Run a test command concurrently with review; failure
                        fails the helper.
  --parallel-tests-shell {default,cmd,powershell,pwsh}
                        Shell for --parallel-tests. Defaults to the
                        platform shell. Use powershell or pwsh
                        for PowerShell-specific commands.
  --require-finding REQUIRE_FINDING
                        Require finding text to contain this substring.
  --expect-findings     Treat findings as success; for harness acceptance
                        tests.
  --dry-run             Preview scope and input size without fetching or reviewing.
`.trim();
