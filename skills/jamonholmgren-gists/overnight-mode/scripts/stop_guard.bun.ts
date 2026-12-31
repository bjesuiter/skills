#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const question = /\?|(?<![\p{L}\p{N}_])(?:should i|shall i|want me to|do you want|would you like|let me know (?:if|whether|which|how)|your call)(?![\p{L}\p{N}_])/iu;
const reason =
  "Overnight mode is active. Continue with the best reversible step within scope " +
  "and record debatable choices for the morning. If human action is required, " +
  "state it as a NEEDS INPUT item without asking a question.";

async function main() {
  const agents = join(homedir(), ".agents");
  if (!existsSync(join(agents, "OVERNIGHT"))) return;

  let event: unknown;
  try {
    event = JSON.parse(await Bun.stdin.text());
  } catch {
    return;
  }
  if (!event || typeof event !== "object" || !("session_id" in event)) return;
  const session = event.session_id;
  if (typeof session !== "string" || !session) return;

  const message = "last_assistant_message" in event && event.last_assistant_message;
  // Count Unicode code points so supplementary characters occupy one position.
  const tail = typeof message === "string"
    // oxlint-disable-next-line no-control-regex -- Python strip() includes U+001C through U+001F.
    ? Array.from(message.replace(/```.*?```/gs, "").replace(/[\p{White_Space}\x1c-\x1f]+$/u, "")).slice(-500).join("")
    : "";
  const state = join(agents, "overnight-stop-state");
  const counter = join(state, createHash("sha256").update(session).digest("hex"));

  try {
    // Python re.IGNORECASE also matches dotted and dotless I.
    if (!question.test(tail.replace(/[İı]/g, "i"))) {
      rmSync(counter, { force: true });
      return;
    }
    let count = 0;
    if ("stop_hook_active" in event && event.stop_hook_active && existsSync(counter)) {
      const saved = readFileSync(counter, "utf8").trim();
      if (!/^[+-]?\d+$/.test(saved)) return;
      count = Number(saved);
    }
    if (count >= 2) {
      rmSync(counter, { force: true });
      return;
    }
    mkdirSync(state, { recursive: true, mode: 0o700 });
    writeFileSync(counter, String(count + 1));
  } catch {
    // Let the turn end if we cannot maintain the retry count.
    return;
  }

  console.log(`{"decision": "block", "reason": "${reason}"}`);
}

await main();
