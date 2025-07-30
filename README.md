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
- [x] **Audio Caching** - Hybrid IndexedDB + memory cache for instant replay
- [x] **WebSocket Communication** - Low latency streaming protocol
- [x] **Web Audio API Crossfading** - Equal-power crossfade with WSOLA timing adjustment
- [x] **Smart Text Segmentation** - Intelligent sentence boundary detection with pySBD
- [x] **Performance Optimization** - Handles large texts with adaptive buffering
- [x] **Auto-Reconnection** - Exponential backoff with jitter (1s→30s max)
- [x] **Persistent User Preferences** - Saves settings including crossfading preference
- [x] **Theme Support** - Auto/light/dark themes with system detection
- [x] **Comprehensive Testing** - Built-in test framework for audio quality validation
- [x] **Text Size Limits** - Intelligent 50k char / 8k word limits with user guidance
- [x] **Connection Status Indicator** - Real-time visual feedback in widget
- [x] **Lucide Icons** - Bundled icon library for consistent UI
- [x] **Accessibility** - Full `prefers-reduced-motion` support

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

### 3. Environment Configuration (Optional)

Reader Buddy now supports configuration via environment variables. Copy the example file and customize as needed:

```bash
# Copy the example environment file
cp .env.example .env

# Edit the .env file to customize settings
nano .env  # or use your preferred editor
```

Key configuration options:
- **Backend URLs**: Customize server endpoints (default: localhost:8000/8001)
- **WebSocket Settings**: Reconnection delays, max attempts
- **Text Limits**: Maximum text size for processing
- **Performance**: Update intervals for progress tracking
- **UI Settings**: Default voice, speed, volume, z-index

### 4. Load Extension in Chrome

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the `extension` directory from this project
5. The Reader Buddy icon should appear in your toolbar

### 5. Start Using Reader Buddy

1. Ensure the backend server is running (see Quick Start above)
2. Navigate to any webpage with text content
3. Select text you want to hear
4. Click the Reader Buddy icon or use the floating widget
5. The connection status indicator will show if backend is connected

## 📁 Project Structure

```
reader-buddy/
├── README.md                 # This file
├── How-to-use.md            # End-user documentation
├── .env.example             # Environment configuration template
├── FIXES_SUMMARY.md         # Summary of all bug fixes and improvements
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
│   │   ├── icons/                     # Icon library
│   │   │   └── lucide-icons.js        # Bundled lucide icons
│   │   ├── audio-cache-manager.js     # Hybrid cache system for instant playback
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
   - Check the connection status indicator in the widget (wifi icon)
   - Ensure Flask server is running: `cd backend && ./start_streaming.sh`
   - The extension will automatically retry with exponential backoff
   - After 10 failed attempts, restart the server and reload the page

2. **No Audio Output**
   - First run downloads Kokoro model (~82MB)
   - Check Python console for errors
   - Ensure espeak-ng is installed
   - Try selecting smaller text portions if large texts fail

3. **Extension Not Working**
   - Check Chrome DevTools console for errors
   - Verify all file paths in manifest.json
   - Ensure content scripts are injected
   - Check if other extensions are interfering

4. **Text Too Large Error**
   - Maximum supported: 50,000 characters or 8,000 words
   - Select smaller portions of text
   - The extension will show a helpful error message

5. **Performance Issues**
   - The extension respects `prefers-reduced-motion` settings
   - Update intervals are optimized for performance
   - Try disabling crossfading if audio stutters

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

## 🆕 Recent Improvements (Latest Update)

1. **Audio Caching System (NEW!)**
   - Hybrid IndexedDB + memory cache for instant playback
   - Cached audio plays immediately without server requests
   - Smart cache management with 500MB storage limit
   - Clear cache button in widget settings
   - Cache stats display showing usage and items

2. **Robust Connection Management**
   - Exponential backoff with jitter for WebSocket reconnection
   - Maximum retry attempts with user notification
   - Real-time connection status indicator

3. **Performance & Accessibility**
   - Optimized update intervals (100ms → 250ms)
   - Full `prefers-reduced-motion` support
   - Reduced z-index values for better compatibility
   - Configurable initial playback delay (0-1000ms)

4. **User Experience**
   - Actionable error messages with troubleshooting steps
   - Text size limits with clear guidance
   - Bundled lucide-icons for consistent UI

5. **Configuration**
   - Added `.env.example` for easy customization
   - All major settings are now configurable

See `FIXES_SUMMARY.md` for complete details.

## 🚢 Next Steps

1. Add voice/speed selection UI to popup.html ✅ (Already implemented)
2. Implement keyboard shortcuts (Shift+Y)
3. Add pause/resume functionality ✅ (Already implemented)
4. Create options page for advanced settings
5. Package extension for Chrome Web Store

---

**Status**: Production-ready with advanced audio features! The extension now includes streaming audio with seamless crossfading, comprehensive highlighting systems, interactive navigation, and a full-featured control widget. Includes extensive testing framework and educational documentation for audio DSP concepts.
