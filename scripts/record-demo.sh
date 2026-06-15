#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/out"
OUT="$OUT_DIR/agent-screensaver-demo.mp4"
FRAMES="$OUT_DIR/frames"
CHROME_PROFILE="$OUT_DIR/chrome-proof-profile"
mkdir -p "$OUT_DIR"
rm -rf "$FRAMES"
mkdir -p "$FRAMES"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required. Install with: brew install ffmpeg" >&2
  exit 1
fi

if ! curl -fsS http://127.0.0.1:4555/api/state >/dev/null 2>&1; then
  echo "Start the server first: agent-screensaver start --open --port 4555" >&2
  exit 1
fi

rm -rf "$CHROME_PROFILE"
open -na "Google Chrome" --args \
  --user-data-dir="$CHROME_PROFILE" \
  --new-window "http://127.0.0.1:4555" \
  --window-size=1280,800 \
  --window-position=80,80

sleep 1
osascript <<'APPLESCRIPT'
tell application "Google Chrome"
  activate
  if (exists front window) then set bounds of front window to {80, 80, 1360, 880}
end tell
APPLESCRIPT

sleep 2

(
  sleep 0.5
  : > "$HOME/.agent-screensaver/hook-runs.jsonl"
  codex exec --dangerously-bypass-approvals-and-sandbox -C "$ROOT" \
    'Run pwd using the shell tool, then say AGENT_SCREENSAVER_BROWSER_PROOF. Do not edit files.' \
    >/tmp/agent-screensaver-browser-proof.out \
    2>/tmp/agent-screensaver-browser-proof.err || true
) &

echo "Recording demo video to $OUT"
echo "If macOS asks for Screen Recording permission, allow your terminal and rerun."

for i in $(seq 0 119); do
  printf -v frame "%s/frame-%04d.png" "$FRAMES" "$i"
  screencapture -x -R80,80,1280,800 "$frame"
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
