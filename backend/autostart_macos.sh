#!/bin/bash
# Start the Reader Buddy server by itself when you log in (macOS).
#
#   ./autostart_macos.sh install     start now and at every login
#   ./autostart_macos.sh uninstall   stop it and remove the login item
#   ./autostart_macos.sh status      is it installed / running?
#   ./autostart_macos.sh print       show the launch agent file without installing it
#
# The server starts without loading a voice model (it loads on your first read)
# and frees it again after 15 minutes without reading.

set -e
LABEL="com.readerbuddy.server"
DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/ReaderBuddy"
DOMAIN="gui/$(id -u)"

xml_escape() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

plist() {
  local dir log
  dir="$(xml_escape "$DIR")"
  log="$(xml_escape "$LOG_DIR")"
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$dir/venv/bin/python</string>
    <string>$dir/server_streaming.py</string>
  </array>
  <key>WorkingDirectory</key><string>$dir</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>READER_BUDDY_LAZY</key><string>1</string>
    <key>READER_BUDDY_IDLE_UNLOAD_MINUTES</key><string>15</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$log/server.log</string>
  <key>StandardErrorPath</key><string>$log/server.log</string>
</dict>
</plist>
PLIST
}

is_loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

case "${1:-}" in
  print)
    plist
    ;;
  install)
    if [ ! -x "$DIR/venv/bin/python" ]; then
      echo "The server isn't installed yet. Run ./setup_macos.sh first."
      exit 1
    fi
    if ! is_loaded && lsof -nP -iTCP:8001 -sTCP:LISTEN >/dev/null 2>&1; then
      echo "A Reader Buddy server is already running in a terminal. Stop it (Ctrl+C) and run this again."
      exit 1
    fi
    mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"
    is_loaded && launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    plist > "$PLIST"
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "Installed. The server is running now and will start at every login."
    echo "Log: $LOG_DIR/server.log"
    echo "To remove: ./autostart_macos.sh uninstall"
    ;;
  uninstall)
    is_loaded && launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "Removed. Start the server by hand with ./start_streaming.sh when you need it."
    ;;
  status)
    if [ -f "$PLIST" ]; then echo "Login item: installed ($PLIST)"; else echo "Login item: not installed"; fi
    if is_loaded; then echo "Launch agent: loaded"; else echo "Launch agent: not loaded"; fi
    if curl -fs -m 2 http://localhost:8000/health >/dev/null 2>&1; then echo "Server: answering on localhost:8000"; else echo "Server: not answering"; fi
    ;;
  *)
    echo "Usage: ./autostart_macos.sh install | uninstall | status | print"
    exit 1
    ;;
esac
