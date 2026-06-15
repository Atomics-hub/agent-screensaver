import { spawn } from "node:child_process";
import { request } from "node:http";
import process from "node:process";
import { existsSync, mkdirSync, openSync, closeSync } from "node:fs";
import path from "node:path";
import { startServer } from "./server.js";
import { DATA_DIR, listGifs, readConfig, resetGif, resolveUserGifPath, setGif, setRenderMode } from "./config.js";
import { appendHookLog, mapHookInput, readStdinJson } from "./hooks.js";
import { clearLine, clearScreen, hideCursor, renderCompactLine, renderScreensaverScreen, showCursor } from "./nyan.js";
import { canRenderInlineGif, renderInlineGifScreen } from "./terminal-image.js";
import {
  installClaudeHooks,
  installClaudeTerminal,
  installClaudeWrapper,
  installCodexHooks,
  installCodexWrapper,
  restoreClaudeHooks,
  restoreClaudeTerminal,
  restoreClaudeWrapper,
  restoreCodexHooks,
  restoreCodexWrapper,
  renderStatusLine
} from "./install.js";

const DEFAULT_PORT = 4555;
let didAttemptAutoStart = false;

export async function main(args) {
  const [command = "help", ...rest] = args;
  if (command === "start") {
    const port = numberFlag(rest, "--port", DEFAULT_PORT);
    const shouldOpen = rest.includes("--open");
    const server = await startServer({ port });
    console.log(`Agent Screensaver running at ${server.url}`);
    if (shouldOpen) openUrl(server.url);
    return;
  }

  if (command === "event") {
    const state = rest[0] || "working";
    const message = stringFlag(rest, "--message") || rest.slice(1).join(" ") || "";
    await postEvent({ state, source: "cli", message, raw: { argv: rest } });
    return;
  }

  if (command === "gif") {
    await handleGifCommand(rest);
    return;
  }

  if (command === "mode") {
    await handleModeCommand(rest);
    return;
  }

  if (command === "nyan") {
    renderNyanPreview(rest);
    return;
  }

  if (command === "codex-wrapper") {
    await runCodexWrapper(rest);
    return;
  }

  if (command === "claude-wrapper") {
    await runClaudeWrapper(rest);
    return;
  }

  if (command === "hook") {
    const adapter = rest[0] || "generic";
    const input = await readStdinJson();
    const event = mapHookInput(adapter, input);
    appendHookLog(event);
    await postEvent(event);
    return;
  }

  if (command === "statusline") {
    const input = await readStdinJson();
    await renderStatusLine(input);
    return;
  }

  if (command === "install") {
    const target = rest[0] || "all";
    if (target === "claude-terminal" || target === "all") await installClaudeTerminal();
    if (target === "claude-hooks" || target === "all") await installClaudeHooks();
    if (target === "claude-wrapper" || target === "all") await installClaudeWrapper();
    if (target === "codex-hooks" || target === "all") await installCodexHooks();
    if (target === "codex-wrapper" || target === "all") await installCodexWrapper();
    return;
  }

  if (command === "restore") {
    const target = rest[0] || "all";
    if (target === "claude-terminal" || target === "all") await restoreClaudeTerminal();
    if (target === "claude-hooks" || target === "all") await restoreClaudeHooks();
    if (target === "claude-wrapper" || target === "all") await restoreClaudeWrapper();
    if (target === "codex-hooks" || target === "all") await restoreCodexHooks();
    if (target === "codex-wrapper" || target === "all") await restoreCodexWrapper();
    return;
  }

  if (command === "smoke") {
    await smoke();
    return;
  }

  printHelp();
}

function printHelp() {
  console.log(`agent-screensaver

Usage:
  agent-screensaver install all
  agent-screensaver start [--open] [--port 4555]
  agent-screensaver event working --message "Claude is cooking"
  agent-screensaver nyan --message "Codex is thinking"
  agent-screensaver gif current
  agent-screensaver gif list
  agent-screensaver gif set <gif-url-or-file>
  agent-screensaver gif upload <gif-file>
  agent-screensaver gif reset
  agent-screensaver mode current
  agent-screensaver mode set <compact|full>
  agent-screensaver hook claude < hook-event.json
  agent-screensaver hook codex < hook-event.json
  agent-screensaver statusline < claude-statusline.json
  agent-screensaver install claude-terminal
  agent-screensaver install claude-hooks
  agent-screensaver install claude-wrapper
  agent-screensaver install codex-hooks
  agent-screensaver install codex-wrapper
  agent-screensaver restore all
  agent-screensaver smoke

States:
  idle, thinking, working, blocked, success, failed

Notes:
  Hooks auto-start the local sidecar on 127.0.0.1:4555. The browser is only
  the debug/settings room for custom GIFs and video capture.
`);
}

function renderNyanPreview(args) {
  const message = stringFlag(args, "--message") || "Agent is thinking";
  const frames = Number(stringFlag(args, "--frames") || 1);
  const mode = stringFlag(args, "--mode") || currentRenderMode();
  const config = { ...readConfig(), renderMode: mode };
  for (let frame = 0; frame < Math.max(1, frames); frame += 1) {
    if (mode === "compact") {
      process.stdout.write(`${renderCompactLine({ frame, message, source: "preview", config })}\n`);
    } else {
      process.stdout.write(`${clearScreen()}${renderScreensaverScreen({ frame, message, source: "preview", config })}\n`);
    }
  }
}

async function runCodexWrapper(args) {
  const [backup, ...codexArgs] = args;
  if (!backup) throw new Error("codex-wrapper requires the original Codex shim path.");

  await postEvent({ state: "thinking", source: "cli", message: "Codex launched", raw: { argv: codexArgs } });

  const forceAnimation = process.env.AGENT_SCREENSAVER_FORCE_ANIMATION === "1";
  const shouldAnimate = codexArgs[0] === "exec"
    && (process.stdout.isTTY || forceAnimation)
    && process.env.AGENT_SCREENSAVER_NO_ANIMATION !== "1";
  if (!shouldAnimate) {
    const code = await spawnPassthrough(backup, codexArgs);
    process.exitCode = code;
    return;
  }

  const code = await spawnWithScreensaver(backup, codexArgs, {
    source: "Codex CLI",
    message: "Codex is thinking"
  });
  process.exitCode = code;
}

async function runClaudeWrapper(args) {
  const [backup, ...claudeArgs] = args;
  if (!backup) throw new Error("claude-wrapper requires the original Claude binary path.");

  await postEvent({ state: "thinking", source: "Claude Code", message: "Claude launched", raw: { argv: claudeArgs } });

  const isPrintMode = claudeArgs.includes("-p") || claudeArgs.includes("--print");
  const forceAnimation = process.env.AGENT_SCREENSAVER_FORCE_ANIMATION === "1";
  const shouldAnimate = (isPrintMode || forceAnimation)
    && (process.stdout.isTTY || forceAnimation)
    && process.env.AGENT_SCREENSAVER_NO_ANIMATION !== "1";
  if (!shouldAnimate) {
    const code = await spawnPassthrough(backup, claudeArgs);
    process.exitCode = code;
    return;
  }

  const code = await spawnWithScreensaver(backup, claudeArgs, {
    source: "Claude Code",
    message: "Claude is thinking"
  });
  process.exitCode = code;
}

async function handleGifCommand(args) {
  const [subcommand = "current", ...rest] = args;
  if (subcommand === "current") {
    const config = readConfig();
    console.log(`${config.gifName}: ${config.gifUrl}`);
    return;
  }
  if (subcommand === "list") {
    const gifs = listGifs();
    console.log(`Current: ${gifs.current.gifName} (${gifs.current.gifUrl})`);
    console.log("Built in:");
    for (const gif of gifs.builtIn) console.log(`  - ${gif.name}: ${gif.url}`);
    if (gifs.custom.length) {
      console.log("Custom:");
      for (const gif of gifs.custom) console.log(`  - ${gif.name}: ${gif.url}`);
    } else {
      console.log("Custom: none yet");
    }
    return;
  }
  if (subcommand === "set" || subcommand === "upload") {
    const config = setGif(rest.join(" "));
    await postEvent({
      state: "working",
      source: "gif settings",
      message: `GIF set to ${config.gifName}`,
      gifUrl: config.gifUrl
    });
    console.log(`GIF set: ${config.gifUrl}`);
    return;
  }
  if (subcommand === "reset") {
    const config = resetGif();
    await postEvent({
      state: "idle",
      source: "gif settings",
      message: "GIF reset to Classic Nyan.",
      gifUrl: config.gifUrl
    });
    console.log(`GIF reset: ${config.gifUrl}`);
    return;
  }
  throw new Error(`Unknown gif command: ${subcommand}`);
}

async function handleModeCommand(args) {
  const [subcommand = "current", ...rest] = args;
  if (subcommand === "current") {
    const config = readConfig();
    console.log(config.renderMode);
    return;
  }
  if (subcommand === "set") {
    const config = setRenderMode(rest[0]);
    await postEvent({
      state: "idle",
      source: "mode settings",
      message: `Render mode set to ${config.renderMode}`,
      gifUrl: config.gifUrl
    });
    console.log(`Render mode set: ${config.renderMode}`);
    return;
  }
  throw new Error(`Unknown mode command: ${subcommand}`);
}

function numberFlag(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1 || !args[index + 1]) return fallback;
  const parsed = Number(args[index + 1]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stringFlag(args, name) {
  const index = args.indexOf(name);
  if (index === -1 || !args[index + 1]) return "";
  return args[index + 1];
}

function openUrl(url) {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}

function spawnPassthrough(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("close", (code) => resolve(code ?? 0));
  });
}

function spawnWithScreensaver(command, args, { source, message }) {
  return new Promise((resolve) => {
    const stdout = [];
    const stderr = [];
    const child = spawn(command, args, { stdio: ["inherit", "pipe", "pipe"] });
    const config = { ...readConfig(), renderMode: currentRenderMode() };
    const gifPath = resolveUserGifPath(config.gifUrl);
    const mode = config.renderMode;
    const shouldUseInlineGif = mode === "full" && canRenderInlineGif({ gifPath });
    let frame = 0;
    let timer;

    const renderCompact = () => {
      process.stdout.write(`${hideCursor()}${clearLine()}${renderCompactLine({
        frame,
        message,
        source,
        config
      })}`);
      frame += 1;
    };

    const renderFull = () => {
      process.stdout.write(`${clearScreen()}${hideCursor()}${renderScreensaverScreen({
        frame,
        message,
        source,
        config
      })}`);
      frame += 1;
    };

    if (shouldUseInlineGif) {
      process.stdout.write(`${clearScreen()}${hideCursor()}${renderInlineGifScreen({
        message,
        source,
        gifName: config.gifName,
        gifPath
      })}`);
      timer = setInterval(() => {}, 1000);
    } else if (mode === "compact") {
      renderCompact();
      timer = setInterval(renderCompact, 120);
    } else {
      renderFull();
      timer = setInterval(renderFull, 120);
    }

    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));

    const restore = () => {
      clearInterval(timer);
      if (mode === "compact") process.stdout.write(`${clearLine()}${showCursor()}`);
      else process.stdout.write(`${clearScreen()}${showCursor()}`);
    };

    process.once("SIGINT", () => {
      restore();
      child.kill("SIGINT");
    });

    child.on("close", (code) => {
      restore();
      if (stdout.length) process.stdout.write(Buffer.concat(stdout));
      if (stderr.length) process.stderr.write(Buffer.concat(stderr));
      resolve(code ?? 0);
    });
  });
}

function currentRenderMode() {
  const envMode = String(process.env.AGENT_SCREENSAVER_MODE || "").toLowerCase();
  if (envMode === "compact" || envMode === "full") return envMode;
  return readConfig().renderMode || "compact";
}

async function postEvent(event) {
  const port = Number(process.env.AGENT_SCREENSAVER_PORT || DEFAULT_PORT);
  await ensureServer(port);
  const body = JSON.stringify(event);
  await new Promise((resolve) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/event",
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body)
        }
      },
      (res) => {
        res.resume();
        res.on("end", resolve);
      }
    );
    req.on("error", () => resolve());
    req.end(body);
  });
}

async function ensureServer(port) {
  if (didAttemptAutoStart || process.env.AGENT_SCREENSAVER_NO_AUTOSTART === "1") return;
  didAttemptAutoStart = true;
  if (await isServerReachable(port)) return;

  mkdirSync(DATA_DIR, { recursive: true });
  const logPath = path.join(DATA_DIR, "server.log");
  const stdout = openSync(logPath, "a");
  const stderr = openSync(logPath, "a");
  const currentBin = process.argv[1];
  const hasCurrentBin = currentBin && existsSync(currentBin);
  const command = hasCurrentBin ? process.execPath : "agent-screensaver";
  const args = hasCurrentBin
    ? [currentBin, "start", "--port", String(port)]
    : ["start", "--port", String(port)];

  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: ["ignore", stdout, stderr],
      env: { ...process.env, AGENT_SCREENSAVER_NO_AUTOSTART: "1" }
    });
    child.unref();
  } catch {
    // Hooks should never fail because the sidecar could not auto-start.
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (await isServerReachable(port)) return;
    await delay(120);
  }
}

function isServerReachable(port) {
  return new Promise((resolve) => {
    const req = request({ hostname: "127.0.0.1", port, path: "/api/state", method: "GET", timeout: 250 }, (res) => {
      res.resume();
      res.on("end", () => resolve(true));
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function smoke() {
  const server = await startServer({ port: 0 });
  const sampleEvents = [
    { state: "thinking", source: "smoke", message: "Agent is thinking" },
    { state: "working", source: "smoke", message: "Tool call running" },
    { state: "success", source: "smoke", message: "Done. Tests passed." }
  ];
  for (const event of sampleEvents) {
    await postJson(server.port, "/api/event", event);
  }
  const state = await getJson(server.port, "/api/state");
  if (state.state !== "success") {
    throw new Error(`Smoke failed: expected success, got ${state.state}`);
  }
  await server.close();
  console.log("Smoke passed.");
}

function postJson(port, path, payload) {
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body)
        }
      },
      (res) => {
        res.resume();
        res.on("end", resolve);
      }
    );
    req.on("error", reject);
    req.end(body);
  });
}

function getJson(port, path) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, method: "GET" }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))));
    });
    req.on("error", reject);
    req.end();
  });
}
