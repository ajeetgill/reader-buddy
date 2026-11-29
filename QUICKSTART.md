# Reader Buddy: Quick Start

## 1. Load the extension (once)

1. Go to `chrome://extensions`.
2. Turn on **Developer mode**.
3. **Load unpacked** → choose the `extension` folder.

## 2. Read something

Select some text on a page and press play in the widget that appears. You can also right-click the selection → **Read with Reader Buddy**, or press **Alt+Shift+R**.

The built-in voice (about 326 MB) starts downloading as soon as the extension is installed. If you press play before it has finished, your computer's own voice reads meanwhile and the player offers to switch once the natural voice is ready. Pressing play always starts the download if it isn't running. Interrupted downloads resume where they stopped. After that a read starts in a second or two.

## Things to try

- **Read this page** in the toolbar popup reads a whole article, or a PDF open in Chrome. **Open a file…** reads a PDF, Word document or text file from your computer.
- Change voice and speed in the widget. Speed changes carry on from the current sentence.
- Space to play/pause, ↑/↓ for speed, Shift+←/→ to skip 5 seconds, Escape to close.

## Optional: the local server

For other languages (Supertonic 3), or if your browser can't run the built-in voice (it needs WebGPU).

```bash
cd backend
./setup_macos.sh     # macOS (once)
./setup.sh           # Linux (once; install espeak-ng first)
./start_streaming.sh # each session, or:
./autostart_macos.sh install   # start it at every login (Linux: ./autostart_linux.sh install)
```

The extension uses the server by itself whenever it is running. `./install_supertonic.sh` adds the Supertonic 3 voices (restart the server afterwards).

## If something's off

- **"This browser can't run the built-in voice"**: use the local server above.
- **Server won't start ("Address already in use")**: an old server is still running. `lsof -nP -iTCP:8001 -sTCP:LISTEN` shows its PID; `kill <PID>` stops it.
- **No highlighting with the server**: restart the server so it's the current version, then refresh the page.

More detail is in [README.md](README.md).
