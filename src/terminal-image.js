import { existsSync, readFileSync } from "node:fs";

const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const CYAN = "\x1b[36m";

export function canRenderInlineGif({ env = process.env, gifPath = "" } = {}) {
  return Boolean(gifPath && existsSync(gifPath) && env.TERM_PROGRAM === "iTerm.app");
}

export function renderInlineGifScreen({ message, source, gifName, gifPath }) {
  const image = renderITerm2Image(gifPath);
  return [
    `${BOLD}${CYAN}Agent Screensaver${RESET} ${DIM}${source}${RESET}`,
    `${BOLD}${message}${RESET}`,
    "",
    `${BOLD}${CYAN}Custom GIF active${RESET} ${DIM}${gifName || "Uploaded GIF"}${RESET}`,
    "",
    image,
    "",
    `${DIM}Playing the uploaded GIF through iTerm2 inline images.${RESET}`
  ].join("\n");
}

function renderITerm2Image(gifPath) {
  const data = readFileSync(gifPath).toString("base64");
  return `\x1b]1337;File=inline=1;width=52ch;preserveAspectRatio=1:${data}\x07`;
}
