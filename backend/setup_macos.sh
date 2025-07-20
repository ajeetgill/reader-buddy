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
pip install flask flask-cors
pip install numpy soundfile
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install kokoro

echo ""
echo "✅ Setup complete!"
echo ""
echo "To start the server:"
echo "  ./start_server.sh"
echo ""
echo "Or manually:"
echo "  source venv/bin/activate"
echo "  python server.py"