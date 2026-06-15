import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, chmodSync, rmSync, lstatSync, realpathSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { renderNyanStatusLine } from "./nyan.js";

const DATA_DIR = path.join(os.homedir(), ".agent-screensaver");
const CLAUDE_SETTINGS = path.join(os.homedir(), ".claude", "settings.json");
const CLAUDE_BACKUP = path.join(DATA_DIR, "claude-settings-before-terminal.json");
const CLAUDE_PREV = path.join(DATA_DIR, "claude-prev-statusline.json");
const CODEX_HOOKS = path.join(os.homedir(), ".codex", "hooks.json");
const CODEX_HOOKS_BACKUP = path.join(DATA_DIR, "codex-hooks-before-agent-screensaver.json");
const CODEX_LINK = "/opt/homebrew/bin/codex";
const CODEX_MARKER = "AGENT-SCREENSAVER-CODEX-WRAPPER";
const CLAUDE_MARKER = "AGENT-SCREENSAVER-CLAUDE-WRAPPER";
const CLAUDE_SHIM_BACKUP = path.join(DATA_DIR, "claude-shim-before-agent-screensaver.json");

export async function installClaudeTerminal() {
  mkdirSync(path.dirname(CLAUDE_SETTINGS), { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });

  const existing = existsSync(CLAUDE_SETTINGS)
    ? readFileSync(CLAUDE_SETTINGS, "utf8")
    : "{\n}\n";
  const settings = JSON.parse(existing);

  if (!existsSync(CLAUDE_BACKUP)) writeFileSync(CLAUDE_BACKUP, existing, "utf8");

  if (settings.statusLine?.command && !settings.statusLine.command.includes("agent-screensaver statusline")) {
    writeFileSync(CLAUDE_PREV, JSON.stringify({ statusLine: settings.statusLine }, null, 2), "utf8");
  }

  settings.statusLine = {
    type: "command",
    command: `${resolveAgentScreensaverCommand()} statusline`,
    refreshInterval: 1,
    padding: 0
  };

  settings.spinnerVerbs = {
    mode: "replace",
    verbs: [
      "nyaning",
      "rainbowing",
      "gifposting",
      "vibing",
      "cooking"
    ]
  };

  writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  console.log(`Installed Claude terminal injection at ${CLAUDE_SETTINGS}`);
  console.log("Claude Code may need a restart for spinnerVerbs to load.");
}

export async function installClaudeHooks() {
  mkdirSync(path.dirname(CLAUDE_SETTINGS), { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });

  const existing = existsSync(CLAUDE_SETTINGS)
    ? readFileSync(CLAUDE_SETTINGS, "utf8")
    : "{\n}\n";
  const settings = JSON.parse(existing);
  if (!existsSync(CLAUDE_BACKUP)) writeFileSync(CLAUDE_BACKUP, existing, "utf8");

  const command = `${resolveAgentScreensaverCommand()} hook claude`;
  settings.hooks = settings.hooks || {};
  for (const eventName of ["UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "PostToolUseFailure", "Stop", "StopFailure"]) {
    settings.hooks[eventName] = withoutAgentScreensaverHooks(settings.hooks[eventName]);
    settings.hooks[eventName].unshift({
      hooks: [{ type: "command", command }]
    });
  }

  writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  console.log(`Installed Claude lifecycle hooks at ${CLAUDE_SETTINGS}`);
}

export async function restoreClaudeTerminal() {
  if (!existsSync(CLAUDE_SETTINGS)) return console.log("No Claude settings found.");
  const settings = JSON.parse(readFileSync(CLAUDE_SETTINGS, "utf8"));
  const prev = readPrevStatusLine();

  if (prev) settings.statusLine = prev;
  else if (settings.statusLine?.command?.includes("agent-screensaver statusline")) delete settings.statusLine;

  if (settings.spinnerVerbs?.verbs?.some?.((verb) => String(verb).includes("nyan") || String(verb).includes("gif"))) {
    delete settings.spinnerVerbs;
  }

  writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  console.log("Restored Claude terminal injection.");
}

export async function restoreClaudeHooks() {
  if (!existsSync(CLAUDE_SETTINGS)) return console.log("No Claude settings found.");
  const settings = JSON.parse(readFileSync(CLAUDE_SETTINGS, "utf8"));
  for (const eventName of Object.keys(settings.hooks || {})) {
    settings.hooks[eventName] = withoutAgentScreensaverHooks(settings.hooks[eventName]);
    if (!settings.hooks[eventName].length) delete settings.hooks[eventName];
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  console.log("Restored Claude lifecycle hooks.");
}

export async function installClaudeWrapper() {
  mkdirSync(DATA_DIR, { recursive: true });
  const shim = resolveClaudeShim();
  if (!shim) throw new Error("Could not find claude on PATH.");

  const current = readFileIfText(shim);
  if (current.includes(CLAUDE_MARKER)) {
    console.log(`Claude wrapper already installed at ${shim}`);
    return;
  }

  const meta = backupClaudeShim(shim);
  replaceFile(shim, renderClaudeWrapper(meta.execPath));
  console.log(`Installed Claude wrapper at ${shim}`);
  console.log(`Original Claude executable: ${meta.execPath}`);
}

export async function restoreClaudeWrapper() {
  if (!existsSync(CLAUDE_SHIM_BACKUP)) return console.log("No Claude wrapper backup found.");
  const meta = JSON.parse(readFileSync(CLAUDE_SHIM_BACKUP, "utf8"));
  if (existsSync(meta.shim)) unlinkSync(meta.shim);

  if (meta.type === "symlink") {
    symlinkSync(meta.target, meta.shim);
  } else if (meta.type === "file" && meta.backup && existsSync(meta.backup)) {
    copyFileSync(meta.backup, meta.shim);
    chmodSync(meta.shim, 0o755);
    rmSync(meta.backup);
  } else {
    throw new Error("Claude wrapper backup is incomplete.");
  }

  rmSync(CLAUDE_SHIM_BACKUP);
  console.log(`Restored Claude shim at ${meta.shim}`);
}

export async function installCodexHooks() {
  mkdirSync(path.dirname(CODEX_HOOKS), { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });

  const existing = existsSync(CODEX_HOOKS)
    ? readFileSync(CODEX_HOOKS, "utf8")
    : "{\n}\n";
  const config = JSON.parse(existing);
  if (!existsSync(CODEX_HOOKS_BACKUP)) writeFileSync(CODEX_HOOKS_BACKUP, existing, "utf8");

  const command = `${resolveAgentScreensaverCommand()} hook codex`;
  config.hooks = config.hooks || {};
  addCodexHook(config.hooks, "UserPromptSubmit", null, command, "Starting Agent Screensaver");
  addCodexHook(config.hooks, "PreToolUse", "*", command, "Agent Screensaver: tool running");
  addCodexHook(config.hooks, "PostToolUse", "*", command, "Agent Screensaver: tool finished");
  addCodexHook(config.hooks, "PermissionRequest", "*", command, "Agent Screensaver: waiting on you");
  addCodexHook(config.hooks, "SubagentStart", null, command, "Agent Screensaver: subagent started");
  addCodexHook(config.hooks, "SubagentStop", null, command, "Agent Screensaver: subagent finished");
  addCodexHook(config.hooks, "Stop", null, command, "Agent Screensaver: complete");

  writeFileSync(CODEX_HOOKS, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  console.log(`Installed Codex lifecycle hooks at ${CODEX_HOOKS}`);
  console.log("Open Codex once and choose `Trust all and continue`, or run `/hooks`, before hooks can fire.");
}

export async function restoreCodexHooks() {
  if (!existsSync(CODEX_HOOKS)) return console.log("No Codex hooks found.");
  const config = JSON.parse(readFileSync(CODEX_HOOKS, "utf8"));
  for (const eventName of Object.keys(config.hooks || {})) {
    config.hooks[eventName] = withoutAgentScreensaverHooks(config.hooks[eventName]);
    if (!config.hooks[eventName].length) delete config.hooks[eventName];
  }
  if (config.hooks && !Object.keys(config.hooks).length) delete config.hooks;
  writeFileSync(CODEX_HOOKS, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  console.log("Restored Codex lifecycle hooks.");
}

export async function installCodexWrapper() {
  mkdirSync(DATA_DIR, { recursive: true });
  const shim = resolveCodexShim();
  if (!shim) throw new Error("Could not find codex on PATH.");
  const realShim = resolveRealPath(shim);
  const current = readFileSync(realShim, "utf8");
  if (current.includes(CODEX_MARKER)) {
    console.log(`Codex wrapper already installed at ${realShim}`);
    return;
  }

  if (!current.includes("@openai/codex") && !current.includes("codex")) {
    throw new Error(`Refusing to wrap ${realShim}; it does not look like a Codex shim.`);
  }

  const backup = codexBackupPath(realShim);
  if (!existsSync(backup)) copyFileSync(realShim, backup);
  const wrapper = renderCodexWrapper(backup);
  writeFileSync(realShim, wrapper, "utf8");
  chmodSync(realShim, 0o755);
  console.log(`Installed Codex wrapper at ${realShim}`);
  console.log(`Backup: ${backup}`);
}

export async function restoreCodexWrapper() {
  const shim = resolveCodexShim();
  if (!shim) return console.log("Could not find codex on PATH.");
  const realShim = resolveRealPath(shim);
  const backup = codexBackupPath(realShim);
  const legacyBackup = `${realShim}.agent-screensaver-orig`;
  const backupToUse = existsSync(backup) ? backup : legacyBackup;
  if (!existsSync(backupToUse)) return console.log("No Codex wrapper backup found.");
  copyFileSync(backupToUse, realShim);
  chmodSync(realShim, 0o755);
  rmSync(backupToUse);
  console.log(`Restored Codex shim at ${realShim}`);
}

export async function renderStatusLine(input = {}) {
  const state = readCurrentState();
  const repo = input.workspace?.repo?.name || input.workspace?.current_dir?.split(path.sep).pop() || input.cwd?.split(path.sep).pop() || "agent";
  const model = input.model?.display_name || input.model?.id || "Claude";
  const url = "http://127.0.0.1:4555";
  const status = `${renderNyanStatusLine(state)} · ${repo} · ${model}`;
  const linked = hyperlink(url, status);
  process.stdout.write(linked);

  const prev = readPrevStatusLine();
  if (prev?.command && !prev.command.includes("agent-screensaver statusline")) {
    const chained = spawnSync(prev.command, {
      input: JSON.stringify(input),
      shell: true,
      encoding: "utf8",
      timeout: 1500
    });
    const out = (chained.stdout || "").trim();
    if (out) process.stdout.write(`\n${out}`);
  }
}

function readPrevStatusLine() {
  try {
    return JSON.parse(readFileSync(CLAUDE_PREV, "utf8")).statusLine;
  } catch {
    return null;
  }
}

function addCodexHook(hooks, eventName, matcher, command, statusMessage) {
  hooks[eventName] = withoutAgentScreensaverHooks(hooks[eventName]);
  const entry = {
    hooks: [{ type: "command", command, statusMessage }]
  };
  if (matcher) entry.matcher = matcher;
  hooks[eventName].unshift(entry);
}

function withoutAgentScreensaverHooks(entries = []) {
  if (!Array.isArray(entries)) return [];
  const cleaned = [];
  for (const entry of entries) {
    const subhooks = Array.isArray(entry.hooks)
      ? entry.hooks.filter((hook) => !String(hook.command || "").includes("agent-screensaver hook"))
      : [];
    if (subhooks.length) cleaned.push({ ...entry, hooks: subhooks });
  }
  return cleaned;
}

function readCurrentState() {
  try {
    const result = spawnSync("curl", ["-s", "http://127.0.0.1:4555/api/state"], {
      encoding: "utf8",
      timeout: 350
    });
    return JSON.parse(result.stdout || "{}");
  } catch {
    return { state: "idle" };
  }
}

function iconForState(state) {
  return {
    idle: "🌈",
    thinking: "🧠",
    working: "🚀",
    blocked: "🛑",
    success: "✅",
    failed: "💥"
  }[state] || "🌈";
}

function hyperlink(url, label) {
  const esc = "\u001b";
  return `${esc}]8;;${url}${esc}\\${label}${esc}]8;;${esc}\\`;
}

function resolveCodexShim() {
  const found = spawnSync("sh", ["-lc", "command -v codex"], {
    encoding: "utf8"
  }).stdout.trim();
  return found || (existsSync(CODEX_LINK) ? CODEX_LINK : "");
}

function resolveClaudeShim() {
  return spawnSync("sh", ["-lc", "command -v claude"], {
    encoding: "utf8"
  }).stdout.trim();
}

function resolveAgentScreensaverCommand() {
  const found = spawnSync("sh", ["-lc", "command -v agent-screensaver"], {
    encoding: "utf8"
  }).stdout.trim();
  return found || "agent-screensaver";
}

function resolveRealPath(file) {
  try {
    const stat = lstatSync(file);
    return stat.isSymbolicLink() ? realpathSync(file) : file;
  } catch {
    return file;
  }
}

function codexBackupPath(realShim) {
  if (realShim.endsWith(".js")) {
    return `${realShim.slice(0, -3)}.agent-screensaver-orig.js`;
  }
  return `${realShim}.agent-screensaver-orig`;
}

function backupClaudeShim(shim) {
  if (existsSync(CLAUDE_SHIM_BACKUP)) {
    return JSON.parse(readFileSync(CLAUDE_SHIM_BACKUP, "utf8"));
  }

  const stat = lstatSync(shim);
  let meta;
  if (stat.isSymbolicLink()) {
    const target = readlinkSync(shim);
    meta = {
      type: "symlink",
      shim,
      target,
      execPath: resolveSymlinkTarget(shim, target),
      backedUpAt: new Date().toISOString()
    };
  } else {
    const backup = claudeBackupPath(shim);
    copyFileSync(shim, backup);
    meta = {
      type: "file",
      shim,
      backup,
      execPath: backup,
      backedUpAt: new Date().toISOString()
    };
  }

  writeFileSync(CLAUDE_SHIM_BACKUP, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  return meta;
}

function resolveSymlinkTarget(shim, target) {
  return path.isAbsolute(target) ? target : path.resolve(path.dirname(shim), target);
}

function claudeBackupPath(shim) {
  return `${shim}.agent-screensaver-orig`;
}

function readFileIfText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function replaceFile(file, contents) {
  if (existsSync(file)) unlinkSync(file);
  writeFileSync(file, contents, "utf8");
  chmodSync(file, 0o755);
}

function renderClaudeWrapper(backup) {
  return `#!/bin/sh
# ===== ${CLAUDE_MARKER} =====
# Reversible Agent Screensaver wrapper around the Claude Code CLI shim.
if [ "$AGENT_SCREENSAVER_VERBOSE" = "1" ]; then
  printf '\\n  Agent Screensaver armed for Claude.\\n\\n'
fi
exec agent-screensaver claude-wrapper ${JSON.stringify(backup)} "$@"
`;
}

function renderCodexWrapper(backup) {
  return `#!/bin/sh
# ===== ${CODEX_MARKER} =====
# Reversible Agent Screensaver wrapper around the Codex CLI shim.
if [ "$AGENT_SCREENSAVER_VERBOSE" = "1" ]; then
  printf '\\n  Agent Screensaver armed.\\n\\n'
fi
exec agent-screensaver codex-wrapper ${JSON.stringify(backup)} "$@"
`;
}
