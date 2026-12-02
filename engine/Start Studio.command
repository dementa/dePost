#!/bin/zsh
# Double-click to start deLyrics Studio. Close this window (or press Ctrl+C) to stop it.

cd "$(dirname "$0")" || exit 1
# Finder-launched scripts don't load your shell profile, so add the usual tool locations.
export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:/usr/sbin:/sbin:$PATH"

pause_and_exit() { echo; read -r "?Press Enter to close…"; exit 1; }

command -v node >/dev/null || { echo "✗ Node.js is not installed. Get it from https://nodejs.org"; pause_and_exit; }
command -v ffmpeg >/dev/null || { echo "✗ FFmpeg is not installed (needed for audio and video)."; pause_and_exit; }

if [ ! -d node_modules ]; then
  echo "▸ First run: installing packages (one time, takes a minute)…"
  npm install || pause_and_exit
fi

# Stop an older copy that's still running, so the address stays the same.
lsof -ti tcp:5173 2>/dev/null | xargs kill 2>/dev/null

IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
clear
echo ""
echo "  ◆ deLyrics Studio is starting"
echo ""
echo "    On this Mac:   http://localhost:5173"
[ -n "$IP" ] && echo "    On your phone: http://$IP:5173   (same Wi-Fi)"
echo ""
echo "    Keep this window open while you work. Close it to stop."
echo ""

(sleep 4 && open "http://localhost:5173") &
npm run --silent panel:phone
