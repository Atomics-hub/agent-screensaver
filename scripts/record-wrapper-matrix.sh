#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MEDIA_DIR="$ROOT/docs/media"
TMP_DIR="$ROOT/out/wrapper-matrix"
mkdir -p "$MEDIA_DIR" "$TMP_DIR"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required. Install with: brew install ffmpeg" >&2
  exit 1
fi

if ! curl -fsS http://127.0.0.1:4555/api/state >/dev/null 2>&1; then
  "$ROOT/bin/agent-screensaver.js" event idle --message "matrix recorder auto-start" >/dev/null 2>&1 || true
fi

record_case() {
  local slug="$1"
  local title="$2"
  local command="$3"
  local frames="$TMP_DIR/$slug-frames"
  local demo="$TMP_DIR/$slug.sh"
  local fake="$TMP_DIR/$slug-fake-agent.sh"
  local window_id_file="$TMP_DIR/$slug-window-id.txt"
  local out="$MEDIA_DIR/$slug.mp4"
  local gif="$MEDIA_DIR/$slug.gif"
  local done_label="$slug-done"

  rm -rf "$frames"
  mkdir -p "$frames"
  rm -f "$fake" "$window_id_file" "$out" "$gif"

  {
    printf '%s\n' '#!/usr/bin/env bash'
    printf '%s\n' 'set -euo pipefail'
    printf '%s\n' 'sleep 4'
    printf 'printf "%%s\\n" %q\n' "$done_label"
  } > "$fake"
  chmod +x "$fake"
  command="${command/__FAKE__/$fake}"

  {
    printf '%s\n' '#!/usr/bin/env bash'
    printf '%s\n' 'set -euo pipefail'
    printf 'cd %q\n' "$ROOT"
    printf '%s\n' 'clear'
    printf 'printf "\\033[1;36m%%s\\033[0m\\n\\n" %q\n' "$title"
    printf 'printf "\\033[90m$ %%s\\033[0m\\n\\n" %q\n' "$command"
    printf '%s\n' "$command"
    printf '%s\n' 'sleep 1.4'
  } > "$demo"
  chmod +x "$demo"

  osascript <<APPLESCRIPT
tell application "Terminal"
  activate
  do script "bash '$demo'"
  set w to front window
  set bounds of w to {80, 80, 1360, 820}
  set proofWindowId to id of w
end tell
do shell script "printf %s " & quoted form of (proofWindowId as string) & " > " & quoted form of "$window_id_file"
APPLESCRIPT

  sleep 0.8
  for i in $(seq 0 69); do
    printf -v frame "%s/frame-%04d.png" "$frames" "$i"
    screencapture -x -l"$(cat "$window_id_file")" "$frame"
    sleep 0.1
  done

  ffmpeg \
    -hide_banner \
    -loglevel warning \
    -y \
    -framerate 10 \
    -i "$frames/frame-%04d.png" \
    -vf "scale=1280:-2" \
    -pix_fmt yuv420p \
    "$out"

  ffmpeg \
    -hide_banner \
    -loglevel warning \
    -y \
    -i "$out" \
    -vf "fps=8,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96[p];[s1][p]paletteuse=dither=bayer" \
    "$gif"

  osascript <<APPLESCRIPT >/dev/null 2>&1 || true
tell application "Terminal"
  repeat with terminalWindow in windows
    if (id of terminalWindow as string) is "$(cat "$window_id_file")" then close terminalWindow
  end repeat
end tell
APPLESCRIPT

  echo "$out"
  echo "$gif"
}

record_case \
  "codex-compact" \
  "Agent Screensaver: Codex compact mode" \
  "AGENT_SCREENSAVER_FORCE_ANIMATION=1 AGENT_SCREENSAVER_MODE=compact node ./bin/agent-screensaver.js codex-wrapper __FAKE__ exec codex-compact"

record_case \
  "codex-full" \
  "Agent Screensaver: Codex full mode" \
  "AGENT_SCREENSAVER_FORCE_ANIMATION=1 AGENT_SCREENSAVER_MODE=full node ./bin/agent-screensaver.js codex-wrapper __FAKE__ exec codex-full"

record_case \
  "claude-compact" \
  "Agent Screensaver: Claude compact mode" \
  "AGENT_SCREENSAVER_FORCE_ANIMATION=1 AGENT_SCREENSAVER_MODE=compact node ./bin/agent-screensaver.js claude-wrapper __FAKE__ -p claude-compact"

record_case \
  "claude-full" \
  "Agent Screensaver: Claude full mode" \
  "AGENT_SCREENSAVER_FORCE_ANIMATION=1 AGENT_SCREENSAVER_MODE=full node ./bin/agent-screensaver.js claude-wrapper __FAKE__ -p claude-full"
