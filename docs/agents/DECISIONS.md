# Decisions

This log is append-only. It records design choices that a later change could undo by accident.

- **To change a decision:** add a new entry that supersedes it, and set the old entry's status to `superseded by D-0xx`. Don't edit or delete old entries.
- **Every entry needs evidence:** a measurement, a test or a source, plus a note on what would make it worth revisiting.

Template:

```
## D-0xx: <title>
- Date: YYYY-MM-DD · Status: accepted | superseded by D-0yy
- Context: what problem or question led here
- Decision: what we do
- Evidence: numbers, commands, links
- Revisit when: what new evidence would justify changing it
```

---

## D-001: The built-in voice computes in fp32, never fp16
<a id="d-001"></a>
- **Date:** 2026-11-28 · **Status:** accepted
- **Context:** On 2026-11-26 an agent made the fp16 model (163 MB) the default on GPUs that support `shader-f16`, which includes every Apple Silicon Mac. The aim was to halve the download. The voice became so noisy the words were hard to make out, and every test still passed.
- **Decision:** Kokoro runs with fp32 arithmetic on WebGPU. Half-precision variants (`fp16`, `q4f16`, `q8f16`) are not allowed. A smaller download is only acceptable if the arithmetic stays fp32. Any change to the model or dtype must pass `npm run test:voice` and be approved by the user after listening.
- **Evidence:**
  - Loudness (RMS) per sentence from `spike/results/` (af_bella, 1×, Apple M-series):

    | sentence | fp32 WebGPU | q8 WASM | fp16 WebGPU | fp16 / fp32 |
    |---|---|---|---|---|
    | Ready. | 0.0540 | 0.0529 | 0.0502 | 0.93 |
    | The quick brown fox… | 0.0711 | 0.0697 | 0.0616 | 0.87 |
    | Reader Buddy reads web pages… | 0.0742 | 0.0735 | 0.0448 | 0.60 |
    | She sells sea shells… | 0.0794 | 0.0789 | 0.0366 | **0.46** |
    | In 1998, the company… | 0.0830 | 0.0822 | 0.0539 | 0.65 |
    | It was the best of times… | 0.0780 | 0.0765 | 0.0460 | 0.59 |
    | The model predicts a duration… | 0.0835 | 0.0826 | 0.0499 | 0.60 |
    | Hello world. | 0.0628 | 0.0637 | 0.0598 | 0.95 |

  - fp32 and q8 agree within 1–3%, although they use different arithmetic on different hardware. fp16 falls further behind the longer the sentence, while word durations still match. So the duration predictor is fine and the waveform decoder breaks. That fits precision loss accumulating in the vocoder.
  - The kokoro-js README recommends `dtype: "fp32"` with WebGPU: https://app.unpkg.com/kokoro-js@1.2.1/files/README.md
- **Update, 2026-11-28 (test:voice):** the extension's fp32 output matches the spike's fp32 within 0.1% on every sentence read in one piece. Codex's fp16 snapshot run through `voice-quality.test.py --compare` **fails all 11 sentences**:
  - The short sentences have near-normal loudness but carry 2.2–3.1× the energy above 7 kHz. That is the audible hiss.
  - The longer sentences lose 13–40% of their loudness.
- **Revisit when:** a new model export or ONNX Runtime release claims fp16 parity, *and* `test:voice` passes with it, *and* the user approves after listening.

## D-002: Model files are pinned to a revision and checked by SHA-256
<a id="d-002"></a>
- **Date:** 2026-11-28 · **Status:** accepted
- **Context:** The model used to be loaded from the Hugging Face `main` branch, so an upstream change could alter or break the voice without notice.
- **Decision:**
  - `extension/js/engine/model-catalog.js` names the repository revision, file, byte size and SHA-256 of the one model the extension uses.
  - A download that doesn't match is discarded.
  - Docs and UI quote the size from the catalog, and `project-invariants.test.mjs` checks that they do.
  - Files listed in `obsoleteURLs` are deleted from users' machines at startup.
- **Evidence:** `onnx-community/Kokoro-82M-v1.0-ONNX-timestamped` @ `dd4401a9add81ac692d20e240d22ec9dda82cc29`; `onnx/model.onnx` = 325,532,171 bytes.
- **Revisit when:** switching models. Add the new file, move the old URL to `obsoleteURLs`, and bump `AUDIO_CACHE_VERSION` (D-005).
- **Update, 2026-11-28 (D-009):**
  - The catalog now lists every file packaged with the extension (`files`), each with a size and SHA-256.
  - What earlier versions downloaded is listed in `oldStorage` and deleted at startup.
  - To change a file: update the catalog, run `node tools/fetch-model.mjs`, bump `AUDIO_CACHE_VERSION`, and pass `npm run test:voice`.

## D-003: Model download: resumable, starts early, and Play always works
<a id="d-003"></a>
- **Date:** 2026-11-28 · **Status:** **superseded by [D-009](#d-009)**: the voice ships inside the extension, so nothing is downloaded at runtime. (Its pipeline-rewrite part had already been superseded by D-007.)
- **Context:** A 326 MB first download is the slowest part of a first read. The previous implementation had three problems:
  - It waited on a disk write every 4 MB inside the network loop.
  - It made several full-size copies of the file.
  - It refused to download when the user pressed Play.

  Downloads of 163 MB took 1–5 minutes on a link where `curl` reached about 15 MB/s.
- **Decision:**
  - The download starts at install, at Chrome startup and when the service worker starts, unless the user chose the local server only.
  - Pressing Play starts or joins the download.
  - Progress is saved in IndexedDB so an interruption resumes. Checkpoint writes never block the network read.
  - The file is held in one buffer, hashed once and stored once.
  - Interruptions are retried automatically with backoff.
  - Every setup logs a timing breakdown (`[Reader Buddy] voice setup: …`) so slowness can be measured, not guessed.
- **Evidence:** On 2026-11-28 a single connection to the CDN measured 15.3 MB/s. Six parallel range requests measured 14.2 MB/s, so parallel downloading doesn't help on this link.
- **Revisit when:** the timing line shows the extension below 70% of `curl` speed on the same network.

## D-004: The system-voice fallback uses only voices that run on the device
<a id="d-004"></a>
- **Date:** 2026-11-28 · **Status:** **superseded by [D-009](#d-009)**: the system-voice fallback was built, then removed at the user's request. It sounded worse than the natural voice and differed by platform.
- **Context:** While the natural voice downloads, Reader Buddy can read with the operating system's voices through `chrome.tts`. Some of the voices Chrome lists (the "Google …" voices) are network voices that send the text to Google.
- **Decision:** Only voices with `remote !== true` are used. If no local voice exists, there is no fallback; the player shows download progress instead.
- **Evidence:** Product promise in `docs/privacy.md`: nothing the user reads is sent anywhere.
- **Revisit when:** never, as long as that promise stands.

## D-005: Replay audio cache keys carry a version
<a id="d-005"></a>
- **Date:** 2026-11-28 · **Status:** accepted
- **Context:** Generated audio is cached per website (IndexedDB in the page's origin) under a key of text, voice and speed. Audio generated by the noisy fp16 model kept replaying from that cache after the model was fixed. The extension can't clear other origins' storage.
- **Decision:** The key includes `AUDIO_CACHE_VERSION`. Bump it whenever the audio a voice produces could change: a model, dtype, voice data or post-processing change. Old entries then stop matching and age out (30 days, or LRU).
- **Evidence:** `audio-cache-manager.js` `generateCacheKey`. Version 2 was introduced with the fp32 fix.
- **Revisit when:** the cache moves to extension storage and can be cleared centrally.

## D-006: How agents hand work over
<a id="d-006"></a>
- **Date:** 2026-11-28 · **Status:** accepted
- **Context:** Work went astray across agents. Changes were left uncommitted on `main`, there was no shared record of state or decisions, and the roadmap file was gitignored.
- **Decision:**
  - `AGENTS.md` is the single guide. `CLAUDE.md` imports it together with `docs/agents/STATUS.md`.
  - STATUS.md is updated at the start and end of every session.
  - Decisions go here.
  - The pre-commit hook (`.githooks/`) runs the fast tests and requires a STATUS update with code changes.
  - Invariant tests enforce the rules that matter most.
- **Revisit when:** the process gets in the way more than it helps. Record why in a new entry.

## D-007: Download pipeline: measured, no rewrite; slow first runs come from the network
<a id="d-007"></a>
- **Date:** 2026-11-28 · **Status:** **superseded by [D-009](#d-009)**: there is no download pipeline any more. The measurements stay as the record of why first downloads were slow.
- **Context:** D-003 assumed the downloader was slowing first runs, with an IndexedDB write awaited every 4 MB and several full-size copies. The plan was to measure first and fix after.
- **Evidence:** this Mac, Chromium 158 headless, fresh profile each time, 2026-11-28. Scripts were kept outside the repo; re-create them from these descriptions if needed.

  | What | Result |
  |---|---|
  | `curl`, first 48 MB of the model, same time | 11.6–15.3 MB/s |
  | Chrome, plain `fetch` of the 326 MB model, body read and discarded | 13.7 s (26.3 MB/s; 1.3 s to first byte) |
  | `downloadModel()` in an extension page (download, SHA-256, cache) | 12.6 s total; 0.75 s after the network finished |
  | Real first run, fp32: service worker → offscreen → worker → `ready` | 18.9 s and 19.7 s: download 14–15 s at 21–23 MB/s, verify + save 1 s, model start 1.5–2.3 s |
  | Same, Codex's fp16 snapshot (163 MB) | 12.1 s: download 7.6 s at 20.4 MB/s |

- **Decision:**
  - Don't rewrite the downloader. It is within about 5% of a plain fetch, and checkpoint writes cost well under a second.
  - The 1–5 minutes the user saw for 163 MB means about 0.5–2.7 MB/s on their network at that time. At such speeds 326 MB takes 2–10 minutes, whatever the code does.
  - The remedies are a smaller download (STATUS step 5, q8) and speaking at once with the system voice (D-004).
  - Keep the timing breakdown, so the next slow setup can be diagnosed instead of guessed: the `[Reader Buddy] voice setup: …` console line, and "Last setup" in Settings.
  - Keep from D-003: start early, Play joins the download, resumable checkpoints, and automatic resume with backoff (2/5/15/30/60 s).
- **Revisit when:**
  - a "Last setup" line shows MB/s far below what `curl` gets on the same network, or
  - "saving progress" takes more than a few seconds, for example on slow disks.

## D-008: The 92 MB q8 model is rejected for WebGPU; fp32 (326 MB) stays
<a id="d-008"></a>
- **Date:** 2026-11-28 · **Status:** accepted
- **Context:** A smaller download would shorten first runs on slow connections (D-007). In the November spike, `model_quantized.onnx` (q8, 92 MB) sounded like fp32 when run on WASM, but it was too slow there (0.85× real time). It had never been tried on WebGPU.
- **Decision:** Don't use q8. The built-in voice stays on fp32 (326 MB).
- **Evidence:**
  - Method: `tests/browser/voice-quality.test.py --compare` on a copy of the extension whose catalog names `onnx/model_quantized.onnx` (92,361,055 bytes, SHA-256 `c0c02b32…`). This Mac, Chromium 158, WebGPU.
  - Speed: **0.6× real time** overall (0.5–0.7× per sentence), against 6.1× for fp32 in the same run. Playback would stall constantly.
  - Quality: fails 11 of 11 sentences.
    - energy above 7 kHz is 0.9–6.3× the fp32 baseline
    - loudness is 0.79–0.96×
    - lengths are off by up to 37% ("Ready." 0.63×, "What do you think about that?" 1.27×)
  - Likely cause, not verified: ONNX Runtime's WebGPU backend lacks kernels for the integer operations and runs them on the CPU instead. The offscreen document isn't cross-origin isolated, so that CPU work gets a single thread.
- **Revisit when:**
  - ONNX Runtime's WebGPU backend gains integer MatMul and Conv kernels (re-run the same `--compare`), **or**
  - the user decides to host a converted model (fp16-stored weights, fp32 arithmetic, about 163 MB). That would need an account to host it, a new decision and a privacy-policy update.

## D-009: The natural voice ships inside the extension
<a id="d-009"></a>
- **Date:** 2026-11-28 · **Status:** accepted (supersedes D-003, D-004 and D-007)
- **Context:** The user wants installing the extension to work like installing an app: when installation finishes, the voice is ready. Downloading it after installation meant either a wait on first use (1–5 minutes on the user's connection) or a different voice in the meantime, which the user rejected as worse-sounding (D-004).
- **Decision:**
  - The fp32 model, its three config files and the 11 voices' vector files go into the extension package under `extension/models/kokoro/`. That is 15 files, 331,280,465 bytes, pinned in `model-catalog.js`.
  - The engine reads them from the package. No extension code downloads anything for the voice.
  - The files are gitignored, because GitHub refuses files over 100 MB.
  - `tools/fetch-model.mjs` puts them in place from the pinned revision and checks each SHA-256.
  - `tools/package-extension.sh` refuses to package without them.
  - At startup the service worker deletes what earlier versions downloaded:
    - the caches `reader-buddy-models`, `transformers-cache` and `kokoro-voices`
    - the IndexedDB `reader-buddy-model-downloads`
    - their old settings
  - The model is started ahead of time only after an install or update, or after switching to the built-in voice. Otherwise it starts on the first Play, which takes a second or two.
- **Evidence:**
  - The Chrome Web Store accepts packages up to 2 GB (developer.chrome.com/docs/webstore/publish).
  - The ZIP built by `tools/package-extension.sh` is 314,997,591 bytes (model weights barely compress), and 347 MB once unpacked.
  - `npm run test:voice` with every network lookup blocked (`--host-resolver-rules`): the voice starts in 2 s and matches the fp32 baseline at 1.00× on every sentence. The bundled voice files are byte-identical to what kokoro-js used to download.
  - The packaged ZIP, unpacked into a fresh profile with no network, passes the same test.
- **Trade-offs the user accepted:**
  - Installing takes as long as downloading about 315 MB, and Chrome shows little progress meanwhile.
  - Each extension update may make every user re-download the whole package. Chrome doesn't document partial updates for extensions, so release updates in batches.
- **Revisit when:**
  - the Chrome Web Store documents differential updates, or
  - a smaller fp32-quality model exists (D-008), or
  - update size becomes a problem for users. The alternative then is a first-run setup page with a Download button and progress bar, downloading from a pinned revision. The deleted downloader can be recovered from git (`8b8c5b1`).

## D-010: The clothbound look (warm paper, one oxblood colour, system serifs)
<a id="d-010"></a>
- **Date:** 2026-12-02 · **Status:** accepted
- **Context:** The user found the old UI tacky (indigo accents, glowing round buttons, a mono font for times) and asked for a warm, bookish, e-ink look. Of three mock-ups (https://claude.ai/artifact/Xz6jL3mhZda52mLTxzAqYx) they picked C, "Clothbound", with softer, rounder shapes than the mock-up.
- **Decision:**
  - Paper `#F4EEE2` and ink `#2A211A`, with one colour, oxblood `#7A2E2A`, from a cloth binding. It appears only on the band across the top, the play button, the timeline, the status dot and the line under the word being read. Dark mode is a night page: `#1F1A17` paper, `#EDE3D3` ink, `#D07F74` accent.
  - System serif fonts only (`Iowan Old Style`, `Charter`, Palatino, Georgia). No web fonts are fetched (I4), and none are bundled, which would need a `web_accessible_resources` change.
  - Rounded: 14 px on the player, 8–10 px on controls, round play buttons, a pill when minimised.
  - The colours are CSS custom properties (`--rb-*`). They're defined at the end of `content.css`, as an override section whose selectors start with `.reader-buddy-widget[data-theme]`, and at the top of `popup.css`. `word-sync.js` sets the word box's colours inline; keep it in step with `rb-word-box` in `content.css`.
  - Form-control outlines use `--rb-control-edge` so they reach 3:1 contrast. Text reaches 4.5:1 or more (soft text on paper is 5.5:1).
- **Revisit when:** the user asks for another look, or the older indigo rules above the override section are cleaned out (then the overrides can move into the rules themselves).

## D-011: Bottle Green, with Playfair Display for the name
<a id="d-011"></a>
- **Date:** 2026-12-02 · **Status:** accepted (amends D-010's colour and font rules)
- **Context:** The oxblood-on-cream look didn't fit most pages, and the user wanted a more luxurious font for the name. From six palettes and eight fonts on the canvas (boards "Colour options" and "Wordmark fonts"), they picked Bottle Green and Playfair Display.
- **Decision:**
  - The `--rb-*` tokens are Bottle Green:
    - light: paper `#F5F4EE`, ink `#1D2520`, accent `#2C4A3A`
    - dark: paper `#171D19`, ink `#E4E9E2`, accent `#8FC0A2`
    - contrast: text 5.4:1 or more, control outlines 3.5:1 or more
  - The word box (`word-sync.js` inline and `rb-word-box`) and the page notices use the same green.
  - Only the name "Reader Buddy" uses Playfair Display (600, Latin subset, 23 KB, SIL OFL; the licence is next to it).
    - The file ships in `extension/fonts/`, so nothing is fetched at runtime (I4).
    - Its CSS family name is `RB Wordmark` and it is never renamed, so the font itself is unmodified.
    - Fallbacks: Didot, Bodoni 72, Georgia.
  - The extension's own pages (popup, Settings, reader) share these tokens and the font in `css/theme.css`. The on-page player keeps its scoped copy at the end of `content.css`.
  - On web pages it loads from `chrome-extension://__MSG_@@extension_id__/…`, so `manifest.json` lists **only that file** in `web_accessible_resources`. This was the user's choice. Cost: a page could probe for that one URL and learn the extension is installed. It gains no access to anything.
- **Revisit when:** the store review objects to the web-accessible font, or the user wants the wordmark in another face.

## D-012: Above 1x, the voice speaks at 1x and the audio is sped up
<a id="d-012"></a>
- **Date:** 2026-12-03 · **Status:** accepted. The user compared limit 1.0 (A) with 1.25 (B) by ear and chose A: "a works"
- **Context:** The user heard the first sounds of every sentence cut off at their speed, 1.75x (voice af_sarah). They confirmed by ear that the voice's own audio is clipped at 1.75x and clean at 1x. Kokoro shortens the silence before a sentence as speed rises, and audible speech starts late compared with the first word's predicted start. Measured (`scratchpad speeds.py`, 9 sentences, af_sarah; median delay):

  | speed | 1.0 | 1.2 | 1.3 | 1.4 | 1.5 | 1.75 | 2.0 |
  |---|---|---|---|---|---|---|---|
  | delay (ms) | +25 | +55 | +75 | +100 | +105 | +135 | +190 |

  Chrome's playback matched the voice's audio bit for bit, so the player was not at fault.
  Tried and rejected: one extra boundary token in front, and a `…` pause in front; neither moved the onset.
- **Decision:** `kokoro.js` asks the model for at most `MODEL_SPEED_LIMIT` (1.0). `time-stretch.js` (WSOLA: 30 ms Hann slices, ±10 ms search) speeds the audio up the rest of the way without changing pitch, and word timings scale with it.
  - At 1.75x the median delay is now +19 ms (2.0x: +15 ms), as clean as 1x.
  - Limit 1.25 measured +40 ms.
  - Speed 1x is unchanged; `npm run test:voice` passes at 1.00x of the baseline.
  - `AUDIO_CACHE_VERSION` is 3 (I2).
- **Revisit when:** the user prefers the model's own fast delivery (raise the limit), or a model that handles speed without clipping. The local server's Kokoro probably has the same clipping at high speeds; it isn't changed here.

## D-013: The on/off switch turns everything off, and the popup has one Read button
<a id="d-013"></a>
- **Date:** 2026-12-08 · **Status:** accepted (the user asked for both: "make sure it works not just a ui button turn off"; "collapse them to 1")
- **Context:** The audit found the switch only hid the player and stopped looking for the server. The built-in voice stayed loaded (about 330 MB of memory and GPU), reads already sent kept generating, the reader page's Play still read, replays from the cache played, the right-click items stayed, and the popup's buttons stayed live with nothing saying it was off.
- **Decision:**
  - Off: the service worker cancels every read, unloads the built-in voice (closes the offscreen document), refuses new `readText` with a `readFailed` that says why, hides the right-click items and badges the icon OFF (`setOnOff` in `background_streaming.js`). Reads that arrive before the stored switch is read wait for it.
  - Pages: `refuseWhileOff()` in `audio-playback.js` guards `startArticleRead` and `playSelectedText` (covers cache replays and the reader page); `content.js` already closes the player.
  - Popup: one **Read** button (the selection if there is one, otherwise the page); Stop is gone (the player has its own). While off it says "Switched off" and Read is disabled.
  - Settings → Theme now also applies to the popup, Settings and reader page (`page-theme.js` sets `<html data-theme>`; `theme.css` follows it).
- **Tests:** `background-routing.test.js` (cancel, refuse, badge, menus), `backend-selection.test.js` (unload), `extension.test.py` part 6 (real Chromium).
- **Revisit when:** the user wants a separate "pause on this site" rather than a global off.

## D-014: Put Reader Buddy into older tabs on demand (`scripting`), and drop `activeTab`
<a id="d-014"></a>
- **Date:** 2026-12-08 · **Status:** accepted (the user chose both, from the December audit)
- **Context:** Audit finding F5. Tabs opened before the extension was installed, updated or reloaded have no content scripts until they're refreshed. In them, the popup's Read, the shortcuts and the right-click items did nothing, without any message. `activeTab` was redundant next to `<all_urls>`.
- **Decision:**
  - `manifest.json` gains `scripting` and loses `activeTab`.
  - `ensurePageScripts(tab)` in `background_streaming.js` pings the tab, injects the manifest's own content-script list (`getManifest().content_scripts`) if nothing answers, and pings again. One injection per tab at a time.
  - Every way to start a read goes through it: the popup (`inspectTab`, `readInTab`), the shortcuts and the right-click menu.
  - Pages that can't be read (Chrome's own pages, the Web Store, `file://` without file access): the popup says so and disables Read. A shortcut opens the popup (`chrome.action.openPopup`), as the user chose; if Chrome refuses, the icon shows "!" for 4 s.
  - Checked in real Chromium: after an extension reload, the old, cut-off scripts don't answer the ping; injecting fresh copies works, with one player and no errors (`extension.test.py` part 9).
- **Update (2026-12-08, after the user's check):** an old tab could still show the cut-off copy's player, whose Play does nothing. Now, on install or update, `refreshOpenTabs()` puts the new scripts into every open web tab, and `js/page-copy.js` (the first content script) removes any other copy's elements and stops a cut-off copy from reacting. Keep `page-copy.js` first in the manifest's list, and mark anything new a content script adds to the page with `ownElement()`, or a stale copy's version of it will stay. `RB_PAGE_ELEMENTS` also lists class names no current code makes (`rb-reading-progress`, `rb-streaming-status`, `rb-floating-status`, from the removed `visual-feedback.js`): older copies can still leave them in tabs open across an update, so keep them.
- **Revisit when:** Chrome changes how orphaned content scripts behave after an update (part 9 would catch it).
