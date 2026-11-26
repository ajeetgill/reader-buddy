#!/bin/bash
set -e
cd "$(dirname "$0")"

if [[ "$OSTYPE" == darwin* ]]; then
    exec ./setup_macos.sh
fi
if ! command -v python3.12 >/dev/null; then
    echo "Python 3.12 is required. Install it and its venv support, then run setup again." >&2
    exit 1
fi
if ! command -v espeak-ng >/dev/null; then
    if ! command -v apt-get >/dev/null; then
        echo "Install espeak-ng with your package manager, then run setup again." >&2
        exit 1
    fi
    apt=(apt-get)
    if [[ "$EUID" != 0 ]]; then
        apt=(sudo apt-get)
    fi
    "${apt[@]}" update
    "${apt[@]}" install -y espeak-ng
fi

echo "Setting up Reader Buddy backend..."
python3.12 -m venv venv
venv/bin/python -m pip install --upgrade pip
venv/bin/python -m pip install 'torch>=2.0.0' --index-url https://download.pytorch.org/whl/cpu
venv/bin/python -m pip install -r requirements.txt --index-url https://pypi.org/simple
venv/bin/python -m pip check
venv/bin/python -c 'import flask, flask_cors, kokoro, numpy, pysbd, soundfile, torch, websockets'

echo "Setup complete!"
echo "Start the server with ./start_streaming.sh."
echo "To start at login, run ./autostart_linux.sh install."
echo "The first read downloads the voice model."
