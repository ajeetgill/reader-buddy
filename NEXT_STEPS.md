# Reader Buddy: Next Steps

Where the project stands and what's planned. Status as of November 2026.

## Recently fixed

- Word highlighting now follows Kokoro's real word timings instead of a 150 wpm estimate, and no longer rewrites the page's HTML.
- British voices use Kokoro's British-English pipeline (previously they were read with American pronunciation).
- Synthesis runs in a worker thread; stopping, starting a new read or closing the tab cancels generation on the server.
- Changing speed carries on from the current sentence instead of restarting, works after the server has finished sending audio, and waits for the slider to settle.
- Text with no final punctuation is no longer cut off.
- Server chunking handles repeated sentences correctly.
- The health-check server listens on localhost only.
- Pausing after the server had finished sending no longer ends playback.

- Read this page / Read from here read whole articles without selecting.
- PDFs, Word documents and text files open in a reader page (PDF.js and mammoth, bundled).
- Faster first audio: chunks ramp up (one sentence, then ~40 words, then normal size) and the model is warmed up at start.
- Alt+click a word (or right-click → Read from here) starts reading there.
- No server notices while the extension is switched off; with it on, one clear message only while the player is open.
- Removed unused code that was loaded into every page (old highlighter and estimated-sentence fallback).
- Regression tests live in `tests/` and run with `npm test`.
- Voice models are pluggable (`backend/engines/`). Supertonic 3 is available as an optional engine for 31 languages.

## Planned

1. **More engines.** Pocket TTS for voice cloning. For engines without word timings, an alignment step would make the highlight exact.
2. **OCR for scanned PDFs**, and EPUB ebooks.
3. **Tables and footnotes in PDFs**: detect them so they're skipped or read in a sensible order.
4. **Start the server automatically** (e.g. a launch agent on macOS) so it doesn't need a terminal each session.
5. **Remember where you stopped**: resume a page or PDF from the last sentence, and a recent-reads list.
6. **Configuration.** Either wire up `.env` or remove `.env.example`; nothing reads it today.

## Ideas

- Export audio to a file
- Reading history and resume position
- Other browsers

## Before any release

- Run `npm test` in `tests/` (and `npm run test:browser`)

- Test all 11 voices, several speeds, and long texts (multiple chunks)
- Test stop, pause/resume and speed changes mid-read
- Test server disconnect and reconnect
- Test PDFs (one and two columns, scanned, password-protected) and Word documents
- Test with reduced motion enabled
- Check memory use on long reads
