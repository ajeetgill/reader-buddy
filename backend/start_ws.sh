#!/bin/bash

# Check if virtual environment exists
if [ ! -d "venv" ]; then
    echo "Virtual environment not found. Running setup..."
    ./setup.sh
fi

# Activate virtual environment
source venv/bin/activate

# Start the WebSocket server
echo "Starting Reader Buddy TTS Backend with WebSocket support..."
echo "HTTP health endpoint: http://localhost:8000/health"
echo "WebSocket endpoint: ws://localhost:8001"
python server_ws.py