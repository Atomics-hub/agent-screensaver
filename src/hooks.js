import { appendFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export async function readStdinJson() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

export function mapHookInput(adapter, input = {}) {
  const eventName = input.hook_event_name || input.event || input.type || input.name || "hook";
  const toolName = input.tool_name || input.tool?.name || input.tool || "";
  const source = adapter === "claude" ? "Claude Code" : adapter === "codex" ? "Codex" : "agent";
  const lowered = String(eventName).toLowerCase();

  let state = "working";
  if (lowered.includes("prompt") || lowered.includes("sessionstart") || lowered.includes("subagentstart")) {
    state = "thinking";
  } else if (lowered.includes("permission") || lowered.includes("notification") || lowered.includes("blocked")) {
    state = "blocked";
  } else if (lowered.includes("failure") || lowered.includes("error")) {
    state = "failed";
  } else if (lowered === "stop" || lowered.includes("completed") || lowered.includes("subagentstop")) {
    state = "success";
  } else if (lowered.includes("pretool") || lowered.includes("posttool") || lowered.includes("tool")) {
    state = "working";
  }

  const messageParts = [source, eventName];
  if (toolName) messageParts.push(toolName);

  return {
    state,
    source,
    message: messageParts.join(" · "),
    eventName,
    raw: input
  };
}

export function appendHookLog(event) {
  try {
    const dir = path.join(os.homedir(), ".agent-screensaver");
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      path.join(dir, "hook-runs.jsonl"),
      `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`,
      "utf8"
    );
  } catch {
    // Logging is best-effort; hooks should never fail just because proof logging failed.
  }
}
