#!/bin/bash

# Start the WebSocket streaming server for Reader Buddy

echo "Starting Reader Buddy WebSocket Streaming Server..."
echo "This server provides faster TTS with progressive audio streaming"
echo ""

# Activate virtual environment
source venv/bin/activate

# Start the streaming server
echo "Server starting on:"
echo "  - Health check: http://localhost:8000/health"
echo "  - WebSocket: ws://localhost:8001"
echo ""
echo "Features:"
echo "  - Sentence-based streaming for better prosody"
echo "  - Progressive audio playback (starts immediately)"
echo "  - PCM16 format for efficient transmission"
echo "  - Web Audio API crossfading support"
echo "  - WSOLA timing adjustment for seamless transitions"
echo ""
echo "Press Ctrl+C to stop the server"
echo ""

python server_streaming.py