#!/bin/bash
set -e
cd "$(dirname "$0")"

echo "🧹 Reader Buddy - Clean Setup for macOS"
echo "This will completely reset and rebuild your environment"
echo ""

# Colors for output
GREEN='\033[0;32m'
NC='\033[0m' # No Color

# Confirm with user
read -p "⚠️  This will delete venv/ and cache. Continue? (y/N) " -n 1 -r || true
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
read -p "🤔 Also clear Kokoro model cache (~82MB per voice)? (y/N) " -n 1 -r || true
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "  - Clearing Kokoro cache"
    rm -rf ~/.cache/kokoro/
fi

echo -e "${GREEN}✅ Cleanup complete!${NC}"
echo ""

echo "Running macOS setup..."
exec ./setup_macos.sh
