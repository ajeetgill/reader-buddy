# Reader Buddy Desktop

A native macOS desktop application for text-to-speech using Kokoro TTS, built with Tauri.

## Features

- 🎯 **Native macOS Experience**: Built with Tauri for optimal performance
- 🎤 **11 High-Quality Voices**: American and British accents, male and female
- 📁 **File Management**: Drag & drop support for .txt, .md, .rtf, .pdf, .epub
- 🎵 **Streaming Audio**: Instant playback with < 1 second latency
- 🔍 **Word-Level Highlighting**: Real-time synchronization with audio
- 🎛️ **Advanced Controls**: Speed (0.5x-4x), volume, voice selection
- 🌈 **Smooth Crossfading**: Optional audio chunk blending
- 🌓 **Theme Support**: Auto/Light/Dark modes
- ⌨️ **Global Shortcuts**: Space (play/pause), Cmd+O (open file)
- 💾 **Persistent Settings**: Remembers your preferences

## Prerequisites

1. **Backend Server**: The Flask TTS server must be running
   ```bash
   cd ../backend
   ./start_streaming.sh  # Recommended for instant playback
   ```

2. **Development Tools**:
   - Node.js (v16 or later)
   - Rust and Cargo
   - Xcode Command Line Tools

## Installation

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Install Tauri CLI** (if not already installed):
   ```bash
   npm install -g @tauri-apps/cli
   ```

## Development

Run the app in development mode:
```bash
npm run tauri dev
```

This will:
- Start the Vite dev server on http://localhost:1420
- Launch the Tauri app window
- Enable hot module replacement for frontend changes

## Building

Build the app for production:
```bash
npm run tauri build
```

The built app will be in `src-tauri/target/release/bundle/`:
- **macOS**: `Reader Buddy.app` in the `macos` folder
- **DMG**: `Reader Buddy_0.1.0_x64.dmg` for distribution

## Usage

1. **Start the Backend**: Ensure the Flask server is running on localhost:8000/8001
2. **Launch the App**: Open Reader Buddy from Applications or run in dev mode
3. **Add Files**: 
   - Drag & drop files onto the sidebar
   - Click the + button to browse
   - Supported: .txt, .md, .rtf, .pdf*, .epub*
4. **Playback Controls**:
   - Select a file from the sidebar
   - Use bottom controls for play/pause/stop
   - Adjust speed and volume as needed
   - Click any word to jump to that position
5. **Keyboard Shortcuts**:
   - `Space`: Play/Pause
   - `Cmd+O`: Open file
   - `Shift+←/→`: Skip backward/forward
   - `↑/↓`: Adjust speed
   - `Escape`: Stop playback

## Architecture

```
macfrontend/
├── src/                    # Frontend source
│   ├── js/                # JavaScript modules
│   │   ├── app.js        # Main application
│   │   ├── websocket.js  # WebSocket handler
│   │   ├── audio-player.js # Audio playback
│   │   ├── file-handler.js # File management
│   │   └── text-sync.js  # Text highlighting
│   └── styles.css        # Application styles
├── src-tauri/            # Rust backend
│   ├── src/
│   │   ├── main.rs      # Application entry
│   │   ├── commands.rs  # Tauri commands
│   │   └── lib.rs       # Library entry
│   └── tauri.conf.json  # Tauri configuration
└── index.html           # Main HTML file
```

## Configuration

### Preferences
User preferences are stored in:
- **macOS**: `~/Library/Application Support/com.readerbuddy.desktop/`

### Voices
Available voices:
- American Female: af_bella, af_nicole, af_sarah, af_sky, af_heart
- American Male: am_adam, am_michael  
- British Female: bf_emma, bf_isabella
- British Male: bm_george, bm_lewis

## Troubleshooting

### Backend Connection Issues
- Ensure Flask server is running: `cd ../backend && ./start_streaming.sh`
- Check http://localhost:8000/health for server status
- Verify firewall settings allow local connections

### Audio Not Playing
- Check volume settings in app and system
- Ensure a voice is selected
- Check console for WebSocket errors

### File Not Loading
- Verify file permissions
- Check file encoding (UTF-8 recommended)
- PDF/EPUB support requires additional setup

## Development Notes

- The app uses native WebSocket for streaming audio
- PCM16 audio chunks are decoded using Web Audio API
- Text synchronization uses simple time-based tracking
- Crossfading uses overlapping audio contexts

## Future Enhancements

- [ ] Complete PDF/EPUB text extraction
- [ ] Export to MP3 functionality
- [ ] Bookmarks and resume playback
- [ ] Multi-language support
- [ ] Cloud sync for preferences

## License

MIT License - See LICENSE file for details