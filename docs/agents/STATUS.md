# Status

> **Update this file at the start and end of every work session** (see AGENTS.md). Keep it short and current. Move finished detail to git history and settled questions to DECISIONS.md.

- **Last updated:** 2026-11-28 · Claude Code · branch `fix/voice-quality-and-download` (steps 0–6 done; 7 waits for the user)
- **Current goal (second round, the user's feedback of 2026-11-28):**
  - Fix the replay-cache error.
  - Remove the system-voice fallback: the user doesn't want it.
  - **Ship the natural voice inside the extension**, so it's ready when installation finishes, like an app.
  - Plan: [`plans/2026-11-28-bundled-voice.md`](plans/2026-11-28-bundled-voice.md)
- **First round:** fp32 fix, handoff system, voice test. Done; see the checklist below.
- **Branches:**
  - `main` = `89cbce8`, the last good release-prep commit.
  - `wip/codex-2026-11-26` holds Codex's uncommitted work exactly as it was found (for reference only).
  - `fix/voice-quality-and-download` is current.

## Second round (current)

- [x] **A. Replay-cache error fixed.**
  - `CachedAudioData.from()` rebuilds entries read back from IndexedDB. The bug dates from July 2025: every replay after a reload failed and the audio was generated again.
  - `tests/extension/audio-cache.test.js` fails on the old code and passes on the new.
- [ ] **B. Revert the system-voice fallback** (`git revert 787c3dd`). D-004 becomes superseded.
- [ ] **C. Bundle the voice:**
  - the voice files live in `extension/models/kokoro/` (gitignored)
  - `tools/fetch-model.mjs` fetches them
  - the engine loads from the package; all download code is deleted
  - startup frees the old caches
- [ ] **D. Tests and guards:**
  - invariants: no Hugging Face URLs at runtime; model files match the catalog
  - the voice test runs with networking blocked
- [ ] **E. Docs:** privacy, store listing, README, QUICKSTART, AGENTS, D-009. Then `test:release`, packaging, and the user's check before merging.

## First round

The full plan, with the evaluation findings, is in [`plans/2026-11-28-voice-quality-and-download.md`](plans/2026-11-28-voice-quality-and-download.md); summarized below. Mark items `[x]` when done. When a step is in progress, put **IN PROGRESS** and the exact next action on it.

- [x] **0. Snapshot.** Codex's work is committed to `wip/codex-2026-11-26`; the fix branch was created from it.
- [x] **1. Handoff system:**
  - `AGENTS.md`, `CLAUDE.md`, this file, `DECISIONS.md`
  - the `.githooks/pre-commit` hook
  - `NEXT_STEPS.md` folded in here
- [x] **2. Voice quality: fp32 only** (D-001)
  - `model-catalog.js` has one model plus `obsoleteURLs`.
  - The fp16 policy, Retry FP16 and compatible-voice UI are gone.
  - `cleanupObsoleteModels()` runs at service worker start.
  - The replay cache key carries `AUDIO_CACHE_VERSION = 2`.
  - Play downloads again, even after Remove (I5).
  - Docs say about 326 MB.
  - `tests/extension/project-invariants.test.mjs` passes, and fails on an fp16 catalog.
  - Not done, by choice: storing the engine id in cache metadata. The version in the key is enough.
  - **Needs the user:** reload the extension, then listen to a paragraph. It should be clean now.
- [x] **3. Download pipeline** (D-003, D-007)
  - **Measured first:** the downloader matches a plain fetch (12.6 s vs 13.7 s for 326 MB), and a real first run reaches ready in about 19 s at 21–23 MB/s. So there is no pipeline rewrite: the slowness came from the network (D-007).
  - **Added:**
    - automatic resume with backoff (`engine/setup-retry.js`, 2/5/15/30/60 s), shown in the player as "Connection lost · resuming in N s…"
    - a timing breakdown (`setupSummary` in `model-catalog.js`), printed as a console line and shown as "Last setup" in Settings
    - `tests/extension/voice-setup.test.mjs`
  - **Kept, on purpose:** the alarm's single retry. It covers the offscreen document failing to start, which the worker's retry can't.
  - **Not verified:** a real network drop in the middle of a download. Playwright's offline mode doesn't reach the offscreen worker. Manual check: turn Wi-Fi off mid-download and on again; it should resume by itself.
- [x] **4. `npm run test:voice`** (`tests/browser/voice-quality.test.py`)
  - Real model on WebGPU, 11 sentences. Each is checked against `tests/fixtures/voice-quality-baseline.json` (fp32): loudness ±10%, energy above 7 kHz at most 1.5×, length ±10%.
  - WAV files go to `tests/voice/out/`.
  - `--compare` judges another model; `--record` re-records the baseline, only with the user's approval.
  - It is part of `test:release`.
  - Verified both ways: fp32 passes at exactly 1.00× on every measure, and Codex's fp16 fails all 11 sentences (D-001 update).
  - The plan's "no non-finite samples" can't be checked after PCM16 conversion, so the test checks loudness and length instead.
- [x] **5. Experiment: q8 on WebGPU (92 MB): rejected** (D-008)
  - 0.6× real time (fp32 is 6.1×), and it fails 11 of 11 quality checks.
  - fp32 stays.
  - The only remaining way to a smaller download is self-hosting a converted model, which needs the user's decision.
- [x] **6. System-voice fallback while downloading** (D-004)
  - Files: `backends/system-backend.js`, `system-speech.js`, `WordSync.speakingAt`, the note bar with its Switch button, and a Settings toggle (on by default).
  - The `tts` permission is added. The privacy policy, store-listing justification, README and QUICKSTART are updated.
  - Tests:
    - `backend-selection.test.js`: 15 new checks
    - `system-speech.test.js`: 13 checks
    - browser test with a stubbed `chrome.tts`: local voice chosen, words light up, Switch moves to the built-in voice
  - **Needs the user:** listen with a real macOS voice. Headless tests can't hear it. To try it: Settings → Remove downloaded voice, reload a page, press play.
  - Limits, on purpose: skip and seek are disabled while this voice reads (there's no audio to move around in), and these reads aren't put in the replay cache.
- [ ] **7. Verify Codex's other changes, then merge.** **IN PROGRESS. Next action: the user listens and approves, then merge `fix/voice-quality-and-download` into `main`.**
  - Done:
    - Codex's widget positioning passes its 5 browser checks.
    - His notices, backend and resumable-download changes pass.
    - `npm run test:release`: 32 files, 333 checks, 0 skipped.
  - Waiting on the user, in Chrome with the extension reloaded:
    1. A paragraph sounds clean.
    2. Settings shows "Voice ready (326 MB on this computer)" and a "Last setup" line.
    3. The system voice reads during a fresh download, and Switch works.
    4. Wi-Fi off and on in the middle of a download: it resumes by itself.
    5. The widget looks right on two or three real sites.
  - Then merge (the user's call), and push if they want.

## Known issues

- Fixed in step 2 but not yet confirmed by ear: the noisy voice (fp16), and noisy audio in websites' replay caches (cache version 2 makes it miss). Confirm by listening (step 4's WAVs, or reloading the extension).
- On a slow connection the first download takes minutes: 326 MB at 1–3 MB/s is 2–5 min or more. The code isn't the cause (D-007), and q8 isn't a usable smaller model (D-008). Step 6 (speak at once with the system voice) addresses it.

## Last verification

- 2026-11-28, end of session: `cd tests && npm run test:release` passed every group: 32 files, 333 checks, 0 skipped.
  - Environment: Python Playwright 1.65.1 in a scratch venv, with `READER_BUDDY_BROWSER_PYTHON` pointing at it and `PLAYWRIGHT_BROWSERS_PATH` pointing at its Chromium build 1254. The scratch venv is temporary.
  - To run the browser and voice tests again, install Playwright somewhere lasting: `python3 -m venv ~/.venvs/rb-tests && ~/.venvs/rb-tests/bin/pip install playwright==1.65.1 && ~/.venvs/rb-tests/bin/python -m playwright install chromium`, then set `READER_BUDDY_BROWSER_PYTHON=~/.venvs/rb-tests/bin/python`.
- 2026-11-28, step 5: fp32 at 6.1× real time and 1.00× of the baseline. q8 via `--compare`: 0.6× real time, 11 of 11 failed.
- 2026-11-28, after step 4: `npm run test:voice` passes (13 checks, fp32 at 1.00× of the baseline). `--compare` on the fp16 snapshot fails 11 of 11.
- 2026-11-28, after step 3:
  - `npm run test:fast`: all pass, including the new `voice-setup.test.mjs` (10 checks).
  - Real fresh-profile first run with WebGPU, fp32: ready in 19.7 s. The summary reads "Downloaded 326 MB in 15.2 s, 21.4 MB/s; verified in 0.5 s, saved in 0.4 s; started in 1.6 s."
- 2026-11-28, after step 2:
  - `cd tests && npm run test:fast`: 23 files, 217 checks, all pass.
  - `browser/extension.test.py`: 28 checks, all pass.
    - That includes Codex's widget-positioning and resumable-download checks.
    - It was run with Python Playwright 1.65.1 from a scratch venv, with `PLAYWRIGHT_BROWSERS_PATH` pointing at its Chromium build 1254.
    - Set `READER_BUDDY_BROWSER_PYTHON` so `npm run test:browser` uses that venv.
- 2026-11-28, on `wip/codex-2026-11-26`: all 19 Node test files pass (`node` on each file in `tests/extension` and `tests/pdf`). This doesn't cover voice quality: the browser test uses a fake engine.
- 2026-11-28 CDN probe: single stream 15.3 MB/s, 6 parallel ranges 14.2 MB/s.

## Noticed, not done

- `tests/crossfade-test-*` and `tests/performance-validation.js` are old manual checks that `npm test` doesn't run. Decide whether to keep them.
- The replay cache lives in each website's origin, so "Clear cache" only clears the current site.

## Roadmap (after the current goal)

- **Next candidates from this work:**
  - Use this computer's voice as a permanent fallback when the browser has no WebGPU (now a small change in `startRead`).
  - If 326 MB is still too slow for users, host a converted model with fp16-stored weights and fp32 arithmetic (about 163 MB). That needs the user's decision on hosting (D-008).

Moved from `NEXT_STEPS.md`, which was gitignored.

1. **Publish on the Chrome Web Store** (privacy policy and listing; see `docs/privacy.md` and `docs/store-listing.md`; the new `tts` permission needs a justification). After that: Supertonic 3 in the browser, and a fallback for browsers without WebGPU.
2. **More engines.** Pocket TTS for voice cloning. For engines without word timings, an alignment step would make the highlight exact.
3. **OCR for scanned PDFs**, and EPUB ebooks.
4. **Tables and footnotes in PDFs:** detect them, so they're skipped or read in a sensible order.
5. **Remember where you stopped:** resume a page or PDF from the last sentence, and a list of recent reads.

Ideas: export audio to a file; reading history; other browsers.

### Before any release

- Run `cd tests && npm run test:release`, and check that every group runs (none skipped).
- Run `npm run test:voice` and listen to the WAV files.
- Test with the server stopped (built-in voice), with it running, and with each "Voice engine runs" setting.
- Test a first run in a fresh Chrome profile: the voice download, the system-voice fallback, and the timing line in the console.
- Test all 11 voices, several speeds, and long texts (several chunks).
- Test stop, pause and resume, and speed changes in the middle of a read.
- Test server disconnect and reconnect.
- Test PDFs (one and two columns, scanned, password-protected) and Word documents.
- Test with reduced motion enabled.
- Check memory use on long reads.

### Already shipped (for orientation)

- Word highlighting from Kokoro's real word timings.
- British voices use British pronunciation.
- Reading whole articles, "Read from here", and Alt+click.
- PDF, Word and text files in the reader page.
- Fast first audio (chunk ramp-up and warm-up).
- The local server can start at login, frees the model when idle, and refuses web pages.
- The built-in voice on WebGPU.
- Pluggable server engines: Kokoro, plus Supertonic 3.
