# Reader Buddy - Chrome Extension Implementation Plan

## 🎯 Project Overview

Reader Buddy is a Chrome extension that enables natural text-to-speech reading of web pages using the Kokoro TTS model running locally on your machine. Similar to Speechify but completely offline and privacy-focused.

### Core Features (Phase 1)
- [x] Select text on any webpage and have it read aloud
- [x] Uses Kokoro TTS for natural-sounding speech
- [x] Runs 100% locally - no internet required
- [x] No cloud APIs, no tracking, complete privacy

### Future Features (Phase 2)
- [ ] PDF reading support
- [x] Speed controls (0.5x - 3x) - Backend supported, UI pending
- [x] Voice selection (11 voices available) - Backend supported, UI pending
- [ ] Keyboard shortcuts
- [x] Reading progress indicators - Text highlighting implemented
- [ ] Pause/resume functionality

## 🚀 Setup Steps

### Quick Start (macOS)

```bash
# Clone the repository
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy

# Set up backend
cd backend
./setup_macos.sh

# Start the server (choose one)
./start_server.sh     # HTTP version
# OR
./start_ws.sh         # WebSocket version (recommended - better performance)
```

### Quick Start (Linux)

```bash
# Clone the repository
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy

# Set up backend
cd backend
./setup.sh

# Start the server (choose one)
./start_server.sh     # HTTP version
# OR
./start_ws.sh         # WebSocket version (recommended - better performance)
```

### 3. Start Development

The extension structure is already created with starter files. You'll need to:

1. Implement the core functionality in the JavaScript files
2. Start the backend server
3. Load the extension in Chrome

## 📁 Project Structure

```
reader-buddy/
├── README.md                 # This file
├── How-to-use.md            # End-user documentation
├── backend/                  # Python Flask server
│   ├── requirements.txt      # Python dependencies
│   ├── server.py            # HTTP Flask server with Kokoro TTS
│   ├── server_ws.py         # WebSocket server (recommended)
│   ├── setup.sh             # Linux setup script
│   ├── setup_macos.sh       # macOS setup script
│   ├── start_server.sh      # HTTP server startup script
│   └── start_ws.sh          # WebSocket server startup script
├── extension/               # Chrome extension files
│   ├── manifest.json        # Extension configuration
│   ├── popup.html          # Extension popup UI
│   ├── css/                # Stylesheets
│   │   ├── popup.css       # Popup styles
│   │   └── content.css     # Content script styles
│   ├── js/                 # JavaScript files
│   │   ├── background.js   # HTTP service worker
│   │   ├── background_ws.js # WebSocket service worker
│   │   ├── content.js      # Content script
│   │   └── popup.js        # Popup script
│   └── images/             # Extension icons
│       ├── icon.svg        # Source SVG icon
│       ├── icon16.png      # Toolbar icon
│       ├── icon48.png      # Extensions page icon
│       └── icon128.png     # Chrome Web Store icon
```

## 📝 Development Tasks

### Phase 1: Core Implementation ✅

1. **Background Service Worker** (`js/background.js`)
   - [x] Set up message passing between content script and popup
   - [x] Handle context menu creation for right-click → "Read with Reader Buddy"
   - [x] Manage connection to Flask backend

2. **Content Script** (`js/content.js`)
   - [x] Detect text selection
   - [x] Show floating "Read" button near selected text
   - [x] Send selected text to background script
   - [x] Highlight text being read

3. **Popup Script** (`js/popup.js`)
   - [x] Connect to backend server status check
   - [x] Handle read/stop buttons
   - [x] Show reading status

4. **Backend Integration**
   - [x] Flask server with Kokoro TTS integration
   - [x] Handle text-to-speech requests
   - [x] Stream audio back to extension
   - [x] CORS configuration for chrome-extension://*

### Phase 2: Enhanced Features

1. **Voice Selection**
   - Add dropdown in popup for voice selection
   - Store preference in chrome.storage

2. **Speed Control**
   - Add slider for speech rate (0.5x - 3x)
   - Pass rate parameter to backend

3. **Keyboard Shortcuts**
   - Register keyboard commands in manifest
   - Default: Shift+Y to read selection

4. **Progress Tracking**
   - Show reading progress bar
   - Highlight current sentence being read

## 🧪 Testing Steps

1. **Start Backend Server**
   ```bash
   cd backend
   source venv/bin/activate
   python server.py
   ```

2. **Load Extension in Chrome**
   - Open Chrome and go to `chrome://extensions/`
   - Enable "Developer mode"
   - Click "Load unpacked"
   - Select the `extension` directory

3. **Test Basic Functionality**
   - Navigate to any webpage
   - Select some text
   - Click extension icon or use right-click menu
   - Verify audio plays

## 🐛 Common Issues & Solutions

1. **Backend Connection Failed**
   - Ensure Flask server is running on http://localhost:8000
   - Check CORS settings in server.py
   - Verify host_permissions in manifest.json

2. **No Audio Output**
   - First run downloads Kokoro model (~82MB)
   - Check Python console for errors
   - Ensure espeak-ng is installed

3. **Extension Not Working**
   - Check Chrome DevTools console for errors
   - Verify all file paths in manifest.json
   - Ensure content scripts are injected

## 📚 Resources

- [Kokoro TTS Addon Reference](https://github.com/pinguy/kokoro-tts-addon)
- [Chrome Extension Manifest V3 Docs](https://developer.chrome.com/docs/extensions/mv3/)
- [Kokoro Model on HuggingFace](https://huggingface.co/hexgrad/Kokoro-82M)
- [Flask-CORS Documentation](https://flask-cors.readthedocs.io/)

## 🎨 Icon Creation

[x] Icon files created:
- [x] 16x16 px - for browser toolbar
- [x] 48x48 px - for extensions page
- [x] 128x128 px - for Chrome Web Store
- [x] SVG source icon with book and play button design

## ✅ Implementation Status

### Completed Features
- [x] Flask backend server with Kokoro TTS integration
- [x] WebSocket server for better performance (recommended)
- [x] Chrome extension with Manifest V3
- [x] Text selection with floating speaker button
- [x] Right-click context menu integration
- [x] Audio playback with text highlighting
- [x] Backend health monitoring
- [x] CORS configuration for chrome-extension://*
- [x] Error handling and user notifications
- [x] Virtual environment setup scripts
- [x] Platform-specific setup (macOS/Linux)
- [x] 11 voice options available in backend
- [x] Speed control (0.5x-2.0x) in backend
- [x] End-user documentation
- [x] WebSocket support with automatic reconnection

### Pending Features
- [ ] Voice selection UI in popup
- [ ] Speed control slider in popup
- [ ] Keyboard shortcuts
- [ ] Pause/resume functionality
- [ ] PDF support
- [ ] Options page for settings
- [ ] Text chunking for very long selections
- [ ] Audio caching

## 🚢 Next Steps

1. Add voice/speed selection UI to popup.html
2. Implement keyboard shortcuts (Shift+Y)
3. Add pause/resume functionality
4. Create options page for advanced settings
5. Package extension for Chrome Web Store

---

**Status**: Phase 1 complete! The extension is fully functional with local TTS. Ready for Phase 2 enhancements.
