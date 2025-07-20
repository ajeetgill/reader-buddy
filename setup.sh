#!/bin/bash

# Setup script for Reader Buddy

echo "🚀 Setting up Reader Buddy..."

# Clone reference repository
if [ ! -d "reference/kokoro-tts-addon" ]; then
    echo "📦 Cloning Kokoro TTS addon for reference..."
    mkdir -p reference
    git clone https://github.com/pinguy/kokoro-tts-addon.git reference/kokoro-tts-addon
fi

# Copy server.py if it doesn't exist
if [ ! -f "backend/server.py" ] && [ -f "reference/kokoro-tts-addon/server.py" ]; then
    echo "📋 Copying server.py from reference..."
    cp reference/kokoro-tts-addon/server.py backend/
fi

# Create virtual environment if it doesn't exist
if [ ! -d "backend/venv" ]; then
    echo "🐍 Creating Python virtual environment..."
    cd backend
    python3 -m venv venv
    source venv/bin/activate
    
    echo "📦 Installing Python dependencies..."
    pip install --upgrade pip
    pip install -r requirements.txt
    
    cd ..
fi

echo "✅ Setup complete!"
echo ""
echo "Next steps:"
echo "1. Create icon files (16x16, 48x48, 128x128) in extension/images/"
echo "2. Start the backend server (choose one):"
echo "   cd backend && ./start_server.sh    # HTTP server"
echo "   cd backend && ./start_ws.sh        # WebSocket server (recommended)"
echo "3. Load the extension in Chrome:"
echo "   - Go to chrome://extensions/"
echo "   - Enable Developer mode"
echo "   - Click 'Load unpacked' and select the 'extension' directory"
echo ""
echo "Happy coding! 🎉"
