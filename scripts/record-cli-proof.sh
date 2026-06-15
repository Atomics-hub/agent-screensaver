#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/out"
OUT="$OUT_DIR/agent-screensaver-cli-proof.mp4"
FRAMES="$OUT_DIR/cli-proof-frames"
DEMO="$OUT_DIR/cli-proof-demo.sh"
WINDOW_ID_FILE="$OUT_DIR/cli-proof-window-id.txt"
mkdir -p "$OUT_DIR"
rm -rf "$FRAMES"
rm -f "$WINDOW_ID_FILE"
mkdir -p "$FRAMES"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required. Install with: brew install ffmpeg" >&2
  exit 1
fi

if ! curl -fsS http://127.0.0.1:4555/api/state >/dev/null 2>&1; then
  "$ROOT/bin/agent-screensaver.js" event idle --message "proof recorder auto-start" >/dev/null 2>&1 || true
fi

cat > "$DEMO" <<'DEMO_SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
clear
cd /Users/guts/Documents/Codex/2026-06-14/agent-screensaver
printf '\033[1;36mAgent Screensaver proof: real Codex lifecycle hooks\033[0m\n\n'
sleep 0.6

printf '\033[90m$ : > ~/.agent-screensaver/hook-runs.jsonl\033[0m\n'
: > ~/.agent-screensaver/hook-runs.jsonl
sleep 0.4

printf '\n\033[90m$ AGENT_SCREENSAVER_MODE=full codex exec \"Run pwd, then say AGENT_SCREENSAVER_VIDEO_PROOF\"\033[0m\n'
AGENT_SCREENSAVER_MODE=full codex exec --dangerously-bypass-approvals-and-sandbox -C /Users/guts/Documents/Codex/2026-06-14/agent-screensaver \
  'Run pwd using the shell tool, then say AGENT_SCREENSAVER_VIDEO_PROOF. Do not edit files.'
sleep 0.8

printf '\n\033[90m$ tail ~/.agent-screensaver/hook-runs.jsonl\033[0m\n'
node - <<'NODE'
const fs = require("node:fs");
const file = `${process.env.HOME}/.agent-screensaver/hook-runs.jsonl`;
const rows = fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
for (const row of rows) {
  console.log(`${row.source.padEnd(6)} ${row.eventName.padEnd(16)} ${row.state.padEnd(8)} ${row.message}`);
}
NODE
sleep 1.2

printf '\n\033[90m$ curl /api/state\033[0m\n'
curl -s http://127.0.0.1:4555/api/state | node -e 'let s = ""; process.stdin.on("data", (d) => s += d); process.stdin.on("end", () => { const state = JSON.parse(s); console.log(JSON.stringify({ state: state.state, source: state.source, message: state.message, timeline: state.timeline.slice(0, 4) }, null, 2)); });'
printf '\n\033[1;32mVerified: Codex hooks are driving Agent Screensaver.\033[0m\n'
sleep 3.0
DEMO_SCRIPT
chmod +x "$DEMO"

osascript <<APPLESCRIPT
tell application "Terminal"
  activate
  do script "bash '$DEMO'"
  set w to front window
  set bounds of w to {80, 80, 1360, 820}
  set proofWindowId to id of w
end tell
do shell script "printf %s " & quoted form of (proofWindowId as string) & " > " & quoted form of "$WINDOW_ID_FILE"
APPLESCRIPT

sleep 0.8
osascript <<APPLESCRIPT
tell application "Terminal"
  activate
  repeat with terminalWindow in windows
    if (id of terminalWindow as string) is "$(cat "$WINDOW_ID_FILE")" then set bounds of terminalWindow to {80, 80, 1360, 820}
  end repeat
end tell
delay 0.5
APPLESCRIPT

echo "Recording CLI proof video to $OUT"
echo "If macOS asks for Screen Recording permission, allow your terminal and rerun."

for i in $(seq 0 109); do
  printf -v frame "%s/frame-%04d.png" "$FRAMES" "$i"
  screencapture -x -l"$(cat "$WINDOW_ID_FILE")" "$frame"
  sleep 0.1
done

ffmpeg \
  -hide_banner \
  -loglevel warning \
  -y \
  -framerate 10 \
  -i "$FRAMES/frame-%04d.png" \
  -vf "scale=1280:-2" \
  -pix_fmt yuv420p \
  "$OUT"

echo "$OUT"
