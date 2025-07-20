# Reader Buddy - How to Use

Reader Buddy is a Chrome extension that converts selected text to natural-sounding speech using the local Kokoro TTS engine.

## Prerequisites

### All Platforms
1. **Python 3.8+** installed on your system
2. **Google Chrome** browser
3. **Git** (for cloning the repository)

### macOS Specific
- **Homebrew** package manager (install from https://brew.sh)
- Run: `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`

### Linux Specific
- **apt-get** or equivalent package manager
- **sudo** privileges for installing system packages

## Installation

### Step 1: Clone the Repository
```bash
git clone https://github.com/yourusername/reader-buddy.git
cd reader-buddy
```

### Step 2: Set Up the Backend Server

1. Navigate to the backend directory:
   ```bash
   cd backend
   ```

2. Run the setup script (first time only):
   
   **For macOS:**
   ```bash
   ./setup_macos.sh
   ```
   
   **For Linux:**
   ```bash
   ./setup.sh
   ```
   
   The setup script will:
   - Create a Python virtual environment to isolate dependencies
   - Install espeak-ng (text-to-phoneme converter that helps Kokoro pronounce words correctly)
   - Install all Python packages including Kokoro TTS
   - Use CPU-optimized PyTorch to minimize download size

3. Start the TTS server (choose one):
   ```bash
   ./start_server.sh    # Standard HTTP server
   # OR
   ./start_ws.sh        # WebSocket server (recommended for better performance)
   ```
   
   The server will start on `http://localhost:8000` (health check) and `ws://localhost:8001` (WebSocket) if using WebSocket version. Keep this terminal window open.
   
   **Note**: The first time you use a voice, Kokoro will download the model files (~50-100MB per voice). This is a one-time download per voice.

### Step 3: Install the Chrome Extension

1. Open Google Chrome
2. Navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked"
5. Select the `extension` folder from the cloned repository
6. The Reader Buddy icon should appear in your Chrome toolbar

## Using Reader Buddy

### Method 1: Text Selection Button
1. Select any text on a webpage
2. A small speaker button will appear near your selection
3. Click the button to hear the text read aloud

### Method 2: Right-Click Context Menu
1. Select text on any webpage
2. Right-click on the selected text
3. Choose "Read with Reader Buddy" from the context menu

### Method 3: Extension Popup
1. Click the Reader Buddy icon in your Chrome toolbar
2. Select text on the current page
3. Click "Read Selected Text" in the popup

### Stopping Audio
- Click the "Stop" button in the extension popup
- Or click the stop button that appears while audio is playing

## Features

- **Natural Voice**: Uses Kokoro TTS for high-quality speech synthesis
- **Text Highlighting**: Highlights text as it's being read
- **Multiple Voices**: Supports various voice options (configurable in future versions)
- **Adjustable Speed**: Speech rate can be adjusted (coming soon)

## Troubleshooting

### Backend Server Not Running
- Ensure the Python server is running in a terminal window
- Check that no other application is using port 8000
- Verify all Python dependencies are installed correctly
- Make sure you've activated the virtual environment: `source venv/bin/activate`

### macOS Specific Issues
- **"espeak-ng not found"**: Install Homebrew and run `brew install espeak-ng`
- **"Python3 not found"**: Install via `brew install python3`
- **SSL Certificate errors**: Run `pip install --upgrade certifi`

### Linux Specific Issues
- **"espeak-ng not found"**: Run `sudo apt-get install espeak-ng`
- **Permission denied**: Make sure scripts are executable: `chmod +x *.sh`

### No Audio Output
- Check your system volume settings
- Ensure the backend server shows no errors
- Try refreshing the webpage and re-selecting text
- Check if espeak-ng is properly installed: `espeak-ng --version`

### Extension Not Working
- Make sure the extension is enabled in Chrome
- Check the browser console for error messages (F12 → Console tab)
- Try reloading the extension from `chrome://extensions/`
- Ensure the backend server is running (check for "Backend connected ✓" in popup)

### First-Time Model Download
- The first time you use a voice, Kokoro will download the model files
- This may take a few minutes depending on your internet connection
- Models are stored in `~/.cache/kokoro/` (you can delete this folder to re-download)
- Subsequent uses will be much faster

## Advanced Configuration

### Changing the Default Voice
Edit `backend/server.py` and modify the `voice` variable in the `/tts` endpoint.

Available voices:
- `af`, `af_bella`, `af_nicole`, `af_sarah`, `af_sky` (American Female)
- `am_adam`, `am_michael` (American Male)
- `bf_emma`, `bf_isabella` (British Female)
- `bm_george`, `bm_lewis` (British Male)

### Adjusting Speech Speed
The backend supports speed adjustment between 0.5x and 2.0x. This feature will be exposed in the UI in future versions.

## Technical Details

### Why espeak-ng?
Reader Buddy uses espeak-ng for text-to-phoneme conversion. This helps Kokoro TTS pronounce words correctly by converting text into phonetic representations. For example:
- "through" → /θruː/
- "knight" → /naɪt/
- Numbers like "123" → "one twenty three"

This ensures accurate pronunciation of irregular spellings, homographs, and foreign words.

### System Architecture
1. **Chrome Extension** → Captures selected text
2. **Local Flask Server** → Processes requests on localhost:8000
3. **espeak-ng** → Converts text to phonemes
4. **Kokoro TTS** → Neural network generates natural speech
5. **Audio Stream** → Returned to browser for playback

## Privacy & Security

- Reader Buddy processes all text locally on your computer
- No text or audio is sent to external servers
- The extension only activates when you explicitly select text to read
- All processing happens on localhost - your data never leaves your machine

## Support

For issues or feature requests, please visit the project's GitHub repository.