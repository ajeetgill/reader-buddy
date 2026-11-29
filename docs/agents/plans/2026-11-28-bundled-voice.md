# Ship the natural voice inside the extension; drop the system voice; fix the replay-cache error

## Context

The user tested the fix branch (`fix/voice-quality-and-download`, 8 commits ahead of `main`). The sound works now, but:

1. **An error shows in `chrome://extensions`:** `Cache lookup failed: TypeError: cachedData.toStreamingFormat is not a function` (`audio-playback.js:533`).
   - This bug dates from July 2025 (`300714b`).
   - `AudioCacheManager.get()` returns `dbEntry.data` exactly as IndexedDB gives it back. IndexedDB copies drop class methods, so the object is a plain `{chunks, metadata}`, not a `CachedAudioData`.
   - So every replay after a page reload fails, logs this error, and quietly generates the audio again.
2. **The user rejects the "Mac voice while downloading" fallback** (step 6, commit `787c3dd`). It sounds worse than the natural voice, and it varies by platform.
3. **The user wants it to work like an app:** when they install the extension, the voice comes with it and is ready to use. Decision: **bundle the voice in the extension package.**

Facts behind that decision:
- The Chrome Web Store accepts packages up to 2 GB.
- Model weights zip to 93% (measured on a 48 MB slice), so the store download is about 315 MB, and about 360 MB once installed.
- The user accepted the trade-offs: installing takes as long as that download, and each update may re-download the full package, since Chrome doesn't document partial updates for extensions.
- Gains:
  - ready the moment installation finishes
  - works offline
  - no runtime requests to Hugging Face, which simplifies the privacy policy
  - a large amount of download code goes away

Facts from the code that make this a small change:
- kokoro-js already ships the voice files (`tools/node_modules/kokoro-js/voices/*.bin`, 522,240 bytes each), but in a browser it fetches them from Hugging Face (`k(e)` in `dist/kokoro.js`).
- `generate_from_ids` only:
  - slices the voice: `offset = 256 * min(max(tokens - 2, 0), 509)`, then 256 floats
  - calls `tts.model({input_ids, style, speed})`

  So we can do the same with files read from the package.
- `KokoroEngine._initialize(weights, metadata)` in `extension/js/engine/kokoro.js` already accepts the model and its config files from any source, through transformers.js's `customCache`. Feeding it package files is a small change.

## Plan

### 1. Fix the replay-cache error
- `extension/js/audio-cache-manager.js`:
  - Add `static from(data)` on `CachedAudioData`. It returns `data` unchanged if it is already an instance, otherwise `new CachedAudioData(data.chunks, data.metadata)`.
  - Use it in `get()` for both the memory and the database paths, and store the rebuilt object when an entry moves into the memory cache.
- Test `tests/extension/audio-cache.test.js`:
  - Simulate a database hit with `structuredClone(entry)`, to check the result has `toStreamingFormat()` and that it works.
  - Check a memory hit still works.
- Commit on its own.

### 2. Remove the system-voice fallback
- `git revert 787c3dd`, resolving any conflict in `docs/agents/STATUS.md` by hand. This removes:
  - `system-backend.js`, `system-speech.js` and `WordSync.speakingAt`
  - the note bar CSS, the Settings toggle and the `tts` permission
  - the doc text and the related tests
- DECISIONS: set D-004 to "superseded by D-009". The user decided the natural voice is the only voice.

### 3. Bundle the voice
- **Files:** new folder `extension/models/kokoro/`, gitignored, because GitHub refuses files over 100 MB. It holds:
  - `model.onnx` (fp32)
  - `config.json`, `tokenizer.json`, `tokenizer_config.json`
  - `voices/<id>.bin` for the 11 voices in `VOICES` (`kokoro.js`)
- **`tools/fetch-model.mjs`**: Node built-ins only.
  - Downloads every file from pinned Hugging Face revisions:
    - the model and config files from `onnx-community/Kokoro-82M-v1.0-ONNX-timestamped@dd4401a9…`
    - the voices from `onnx-community/Kokoro-82M-v1.0-ONNX` at a pinned revision, recorded when implementing
  - Checks each file's SHA-256 and size against the catalog, and skips files already present and correct.
  - `--verify` only checks, and fails with clear instructions.
  - Add `npm run fetch-model` in `tools/package.json`.
- **`extension/js/engine/model-catalog.js`** becomes a list of package files: path, bytes, SHA-256, plus `voiceBytes` (their total) and `dtype: 'fp32'`.
  - Upstream URLs move into the fetch tool.
  - Remove `cachedResponse`, `isDownloaded`, the download progress text and `setupSummary`.
  - Keep a list of old storage to delete at startup:
    - the caches `reader-buddy-models`, `transformers-cache` and `kokoro-voices`
    - the IndexedDB `reader-buddy-model-downloads`
    - the storage keys `voiceRemoved`, `voiceSetupTimings`, `voiceFP16FailedRevision` and `voiceFP32ApprovedRevision`
- **`kokoro.js`**:
  - `_load()`:
    - checks for WebGPU
    - fetches `model.onnx` and the three config files from `new URL('../../models/kokoro/…', import.meta.url)`
    - calls the existing `_initialize()`, keeping its `customCache` and `allowRemoteModels = false`
  - Replace `generate_from_ids` in `_speak` with our own `_generate(input_ids, voice, speed)`:
    - load `voices/<id>.bin` from the package once per voice
    - slice it as kokoro-js does
    - call the wrapped `this.tts.model` and return `waveform.data`
  - Warm up with the real default voice, now that it costs no network request.
  - Delete `loadMetadata` and the `DownloadError` import.
- **Delete:**
  - `engine/model-download.js` and `engine/setup-retry.js`
  - `tests/extension/voice-setup.test.mjs`, `tests/browser/model-download-fixture.js` and the `download_checkpoints` browser scenario
- **`engine-worker.js`**: states become `idle → starting → ready | unsupported | failed`. A single `ensureLoaded()` without retries, plus a console line with the start time.
- **`background_streaming.js`**:
  - Keep warm-up at install and update (`prepareBuiltInVoice`), and Codex's handling of an offscreen document that fails to start (the alarm retry, the stale-document replacement).
  - Remove:
    - "download on every start"
    - `removeDownloadedVoice`, `unloadEngine`, `prepareVoiceFromSettings` and `voiceRemoved`
    - the timings storage
  - Replace `cleanupObsoleteModels` with `cleanupOldVoiceStorage()`, which deletes everything on the list above and frees about 330 MB for anyone who used an earlier build.
  - `builtInVoiceStatus` reports the engine state only.
- **Settings** (`options.html`, `options.js`):
  - The status reads "Natural voice: built in (about N MB) · ready / starting / needs WebGPU".
  - Remove the Download, Remove and Last-setup elements.
- **`tools/package-extension.sh`**: first runs `node tools/fetch-model.mjs --verify` and refuses to package if the voice is missing or wrong. It prints the ZIP size.
- **`.gitignore`**: `extension/models/`.

### 4. Tests and guards
- `tests/extension/project-invariants.test.mjs`:
  - Keep the fp32 check (D-001).
  - Each catalog file has a SHA-256 and a size.
  - No runtime code in `extension/js` mentions `huggingface.co` (the vendored `lib/` is excluded): the built-in voice makes no network requests (new I5).
  - Docs give the voice as "about N MB" with N = `voiceBytes`.
  - The cache-version check stays.
  - If `extension/models` exists, its files match the catalog.
- `tests/extension/backend-selection.test.js`: remove the download and removal cases, and keep the engine-selection and offscreen-retry cases.
- `tests/browser/extension.test.py`: copy the extension without `models/`, since it uses the fake engine. Drop the removal and download scenarios.
- `tests/browser/voice-quality.test.py`:
  - Fail with instructions if `extension/models` is missing.
  - Launch Chromium with `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost"`, so every network lookup fails. This proves the bundled voice works offline.
  - The fp32 baseline must still hold at 1.00×, which proves the bundled voice files are byte-for-byte what was used before.

### 5. Docs and the handoff files
- **README and QUICKSTART:**
  - The voice is included, about N MB, and ready right after installation.
  - Developer setup: `node tools/fetch-model.mjs` once after cloning, then Load unpacked.
- **`docs/privacy.md`:**
  - Remove the "Voice assets" network bullet: the built-in voice runs entirely from the extension package and makes no network requests.
  - Remove the IndexedDB partial-download text and the Remove-voice text.
- **`docs/store-listing.md`:**
  - The voice is included (about N MB), so installing takes as long as that download, and it works offline.
  - The `<all_urls>` justification no longer mentions downloading the model.
- **`AGENTS.md`:**
  - Architecture: `models/` and the fetch tool.
  - I3: pinned package files, checked by the fetch tool and the packaging script.
  - I5: the voice ships in the package; no runtime downloads.
  - Commands: `fetch-model`.
- **`docs/agents/DECISIONS.md`:** add D-009, "The natural voice ships inside the extension", with:
  - the evidence: the 2 GB limit, 93% compression, about 315 MB to download
  - the trade-offs: install time, full re-download on updates
  - that it supersedes D-003 and D-007, and D-004 by the user's choice
- **`docs/agents/STATUS.md`:** the new steps, then verification, then waiting on the user to merge.

## Verification
1. `cd tests && npm run test:fast`: all pass, including the cache test and the updated invariants.
2. `node tools/fetch-model.mjs`, then `--verify`: all files match. A second run downloads nothing.
3. `npm run test:voice`, with network lookups blocked: the voice starts and passes at 1.00× of the fp32 baseline.
4. `npm run test:release`: every group passes, none skipped. Requires Python Playwright; the STATUS file has the one-line install.
5. `tools/package-extension.sh`: refuses to package without the models, and with them reports a ZIP of about 315 MB.
   - Unzip that into a fresh Chromium profile with network lookups blocked.
   - Press Play: the voice is ready with no download, and the Settings status says "built in · ready".
6. Manual, in the user's Chrome:
   - Reload the extension. The old 326 MB cache is freed (check `reader-buddy-models` is gone).
   - Reading works right away, with no "Downloading voice".
   - Reading the same paragraph after a page reload replays from the cache with no error in `chrome://extensions`.
