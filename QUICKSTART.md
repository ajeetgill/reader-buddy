# Reader Buddy - Quick Start Guide

Natural text-to-speech Chrome extension with advanced streaming audio and crossfading.

## 🚀 Quick Setup

### For macOS:
```bash
# Clone and setup
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy

# Optional: Configure environment
cp .env.example .env
# Edit .env to customize settings (optional)

# Setup and start backend
cd backend
./setup_macos.sh
./start_streaming.sh  # Recommended for instant playback
```

### For Linux:
```bash
# Clone and setup
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy

# Optional: Configure environment
cp .env.example .env
# Edit .env to customize settings (optional)

# Setup and start backend
cd backend
./setup.sh
./start_streaming.sh  # Recommended for instant playback
```

## 🎯 Load Extension

1. Open Chrome → `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" → Select `extension` folder
4. Extension icon should appear in toolbar
5. Look for the connection status indicator (wifi icon) in the widget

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
- **Connection failed**: 
  - Check wifi icon in widget (green = connected, red = disconnected)
  - Extension auto-retries with exponential backoff
  - After 10 attempts, restart server and reload page
- **Text too large**: Maximum 50k chars / 8k words - select smaller portions
- **Slow animations**: Extension respects `prefers-reduced-motion` setting
- **No crossfading**: Check browser console for audio context errors
- **Speed change issues**: Look for loading spinner during transitions

## 🆕 What's New

- **Connection Status**: Real-time wifi icon shows backend connection
- **Smart Reconnection**: Exponential backoff prevents server overload
- **Better Error Messages**: Actionable troubleshooting steps
- **Performance**: Optimized update intervals for smoother playback
- **Accessibility**: Full support for reduced motion preferences
- **Lucide Icons**: Beautiful, consistent UI icons throughout

## 📚 Advanced Features

- Open `extension/test/crossfade-test-runner.html` for audio quality testing
- Check `CROSSFADE_INTEGRATION_GUIDE.md` for technical details
- Check `FIXES_SUMMARY.md` for latest improvements
- See `.env.example` for configuration options

**Status**: Production-ready with advanced audio processing and recent bug fixes!
