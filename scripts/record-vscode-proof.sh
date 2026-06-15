#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/out"
OUT="$OUT_DIR/agent-screensaver-vscode-proof.mp4"
FRAMES="$OUT_DIR/vscode-proof-frames"
CODE_BIN="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
USER_DIR="$OUT_DIR/vscode-proof-user"
EXT_DIR="$OUT_DIR/vscode-proof-exts"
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

if [[ ! -x "$CODE_BIN" ]]; then
  echo "VS Code CLI not found at $CODE_BIN" >&2
  exit 1
fi

"$CODE_BIN" --user-data-dir "$USER_DIR" --extensions-dir "$EXT_DIR" --install-extension "$ROOT/agent-screensaver-0.1.0.vsix" --force >/dev/null
"$CODE_BIN" --user-data-dir "$USER_DIR" --extensions-dir "$EXT_DIR" --new-window "$ROOT" --disable-workspace-trust >/dev/null 2>&1 || true
agent-screensaver event working --message "VS Code extension panel is live" >/dev/null

echo "Recording VS Code proof video to $OUT"
echo "If macOS shows an Apple Events permission prompt, click Allow once for a clean clip."
sleep 4

for i in $(seq 0 89); do
  printf -v frame "%s/frame-%04d.png" "$FRAMES" "$i"
  screencapture -x -R60,60,1280,800 "$frame"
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
