import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GIF, GIF_DIR, ensureDataDirs, listGifs, readConfig, saveUploadedGif, setGif, setRenderMode } from "./config.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const initialConfig = readConfig();

let currentState = {
  state: "idle",
  source: "agent-screensaver",
  message: "Waiting for an agent to start cooking.",
  gifUrl: initialConfig.gifUrl,
  renderMode: initialConfig.renderMode,
  updatedAt: new Date().toISOString(),
  timeline: []
};

const clients = new Set();

export async function startServer({ port = 4555 } = {}) {
  ensureDataDirs();
  const server = createServer(handleRequest);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const actualPort = server.address().port;
  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "OPTIONS") return empty(res, 204);
    if (req.method === "GET" && url.pathname === "/api/state") return json(res, currentState);
    if (req.method === "GET" && url.pathname === "/api/config") return json(res, readConfig());
    if (req.method === "GET" && url.pathname === "/api/gifs") return json(res, listGifs());
    if (req.method === "GET" && url.pathname === "/events") return sse(req, res);
    if (req.method === "POST" && url.pathname === "/api/event") return handleEvent(req, res);
    if (req.method === "POST" && url.pathname === "/api/gif") return handleGif(req, res);
    if (req.method === "POST" && url.pathname === "/api/mode") return handleMode(req, res);
    if (req.method === "POST" && url.pathname === "/api/upload") return handleUpload(req, res);
    if (req.method === "GET" && url.pathname.startsWith("/user-gifs/")) return handleUserGif(url, res);
    if (req.method === "GET") return staticFile(url.pathname, res);
    return text(res, "Not found", 404);
  } catch (error) {
    return text(res, error?.stack || String(error), 500);
  }
}

async function handleEvent(req, res) {
  const body = await readBody(req);
  const event = body ? JSON.parse(body) : {};
  const nextState = normalizeState(event);
  currentState = {
    ...currentState,
    ...nextState,
    updatedAt: new Date().toISOString(),
    timeline: [
      {
        state: nextState.state,
        source: nextState.source,
        message: nextState.message,
        at: new Date().toISOString()
      },
      ...currentState.timeline
    ].slice(0, 24)
  };
  broadcast(currentState);
  return json(res, { ok: true, state: currentState });
}

async function handleUpload(req, res) {
  const body = await readBody(req, 12 * 1024 * 1024);
  const upload = JSON.parse(body);
  try {
    const result = saveUploadedGif(upload.name, upload.dataUrl);
    currentState = {
      ...currentState,
      gifUrl: result.config.gifUrl,
      renderMode: result.config.renderMode,
      updatedAt: new Date().toISOString()
    };
    broadcast(currentState);
    return json(res, { ok: true, ...result });
  } catch (error) {
    return json(res, { ok: false, error: error.message || String(error) }, 400);
  }
}

async function handleGif(req, res) {
  const body = await readBody(req);
  const payload = body ? JSON.parse(body) : {};
  try {
    const config = setGif(payload.gifUrl || payload.url || payload.path);
    currentState = {
      ...currentState,
      gifUrl: config.gifUrl,
      renderMode: config.renderMode,
      updatedAt: new Date().toISOString()
    };
    broadcast(currentState);
    return json(res, { ok: true, config });
  } catch (error) {
    return json(res, { ok: false, error: error.message || String(error) }, 400);
  }
}

async function handleMode(req, res) {
  const body = await readBody(req);
  const payload = body ? JSON.parse(body) : {};
  try {
    const config = setRenderMode(payload.mode || payload.renderMode);
    currentState = {
      ...currentState,
      gifUrl: config.gifUrl,
      renderMode: config.renderMode,
      updatedAt: new Date().toISOString()
    };
    broadcast(currentState);
    return json(res, { ok: true, config });
  } catch (error) {
    return json(res, { ok: false, error: error.message || String(error) }, 400);
  }
}

function handleUserGif(url, res) {
  const name = sanitizeName(decodeURIComponent(url.pathname.replace("/user-gifs/", "")));
  const filePath = path.join(GIF_DIR, name);
  if (!existsSync(filePath)) return text(res, "Not found", 404);
  res.writeHead(200, withCors({ "content-type": "image/gif", "cache-control": "no-store" }));
  createReadStream(filePath).pipe(res);
}

function normalizeState(event) {
  const allowed = new Set(["idle", "thinking", "working", "blocked", "success", "failed"]);
  const state = allowed.has(event.state) ? event.state : "working";
  const config = readConfig();
  return {
    state,
    source: event.source || "agent",
    message: event.message || labelForState(state),
    gifUrl: event.gifUrl || config.gifUrl || currentState.gifUrl || DEFAULT_GIF,
    renderMode: event.renderMode || config.renderMode || currentState.renderMode || "compact"
  };
}

function labelForState(state) {
  return {
    idle: "Waiting for work.",
    thinking: "Agent is thinking.",
    working: "Agent is working.",
    blocked: "Agent needs attention.",
    success: "Agent finished.",
    failed: "Agent hit an error."
  }[state] || "Agent is working.";
}

function sse(_req, res) {
  res.writeHead(200, withCors({
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive"
  }));
  res.write(`data: ${JSON.stringify(currentState)}\n\n`);
  clients.add(res);
  res.on("close", () => clients.delete(res));
}

function broadcast(payload) {
  const line = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) client.write(line);
}

async function staticFile(urlPath, res) {
  const normalized = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.join(PUBLIC_DIR, path.normalize(normalized).replace(/^(\.\.[/\\])+/, ""));
  if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) return text(res, "Not found", 404);
  const ext = path.extname(filePath);
  const contentType = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  }[ext] || "application/octet-stream";
  res.writeHead(200, withCors({ "content-type": contentType, "cache-control": "no-store" }));
  res.end(await readFile(filePath));
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Request body too large"));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sanitizeName(name) {
  const cleaned = String(name).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 120);
  return cleaned.toLowerCase().endsWith(".gif") ? cleaned : `${cleaned}.gif`;
}

function json(res, payload, status = 200) {
  res.writeHead(status, withCors({ "content-type": "application/json; charset=utf-8" }));
  res.end(JSON.stringify(payload));
}

function text(res, payload, status = 200) {
  res.writeHead(status, withCors({ "content-type": "text/plain; charset=utf-8" }));
  res.end(payload);
}

function empty(res, status = 204) {
  res.writeHead(status, withCors({ "content-length": "0" }));
  res.end();
}

function withCors(headers = {}) {
  return {
    ...headers,
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type"
  };
}
