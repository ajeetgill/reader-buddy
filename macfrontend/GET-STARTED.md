# Getting Started with Reader Buddy Desktop

This guide will help you get Reader Buddy Desktop up and running on your macOS system in just a few minutes.

## 🚀 Quick Start (5 minutes)

### Step 1: Prerequisites Check
Ensure you have the following installed:
- **Node.js** (v16+): Check with `node --version`
- **Rust**: Check with `rustc --version`
- **Xcode Command Line Tools**: Check with `xcode-select --version`

If missing, install them:
```bash
# Install Node.js (using Homebrew)
brew install node

# Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Install Xcode Command Line Tools
xcode-select --install
```

### Step 2: Start the TTS Backend
The desktop app requires the Flask TTS server to be running:

```bash
# Navigate to backend directory
cd ../backend

# First time setup (macOS)
./setup_macos.sh

# Start the streaming server (recommended)
./start_streaming.sh
```

You should see:
```
* Running on http://localhost:8000
WebSocket server started on ws://localhost:8001
```

### Step 3: Install & Run the Desktop App

In a new terminal:
```bash
# Navigate to the desktop app directory
cd macfrontend

# Install dependencies
npm install

# Run in development mode
npm run tauri dev
```

The app will launch automatically! 🎉

## 📖 Basic Usage

### Adding Files
1. **Drag & Drop**: Drag any text file onto the sidebar
2. **Browse**: Click the + button in the sidebar
3. **Supported formats**: .txt, .md, .rtf (PDF/EPUB coming soon)

### Playing Text
1. Click on a file in the sidebar to load it
2. Click the play button or press `Space`
3. Click any word to jump to that position

### Keyboard Shortcuts
- **Space**: Play/Pause
- **Cmd+O**: Open file
- **Shift+←/→**: Skip backward/forward 5 seconds
- **↑/↓**: Increase/decrease speed
- **Escape**: Stop playback

### Customization
- **Voice**: Choose from 11 natural voices
- **Speed**: Adjust from 0.5x to 4x
- **Volume**: Control playback volume
- **Theme**: Auto/Light/Dark modes
- **Crossfading**: Toggle smooth audio transitions

## 🛠️ Troubleshooting

### "Connection Failed" Error
1. Ensure the backend is running (`./start_streaming.sh`)
2. Check http://localhost:8000/health in your browser
3. Restart both the backend and the app

### No Audio Output
1. Check system volume isn't muted
2. Ensure a voice is selected in the dropdown
3. Try a different voice option
4. Check the console for errors (View → Developer → Developer Tools)

### Files Won't Load
1. Check file permissions
2. Ensure files are UTF-8 encoded
3. Try with a simple .txt file first
4. Very large files (>10MB) may take time to process

### App Won't Start
1. Make sure no other app is using port 1420
2. Try: `killall node` then restart
3. Delete `node_modules` and run `npm install` again

## 🏃‍♂️ Development Workflow

### Making Changes
1. **Frontend changes** (HTML/CSS/JS): Save files and the app auto-reloads
2. **Rust changes**: The app will rebuild and restart automatically
3. **Backend changes**: Restart the Flask server with Ctrl+C and `./start_streaming.sh`

### Building for Production
```bash
# Create optimized build
npm run tauri build

# Find your app in:
# src-tauri/target/release/bundle/macos/Reader Buddy.app
```

### Installing the Built App
1. Drag `Reader Buddy.app` to your Applications folder
2. First launch: Right-click → Open (due to macOS security)
3. The app will remember your preferences

## 💡 Pro Tips

1. **Queue Multiple Files**: Select several files at once when browsing
2. **Speed Memory**: The app remembers speed per voice
3. **Text Navigation**: Use Cmd+F to search within text
4. **Window Management**: Cmd+M to minimize, Cmd+W to hide
5. **System Tray**: Access quick controls without opening the main window

## 📚 Next Steps

- Read the full [README](README.md) for detailed documentation
- Check [CLAUDE.md](../CLAUDE.md) for technical implementation details
- Explore the [backend documentation](../backend/STREAMING_IMPROVEMENTS.md)
- Join our community for tips and support

## 🐛 Found a Bug?

Please report issues with:
1. Your macOS version
2. Steps to reproduce
3. Console error messages (if any)
4. Backend server logs

## 🎯 Quick Feature Reference

| Feature | How to Use |
|---------|------------|
| Play/Pause | Space bar or play button |
| Jump to word | Click any word in the text |
| Change voice | Dropdown in bottom controls |
| Adjust speed | Slider or ↑/↓ keys |
| Skip content | Shift+←/→ or skip buttons |
| Open file | Cmd+O or + button |
| Minimize to tray | Click the minimize button |
| Quick play | Right-click tray icon → Play/Pause |

Happy reading! 🎧📚