#!/bin/bash

echo "Setting up Reader Buddy backend for macOS..."

# Check for Homebrew
if ! command -v brew &> /dev/null; then
    echo "❌ Homebrew not found!"
    echo "Please install Homebrew first: https://brew.sh"
    echo "Run: /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
    exit 1
fi

# Check Python version and install Python 3.12 if needed
echo "🐍 Checking Python version..."
if ! command -v python3.12 &> /dev/null; then
    echo "📦 Installing Python 3.12 via Homebrew..."
    brew install python@3.12
else
    echo "✅ Python 3.12 already installed"
fi

# Install system dependencies
echo "📦 Checking system dependencies..."

# Install espeak-ng if not present
if ! command -v espeak-ng &> /dev/null; then
    echo "📦 Installing espeak-ng via Homebrew..."
    brew install espeak-ng
else
    echo "✅ espeak-ng already installed"
fi

# Install libsndfile if not present
if ! brew list libsndfile &> /dev/null; then
    echo "📦 Installing libsndfile via Homebrew..."
    brew install libsndfile
else
    echo "✅ libsndfile already installed"
fi

# Create virtual environment with Python 3.12
echo "🐍 Creating Python virtual environment with Python 3.12..."
python3.12 -m venv venv

# Activate virtual environment
source venv/bin/activate

# Upgrade pip
echo "📦 Upgrading pip..."
pip install --upgrade pip

# Install Python dependencies
echo "📦 Installing Python packages..."
if pip install -r requirements.txt --index-url https://download.pytorch.org/whl/cpu; then
    echo "✅ All Python packages installed successfully!"
else
    echo "❌ Failed to install some packages. Please check the error messages above."
    echo "Common issues:"
    echo "  - kokoro requires Python < 3.13"
    echo "  - libsndfile must be installed for audio processing"
    exit 1
fi

# Verify critical imports
echo "🔍 Verifying installation..."
if python -c "import flask, websockets, kokoro, soundfile" 2>/dev/null; then
    echo "✅ Core packages verified!"
else
    echo "⚠️  Some packages may not be properly installed."
fi

echo ""
echo "✅ Setup complete!"
echo ""
echo "To start the server, choose one:"
echo "  ./start_server.sh    # HTTP server"
echo "  ./start_ws.sh        # WebSocket server (recommended)"
echo "  ./start_streaming.sh # Streaming server (advanced)"
echo ""
echo "Or manually:"
echo "  source venv/bin/activate"
echo "  python server.py     # HTTP server"
echo "  python server_ws.py  # WebSocket server"
echo "  python server_streaming.py  # Streaming server"