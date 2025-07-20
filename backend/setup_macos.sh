#!/bin/bash

echo "Setting up Reader Buddy backend for macOS..."

# Check for Homebrew
if ! command -v brew &> /dev/null; then
    echo "❌ Homebrew not found!"
    echo "Please install Homebrew first: https://brew.sh"
    echo "Run: /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
    exit 1
fi

# Install espeak-ng if not present
if ! command -v espeak-ng &> /dev/null; then
    echo "📦 Installing espeak-ng via Homebrew..."
    brew install espeak-ng
else
    echo "✅ espeak-ng already installed"
fi

# Create virtual environment
echo "🐍 Creating Python virtual environment..."
python3 -m venv venv

# Activate virtual environment
source venv/bin/activate

# Upgrade pip
echo "📦 Upgrading pip..."
pip install --upgrade pip

# Install Python dependencies
echo "📦 Installing Python packages..."
pip install -r requirements.txt --index-url https://download.pytorch.org/whl/cpu

echo ""
echo "✅ Setup complete!"
echo ""
echo "To start the server, choose one:"
echo "  ./start_server.sh    # HTTP server"
echo "  ./start_ws.sh        # WebSocket server (recommended)"
echo ""
echo "Or manually:"
echo "  source venv/bin/activate"
echo "  python server.py     # HTTP server"
echo "  python server_ws.py  # WebSocket server"