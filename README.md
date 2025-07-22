# Reader Buddy - Chrome Extension

## 🎯 Project Overview

Reader Buddy is an advanced Chrome extension that brings natural text-to-speech to any webpage using Kokoro TTS. It features streaming audio for instant playback, word-level highlighting, interactive controls, and runs 100% locally for complete privacy.

### Core Features
- [x] **Streaming Audio** - Playback starts in < 1 second with sentence-based streaming
- [x] **Smooth Crossfading** - Seamless transitions between audio chunks (toggleable)
- [x] **Word-Level Highlighting** - Real-time synchronization between audio and text
- [x] **Click-to-Jump Navigation** - Click any word to jump to that position
- [x] **Auto-Play Buttons** - Hover over long paragraphs to see play buttons
- [x] **11 Natural Voices** - American and British accents, male and female
- [x] **Speed Control** - Adjustable playback speed from 0.5x to 4x with loading feedback
- [x] **Volume Control** - Built-in volume slider
- [x] **Draggable Widget** - Floating control panel with full audio controls
- [x] **Keyboard Shortcuts** - Space to play/pause, arrows for speed control
- [x] **Visual Progress Indicators** - Multiple progress tracking systems
- [x] **100% Local** - No internet required, complete privacy

### Advanced Features
- [x] **WebSocket Communication** - Low latency streaming protocol
- [x] **Web Audio API Crossfading** - Equal-power crossfade with WSOLA timing adjustment
- [x] **Smart Text Segmentation** - Intelligent sentence boundary detection with pySBD
- [x] **Performance Optimization** - Handles large texts with adaptive buffering
- [x] **Auto-Reconnection** - Robust connection handling with keep-alive pings
- [x] **Persistent User Preferences** - Saves settings including crossfading preference
- [x] **Theme Support** - Auto/light/dark themes with system detection
- [x] **Comprehensive Testing** - Built-in test framework for audio quality validation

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
./start_streaming.sh  # Streaming version (recommended - instant playback)
# OR
./start_ws.sh         # Standard WebSocket version
# OR
./start_server.sh     # HTTP version (legacy)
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
./start_streaming.sh  # Streaming version (recommended - instant playback)
# OR
./start_ws.sh         # Standard WebSocket version
# OR
./start_server.sh     # HTTP version (legacy)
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
│   ├── server_ws.py         # WebSocket server
│   ├── server_streaming.py  # Streaming WebSocket server (recommended)
│   ├── setup.sh             # Linux setup script
│   ├── setup_macos.sh       # macOS setup script
│   ├── start_server.sh      # HTTP server startup script
│   ├── start_ws.sh          # WebSocket server startup script
│   └── start_streaming.sh   # Streaming server startup script
├── extension/               # Chrome extension files
│   ├── manifest.json        # Extension configuration
│   ├── popup.html          # Extension popup UI
│   ├── css/                # Stylesheets
│   │   ├── popup.css       # Popup styles
│   │   └── content.css     # Content script styles
│   ├── js/                 # JavaScript files
│   │   ├── background.js              # HTTP service worker
│   │   ├── background_ws.js           # WebSocket service worker
│   │   ├── background_streaming.js    # Streaming service worker (recommended)
│   │   ├── content.js                 # Main content script with crossfading toggle
│   │   ├── popup.js                   # Popup script
│   │   ├── audio-transitioner.js      # Advanced crossfading engine with WSOLA
│   │   ├── streaming-audio-player.js  # Web Audio API streaming player
│   │   ├── text-highlighter.js        # Word-level highlighting engine
│   │   ├── sentence-highlighter.js    # Sentence-level highlighting
│   │   ├── audio-sync.js              # Audio-text synchronization
│   │   ├── sentence-audio-sync.js     # Sentence-based synchronization
│   │   ├── simple-text-sync.js        # Lightweight text synchronization
│   │   ├── paragraph-detector.js      # Auto paragraph button insertion
│   │   ├── visual-feedback.js         # Progress indicators and animations
│   │   └── crossfade-test-framework.js # Comprehensive testing framework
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
   ./start_streaming.sh  # Recommended for instant playback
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
- [x] **Streaming Audio System** - Sentence-based streaming for instant playback
- [x] **Advanced Crossfading** - Equal-power crossfade with cosine curves and WSOLA timing
- [x] **Web Audio API Integration** - Seamless audio chunk transitions with dual-channel architecture
- [x] **Word-Level Highlighting** - Real-time synchronization with audio playback
- [x] **Click-to-Jump Navigation** - Interactive word clicking for precise positioning
- [x] **Auto Paragraph Detection** - Smart play buttons for long paragraphs
- [x] **Full Audio Controls** - Play/pause/stop/skip with comprehensive keyboard support
- [x] **Speed & Volume Controls** - Real-time adjustable (0.5x-4x) with loading state feedback
- [x] **Voice Selection** - 11 natural voices with intuitive dropdown selector
- [x] **Draggable Widget** - Minimizable floating control panel with crossfading toggle
- [x] **Visual Progress Tracking** - Multiple progress indicators with real-time updates
- [x] **Theme Support** - Auto/light/dark themes with system preference detection
- [x] **Persistent Preferences** - Comprehensive user settings including crossfading preference
- [x] **Auto-Reconnection** - Robust connection handling with automatic retry logic
- [x] **Performance Optimization** - Adaptive performance tuning for various device capabilities
- [x] **Keyboard Shortcuts** - Space, arrows, Escape for intuitive control
- [x] **Testing Framework** - Comprehensive audio quality validation and performance testing

### Pending Features
- [ ] PDF support
- [ ] Browser action keyboard shortcut
- [ ] Options page for advanced settings
- [ ] Export audio functionality
- [ ] Reading history
- [ ] Bookmarks within audio

## 🚢 Next Steps

1. Add voice/speed selection UI to popup.html
2. Implement keyboard shortcuts (Shift+Y)
3. Add pause/resume functionality
4. Create options page for advanced settings
5. Package extension for Chrome Web Store

---

**Status**: Production-ready with advanced audio features! The extension now includes streaming audio with seamless crossfading, comprehensive highlighting systems, interactive navigation, and a full-featured control widget. Includes extensive testing framework and educational documentation for audio DSP concepts.
