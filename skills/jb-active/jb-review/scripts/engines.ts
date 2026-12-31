import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executable } from "./bundle";
import type { Options, Reviewer } from "./options";
import { schema } from "./prompt";
import { object, parse } from "./report";

function display(engine: string) {
  let hidden = 0,
    last = performance.now(),
    started = false;
  return (line: string) => {
    if (engine !== "codex" && engine !== "claude") return line;
    const e = parse(line);
    if (!object(e)) return line;
    let message = "";
    const usage = object(e.usage) ? e.usage : {};
    const fields = (names: string[]) =>
      names.filter((n) => Number.isInteger(usage[n])).map((n) => n + "=" + String(usage[n]));
    if (engine === "codex") {
      if (e.type === "thread.started")
        return (
          "codex thread: " + (typeof e.thread_id === "string" ? e.thread_id : "<unknown>") + "\n"
        );
      if (e.type === "turn.started") return "codex turn started\n";
      if (e.type === "turn.completed") {
        const tokens = fields([
          "input_tokens",
          "cached_input_tokens",
          "output_tokens",
          "reasoning_output_tokens",
        ]);
        message = object(e.usage)
          ? "codex usage: " + (tokens.join(" ") || "unavailable")
          : "codex turn completed";
      } else if (
        object(e.item) &&
        e.item.type === "agent_message" &&
        typeof e.item.text === "string"
      )
        message = e.item.text.trimEnd();
    } else {
      if (e.type === "system" && !started) {
        started = true;
        return "claude turn started\n";
      }
      if (e.type === "assistant" && object(e.message) && Array.isArray(e.message.content)) {
        message = e.message.content
          .flatMap((c: unknown) =>
            object(c) && c.type === "text" && typeof c.text === "string" ? [c.text.trimEnd()] : [],
          )
          .join("\n");
      }
      if (e.type === "result") {
        const tokens = fields([
          "input_tokens",
          "cache_read_input_tokens",
          "cache_creation_input_tokens",
          "output_tokens",
        ]);
        if (typeof e.total_cost_usd === "number")
          tokens.push("cost_usd=" + e.total_cost_usd.toFixed(6));
        message = tokens.length ? "claude usage: " + tokens.join(" ") : "claude turn completed";
      }
    }
    if (!message) {
      hidden++;
      if (performance.now() - last < 20000) return "";
    }
    const activity = hidden ? `${engine} activity: ${hidden} hidden tool/status events\n` : "";
    hidden = 0;
    last = performance.now();
    return activity + (message ? message + "\n" : "");
  };
}

export async function run(
  cmd: string[],
  cwd: string,
  engine: string,
  input: string | undefined,
  stream: boolean,
  heartbeatMs = 60000,
) {
  const start = performance.now();
  const proc = Bun.spawn(cmd, {
    env: process.env,
    cwd,
    stdin: input === undefined ? "inherit" : Buffer.from(input),
    stdout: "pipe",
    stderr: "pipe",
  });
  const timer = setInterval(
    () =>
      console.error(
        `review still running: ${engine} elapsed=${Math.floor((performance.now() - start) / 1000)}s pid=${proc.pid}`,
      ),
    heartbeatMs,
  );
  const filter = display(engine);
  async function capture(pipe: ReadableStream<Uint8Array>, name: "stdout" | "stderr") {
    if (!stream) return new Response(pipe).text();
    let raw = "",
      pending = "";
    function emit(line: string) {
      timer.refresh();
      const visible = name === "stdout" ? filter(line) : line;
      if (visible) process[name].write(visible);
    }
    const decoder = new TextDecoder();
    for await (const chunk of pipe) {
      const part = decoder.decode(chunk, { stream: true });
      raw += part;
      pending += part;
      let end;
      while ((end = pending.indexOf("\n")) !== -1) {
        emit(pending.slice(0, end + 1));
        pending = pending.slice(end + 1);
      }
    }
    const tail = decoder.decode();
    if (pending || tail) emit(pending + tail);
    return raw + tail;
  }
  try {
    const [code, out, err] = await Promise.all([
      proc.exited,
      capture(proc.stdout, "stdout"),
      capture(proc.stderr, "stderr"),
    ]);
    if (code) throw Error(`${engine} engine failed (${code})\n${err || out}`);
    return out;
  } finally {
    clearInterval(timer);
  }
}

export async function review(
  v: Options,
  { engine, model, thinking }: Reviewer,
  repo: string,
  prompt: string,
  sourceRepo = repo,
) {
  const tools = !v["no-tools"],
    web = !v["no-web-search"],
    stream = !!v["stream-engine-output"];
  if (!tools && engine === "codex")
    throw Error(
      "--no-tools is not supported by the Codex engine; use --engine claude --no-tools for a no-tools run",
    );
  if (!tools && engine === "copilot")
    throw Error(
      "--no-tools is not supported by the copilot engine; copilot requires a read-only file view tool to load the review bundle without exposing it in argv",
    );
  const bins: Record<string, string | undefined> = {
    codex: v["codex-bin"],
    claude: v["claude-bin"],
    droid: v["droid-bin"],
    copilot: v["copilot-bin"],
  };
  const bin = executable(
    bins[engine] ?? process.env[engine.toUpperCase() + "_BIN"] ?? engine,
    sourceRepo,
  );
  const selected = model ? ["--model", model] : [];
  if (engine === "claude") {
    const allowed = (
      v["claude-allowed-tools"] ??
      process.env.AUTOREVIEW_CLAUDE_TOOLS ??
      "Read,Grep,Glob,WebSearch,WebFetch"
    )
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && (web || !["WebFetch", "WebSearch"].includes(s)));
    const cmd = [
      bin,
      "--print",
      "--no-session-persistence",
      "--output-format",
      stream ? "stream-json" : "json",
      "--json-schema",
      JSON.stringify(schema),
      ...(tools ? ["--allowedTools", allowed.join(",")] : ["--tools", ""]),
    ];
    if (stream) cmd.push("--verbose");
    cmd.push(...selected);
    if (thinking) cmd.push("--effort", thinking);
    return run(cmd, repo, engine, prompt, stream);
  }
  const dir = mkdtempSync(join(tmpdir(), "autoreview-" + engine + "."));
  try {
    if (engine === "codex") {
      const spec = join(dir, "schema.json"),
        output = join(dir, "output.json");
      writeFileSync(spec, JSON.stringify(schema));
      writeFileSync(output, "");
      const cmd = [bin, "--ask-for-approval", "never", ...(web ? ["--search"] : []), ...selected];
      if (thinking) cmd.push("-c", `model_reasoning_effort="${thinking}"`);
      cmd.push(
        "exec",
        ...(stream ? ["--json"] : []),
        "--ephemeral",
        "-C",
        repo,
        "-s",
        "read-only",
        "--output-schema",
        spec,
        "--output-last-message",
        output,
        "-",
      );
      const stdout = await run(cmd, repo, engine, prompt, stream);
      return readFileSync(output, "utf8") || stdout;
    }
    const file = join(dir, "prompt.txt");
    writeFileSync(file, prompt, { mode: 0o600 });
    if (engine === "droid") {
      const cmd = [bin, "exec", "--cwd", repo, "--output-format", "json", "-f", file, ...selected];
      if (!tools) cmd.push("--disabled-tools", "*");
      return await run(cmd, repo, engine, undefined, stream);
    }
    const cmd = [
      bin,
      "-C",
      dir,
      "-p",
      "Read ./prompt.txt and follow it exactly. Return only the requested JSON object.",
      "--output-format",
      "json",
      "--stream",
      stream ? "on" : "off",
      "--no-ask-user",
      "--disable-builtin-mcps",
      ...selected,
      "--available-tools=read_agent,rg,view,web_fetch",
      "--allow-tool=read_agent",
      "--allow-tool=rg",
      "--allow-tool=view",
      "--allow-tool=web_fetch",
    ];
    if (web) cmd.push("--allow-all-urls");
    return await run(cmd, dir, engine, undefined, stream);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
