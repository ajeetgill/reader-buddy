# Reader Buddy: Next Steps

Where the project stands and what's planned. Status as of October 2026.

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
- Voice models are pluggable (`backend/engines/`). Supertonic 3 is available as an optional engine for 31 languages.

## Planned

1. **More engines.** Pocket TTS for voice cloning. For engines without word timings, an alignment step would make the highlight exact.
2. **OCR for scanned PDFs**, and EPUB ebooks.
3. **Tables and footnotes in PDFs**: detect them so they're skipped or read in a sensible order.
4. **Click a word to jump there.** Now possible with real word timings (the old `text-highlighter.js` approach was never wired up).
5. **First-chunk latency.** `group_sentences_into_chunks` has an `is_first_batch` option to cap the first chunk at 50 words, but the server never uses it.
6. **Start the server automatically** (e.g. a launch agent on macOS) so it doesn't need a terminal each session.
7. **Configuration.** Either wire up `.env` or remove `.env.example`; nothing reads it today.

## Ideas

- Export audio to a file
- Reading history and resume position
- Other browsers

## Before any release

- Test all 11 voices, several speeds, and long texts (multiple chunks)
- Test stop, pause/resume and speed changes mid-read
- Test server disconnect and reconnect
- Test PDFs (one and two columns, scanned, password-protected) and Word documents
- Test with reduced motion enabled
- Check memory use on long reads
