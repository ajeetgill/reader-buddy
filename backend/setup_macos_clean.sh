#!/bin/bash

echo "🧹 Reader Buddy - Clean Setup for macOS"
echo "This will completely reset and rebuild your environment"
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Confirm with user
read -p "⚠️  This will delete venv/ and cache. Continue? (y/N) " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Cancelled."
    exit 0
fi

echo ""
echo "🧹 Step 1: Cleaning up old environment..."

# Remove virtual environment
if [ -d "venv" ]; then
    echo "  - Removing venv/"
    rm -rf venv/
fi

# Clear Python cache
echo "  - Clearing Python cache"
find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null
find . -type f -name "*.pyc" -delete 2>/dev/null
find . -type f -name "*.pyo" -delete 2>/dev/null

# Optional: Clear pip cache
echo "  - Clearing pip cache"
pip cache purge 2>/dev/null || echo "    (pip cache already clean)"

# Optional: Clear Kokoro model cache
read -p "🤔 Also clear Kokoro model cache (~82MB per voice)? (y/N) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "  - Clearing Kokoro cache"
    rm -rf ~/.cache/kokoro/
fi

echo -e "${GREEN}✅ Cleanup complete!${NC}"
echo ""

# Now run the regular setup
echo "🚀 Step 2: Running fresh setup..."
echo ""

# Check if setup_macos.sh exists
if [ -f "setup_macos.sh" ]; then
    ./setup_macos.sh
else
    echo -e "${RED}❌ setup_macos.sh not found!${NC}"
    echo "Creating minimal setup..."
    
    # Minimal setup if main script is missing
    echo "🐍 Creating virtual environment..."
    python3 -m venv venv
    source venv/bin/activate
    
    echo "📦 Installing packages..."
    pip install --upgrade pip
    
    # Install in correct order
    pip install flask>=2.3.0 flask-cors>=4.0.0 numpy>=1.24.0 scipy>=1.10.0 soundfile>=0.12.1 pysbd>=0.3.4 websockets>=12.0
    pip install torch==2.1.0 --index-url https://download.pytorch.org/whl/cpu
    pip install kokoro
    
    echo -e "${GREEN}✅ Manual setup complete!${NC}"
fi

echo ""
echo "🎉 Clean setup finished!"
echo ""
echo "Next steps:"
echo "  1. source venv/bin/activate"
echo "  2. ./start_streaming.sh"
echo ""