#!/usr/bin/env bash
# Runs GenCenter in the background with launchd: starts at login, restarts if it stops.
#   bash scripts/service.sh install | uninstall | restart | status | logs
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
LABEL=com.gencenter.server
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$ROOT/data/logs"
NODE="$(command -v node || true)"

case "${1:-status}" in
  install)
    [ -n "$NODE" ] || { echo "node not found: run scripts/setup.sh first"; exit 1; }
    [ -f dist/index.html ] || npm run build
    mkdir -p "$LOG" "$HOME/Library/LaunchAgents"
    # launchd starts with a bare PATH; give the server the one this shell has, so it finds
    # python3, ffmpeg, yt-dlp and claude exactly as you do.
    cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$ROOT/server/index.mjs</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$PATH</string>
    <key>HOME</key><string>$HOME</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG/server.log</string>
  <key>StandardErrorPath</key><string>$LOG/server.log</string>
</dict></plist>
PL
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST"
    sleep 1; echo "Installed. GenCenter runs at login. Logs: $LOG/server.log"; "$0" status ;;
  uninstall)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Removed." ;;
  restart)
    launchctl kickstart -k "gui/$(id -u)/$LABEL" && echo "Restarted." ;;
  status)
    if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then echo "Service: installed"; else echo "Service: not installed"; fi
    PORT=$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2); PORT=${PORT:-5180}
    curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null && echo "Server: up on http://localhost:$PORT" || echo "Server: not responding" ;;
  logs) tail -n 100 -f "$LOG/server.log" ;;
  *) echo "usage: $0 install|uninstall|restart|status|logs"; exit 1 ;;
esac
