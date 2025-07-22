# Reader Buddy - Quick Start Guide

Natural text-to-speech Chrome extension with advanced streaming audio and crossfading.

## 🚀 Quick Setup

### For macOS:
```bash
# Clone and setup
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy/backend
./setup_macos.sh

# Start streaming server (recommended)
./start_streaming.sh
```

### For Linux:
```bash
# Clone and setup
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy/backend
./setup.sh

# Start streaming server (recommended)
./start_streaming.sh
```

## 🎯 Load Extension

1. Open Chrome → `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" → Select `extension` folder
4. Extension icon should appear in toolbar

## 🎵 Features to Try

1. **Basic Reading**: Select text → Click floating widget
2. **Crossfading Toggle**: In widget → Check/uncheck "Smooth Crossfading"
3. **Speed Control**: Adjust slider → Notice loading state during change
4. **Voice Selection**: Try different voices from dropdown
5. **Keyboard Shortcuts**: Space (play/pause), arrows (speed), Escape (close)
6. **Interactive Navigation**: Click any word during playback to jump

## 🔧 Server Options

- `./start_streaming.sh` - **Recommended**: Instant playback with crossfading
- `./start_ws.sh` - Standard WebSocket version
- `./start_server.sh` - HTTP version (legacy)

## 📱 Testing Crossfading

1. Select a long paragraph of text
2. Start playback with crossfading **enabled**
3. Listen for seamless transitions between chunks
4. Toggle crossfading **off** and restart
5. Notice the difference in audio continuity

## 🐛 Troubleshooting

- **No audio**: First run downloads Kokoro model (~82MB)
- **Connection failed**: Ensure server is running on localhost:8000
- **No crossfading**: Check browser console for audio context errors
- **Speed change issues**: Look for loading spinner during transitions

## 📚 Advanced Features

- Open `extension/test/crossfade-test-runner.html` for audio quality testing
- Check `CROSSFADE_INTEGRATION_GUIDE.md` for technical details
- See `CLAUDE.md` for development commands

**Status**: Production-ready with advanced audio processing!
