# Tests

Run every test from this folder:

```bash
cd tests
npm install          # once
npm test
```

`npm test` runs:

| Folder | What it checks |
|---|---|
| `extension/` | Word highlighting, the audio player (pause, seek, ends), progress bar and timer, voices and models, finding the article on a page, message routing in the background script, the reader page (PDF, Word, text files), which voice backend reads (local server or built-in), and the built-in voice's chunking, phonemes, word timings and stream messages (checked against the server's) |
| `pdf/` | PDF reading order: running headers and page numbers skipped, words split across lines rejoined, one and two columns (including narrow IEEE-style gutters and the sideways arXiv stamp) |
| `server/` | The Python server with stand-in voice models (no downloads): both engines, switching models, Supertonic missing or crashing, web pages refused, the model freed when idle |

The server tests use `backend/venv`, and need ports 8000 and 8001 free, so stop your own server first (they're skipped, with a note, if it's running).

## Real-browser test (optional)

`npm run test:browser` also loads the extension in a real Chromium: no pop-ups while it's switched off, a clear message when the server is down, that pressing play opens the player and lights up words, and that with no server the built-in voice reads (with a stand-in for the model, so nothing is downloaded). It needs Playwright once:

```bash
pip install playwright && playwright install chromium
```

## Release verification

Run `npm run test:release` here to require the extension, PDF, server and Chromium
groups. The command fails if a group is skipped. Install the backend dependencies
and Playwright's Chromium first, and leave localhost ports 8000, 8001 and 8123
free. Set `READER_BUDDY_BROWSER_PYTHON` to the Python executable with Playwright
installed if it differs from `python3`.

## Test files

`fixtures/` holds the sample PDFs and Word document. They're made by the scripts in `fixtures/make/` (they need `reportlab`), so they can be regenerated or extended.

`fixtures/engine-chunking.json` holds what the Python server's chunking functions return for some sample texts (`fixtures/make/make_engine_fixtures.py`, run with `backend/venv/bin/python`); the built-in voice must match it. `fixtures/engine-kokoro.json` holds phonemes and phoneme durations recorded from the model (`fixtures/make/make_kokoro_fixture.mjs`).

The older `crossfade-test-*` and `performance-validation.js` files are manual browser checks from the crossfading work; `npm test` doesn't run them.
