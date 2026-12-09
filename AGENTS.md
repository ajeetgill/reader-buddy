# Reader Buddy: guide for coding agents

This file is for any agent working on this repository: Claude Code, Codex, Cursor or anything else. It is also for people. Read it before you change anything.

## Start here, every session

1. Read this file.
2. Read [`docs/agents/STATUS.md`](docs/agents/STATUS.md). It says what is in progress, the exact next step, and what was last verified.
3. Read [`docs/agents/DECISIONS.md`](docs/agents/DECISIONS.md) before you change anything it covers. Each decision records why it was made and what evidence would justify changing it.
4. Run `git status` and `git log --oneline -5`. If there is uncommitted work you didn't make, stop and ask the user. Don't build on top of it or discard it.
5. Run the fast tests to confirm the baseline: `cd tests && npm test`.
6. If you will load the extension or run the voice test, check the voice files are in place: `node tools/fetch-model.mjs --verify`. If they aren't, run it without `--verify` (about 331 MB, once).

## What Reader Buddy is

A Chrome extension (Manifest V3) that reads selected text, whole articles, PDFs and Word documents aloud, with word-by-word highlighting.

Speech is generated **on the user's own computer** in one of two ways:
- **Built-in voice:** Kokoro-82M running inside Chrome on WebGPU. Its files **ship inside the extension**, so nothing is downloaded at runtime (D-009).
- **Optional local server:** Python in `backend/`.

Nothing the user reads is sent anywhere.

## Architecture

```
content scripts (every page and reader.html)          service worker                 offscreen document
  widget-ui.js        player UI                 ┌──> background_streaming.js  ─────>  engine/offscreen.js
  audio-playback.js   read flow, chunk queue    │    routing, chosen backend,          │ starts
  streaming-audio-player.js  PCM playback       │    voice start-up, old-storage cleanup v
  word-sync.js        word highlighting         │    backends/browser-backend.js   engine/engine-worker.js (Web Worker)
  audio-cache-manager.js  replay cache (IDB,    │    backends/server-backend.js      kokoro.js       model load and synthesis
                      per website origin)       │         │                          stream.js       text -> stream messages
  content.js          messages, selection  ─────┘         │ ws://localhost:8001        text-chunker.js, phonemes.js, timings.js
                                                          v                            model-catalog.js  pinned voice files
                                                backend/server_streaming.py            reads models/kokoro/ (in the package)
                                                (health: http://localhost:8000/health)
```

- **The read flow:**
  1. `content.js` sends `readText` to the service worker.
  2. The service worker picks a backend (`activeBackend()`).
  3. The backend sends back `stream_start` → `audio_chunk`… (base64 PCM16 at 24 kHz, plus word timings in seconds) → `stream_end`, or `stream_cancelled` or `error`.
  4. These are relayed to the tab as `streamStart` / `audioChunk` / `streamEnd`.
- **Both backends send identical messages** (`stream.js` is a port of `handle_tts_streaming` in `server_streaming.py`).
- **Built-in voice status** (`engine_status`, relayed to the tab as `engineStatus`) goes through `idle` → `starting` → `ready`, or ends in `unsupported` (no WebGPU) or `failed`.
- **The voice files** (`extension/models/kokoro/`, 15 files, about 331 MB) are gitignored because they are too large for git:
  - `tools/fetch-model.mjs` downloads them from a pinned revision and checks each SHA-256.
  - `tools/package-extension.sh` refuses to package without them.
  - In the engine, `kokoro.js` reads the model through transformers.js's custom cache, and each voice's vectors from `voices/<id>.bin`.
- **`reader.html` and `reader.js`** open PDFs (PDF.js plus `pdf-layout.js`), Word documents (mammoth) and text files, using the same content scripts.
- **`backend/engines/`** holds the server's pluggable voice engines: Kokoro, plus optional Supertonic 3.
- **`extension/lib/`** holds bundled third-party code: `tts/` is built by `tools/build-engine.mjs`, plus `pdfjs/` and `mammoth/`.
- **`spike/`** holds the November 2026 engine experiments. Its benchmark results are evidence for decisions. It is not shipped.

## Rules that must not be broken

Each rule links to its decision. Change one only with the evidence that decision asks for, and record a new decision.

| # | Rule | Why / decision |
|---|------|----------------|
| I1 | The built-in voice computes in **fp32** on WebGPU. Never fp16, q4f16 or q8f16. Changing the model or dtype requires `npm run test:voice` to pass **and** the user to sign off after listening. | Half-precision math makes the voice noisy ([D-001](docs/agents/DECISIONS.md#d-001)) |
| I2 | When anything changes the audio a voice produces, bump `AUDIO_CACHE_VERSION` in `audio-cache-manager.js`. | Old audio keeps replaying from each website's cache otherwise ([D-005](docs/agents/DECISIONS.md#d-005)) |
| I3 | Every voice file is pinned by size and SHA-256 in `extension/js/engine/model-catalog.js`. `tools/fetch-model.mjs` and `tools/package-extension.sh` check them. The size in the docs and UI comes from the catalog. | Upstream changes can't silently break or alter the voice ([D-002](docs/agents/DECISIONS.md#d-002)) |
| I4 | Nothing the user reads leaves the device: no network voices, no telemetry. | It is the product's privacy promise (`docs/privacy.md`) |
| I5 | The natural voice ships inside the extension, and extension code never downloads voice files (no Hugging Face addresses in `extension/js`). Pressing Play always works: it starts the voice if it isn't running. | Ready the moment installation finishes, and works offline; the user asked for this ([D-009](docs/agents/DECISIONS.md#d-009)) |
| I6 | The built-in voice and the server send identical stream messages. | The player, cache and highlighting can't tell which backend produced them |
| I7 | Never edit `extension/lib/tts/*` by hand. Rebuild it with `cd tools && npm install && npm run build:engine`. | Generated code; edits are lost on the next build |

`tests/extension/project-invariants.test.mjs` checks I1, I2, I3 and I5 automatically.

## How to work here

- **Branches:** one per task, created from the branch STATUS.md names as current. **Never leave uncommitted work on `main`.** If you stop part-way, commit the work in progress to your branch.
- **Scope:** do what the task asks. Put unrelated problems you notice on STATUS.md's "Noticed, not done" list instead of fixing them in the same change.
- **Evidence:** any claim that something is faster, smaller, better-sounding or fixed needs a measurement or a test. Record the command and the numbers in STATUS.md, and in DECISIONS.md if it settles a decision. Green unit tests don't prove the voice sounds right. Only `npm run test:voice` and listening do.
- **Keep the context current:**
  - When you start a step, mark it in progress in `docs/agents/STATUS.md`.
  - Before you end a session (finished or not), update STATUS.md: what you did, the exact next action, blockers, and the commands you ran with their results. Then commit.
  - When you make a design choice that a later agent could undo by accident, add an entry to `docs/agents/DECISIONS.md`.
- **Commits:** imperative summary line, a body explaining why, and **no AI co-author trailers** (the user's standing preference).
- **Ask the user** before deleting their data, changing permissions in `manifest.json`, pushing, merging into `main` or publishing anything.

### The pre-commit hook

Enable it once per clone:

```bash
git config core.hooksPath .githooks
```

It runs the fast Node tests. It also refuses a commit that changes `extension/`, `backend/`, `tools/` or `tests/` unless `docs/agents/STATUS.md` is staged too. To skip only the STATUS check, for a trivial change that doesn't affect anything STATUS describes, commit with `RB_SKIP_STATUS=1 git commit …`.

## Commands

| What | Command |
|------|---------|
| Fast tests (extension, PDF, server) | `cd tests && npm install && npm test` |
| Also the real-Chromium tests (fake engine): `extension.test.py` and every feature end to end, `features.test.py` | `cd tests && npm run test:browser` (needs Python Playwright) |
| Fetch or check the voice files (once after cloning; about 331 MB) | `node tools/fetch-model.mjs` (`--verify` only checks) |
| Real voice quality (needs the voice files; runs with the network blocked) | `cd tests && npm run test:voice` |
| Everything, before a release | `cd tests && npm run test:release` |
| Rebuild the bundled engine | `cd tools && npm install && npm run build:engine` |
| Package the extension ZIP | `tools/package-extension.sh` |
| Local server | `cd backend && ./setup_macos.sh` (once), then `./start_streaming.sh` |
| Engine benchmark (spike) | `cd spike && npm install && node run.mjs webgpu fp32` (see `spike/README.md`) |

To try changes: go to `chrome://extensions` → Developer mode → Load unpacked → `extension/`. After editing, click reload on the extension's card and refresh the page you're reading.

## Definition of done

- [ ] `cd tests && npm test` passes
- [ ] `npm run test:browser` passes if you changed UI, content scripts or the service worker
- [ ] `npm run test:voice` passes, and the user has listened, if you changed anything in `extension/js/engine/` or `extension/lib/tts/`
- [ ] User-facing docs updated (README, QUICKSTART, `docs/privacy.md`, `docs/store-listing.md`) if behavior, sizes or permissions changed
- [ ] `docs/agents/STATUS.md` updated, and `docs/agents/DECISIONS.md` if a decision was made
