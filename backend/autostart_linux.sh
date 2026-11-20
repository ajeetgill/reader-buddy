#!/bin/bash
# Start the Reader Buddy server by itself when you log in (Linux, systemd).
#
#   ./autostart_linux.sh install     start now and at every login
#   ./autostart_linux.sh uninstall   stop it and remove the service
#   ./autostart_linux.sh status      is it installed / running?
#   ./autostart_linux.sh print       show the service file without installing it
#
# The server starts without loading a voice model (it loads on your first read)
# and frees it again after 15 minutes without reading.

set -e
NAME="reader-buddy.service"
DIR="$(cd "$(dirname "$0")" && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT="$UNIT_DIR/$NAME"

unit() {
  cat <<UNIT
[Unit]
Description=Reader Buddy text-to-speech server

[Service]
WorkingDirectory=$DIR
ExecStart="$DIR/venv/bin/python" "$DIR/server_streaming.py"
Environment=READER_BUDDY_LAZY=1
Environment=READER_BUDDY_IDLE_UNLOAD_MINUTES=15
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
UNIT
}

case "${1:-}" in
  print)
    unit
    ;;
  install)
    if [ ! -x "$DIR/venv/bin/python" ]; then
      echo "The server isn't installed yet. Run ./setup.sh first."
      exit 1
    fi
    mkdir -p "$UNIT_DIR"
    unit > "$UNIT"
    systemctl --user daemon-reload
    systemctl --user enable --now "$NAME"
    echo "Installed. The server is running now and will start at every login."
    echo "Log: journalctl --user -u $NAME"
    echo "To remove: ./autostart_linux.sh uninstall"
    ;;
  uninstall)
    systemctl --user disable --now "$NAME" 2>/dev/null || true
    rm -f "$UNIT"
    systemctl --user daemon-reload
    echo "Removed. Start the server by hand with ./start_streaming.sh when you need it."
    ;;
  status)
    systemctl --user status "$NAME" --no-pager || true
    ;;
  *)
    echo "Usage: ./autostart_linux.sh install | uninstall | status | print"
    exit 1
    ;;
esac
