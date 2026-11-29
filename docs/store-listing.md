# Reader Buddy Chrome Web Store listing

Submission copy and publisher checklist.

## Before submitting

- Record the publisher account and approve the project's license and the source distribution arrangement in [the dependency review](release-licensing.md).
- Publish [the privacy policy](privacy.md) through GitHub Pages. Verify `https://ajeetgill.github.io/reader-buddy/privacy.html` and the contact link while signed out. Enter the verified policy URL in the store dashboard.
- Record the candidate ZIP, its SHA-256, strict test results, and platform and listening evidence from [the release checklist](../NEXT_STEPS.md#before-any-release).
- Complete the dashboard's single-purpose statement, permission justifications, and privacy disclosures using the tested build.

## Listing copy

**Summary (132 characters max):** Read web pages, PDFs, and documents aloud with natural voices that run on your own device.

**Description:**

Reader Buddy reads any text you select, whole articles, PDFs and Word documents aloud, and highlights each word as it is spoken.

The built-in voice runs inside Chrome on your own device. The optional Reader Buddy local server also runs on your device. Reader Buddy has no account and no subscription, and reading text is processed locally.

- Select text and press play, or read a whole article with one click
- 11 natural English voices, speeds from 0.5× to 4×
- Word-by-word highlighting, seeking, pause and resume
- Reads PDFs (including two-column papers), Word documents and text files
- Downloads the built-in model once (about 326 MB), resumes interrupted downloads, and caches individual voices as you use them
- Starts reading at once on first use, with your computer's own voice, while the natural voice downloads

The built-in voice requires a browser and device with WebGPU. The optional server is available for macOS and Linux.

## Permission justifications (the review form asks for each)

| Permission | Justification |
|---|---|
| Host permission `<all_urls>` | The player and word highlighting must work on any page the user chooses to have read aloud. Page text is read only when the user asks. Also used to fetch a PDF the user asked to read, and to download the voice model. |
| `offscreen` | The text-to-speech model runs in a worker inside an offscreen document, because a service worker has no WebGPU and is stopped when idle. |
| `tts` | While the built-in voice is still downloading after installation, reads with the operating system's own voice so the first read starts immediately. Only voices that run on the device are used (never network voices), so the text stays on the device. The user can turn this off in Settings. |
| `storage` | Saves the user's settings (voice, speed, theme). |
| `contextMenus` | Adds "Read with Reader Buddy", "Read from here" and "Read this page" to the right-click menu. |
| `alarms` | Checks periodically whether the optional local server has been started. |
| `activeTab` | Starts a read in the current tab from the toolbar button or keyboard shortcut. |
| WebAssembly (`wasm-unsafe-eval` in the content security policy) | The speech model runtime (ONNX Runtime) and the phonemizer are WebAssembly. All of it ships inside the extension. |

**Remote code:** none. The model files downloaded from Hugging Face are data (weights and voice vectors), not code. The bundled Transformers.js contains a default address for loading its WebAssembly from a CDN; the extension overrides it with its own bundled copy and never uses it. Say so if the reviewer asks.

**Single purpose** — Read user-selected webpage text and documents aloud and highlight words in sync with the speech.

**Data handling** — The extension processes website and document content locally, stores preferences and replay audio in Chrome, and sends reading text to the optional server only on the same device. When the user opens an online PDF, the extension fetches it from the PDF host. Model and per-voice downloads go to Hugging Face and its download hosts. See the linked privacy policy for details.
