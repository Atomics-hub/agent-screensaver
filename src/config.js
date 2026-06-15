import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const DATA_DIR = path.join(os.homedir(), ".agent-screensaver");
export const GIF_DIR = path.join(DATA_DIR, "gifs");
export const CONFIG_FILE = path.join(DATA_DIR, "config.json");
export const DEFAULT_GIF = "https://media.giphy.com/media/sIIhZliB2McAo/giphy.gif";
export const DEFAULT_RENDER_MODE = "compact";
export const RENDER_MODES = new Set(["compact", "full"]);

export function ensureDataDirs() {
  mkdirSync(GIF_DIR, { recursive: true });
}

export function readConfig() {
  ensureDataDirs();
  try {
    return normalizeConfig(JSON.parse(readFileSync(CONFIG_FILE, "utf8")));
  } catch {
    return defaultConfig();
  }
}

export function writeConfig(config) {
  ensureDataDirs();
  const next = normalizeConfig(config);
  writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}

export function setGif(input) {
  const value = String(input || "").trim();
  if (!value) throw new Error("Usage: agent-screensaver gif set <gif-url-or-file>");

  if (/^https?:\/\//i.test(value)) {
    return writeConfig({
      ...readConfig(),
      gifUrl: value,
      gifName: labelForGif(value),
      updatedAt: new Date().toISOString()
    });
  }

  if (value.startsWith("/user-gifs/")) {
    return writeConfig({
      ...readConfig(),
      gifUrl: value,
      gifName: decodeURIComponent(value.replace("/user-gifs/", "")),
      updatedAt: new Date().toISOString()
    });
  }

  const sourcePath = expandHome(value);
  if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) {
    throw new Error(`GIF file not found: ${value}`);
  }
  if (path.extname(sourcePath).toLowerCase() !== ".gif") {
    throw new Error("Only .gif files are supported in v0.");
  }

  ensureDataDirs();
  const safeName = uniqueGifName(sanitizeName(path.basename(sourcePath)));
  copyFileSync(sourcePath, path.join(GIF_DIR, safeName));
  return writeConfig({
    ...readConfig(),
    gifUrl: `/user-gifs/${encodeURIComponent(safeName)}`,
    gifName: safeName,
    updatedAt: new Date().toISOString()
  });
}

export function resetGif() {
  const current = readConfig();
  return writeConfig({ ...defaultConfig(), renderMode: current.renderMode });
}

export function setRenderMode(mode) {
  const value = String(mode || "").trim().toLowerCase();
  if (!RENDER_MODES.has(value)) {
    throw new Error("Usage: agent-screensaver mode set <compact|full>");
  }
  return writeConfig({
    ...readConfig(),
    renderMode: value,
    updatedAt: new Date().toISOString()
  });
}

export function saveUploadedGif(name, dataUrl) {
  if (!String(dataUrl || "").startsWith("data:image/gif")) {
    throw new Error("Only GIF uploads are supported in v0.");
  }
  ensureDataDirs();
  const safeName = uniqueGifName(sanitizeName(name || `custom-${Date.now()}.gif`));
  const base64 = String(dataUrl).split(",")[1] || "";
  writeFileSync(path.join(GIF_DIR, safeName), Buffer.from(base64, "base64"));
  const config = writeConfig({
    ...readConfig(),
    gifUrl: `/user-gifs/${encodeURIComponent(safeName)}`,
    gifName: safeName,
    updatedAt: new Date().toISOString()
  });
  return {
    gif: { name: safeName, url: config.gifUrl },
    config
  };
}

export function listGifs() {
  ensureDataDirs();
  const files = safeReadGifDir();
  const custom = files
    .filter((entry) => entry.isFile?.() && entry.name.toLowerCase().endsWith(".gif"))
    .map((entry) => ({
      name: entry.name,
      url: `/user-gifs/${encodeURIComponent(entry.name)}`
    }));
  return {
    current: readConfig(),
    builtIn: [{ name: "Classic Nyan", url: DEFAULT_GIF }],
    custom
  };
}

export function isClassicGif(config = readConfig()) {
  return normalizeConfig(config).gifUrl === DEFAULT_GIF;
}

export function resolveUserGifPath(gifUrl = readConfig().gifUrl) {
  const value = String(gifUrl || "").trim();
  if (!value.startsWith("/user-gifs/")) return "";
  const name = sanitizeName(decodeURIComponent(value.replace("/user-gifs/", "")));
  const filePath = path.join(GIF_DIR, name);
  return existsSync(filePath) ? filePath : "";
}

function safeReadGifDir() {
  try {
    return readdirSync(GIF_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
}

function defaultConfig() {
  return {
    gifUrl: DEFAULT_GIF,
    gifName: "Classic Nyan",
    renderMode: DEFAULT_RENDER_MODE,
    updatedAt: new Date().toISOString()
  };
}

function normalizeConfig(config = {}) {
  const gifUrl = String(config.gifUrl || "").trim() || DEFAULT_GIF;
  const renderMode = RENDER_MODES.has(String(config.renderMode || "").toLowerCase())
    ? String(config.renderMode).toLowerCase()
    : DEFAULT_RENDER_MODE;
  return {
    gifUrl,
    gifName: String(config.gifName || "").trim() || labelForGif(gifUrl),
    renderMode,
    updatedAt: config.updatedAt || new Date().toISOString()
  };
}

function uniqueGifName(name) {
  const parsed = path.parse(name);
  let candidate = name;
  let counter = 1;
  while (existsSync(path.join(GIF_DIR, candidate))) {
    candidate = `${parsed.name}-${counter}${parsed.ext || ".gif"}`;
    counter += 1;
  }
  return candidate;
}

function sanitizeName(name) {
  const cleaned = String(name).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 120);
  return cleaned.toLowerCase().endsWith(".gif") ? cleaned : `${cleaned}.gif`;
}

function expandHome(value) {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return path.resolve(value);
}

function labelForGif(value) {
  try {
    const url = new URL(value);
    return path.basename(url.pathname) || "Remote GIF";
  } catch {
    return path.basename(value) || "Custom GIF";
  }
}
