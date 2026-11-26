#!/bin/bash
set -e
cd "$(dirname "$0")"

echo "Setting up Reader Buddy backend for macOS..."
if ! command -v brew >/dev/null; then
    echo "Homebrew not found. Install it from https://brew.sh and run setup again." >&2
    exit 1
fi

if ! command -v python3.12 >/dev/null; then
    brew install python@3.12
fi
if ! command -v espeak-ng >/dev/null; then
    brew install espeak-ng
fi
if ! brew list libsndfile >/dev/null 2>&1; then
    brew install libsndfile
fi

python3.12 -m venv venv
venv/bin/python -m pip install --upgrade pip
venv/bin/python -m pip install -r requirements.txt
venv/bin/python -m pip check
venv/bin/python -c 'import flask, flask_cors, kokoro, numpy, pysbd, soundfile, torch, websockets'

echo "Setup complete!"
echo "Start the server with ./start_streaming.sh."
echo "To start at login, run ./autostart_macos.sh install."
echo "The first read downloads the voice model."
