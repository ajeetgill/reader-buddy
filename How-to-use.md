# Reader Buddy - How to Use

Reader Buddy is an advanced Chrome extension that converts selected text to natural-sounding speech using the local Kokoro TTS engine. It features instant streaming playback, word-level highlighting, interactive controls, and runs 100% locally for complete privacy.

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

### Step 2: Configure Environment (Optional)

Reader Buddy supports configuration via environment variables:

```bash
# Copy the example configuration
cp .env.example .env

# Edit to customize settings (optional)
nano .env  # or use your preferred editor
```

### Step 3: Set Up the Backend Server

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
   ./start_streaming.sh  # Streaming server (recommended - instant playback)
   # OR
   ./start_ws.sh         # Standard WebSocket server
   # OR
   ./start_server.sh     # HTTP server (legacy)
   ```
   
   The server will start on `http://localhost:8000` (health check) and `ws://localhost:8001` (WebSocket). The streaming version provides instant audio playback (< 1 second) by progressively sending audio chunks. Keep this terminal window open.
   
   **Note**: The first time you use a voice, Kokoro will download the model files (~50-100MB per voice). This is a one-time download per voice.

### Step 4: Install the Chrome Extension

1. Open Google Chrome
2. Navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked"
5. Select the `extension` folder from the cloned repository
6. The Reader Buddy icon should appear in your Chrome toolbar
7. Look for the connection status indicator (wifi icon) in the widget

## Using Reader Buddy

### Method 1: Text Selection Widget
1. Select any text on a webpage (max 50k characters)
2. A floating control widget appears with audio controls
3. The widget includes:
   - Connection status indicator (green wifi = connected, red = disconnected)
   - Play/Pause button
   - Stop button
   - Skip forward/backward (5 seconds)
   - Progress bar (click to jump to any position)
   - Speed control (0.5x to 4x)
   - Volume control
   - Voice selection (11 natural voices)
   - Minimize/expand toggle
   - Draggable interface
   - Smooth crossfading toggle

### Method 2: Right-Click Context Menu
1. Select text on any webpage
2. Right-click on the selected text
3. Choose "Read with Reader Buddy" from the context menu

### Method 3: Extension Popup
1. Click the Reader Buddy icon in your Chrome toolbar
2. Select text on the current page
3. Click "Read Selected Text" in the popup

### Method 4: Paragraph Play Buttons
1. Hover over any paragraph with 50+ words
2. A play button appears on the left
3. Click to read that entire paragraph

### Audio Controls
- **Play/Pause**: Click the play button or press Space
- **Stop**: Click the stop button
- **Skip**: Use the forward/backward buttons (±5 seconds)
- **Jump to Position**: Click anywhere on the progress bar
- **Speed Control**: Adjust slider or use arrow keys (up/down) - shows loading state
- **Volume**: Adjust the volume slider
- **Word Navigation**: Click any highlighted word to jump there
- **Smooth Crossfading**: Toggle checkbox to enable/disable seamless audio transitions

## Features

### Core Features
- **Streaming Audio**: Playback starts in < 1 second with progressive loading
- **Smooth Crossfading**: Seamless transitions between audio chunks (toggleable)
- **Word-Level Highlighting**: Real-time synchronization between audio and text
- **Click-to-Jump**: Click any word to jump to that position in the audio
- **Auto Play Buttons**: Hover over long paragraphs to see play buttons
- **11 Natural Voices**: American and British accents, male and female options
- **Speed Control**: Adjustable from 0.5x to 4x speed with loading feedback
- **Volume Control**: Built-in volume adjustment
- **Draggable Widget**: Moveable control panel that remembers position

### Advanced Features
- **Keyboard Shortcuts**: 
  - Space: Play/Pause
  - Arrow Up/Down: Adjust speed
  - Shift + Arrow Left/Right: Skip ±5 seconds
  - Escape: Close widget
- **Visual Progress**: Multiple progress indicators with real-time updates
- **Theme Support**: Auto/Light/Dark themes with system detection
- **Persistent Settings**: Remembers your preferences including crossfading setting
- **Performance Optimized**: Handles large texts efficiently with adaptive optimization
- **A/B Testing**: Compare audio quality with crossfading on/off

### Audio Quality Features
- **Equal-Power Crossfading**: Maintains constant volume during transitions
- **WSOLA Timing**: Advanced audio processing for optimal chunk alignment
- **Adaptive Performance**: Automatically optimizes based on device capabilities
- **Zero Audio Gaps**: Seamless playback without interruptions

### Recent Improvements
- **Connection Status**: Real-time indicator shows backend connection state
- **Smart Reconnection**: Exponential backoff (1s→30s) prevents server overload
- **Text Size Limits**: Enforces 50k char / 8k word limit with helpful messages
- **Better Error Messages**: Actionable troubleshooting steps for all errors
- **Performance Optimization**: Reduced update intervals for smoother playback
- **Accessibility**: Respects `prefers-reduced-motion` system setting
- **Beautiful Icons**: Consistent UI with bundled lucide icons library

## Troubleshooting

### Backend Server Not Running
- Check the connection status indicator (wifi icon) in the widget
- Ensure the Python server is running in a terminal window
- Check that no other application is using ports 8000/8001
- Verify all Python dependencies are installed correctly
- Make sure you've activated the virtual environment: `source venv/bin/activate`
- Extension will automatically retry connection with exponential backoff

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
- Ensure the backend server is running (check wifi icon in widget)

### Text Too Large Error
- Reader Buddy has a maximum limit of 50,000 characters or 8,000 words
- Select smaller portions of text for reading
- The extension will show a helpful error message with the exact limits
- This prevents browser freezing and ensures smooth performance

### First-Time Model Download
- The first time you use a voice, Kokoro will download the model files
- This may take a few minutes depending on your internet connection
- Models are stored in `~/.cache/kokoro/` (you can delete this folder to re-download)
- Subsequent uses will be much faster

## Voice Options

Reader Buddy includes 11 high-quality voices:

### American Voices
- **Female**: Bella, Nicole, Sarah, Sky, Heart
- **Male**: Adam, Michael

### British Voices
- **Female**: Emma, Isabella
- **Male**: George, Lewis

You can change voices using the dropdown in the control widget. Your selection is saved automatically.

## Keyboard Shortcuts

### Widget Controls
- **Space**: Play/Pause audio
- **Escape**: Close widget
- **Arrow Up**: Increase speed (+0.25x)
- **Arrow Down**: Decrease speed (-0.25x)
- **Shift + Arrow Left**: Skip backward 5 seconds
- **Shift + Arrow Right**: Skip forward 5 seconds

### During Playback
- **Click any word**: Jump to that position
- **Click progress bar**: Jump to specific time

## Technical Details

### Why espeak-ng?
Reader Buddy uses espeak-ng for text-to-phoneme conversion. This helps Kokoro TTS pronounce words correctly by converting text into phonetic representations. For example:
- "through" → /θruː/
- "knight" → /naɪt/
- Numbers like "123" → "one twenty three"

This ensures accurate pronunciation of irregular spellings, homographs, and foreign words.

### System Architecture

#### Streaming Mode (Recommended)
1. **Chrome Extension** → Captures selected text and initializes word wrapping
2. **WebSocket Connection** → Maintains persistent connection to server
3. **Flask Server** → Splits text into sentences for natural prosody
4. **espeak-ng** → Converts text to phonemes for accurate pronunciation
5. **Kokoro TTS** → Generates audio chunks progressively
6. **Streaming Protocol** → Sends PCM16 audio chunks as they're generated
7. **Web Audio API** → Schedules chunks for gapless playback
8. **Word Synchronization** → Highlights words in real-time with audio

#### Key Components
- **Text Highlighter**: Wraps words in interactive spans
- **Audio Sync Manager**: Coordinates audio timing with highlighting
- **Streaming Player**: Web Audio API-based progressive player
- **Paragraph Detector**: Auto-detects long content for play buttons
- **Visual Feedback**: Progress bars and status indicators

## Privacy & Security

- Reader Buddy processes all text locally on your computer
- No text or audio is sent to external servers
- The extension only activates when you explicitly select text to read
- All processing happens on localhost - your data never leaves your machine

## Support

For issues or feature requests, please visit the project's GitHub repository.