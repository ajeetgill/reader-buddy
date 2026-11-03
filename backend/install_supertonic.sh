#!/bin/bash
# Add the optional Supertonic 3 voices (31 languages) to Reader Buddy.
# Run after setup_macos.sh / setup.sh. The model (~400 MB) downloads the first
# time you read with a Supertonic voice.
set -e
cd "$(dirname "$0")"

if [ ! -f venv/bin/activate ]; then
  echo "No venv found in backend/. Run ./setup_macos.sh (or ./setup.sh) first."
  exit 1
fi

source venv/bin/activate
echo "Installing Supertonic into the Reader Buddy environment..."
pip install -r requirements-supertonic.txt
echo ""
echo "Done. Restart the server (Ctrl+C, then ./start_streaming.sh)."
echo "Supertonic voices will then appear in the widget's Voice list."
