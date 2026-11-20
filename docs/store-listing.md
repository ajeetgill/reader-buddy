# Chrome Web Store: what the listing needs

A checklist and draft text for publishing. Nothing here is submitted automatically.

## Before uploading

- [ ] Decide who publishes (the developer account that will own the listing; one-time $5 registration).
- [ ] Host the privacy policy (`docs/privacy.md`) at a public address and fill in its contact line.
- [ ] Listen to all 11 voices with the built-in voice and compare a few sentences with the local server (the two use different pronunciation dictionaries, so some words differ).
- [ ] Run the "Before any release" list in `NEXT_STEPS.md`.
- [ ] Licensing: the built-in voice bundles eSpeak NG (inside the phonemizer in `extension/lib/tts/kokoro-engine.mjs`), which is GPL-3.0-or-later. Distributing the extension means meeting the GPL's terms for it. Confirm the project's own license is compatible and add a `LICENSE` file to the repository; see `extension/lib/tts/VERSION` for every bundled library.
- [ ] Build the upload: `tools/package-extension.sh` writes `reader-buddy-<version>.zip`.

## Listing text (draft)

**Summary (132 characters max):** Reads web pages, PDFs and documents aloud with natural voices that run on your own computer. Nothing you read is sent anywhere.

**Description:**

Reader Buddy reads any text you select, whole articles, PDFs and Word documents aloud, and highlights each word as it is spoken.

The voice runs inside your browser, on your own computer. There is no account and no subscription, and the text you read is never uploaded.

- Select text and press play, or read a whole article with one click
- 11 natural English voices, speeds from 0.5× to 4×
- Word-by-word highlighting, seeking, pause and resume
- Reads PDFs (including two-column papers), Word documents and text files
- Downloads the voice once, right after you install it (about 330 MB)

Needs a computer and browser with WebGPU.

## Permission justifications (the review form asks for each)

| Permission | Justification |
|---|---|
| Host permission `<all_urls>` | The player and word highlighting must work on any page the user chooses to have read aloud. Page text is read only when the user asks. Also used to fetch a PDF the user asked to read, and to download the voice model. |
| `offscreen` | The text-to-speech model runs in a worker inside an offscreen document, because a service worker has no WebGPU and is stopped when idle. |
| `storage` | Saves the user's settings (voice, speed, theme). |
| `contextMenus` | Adds "Read with Reader Buddy", "Read from here" and "Read this page" to the right-click menu. |
| `alarms` | Checks periodically whether the optional local server has been started. |
| `activeTab` | Starts a read in the current tab from the toolbar button or keyboard shortcut. |
| WebAssembly (`wasm-unsafe-eval` in the content security policy) | The speech model runtime (ONNX Runtime) and the phonemizer are WebAssembly. All of it ships inside the extension. |

**Remote code:** none. The model files downloaded from Hugging Face are data (weights and voice vectors), not code. The bundled Transformers.js contains a default address for loading its WebAssembly from a CDN; the extension overrides it with its own bundled copy and never uses it. Say so if the reviewer asks.

**Data use disclosures:** no user data is collected or transmitted. Website content is processed locally only.
