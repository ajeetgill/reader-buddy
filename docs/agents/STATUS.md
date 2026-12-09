# Status

> **Update this file at the start and end of every work session** (see AGENTS.md). Keep it short and current. Move finished detail to git history and settled questions to DECISIONS.md.

- **Last updated:** 2026-12-08 · Claude Code · audit fixes, popup theme, old-tab fix and clean-up merged into `main` and pushed
- **Current goal (second round, the user's feedback of 2026-11-28):**
  - Fix the replay-cache error.
  - Remove the system-voice fallback: the user doesn't want it.
  - **Ship the natural voice inside the extension**, so it's ready when installation finishes, like an app.
  - Plan: [`plans/2026-11-28-bundled-voice.md`](plans/2026-11-28-bundled-voice.md)
- **First round:** fp32 fix, handoff system, voice test. Done; see the checklist below.
- **Branches:**
  - `main` = `eb2ae79` plus this status note, pushed to `origin` on 2026-12-03 with the user's approval ("push to main").
    - It fast-forwarded over: the voice rounds (`fix/voice-quality-and-download`), the space-key fix, the restyle (`feat/eink-ui`), the overlapMs fix, the Bluetooth keep-alive, and the fast-speech fix.
  - Those branches are now merged and can be deleted.
  - `wip/codex-2026-11-26` keeps Codex's original snapshot for reference.
  - Start new work on a branch from `main`.

## Feature audit (2026-12-08, branch `audit/2026-12`)

The user asked for a full audit: every feature working, no dead points. Agreed: report first, then the user picks the fixes; the server is in scope.
- [x] **Report:** [`audit-2026-12.md`](audit-2026-12.md), with the feature list and findings F1–F9.
  - Serious: **F1** Pause doesn't pause once generation has ended, which is almost always; **F2** switching tabs stops the read.
  - Then **F3** Settings changes don't reach open pages, and open pages undo them; **F5** Read silently does nothing on tabs without the content script.
- [x] **Probes:** `tests/browser/audit.test.py`, not in `run-all.mjs`. Its FAIL lines are the findings; move each check into `extension.test.py` when its fix lands.
- [x] The user chose to fix all of them (2026-12-08). Decisions: F5 adds the `scripting` permission and removes `activeTab`; F2 keeps reading in background tabs; F3 applies Settings changes right away. Plan: `~/.claude/plans/i-want-you-to-golden-hummingbird-…md`.
- **Fixes, stacked branches:**
  - [x] **1. `fix/pause` (F1, F6, F8).** `isStreamingMode` is renamed `isGenerating` and means only "the voice is still producing". Pause, resume and volume act on the player whenever it has audio. The dead non-streaming path (`'audio'`, `playAudio`, `currentAudio`) is removed. Tests: `player-controls.test.mjs` (10 checks; the old code fails 9), `extension.test.py` part 7.
  - [x] **2. `fix/background-tab` (F2).** `content.js` stops on `pagehide` instead of `visibilitychange`, so a read carries on in a background tab or a minimised window. No re-sync was needed: `word-sync.js` reads the player's real position every frame. Test: `page-lifecycle.test.mjs` (3 checks; the old code fails 2). The shared jsdom setup moved to `tests/extension/content-harness.mjs`. Headless Chromium never hides a tab (tried a new active tab and minimising), so the real-browser check is manual: the user switches tabs mid-read.
  - [x] **3. `fix/settings-sync` (F3).** Each setting has one setter in `widget-ui.js` (`applySpeed`, `applyVolume`, `applyVoice`, `applyTheme`, `applyContinue`, `applyCrossfading`, `applyStartDelay`), used by the player's controls and by `content.js`'s new `applyStoredPreferences`, which applies `readerBuddyPrefs` changes right away (speed and voice carry on from the current sentence). `savePreferences(patch)` merges only the changed keys. A page skips its own saves as they echo back, so a dragged slider doesn't jump backwards. Tests: `settings-sync.test.mjs` (9 checks, two tabs on one storage; the old code fails 8), `extension.test.py` part 8.
  - [x] **4. `fix/inject-on-demand` (F5, permissions; D-014).** `manifest.json`: `scripting` added, `activeTab` removed. The popup, shortcuts and right-click menu all go through `ensurePageScripts`, which injects the manifest's content scripts into a tab that lacks them. Unreadable pages: the popup says so; a shortcut opens the popup (the user's choice). Tests: `background-routing.test.js` (6 new checks), `extension.test.py` part 9 (real reload, then Read on the unrefreshed tab; the old code fails both checks). Docs: store listing, privacy.
  - [x] **5. `fix/audit-small` (F4, F7, F9).** F4: `getSelectedText` answers with the live selection only (the player keeps its cache for its own Play). F7: the `stopAudio` message case and `isHighlightingEnabled` are removed; `showError` stays (fix 4 uses it). The audit's message sweep shows no orphans now. F9: notices carry `data-theme` from `getTheme()`, and `content.css` keys their dark colours on it. Tests: `selection-and-notices.test.mjs` (4 checks; the old code fails 3), `extension.test.py` part 8 (computed colour in Chromium).
  - [x] **6. Finish.** Each finding is marked fixed in `audit-2026-12.md`. The audit probe was going to be deleted, but most of its checks live nowhere else, so it is kept as `tests/browser/features.test.py` (45 checks) and run by `npm run test:browser`; `real_server`/`server_drop` are run by hand, because `server_drop` stops the server.
- [ ] **Next action:** the user reloads the extension and checks in Chrome:
  1. Pause mid-paragraph: it stays paused, and Play continues from there.
  2. Start a read, switch tabs for 10 s, come back: still reading, with the highlight on the right word (headless can't test this).
  3. Change speed in Settings while a page reads: the page picks it up.
  4. In a tab opened before the reload, Read works without a refresh. On the new tab page, Alt+Shift+P opens the popup.
  5. Theme Dark: the notices are dark too.

  Then merge, with the user's OK. The branches stack `main` ← `feat/popup-and-switch` ← `audit/2026-12` ← `fix/pause` ← … ← `fix/audit-small`, so merging `fix/audit-small` brings in everything.

## Clean-up (2026-12-08, branch `chore/cleanup`)

The user asked for the "Noticed, not done" clean-up, then a push to `main`. Decided: remove the top bar and the unused visual-feedback code; "Clear cache" says it clears this site's audio; delete the old crossfading manual tests. Plan: `~/.claude/plans/i-want-you-to-golden-hummingbird-…md`.
- [x] **1. `visual-feedback.js` removed.** It drew an off-palette indigo bar at the top of pages that followed the scroll and the reading progress in turn; its other methods were never called. `currentPlayingContainer`, never set, is gone too. `page-copy.js` keeps the old class names so it still clears them from tabs open across the update.
- [x] **2. Unused CSS removed from `content.css`** (1,919 → 1,424 lines): the old sentence and word highlight classes, the floating button, control groups, mini progress bars, the visual-feedback styles, and 8 `@keyframes` nothing uses. Found with a sweep of each class or id against `js/**` and the HTML pages; removed only whole rules whose every selector is dead, or the dead selectors of a list. Screenshots against `main`: 12 of 14 byte-identical; the other 2 differ only in where the moving word box and clock had got to.
- [x] **3. `showStatus` builds its notice from elements, with the message as `textContent`.** Test: `selection-and-notices.test.mjs` (a message with an `<img>` shows as text; the old code made a real image).
- [x] **4. Saved audio is labelled per site.** The player's settings row reads "Saved audio on this site"; its Clear button's tooltip and accessible name say "Clear the audio saved on this site"; `docs/privacy.md` explains that each site keeps its own.
- [x] **5. The old manual tests are deleted:** `crossfade-test-framework.js`, `crossfade-test-runner.html`, `performance-validation.js`, `crossfading-test-plan.md`, `educational-comments-validation.md` (about 2,300 lines; nothing ran them; crossfading is covered by `audio-transitioner.test.js` and the player tests).
- [x] **6. Checked and pushed.** `npm test` 36 files, 325 checks; `npm run test:browser` 38 files, 411 checks; 0 failed, 0 skipped. Screenshots `cleanup-before` vs `cleanup-after`: 11 of 14 byte-identical, the other 3 differ only in the moving word box and clock; the renamed row checked with Advanced open. The class sweep finds no unused selectors in `content.css`. `main` fast-forwarded to `chore/cleanup` and pushed to `origin` (the user asked, 2026-12-08).
- **Next:** the roadmap below; first candidate is the Chrome Web Store release. The merged local branches (`feat/popup-and-switch`, `audit/2026-12`, `fix/*`, `chore/cleanup`) can be deleted.

## After the user's check (2026-12-08)

The user checked the audit fixes in Chrome: 1 (pause), 2 (background tab) and 3 (Settings reach pages) work. Two problems:
- [x] **"I don't see where to set the theme to dark."** It was only in Settings → Appearance. The user chose a control in the popup (branch `fix/popup-theme`): Auto, Light, Dark buttons under the actions. They write the same `readerBuddyPrefs.theme`, so the popup, Settings, reader page and open players follow. Test: `extension.test.py` part 6 clicks Dark and checks the popup, the stored setting and an open player.
- [x] **4: Read in an old tab didn't work** (branch `fix/old-tabs`, from `fix/popup-theme`). Reproduced: a reload cuts off the scripts already in a tab but leaves them in the page. Their player stays on screen (or appears when you select text), and its Play does nothing. Part 9 had missed it because its tab had never used Reader Buddy.
  - `js/page-copy.js` (first content script): each copy marks what it adds, removes other copies' elements (at start and with a MutationObserver), and a cut-off copy ignores selections and Alt+click.
  - `refreshOpenTabs()` in `onInstalled` (install or update) puts the new scripts into every open web tab straight away, so selecting text there shows a working player.
  - Tests: `extension.test.py` part 9 now uses the player before the reload, and checks the clock really moves (a cut-off player flips its button to Pause anyway). Its text in the second tab is new, because the site's replay cache can play an old read without the extension. The old code fails both checks (2 players, nothing reads).
- [x] The user checked 4 and 5 again in Chrome: "ok works". `main` fast-forwarded to `fix/old-tabs` (2026-12-08), 10 commits ahead of `origin/main`, **not pushed**. The branches `feat/popup-and-switch`, `audit/2026-12`, `fix/*` are merged and can be deleted.

## Popup, on/off switch, lighter paper (2026-12-08, branch `feat/popup-and-switch`)

User feedback: the beige should be lighter, to sit with a white page; is there a dark mode; the popup's Stop is useless; "Read this page" and "Read selected text" should be one button; audit the on/off switch so it really turns things off.
- [x] **Lighter paper:** `--rb-paper` #F5F4EE → #FAF9F5, `--rb-paper-2` → #F1F0EA, `-3` → #E7E6DD, desk and rule to match (`theme.css`, `content.css`). Dark colours unchanged.
- [x] **Dark mode** already existed (Settings → Theme) but only for the player. It now applies to the popup, Settings and reader page too (`js/page-theme.js`).
- [x] **Popup:** one **Read** button (selection if any, otherwise the page; its label says which), Stop removed.
- [x] **On/off switch audit and fix** (D-013): it now cancels reads, unloads the voice, refuses new reads (service worker and page), hides the right-click items, badges the icon OFF, and the popup says "Switched off".
- [x] Tests: fast tests pass; `npm run test:browser` 33 files, 322 checks, 0 failed (`extension.test.py` part 6 is new, 7 checks). On the old code the 5 new Node checks fail and `extension.test.py` stops at part 6.
- [ ] **Next action:** the user reloads the extension and checks: the paper colour, the popup's Read button, switching off mid-read, Settings → Theme → Dark. Then merge into `main` (with the user's OK).

## E-ink restyle (2026-12-02, branch `feat/eink-ui`)

The user finds the UI tacky and asked for a warm, bookish, e-ink look. Plan: screenshots, then a direction mock-up, then restyle the CSS only (no behaviour or manifest changes; system serif fonts only, so nothing is fetched).
- [x] **Step 0.** The `frontend-design` plugin is installed (user scope, from the `anthropics/claude-code` marketplace). It loads in a new session.
- [x] **Step 1. Screenshots.** `~/.venvs/rb-tests/bin/python tests/browser/screenshots.py <label>` saves the player (idle, playing, settings, minimised), the popup, the options page and the reader page, in light and dark, to `tests/browser/screenshots/<label>/` (gitignored). The `before` set is taken.
- [x] **Step 2. Direction:** the user picked C, "Clothbound", with rounder shapes (D-010). Mock-ups: https://claude.ai/artifact/Xz6jL3mhZda52mLTxzAqYx
- [x] **Step 3. Restyle the player, the word highlight, the notices and the toolbar popup.**
  - `content.css`: a "Clothbound theme" section at the end overrides the old colours.
  - `popup.css` is rewritten, and follows the system's light or dark setting.
  - `word-sync.js`: only the word box's inline colours changed.
  - Contrast: text 5.0:1 or more; control outlines 3.2:1 or more.
- [x] **Play triangle centred.** Its box was centred but its weight sat about 2.5 px left. It is now filled and shifted right by 8% (`content.css`, after the minimised-player rules).
- [x] **Step 4. Bottle Green and Playfair Display (D-011).** Chosen by the user from the canvas boards "Colour options" and "Wordmark fonts".
  - Applied to `content.css` (tokens, word box, notices), `popup.css` and `word-sync.js`.
  - The font is in `extension/fonts/`, and `manifest.json` gains a `web_accessible_resources` entry for it alone.
  - Screenshots: `tests/browser/screenshots/green/`.
- [x] **Step 5. Settings and reader pages restyled** (2026-12-03).
  - New `css/theme.css` holds the shared tokens and the wordmark `@font-face` for the popup, Settings and the reader page.
  - `options.css` is rewritten. `reader.css` keeps its layout and PDF rules with the new colours. Both follow the system's light or dark setting.
  - Screenshots: `tests/browser/screenshots/pages/`.

## overlapMs crash (2026-12-02, branch `fix/wsola-overlap`, from `feat/eink-ui`)

- [x] `audio-transitioner.js` used `overlapMs`, whose declaration `89cbce8` deleted. When two chunks lined up well (waveform correlation > 0.7) the read stopped with "Audio streaming error: overlapMs is not defined". The declaration (5 ms) is back, and the normal crossfade length is now restored in a `finally`.
  - Test: `tests/extension/audio-transitioner.test.js`. It fails 7 of 9 checks on the old code; all pass with the fix.
  - `screenshots.py` (fake engine) no longer shows the error. The real voice never reached that path in the checks below (its chunks start and end with silence, correlation 0), so real reads are unchanged.

## "First letters of a sentence are skipped" (user report, 2026-12-02, branch `fix/bluetooth-clipping`)

- **Checked and clean:**
  - The real voice recorded end to end in the reader page: every sentence reaches Chrome's output whole (gain 1.00 over the first 100 ms, 5 of 5 sentences). The voice leaves about 0.4 s of silence before each sentence and about 0.55 s after.
  - The user listened to the same audio as a WAV in QuickTime: "the audio is clear". In Chrome it is clipped.
- **Their output is AirPods over Bluetooth** (`system_profiler SPAudioDataType`). The likely cause: the Bluetooth link idles in the silence between sentences, and waking it swallows the next sentence's first sounds.
- [x] **Fix:** while reading, the player plays a faint noise at about −74 dBFS straight to the output (`startKeepAlive` / `stopKeepAlive` in `streaming-audio-player.js`). It starts with playback and stops on pause, stop and the end. Test: `audio-keepalive.test.js`; 5 of 9 checks fail without the change.
- [x] The user reports it **also happens without AirPods**, so Bluetooth isn't the cause. The keep-alive stays in (harmless), but it is probably not the fix.
- **Their settings** (read from Chrome's extension storage): speed **1.75**, voice **af_sarah**. Earlier checks used 1.0 and af_bella.
  - At 1.75 the voice's lead-in shrinks to about 0.22 s, but the exact-zero run at the start stays at about 0.2 s.
  - Audible speech starts about 0.1 s after the first word's predicted start; at 1.0 it starts on time.
  - So the opening sound is probably lost inside the model at high speed. Chrome's output matches the voice's audio bit for bit, so playback is not the cause.
- **Tried in scratch copies, not committed:** one extra boundary token (id 0) in front, and a `…` pause in front. Neither moved the onset much.
- [x] **Confirmed by the user:** the voice's own audio is clipped at 1.75x ("yh its the speed").
- [x] **Fix (D-012, branch `fix/fast-speech-starts` from `feat/eink-ui`):**
  - Above 1x the model speaks at 1x, and `engine/time-stretch.js` (WSOLA) speeds the audio up without changing pitch.
  - At 1.75x speech now starts on time (+19 ms, from +135 ms).
  - `AUDIO_CACHE_VERSION` = 3.
  - Tests: `engine-time-stretch.test.mjs` (18 checks); `npm run test:browser` 33 files, 310 checks; `npm run test:voice` 13 checks, at 1.00x of the baseline.
- [x] **The user listened and chose A** (limit 1.0, as committed): "a works".
- [ ] **Next action:** the user reloads the extension and reads at 1.75x in Chrome. Then merge the stacked branches into `main` (with the user's OK).

## Space-key fix (2026-12-02, branch `fix/space-key-hijack`)

- [x] **Bug (user report):** with the player open, Space didn't type in editors on the page.
  - Cause: a document-level Space shortcut in `content.js` (since July 2025) blocked every space outside `input`/`textarea`/`select` and toggled playback. That included contenteditable editors (Gmail, Docs, Notion) and text boxes inside web components.
  - Fix: the page-wide shortcut is removed. The player's own shortcuts (`handleWidgetKeyboard`) still work when it has focus.
  - Test: `extension.test.py` part 5. On the old code it fails 3 checks (typed `'onetwothree'`); with the fix all pass.
- [ ] **Next action:** the user reloads the extension, opens the player, and types in an editor. Then merge this branch along with `fix/voice-quality-and-download`.

## Second round

- [x] **A. Replay-cache error fixed.**
  - `CachedAudioData.from()` rebuilds entries read back from IndexedDB. The bug dates from July 2025: every replay after a reload failed and the audio was generated again.
  - `tests/extension/audio-cache.test.js` fails on the old code and passes on the new.
- [x] **B. System-voice fallback reverted** (`git revert 787c3dd`). The `tts` permission is gone. D-004 is superseded by D-009, which comes with step C.
- [x] **C. The voice is bundled** (D-009):
  - The voice files are in `extension/models/kokoro/`: 15 files, 331 MB, gitignored.
  - `tools/fetch-model.mjs` puts them in place (`--verify` only checks).
  - `kokoro.js` reads the model and voices from the package. kokoro-js's `generate_from_ids` is replaced by `_generate`, which does the same with the packaged voice.
  - Deleted: `model-download.js`, `setup-retry.js`, and Settings' Download, Remove and Last-setup controls.
  - Startup runs `cleanupOldVoiceStorage()`.
  - The model starts ahead of time only after an install or update. Otherwise it starts on the first Play.
- [x] **D. Tests and guards:**
  - The invariants test also checks I5 (no Hugging Face addresses in `extension/js`), the catalog's hashes, and that the fetched files match.
  - The voice test runs with every network lookup blocked.
  - `package-extension.sh` refuses to package without the voice files.
- [x] **E. Docs:** README, QUICKSTART, privacy (the voice makes no network requests), store listing, AGENTS, D-009. D-003, D-004 and D-007 are superseded.
- [ ] **F. Waiting on the user.** **Next action:** the user checks in Chrome, then merge `fix/voice-quality-and-download` into `main`.
  1. Reload the extension at `chrome://extensions`. Its folder now holds the voice files.
  2. Read a paragraph: no "Downloading voice", and the audio is clean.
  3. Reload the page and read the same paragraph: it replays from the cache, with no error in `chrome://extensions`.
  4. Settings → Voice engine says "built into the extension (about 331 MB) · ready".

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
- [x] **6. System-voice fallback while downloading.** Built, then **removed at the user's request** in the second round: it sounds worse than the natural voice and differs by platform. D-004 is superseded by D-009.
- [x] **7. Verification:** `npm run test:release` passed (32 files, 333 checks) before the second round. The merge now waits for the second round.

## Known issues

- Bundling has two costs the user accepted:
  - Installing from the store takes as long as downloading about 315 MB.
  - Each update may re-download the whole package. Release updates in batches (D-009).
- On the first read after Chrome starts, the voice takes a second or two to start.
- Browsers without WebGPU can't run the built-in voice. They get a clear message pointing to the local server.
- The noise fix (fp32) was confirmed by the user on 2026-11-28: "The sound does work".

## Last verification

- 2026-12-08, `chore/cleanup`: `npm test` 36 files, 325 checks; `npm run test:browser` 38 files, 411 checks; 0 failed, 0 skipped.
- 2026-12-08, `fix/old-tabs`: `npm test` 36 files, 324 checks; `npm run test:browser` 38 files, 410 checks; 0 failed, 0 skipped.
- 2026-12-08, all audit fixes: `npm run test:release`: 39 files, 422 checks, 0 failed, 0 skipped (voice test included; `features.test.py` 45 checks). With the real server running, `features.test.py real_server server_drop`: 7 of 7 (Kokoro, Supertonic, Automatic, server stopping mid-read).
- 2026-12-08, `fix/audit-small`: `npm test` 36 files, 324 checks; `npm run test:browser` 37 files, 364 checks; 0 failed, 0 skipped.
- 2026-12-08, `fix/inject-on-demand`: `npm test` 35 files, 320 checks; `npm run test:browser` 36 files, 359 checks; 0 failed, 0 skipped.
- 2026-12-08, `fix/settings-sync`: `npm test` 35 files, 314 checks; `npm run test:browser` 36 files, 350 checks; 0 failed, 0 skipped.
- 2026-12-08, `fix/pause`: `npm test` 33 files, 302 checks; `npm run test:browser` 34 files, 335 checks; 0 failed, 0 skipped.
- 2026-12-08, audit baseline: `npm run test:release`: 34 files, 335 checks, 0 failed, 0 skipped (voice test included). `tests/browser/audit.test.py`: 37 OK, 9 FAIL (the findings); with the real server running, `real_server` and `server_drop`: 7 of 7 OK.
- 2026-12-08, popup and switch: `npm test` all pass; `npm run test:browser`: 33 files, 322 checks, 0 failed, 0 skipped. Voice test not run: nothing in the engine changed.
- 2026-12-03, Settings and reader pages restyled, after the fast-speech fix: `npm run test:browser`: 33 files, 310 checks, 0 failed, 0 skipped. `npm run test:voice`: 13 checks.
- 2026-12-02, Bottle Green, Playfair Display and the Bluetooth keep-alive: `npm run test:browser`: 32 files, 292 checks, 0 failed, 0 skipped.
- 2026-12-02, space-key fix: `cd tests && READER_BUDDY_BROWSER_PYTHON=~/.venvs/rb-tests/bin/python npm run test:browser`: 30 files, 274 checks, 0 failed, 0 skipped (`extension.test.py`: 23 checks, 4 of them new). Playwright 1.65.1 and its Chromium are now installed in `~/.venvs/rb-tests`. The voice test wasn't run: nothing in the engine changed.
- 2026-11-28, second round:
  - `npm run test:release`: 31 files, 283 checks, 0 skipped.
  - `npm run test:voice` with the network blocked: ready in 2 s, every sentence at 1.00× of the fp32 baseline, 6.2× real time.
  - `tools/package-extension.sh`: a 314,997,591-byte ZIP. It refuses to package without the voice files.
  - The unpacked ZIP in a fresh profile with no network passes the voice test. Its Settings show "built into the extension (about 331 MB) · ready".
  - `node tools/fetch-model.mjs` took 3:08 for 331 MB on 2026-11-28, about 1.8 MB/s. It's a one-time developer step.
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

- `content.css`'s D-010 "Clothbound theme" section still overrides older base rules instead of replacing them. Folding the overrides into the rules would shorten the file; it's a restyle, so compare screenshots before and after.


## Roadmap (after the current goal)

- **From the bundling work:**
  - A smaller fp32-quality model would shrink the package and every update. q8 was rejected (D-008). The option left is a converted model with fp16-stored weights and fp32 arithmetic, about 163 MB; that needs the user's decision on where to host it.
  - A voice for browsers without WebGPU.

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
