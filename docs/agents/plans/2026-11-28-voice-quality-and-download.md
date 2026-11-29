# Reader Buddy — evaluation, fixes, and an agent handoff system

## Context

Codex continued the project on top of commit `89cbce8`. It left 24 modified files and 3 new files, all **uncommitted on `main`**, and two regressions followed:
1. The built-in voice is very noisy.
2. The first model download takes 1–5 minutes.

Agents also have no shared context:
- There is no `AGENTS.md` or `CLAUDE.md`.
- `NEXT_STEPS.md` is gitignored.
- No test exercises the real voice model.

So each new agent starts without the design, the past decisions or the current state. Codex "optimized" a precision choice that had been made deliberately, and every test still passed.

The user decided:
- Restore fp32 now, then test the 92 MB q8 model.
- Add an instant system-voice fallback while the model downloads.
- The slow download was steady but slow.
- Snapshot Codex's work, then fix forward.

## Evaluation findings

**1. Noise: Codex switched the engine from fp32 to fp16 (root cause, high confidence)**
- HEAD's `extension/js/engine/kokoro.js` used `dtype: 'fp32'`. The new code picks fp16 whenever `adapter.features.has('shader-f16')`, which Apple Silicon always reports (`kokoro.js:122-127`).
- The kokoro-js README recommends fp32 for WebGPU.
- The spike data in `spike/results/` shows per-sentence loudness:
  - fp32-WebGPU and q8-WASM agree within 1–3% on every sentence.
  - fp16-WebGPU is off by up to 54%, and the gap grows with sentence length ("Hello world." 0.95×, "She sells sea shells…" 0.46×).
  - Durations still match, so the waveform decoder is what breaks in fp16.
- Nothing else in the diff touches audio. `stream.js` and `audio-playback.js` are unchanged.

**2. Noisy audio is also cached.**
- The replay cache key is `text|voice|speed` (`audio-cache-manager.js:68`), with no engine or model in it.
- That cache lives in each website's IndexedDB.
- So text read during the fp16 period replays noisy even after the fix, unless the cache key is versioned.

**3. Slow download: the pipeline, not the CDN**
- A plain `curl` on this Mac pulls 15 MB/s from the model CDN. Six parallel ranges are no faster, so parallel downloading won't help.
- At that rate 163 MB should take about 11 s, but in the extension it took 1–5 minutes. So the extension's own pipeline is 5–30× slower than the link.
- Suspects in `model-download.js`:
  - It waits for each 4 MB IndexedDB checkpoint write inside the network read loop.
  - It makes extra full-size copies: a Blob, then an `arrayBuffer` for the SHA-256 check, then `cache.put`, then another copy inside transformers.js.
- The cause hasn't been measured yet, so step 3 adds timing logs first.
- **Play can no longer start a download.**
  - `engine-worker.js` `read()` calls `ensureLoaded(policy)` with `allowDownload=false`, so it fails with "needs setup… open Settings" unless a background preparation is already running.
  - Codex's browser test asserts that behavior: "Play after explicit removal reports how to set up the voice without starting setup".
- Only one automatic retry runs (`preparationRetried`). After that the user has to press "Try again" in Settings.

**4. The tests have a gap.** All 19 Node unit test files pass right now. The browser test uses `fake-engine-worker.js`, so nothing ever measures real audio.

**5. Keep from Codex**
- The pinned model revision and SHA-256 (`model-catalog.js`)
- The resumable download idea
- `offscreen.js` restarting the worker after a crash
- In `browser-backend.js`: the generation counter and replacing a stale offscreen document
- `server-backend.js` `connect()` returning a promise, plus `waitForStartup()`
- Cancelling reads that were never dispatched
- The widget staying inside the viewport. This still needs a browser check.

**Delete** the whole FP16 policy surface:
- `CompatibleVoiceError`, and `VoiceSetupRequiredError` for reads
- the `voiceFP16FailedRevision` and `voiceFP32ApprovedRevision` storage keys
- the "Retry FP16" and "Use compatible voice" UI
- the `needsCompatibleVoice` plumbing
- `modelPolicy()`

---

## Plan

### Step 0: Safety snapshot
- Commit Codex's work exactly as it is to the branch `wip/codex-2026-11-26`.
  - Include `spike/`: its scripts and results are the evidence for D-001. `spike/.gitignore` already excludes `node_modules` and the profiles. Run `du -sh spike/ext/lib` first, and leave it out if it is large.
  - Don't add AI co-author trailers to the commit (the user's standing preference).
- Create `fix/voice-quality-and-download` from that branch. `main` stays at `89cbce8` until the merge.

### Step 1: Handoff system, so every agent starts from the same state
Files to create:
- **`AGENTS.md`** (root): the single source of truth. Codex reads it natively, and most other tools do too. Contents:
  - **Read order:** this file → `docs/agents/STATUS.md` → `docs/agents/DECISIONS.md` → the code for the task.
  - **Architecture map and message flow:**
    - content scripts (`widget-ui`, `audio-playback`, `word-sync`, `streaming-audio-player`, `audio-cache-manager`)
    - ↔ service worker (`background_streaming.js`, `backends/`)
    - ↔ `offscreen.js`
    - ↔ `engine-worker.js` (`kokoro.js`, `stream.js`, `model-download.js`, `model-catalog.js`)
    - the alternative path: the `backend/server_streaming.py` WebSocket
    - plus the `reader.html` page
    - The stream message shapes and the engine status states.
  - **Invariants.** Each one names its decision ID and the evidence needed before changing it:
    - I1: the built-in voice computes in fp32. No fp16, q4f16 or q8f16 (D-001). A model or dtype change needs `test:voice` to pass and the user to sign off after listening.
    - I2: bump `AUDIO_CACHE_VERSION` whenever the audio a model produces could change (D-005).
    - I3: model files are pinned to a revision and SHA-256 in `model-catalog.js`, and the sizes in the docs come from there.
    - I4: nothing the user reads leaves the device. No remote voices, no telemetry.
    - I5: Play always works. It starts or joins the download and never sends the user to Settings.
    - I6: the built-in voice and the server send identical stream messages.
    - I7: `extension/lib/tts/*` is generated by `tools/build-engine.mjs`. Never edit it by hand.
  - **Workflow rules:**
    - Never leave uncommitted work on `main`. Use one branch per task.
    - Keep each change in scope. Unrelated issues go on STATUS's "Noticed, not done" list.
    - Every claim about performance or quality needs a recorded measurement (the command and the numbers).
    - Before ending any session, even unfinished, update `STATUS.md` and commit work in progress.
    - No AI co-author trailers on commits.
  - **Commands:** tests, build the engine, package, start the server, and the `curl` CDN speed probe.
  - **Definition of done:**
    - unit tests pass
    - the browser test passes if UI or background code changed
    - `test:voice` passes if engine code changed
    - docs and STATUS are updated
- **`CLAUDE.md`**: `@AGENTS.md` and `@docs/agents/STATUS.md`, so Claude Code loads the current status automatically every session.
- **`docs/agents/STATUS.md`**: the living handoff. It holds:
  - last updated (date, agent, branch, commit)
  - the current goal
  - Done / In progress (with the exact next action) / Next / Blocked
  - known issues
  - the last verification (commands and results)
  - the roadmap, moved here from `NEXT_STEPS.md`
  - "Noticed, not done"
  - Start it with this plan as a checklist.
- **`docs/agents/DECISIONS.md`**: an append-only log. Each entry has an ID, date, status, context, decision, evidence and when to revisit it. Initial entries:
  - D-001 fp32 only (the spike loudness table and the kokoro-js README)
  - D-002 pinned revision and SHA
  - D-003 resumable download design
  - D-004 the fallback uses only voices that run on the device
  - D-005 replay cache versioning
  - D-006 this handoff process
- Take `NEXT_STEPS.md` out of `.gitignore` and move its content into STATUS. Replace the file with a one-line pointer.

Enforcement, which works for any agent or human:
- **`.githooks/pre-commit`**, enabled with `git config core.hooksPath .githooks` (documented in AGENTS.md):
  - It blocks commits that touch `extension/`, `backend/` or `tools/` unless `docs/agents/STATUS.md` is staged too. The bypass is `RB_SKIP_STATUS=1`.
  - It runs the fast Node unit tests (the extension and PDF groups).
- **`tests/extension/project-invariants.test.mjs`**, which runs in `npm test`. It fails, pointing at the decision ID, if:
  - the catalog contains a dtype outside the allowlist (`['fp32']` for now)
  - the size docs (README, QUICKSTART, `docs/privacy.md`, `docs/store-listing.md`, the hint in `options.js`) don't match the catalog size
  - the replay cache key doesn't include `AUDIO_CACHE_VERSION`

### Step 2: Fix voice quality (fp32 only)
- `extension/js/engine/model-catalog.js`:
  - One `model` (fp32 `onnx/model.onnx`, 325,532,171 bytes, the existing SHA-256).
  - A list of `obsoleteURLs`, starting with the fp16 file.
  - Keep `cachedResponse()`, including reuse of a pre-Codex download in `transformers-cache`.
- `kokoro.js`:
  - `_load(report)`: check for WebGPU, use the cached file or download it, load the metadata, initialize.
  - Remove the policy parameter, fp16 selection, the fallback, and both error classes.
  - Keep the custom-cache injection (verified: transformers 3.8.1 checks `customCache` first) and the silent warm-up.
- `engine-worker.js`: a single `ensureLoaded()`. Reads and `prepare` may both download.
- `browser-backend.js`: drop `hooks.modelPolicy`.
- `background_streaming.js`:
  - Remove `modelPolicy`, `VOICE_POLICY_KEYS` and the fp16 storage writes.
  - `readText` clears `voiceRemoved` again: pressing Play counts as consent to download.
  - Add an idempotent `cleanupObsoleteModels()` at service worker start. It deletes the obsolete cache entries and their checkpoints, plus the two fp16 storage keys. That frees the 163 MB fp16 file on this machine.
- `options.html` and `options.js`: remove the Retry FP16 and compatible-voice branches. The hint becomes "about 326 MB".
- `audio-cache-manager.js`:
  - Change `generateCacheKey` to `` `${text}|${voice}|${speed}|v${AUDIO_CACHE_VERSION}` `` with `AUDIO_CACHE_VERSION = 2`, so every fp16-era entry misses.
  - Store the engine and model id in each entry's metadata.
- Docs (README, QUICKSTART, `privacy.md`, `store-listing.md`): change the sizes back to about 326 MB.
- Tests:
  - Update `tests/extension/backend-selection.test.js` and `tests/browser/extension.test.py` for fp32 only.
  - Remove the FP16 cases.
  - Flip the removal test to "Play after removal starts the download".

### Step 3: Download pipeline, measure first
- **Instrumentation.** `model-download.js` and `kokoro.js` record:
  - time to first byte, body time and MB/s, resumed-from offset
  - total time spent waiting on checkpoints
  - verify time, save time
  - metadata, session-creation and warm-up times
- These go into one `console.info('[Reader Buddy] voice setup: …')` line and into the `timings` field of the `ready` status. Background saves the last run in `chrome.storage.local.voiceSetupTimings`, and Settings shows "Last setup: 326 MB in 24 s (13.6 MB/s), started in 1.4 s".
- **A/B check on the same network.** Compare the extension's MB/s with `curl -s -L -r 0-50331647 -o /dev/null -w '%{speed_download}' <model url>`. If the extension gets less than 70% of curl's speed, use the timing breakdown to find the stage responsible.
- **Fixes**, applied together and then measured again:
  - Preallocate one `Uint8Array(model.bytes)` and stream into it. On resume, fill it from the checkpoint blobs.
  - Write checkpoints every 16 MiB without waiting on them inside the read loop. Allow at most 2 pending writes; past that, wait for the oldest. A failed write only loses the ability to resume.
  - Compute SHA-256 once over that buffer, `cache.put(new Response(buffer))`, and pass a Response of the same buffer to initialization. No Blob copies.
  - Resume automatically with backoff: 2, 5, 15, 30 and 60 s, inside the worker. Report it as `{state:'downloading', retryInSeconds}`, shown as "Connection lost — resuming in 15 s…". Remove the single alarm-based retry from the background.
- Keep the 2 s server probe for Automatic mode, and keep preparation starting at install, at Chrome startup and at service worker start.

### Step 4: Real-model voice-quality check (`npm run test:voice`)
- New `tests/browser/voice-quality.test.py`, using Python Playwright to match `extension.test.py`:
  - It loads the real extension in Chromium with `--enable-unsafe-webgpu --use-angle=metal` and a persistent profile at `tests/.voice-profile/` (gitignored), so the model downloads only once.
  - It drives `browserBackend.tts` from the service worker, the way `spike/check-engine.mjs` does.
  - It captures the `audioChunk` PCM for the 11 spike sentences.
- Metrics per sentence: RMS, peak, non-finite samples, and the share of energy above 7 kHz (computed with numpy from the backend venv).
- Baseline: `tests/fixtures/voice-quality-baseline.json`, taken from fp32.
- Pass criteria:
  - RMS within ±10% of the baseline (fp16 was off by −54%)
  - high-band share no more than 1.5× the baseline
  - no non-finite samples
- It writes WAV files to `tests/voice/out/` (gitignored) for listening.
- Add a `voice` group to `tests/run-all.mjs`, run by `--voice` and `--release`.

### Step 5: q8 on WebGPU experiment (92 MB, 3.5× smaller)
- Add the high-band metric and WAV output to `spike/ext/bench.js`. Temporarily un-silence ORT's node-placement warning to count operations that fall back to the CPU.
- Run `node spike/run.mjs webgpu q8`, plus `OFFSCREEN=1`, against fp32.
- Adopt q8 only if all of these hold:
  - every sentence is within the Step 4 tolerances
  - it runs at least 3× faster than real time (fp32 is about 6.3×)
  - the user can't tell the WAV pairs apart in a blind listen
- If adopted:
  - Switch the catalog to `onnx/model_quantized.onnx` with its size and SHA.
  - Move fp32 to `obsoleteURLs`, add `q8` to the invariant allowlist, and bump `AUDIO_CACHE_VERSION`.
  - Update the docs and record a decision entry.
- If rejected, record the numbers in DECISIONS.

### Step 6: Instant system-voice fallback while the model downloads
- Add the `"tts"` permission to `manifest.json`.
- New `extension/js/backends/system-backend.js` in the service worker:
  - `chrome.tts.getVoices()`, filtered to `remote !== true` (required by I4: Chrome's "Google …" network voices send text to Google).
  - Choose by language, preferring "Enhanced"/"Premium" voices.
  - `chrome.tts.speak(text, {voiceName, rate, onEvent})`, relaying `start`, `word` (charIndex), `end` and `error` to the tab as `systemSpeech` messages.
- Selection in `activeBackend()`: when the built-in voice would be chosen but its state isn't `ready`, and Settings → "Use system voice while the natural voice downloads" is on (default on), use the system voice.
- Content side, in `audio-playback.js` (a live-speech path):
  - Highlight words by mapping charIndex to a word index. This needs a small new `WordSync` helper built on `pageWords` and `textFrom`.
  - Progress is the char fraction.
  - Pause, resume and stop call `chrome.tts`.
  - Speed changes and skips restart from the computed word.
  - `end` triggers `onChunkEnded()`.
  - These reads are not cached.
- When the natural voice becomes ready during a fallback read, the widget offers "Natural voice ready — switch". Switching calls `restartWithNewSettings(…, current sentence)`. Later reads use Kokoro automatically.
- Docs: the privacy policy (only voices on the device), the store listing's justification for the `tts` permission, and the README.
- Tests:
  - Unit tests for filtering out remote voices, charIndex → word mapping, and backend choice while downloading.
  - A browser test with a stubbed `chrome.tts`.

### Step 7: Verify Codex's non-voice changes, then merge
- Run `npm run test:browser`: widget positioning, notices, playback. Manually check three real sites.
- Keep each change or revert it, and record the outcome in STATUS.
- Run `npm run test:release` and the "Before any release" checklist.
- Merge into `main` once the user approves.

### Roadmap after this (goes into STATUS)
- Chrome Web Store submission (privacy policy, listing, and the new `tts` permission).
- A fallback for browsers without WebGPU.
- Supertonic in the browser.
- Resume reading where you stopped.
- OCR and EPUB.
- PDF tables and footnotes.

## Verification
1. `cd tests && npm test`: all green, including the new invariants test. As a self-test, temporarily set `dtype: 'fp16'` in the catalog and confirm the invariants test fails with "D-001".
2. `npm run test:voice`: all 11 sentences within tolerance. Listen to the WAVs in `tests/voice/out/`.
3. Manual check with the extension reloaded:
   - Settings shows "Voice ready (326 MB on this computer)", and the fp16 file is gone (check the `reader-buddy-models` cache in DevTools).
   - Read a paragraph that was read during the fp16 period: it's clean, because the cache missed.
4. Fresh Chrome profile:
   - With the fallback, the first read starts speaking within about 1 s.
   - The timing line in the console shows extension MB/s within 70% of the `curl` probe.
   - Turning off Wi-Fi mid-download, then back on, resumes by itself.
5. Handoff check:
   - A fresh Claude Code session states the current status from STATUS.md without being told.
   - A commit touching `extension/` without a STATUS update is blocked by the pre-commit hook.
