import { DEFAULT_GIF } from "./config.js";

const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const CYAN = "\x1b[36m";

const PALETTE = {
  K: [16, 16, 24],
  C: [184, 187, 204],
  c: [139, 143, 162],
  F: [255, 156, 214],
  P: [238, 176, 112],
  W: [248, 244, 235],
  E: [12, 12, 16],
  N: [255, 112, 156],
  M: [124, 44, 84],
  R: [255, 72, 88],
  O: [255, 164, 68],
  Y: [255, 230, 80],
  G: [86, 235, 112],
  B: [86, 206, 255],
  V: [178, 106, 255],
  S: [116, 78, 255],
  L: [255, 255, 255]
};

const RAINBOW = ["R", "O", "Y", "G", "B", "V"];
const SPRITE_WIDTH = 40;
const SPRITE_HEIGHT = 14;

export function renderScreensaverScreen({
  frame = 0,
  message = "Agent is thinking",
  source = "Agent Screensaver",
  config = {}
} = {}) {
  if (String(config.gifUrl || DEFAULT_GIF) !== DEFAULT_GIF) {
    return renderCustomGifScreen({ frame, message, source, config });
  }
  return renderNyanScreen({ frame, message, source });
}

export function renderCompactLine({
  frame = 0,
  message = "Agent is thinking",
  source = "Agent Screensaver",
  config = {}
} = {}) {
  const gifName = String(config.gifName || "Classic Nyan");
  const isClassic = String(config.gifUrl || DEFAULT_GIF) === DEFAULT_GIF;
  const rainbow = renderCompactRainbow(frame);
  const cat = renderCompactCat(frame);
  const label = isClassic ? `${rainbow} ${cat}` : `${rainbow} GIF:${gifName.slice(0, 24)}`;
  return `${label} ${BOLD}${source}:${RESET} ${message}`;
}

export function renderNyanScreen({ frame = 0, message = "Agent is thinking", source = "Agent Screensaver" } = {}) {
  const sprite = buildNyanFrame(frame);
  const phase = frame % 12;
  const lines = renderHeader({ message, source });

  for (let y = 0; y < sprite.length; y += 1) {
    const trail = y >= 4 && y <= 9 ? rainbowTrail(y - 4, phase) : blankCells(36);
    lines.push(`${trail}${renderSpriteRow(sprite[y])}`);
  }

  return lines.join("\n");
}

export function renderNyanStatusLine(state = {}) {
  const frame = Math.floor(Date.now() / 180) % 4;
  const catFace = ["=^.^=", "=o.o=", "=^.^=", "=-.-="][frame];
  const rainbow = RAINBOW.map((token) => fg(token, "█")).join("");
  const status = state.state || "idle";
  return `${rainbow} ${catFace} ${BOLD}Agent Screensaver:${RESET} ${status}`;
}

export function clearScreen() {
  return "\x1b[2J\x1b[H";
}

export function clearLine() {
  return "\r\x1b[2K";
}

export function hideCursor() {
  return "\x1b[?25l";
}

export function showCursor() {
  return "\x1b[?25h";
}

function renderCustomGifScreen({ frame, message, source, config }) {
  const name = String(config.gifName || "Custom GIF").slice(0, 46);
  const url = String(config.gifUrl || "").slice(0, 70);
  const lines = renderHeader({ message, source });
  lines.push("");
  lines.push(`${BOLD}${CYAN}Custom GIF active${RESET} ${DIM}${name}${RESET}`);
  if (url) lines.push(`${DIM}${url}${RESET}`);
  lines.push("");
  lines.push(...renderCustomGifPoster(frame));
  return lines.join("\n");
}

function renderHeader({ message, source }) {
  return [
    `${BOLD}${CYAN}Agent Screensaver${RESET} ${DIM}${source}${RESET}`,
    `${BOLD}${message}${RESET}`,
    ""
  ];
}

function renderCompactRainbow(frame) {
  const cells = 14;
  let out = "";
  for (let index = 0; index < cells; index += 1) {
    const token = RAINBOW[(index + frame) % RAINBOW.length];
    const value = index === frame % cells ? "▰" : "━";
    out += fg(token, value);
  }
  return out;
}

function renderCompactCat(frame) {
  return ["=^.^=", "=o.o=", "=-.-=", "=^.^="][frame % 4];
}

function renderCustomGifPoster(frame) {
  const width = 54;
  const height = 10;
  const phase = frame % (width + 12);
  const lines = [];
  lines.push(`${DIM}+${"-".repeat(width * 2)}+${RESET}`);

  for (let y = 0; y < height; y += 1) {
    let row = `${DIM}|${RESET}`;
    for (let x = 0; x < width; x += 1) {
      const ripple = (x + y * 3 + frame) % 18;
      const stripe = (x - phase + width + y) % width;
      if (stripe < 8 || ripple < 2) {
        row += bg(RAINBOW[(x + y + frame) % RAINBOW.length], "  ");
      } else if ((x + frame + y) % 11 === 0) {
        row += bg("L", "  ");
      } else {
        row += bg("K", "  ");
      }
    }
    row += `${DIM}|${RESET}`;
    lines.push(row);
  }

  lines.push(`${DIM}+${"-".repeat(width * 2)}+${RESET}`);
  lines.push(`${DIM}Animated terminal fallback. Browser/debug view plays the uploaded GIF exactly.${RESET}`);
  return lines;
}

function buildNyanFrame(frame) {
  const step = frame % 8;
  const bodyBob = [0, -1, -1, 0, 1, 1, 0, 0][step];
  const headBob = [0, -1, 0, 1, 1, 0, -1, 0][step];
  const legPose = step % 4;
  const tailPose = step % 4;
  const canvas = makeCanvas(SPRITE_WIDTH, SPRITE_HEIGHT);

  drawTail(canvas, 7, 7 + bodyBob, tailPose);
  drawBody(canvas, 9, 4 + bodyBob, step);
  drawHead(canvas, 24, 3 + headBob, step);
  drawConnector(canvas, 23, 4 + bodyBob, 3 + headBob);
  drawLegs(canvas, 11, 10 + bodyBob, legPose);
  drawHeadLegs(canvas, 27, 10 + headBob, legPose);

  return canvas.map((row) => row.join(""));
}

function drawTail(canvas, x, y, pose) {
  const lift = pose === 0 ? -1 : pose === 2 ? 1 : 0;
  paint(canvas, x - 3, y + lift, "KCCK");
  paint(canvas, x - 4, y + lift + 1, "KCCK");
}

function drawBody(canvas, x, y, step) {
  drawRect(canvas, x, y, 15, 7, "K");
  drawRect(canvas, x + 1, y + 1, 13, 5, "P");
  drawRect(canvas, x + 2, y + 2, 11, 3, "F");
  const sprinkles = [
    [x + 3, y + 2, "Y"],
    [x + 6, y + 3, "G"],
    [x + 9, y + 2, "B"],
    [x + 4, y + 4, "M"],
    [x + 8, y + 4, "S"],
    [x + 11, y + 3, "Y"]
  ];
  for (const [sx, sy, token] of sprinkles) {
    canvas[sy][sx + (step % 2)] = token;
  }
}

function drawHead(canvas, x, y, step) {
  const wink = step === 3 || step === 4;
  const mouth = step === 0 || step === 7 ? "N" : "M";
  paint(canvas, x + 1, y, "K.....K");
  paint(canvas, x, y + 1, "KCK...KCK");
  paint(canvas, x, y + 2, "KCCCCCCCK");
  paint(canvas, x, y + 3, `KCC${wink ? "C" : "E"}C${wink ? "C" : "E"}CCK`);
  paint(canvas, x, y + 4, "KCCCCCCCK");
  paint(canvas, x, y + 5, `KCCCC${mouth}CCK`);
  paint(canvas, x + 1, y + 6, "KCCCCCK");
  paint(canvas, x + 2, y + 7, "KCCCCK");
  paint(canvas, x + 3, y + 8, "KKKK");
}

function drawConnector(canvas, x, bodyY, headY) {
  const start = Math.min(bodyY + 2, headY + 3);
  const end = Math.max(bodyY + 5, headY + 6);
  for (let y = start; y <= end; y += 1) {
    paint(canvas, x, y, "KK");
  }
}

function drawLegs(canvas, x, y, pose) {
  const front = pose < 2 ? 0 : 1;
  const back = pose < 2 ? 1 : 0;
  paint(canvas, x, y + front, "KK");
  paint(canvas, x + 1, y + front + 1, "KK");
  paint(canvas, x + 8, y + back, "KK");
  paint(canvas, x + 9, y + back + 1, "KK");
}

function drawHeadLegs(canvas, x, y, pose) {
  const bob = pose % 2;
  paint(canvas, x, y + bob, "KK");
  paint(canvas, x + 5, y + 1 - bob, "KK");
}

function makeCanvas(width, height) {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => "."));
}

function drawRect(canvas, x, y, width, height, token) {
  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      set(canvas, x + col, y + row, token);
    }
  }
}

function paint(canvas, x, y, pattern) {
  for (let index = 0; index < pattern.length; index += 1) {
    const token = pattern[index];
    if (token !== ".") set(canvas, x + index, y, token);
  }
}

function set(canvas, x, y, token) {
  if (y < 0 || y >= canvas.length) return;
  if (x < 0 || x >= canvas[y].length) return;
  canvas[y][x] = token;
}

function rainbowTrail(row, phase) {
  const token = RAINBOW[row % RAINBOW.length];
  const pulse = (phase + row * 2) % 8;
  const spark = RAINBOW[(row + phase) % RAINBOW.length];
  const cells = 36 - pulse;
  return `${blankCells(pulse)}${bgCells(token, Math.max(0, cells - 3))}${bg(spark, "  ")}${bg("L", "  ")}${bg(spark, "  ")}`;
}

function renderSpriteRow(row) {
  let out = "";
  for (const token of row) {
    out += token === "." ? "  " : bg(token, "  ");
  }
  return out;
}

function blankCells(count) {
  return "  ".repeat(Math.max(0, count));
}

function bgCells(token, count) {
  return bg(token, "  ".repeat(Math.max(0, count)));
}

function bg(token, value) {
  const [r, g, b] = PALETTE[token] || PALETTE.K;
  return `\x1b[48;2;${r};${g};${b}m${value}${RESET}`;
}

function fg(token, value) {
  const [r, g, b] = PALETTE[token] || PALETTE.K;
  return `\x1b[38;2;${r};${g};${b}m${value}${RESET}`;
}
