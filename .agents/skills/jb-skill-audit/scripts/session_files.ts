import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";

export function expand(path: string) {
  return path.replace(/^~(?=\/|$)/, () => homedir());
}
export function canonical(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function iso(seconds: number) {
  const micros = Math.round(seconds * 1e6);
  const fraction = micros - Math.floor(micros / 1e6) * 1e6;
  return (
    new Date(Math.floor(micros / 1e6) * 1000).toISOString().slice(0, 19) +
    (fraction ? "." + String(fraction).padStart(6, "0") : "") +
    "+00:00"
  );
}

export function haveZstd() {
  return Bun.which("zstd") !== null;
}

// Decode across chunk boundaries, even when a UTF-8 character spans two reads.
export async function* openLines(path: string) {
  const child = path.endsWith(".zst")
    ? Bun.spawn(["zstd", "-dcq", path], { stdout: "pipe", stderr: "ignore" })
    : null;
  const stream = child?.stdout ?? Bun.file(path).stream();
  const decoder = new TextDecoder();
  let pending = "";
  let finished = false;
  try {
    for await (const chunk of stream) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
      pending = lines.pop()!;
      yield* lines;
    }
    pending += decoder.decode();
    if (pending) yield pending;
    finished = true;
  } finally {
    if (child) {
      if (!finished) child.kill();
      await child.exited;
    }
  }
  if (child && child.exitCode !== 0) throw new Error(`zstd failed for ${path}`);
}
