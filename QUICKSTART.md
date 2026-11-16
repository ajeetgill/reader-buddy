# Reader Buddy: Quick Start

## 1. Install the server (once)

```bash
cd backend
./setup_macos.sh     # macOS
./setup.sh           # Linux (install espeak-ng first)
```

## 2. Start the server (each session)

```bash
cd backend
./start_streaming.sh
```

Keep the terminal open. The first read downloads the voice model, so it's slower.

To skip this step from now on, `./autostart_macos.sh install` (or `./autostart_linux.sh install`) starts the server at every login.

Optional, for other languages: `./install_supertonic.sh` adds Supertonic 3 voices (restart the server afterwards).

## 3. Load the extension (once)

1. Go to `chrome://extensions`.
2. Turn on **Developer mode**.
3. **Load unpacked** → choose the `extension` folder.

## 4. Read something

Select some text on a page and press play in the widget that appears. You can also right-click the selection → **Read with Reader Buddy**, or press **Alt+Shift+R**.

## Things to try

- **Read this page** in the toolbar popup reads a whole article, or a PDF open in Chrome. **Open a file…** reads a PDF, Word document or text file from your computer.

- Change voice and speed in the widget. Speed changes carry on from the current sentence.
- Space to play/pause, ↑/↓ for speed, Shift+←/→ to skip 5 seconds, Escape to close.

## If something's off

- **Server won't start ("Address already in use")**: an old server is still running. `lsof -nP -iTCP:8001 -sTCP:LISTEN` shows its PID; `kill <PID>` stops it.
- **No highlighting**: restart the server so it's the current version, then refresh the page.

More detail is in [README.md](README.md).
