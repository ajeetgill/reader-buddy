# Reader Buddy

Natural text-to-speech Chrome extension using local Kokoro TTS.

## Quick Start

1. Run the setup script:
   ```bash
   chmod +x setup.sh
   ./setup.sh
   ```

2. Start the backend server:
   ```bash
   cd backend
   source venv/bin/activate
   python server.py
   ```

3. Load the extension in Chrome:
   - Go to `chrome://extensions/`
   - Enable "Developer mode"
   - Click "Load unpacked"
   - Select the `extension` directory

4. Test it:
   - Go to any webpage
   - Select some text
   - Click the floating "Read" button or use the extension icon

## Notes

- First run will download the Kokoro model (~82MB)
- Requires Python 3.8+ and Chrome/Chromium browser
- Works completely offline once set up

For detailed information, see README.md
