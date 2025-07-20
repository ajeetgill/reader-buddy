#!/bin/bash

echo "Setting up Reader Buddy backend..."

# Create virtual environment
echo "Creating Python virtual environment..."
python3 -m venv venv

# Activate virtual environment
echo "Activating virtual environment..."
source venv/bin/activate

# Upgrade pip
echo "Upgrading pip..."
pip install --upgrade pip

# Install system dependencies
echo "Checking system dependencies..."
if [[ "$OSTYPE" == "darwin"* ]]; then
    # macOS
    if ! command -v brew &> /dev/null; then
        echo "Homebrew not found. Please install Homebrew first."
        echo "Visit: https://brew.sh"
        exit 1
    fi
    
    # Install espeak-ng if not present
    if ! command -v espeak-ng &> /dev/null; then
        echo "Installing espeak-ng..."
        brew install espeak-ng
    fi
elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
    # Linux
    if ! command -v espeak-ng &> /dev/null; then
        echo "Installing espeak-ng..."
        sudo apt-get update
        sudo apt-get install -y espeak-ng
    fi
fi

# Install Python dependencies
echo "Installing Python dependencies..."
pip install -r requirements.txt --index-url https://download.pytorch.org/whl/cpu

echo ""
echo "Setup complete!"
echo ""
echo "To start the server, choose one:"
echo "  ./start_server.sh    # HTTP server"
echo "  ./start_ws.sh        # WebSocket server (recommended)"
echo ""
echo "Or manually:"
echo "  source venv/bin/activate"
echo "  python server.py     # HTTP server"
echo "  python server_ws.py  # WebSocket server"
echo ""
echo "Note: The first run will download voice models (~50-100MB per voice)"