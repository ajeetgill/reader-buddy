---
title: Reader Buddy privacy policy
permalink: /privacy.html
---

# Reader Buddy privacy policy

Last updated November 26, 2026.

Reader Buddy reads selected text, articles, and documents aloud. It has no accounts, analytics, or advertising. Reader Buddy's developers do not receive the content you read.

## How reading works

- **Built-in voice.** Chrome converts the text to speech on your device. Reader Buddy uses the text to generate speech and highlight the words as they are spoken.
- **Optional local server.** If you run the Reader Buddy server, the extension sends the text to that program on the same device at `localhost`. The program generates the speech locally.

## Network requests

- **Voice assets.** The built-in engine downloads a model of about 163 MB on FP16-capable devices or 326 MB for the compatible model. It can start this download automatically after installation. The extension stores partial downloads so they can resume in the same Chrome profile. Individual voice files are fetched when first needed. Hugging Face and its download hosts receive the requests and your IP address. These requests contain the requested model or voice file and do not contain the reading text or page address. The browser caches the assets for reuse.
- **Online PDFs.** When you ask Reader Buddy to open a PDF from a URL, it fetches the document from that URL, using browser credentials where available. The website hosting the PDF receives the request. A file you select from your device is read directly from that device.
- **Server availability.** In Automatic and Local server modes, the extension checks for the optional server on your device. The server may obtain model or voice files from their providers when first needed.

## What Reader Buddy stores

- Settings such as voice, speed, volume, and theme are stored in Chrome's extension storage.
- Completed model and voice files are stored in the extension’s browser cache. Partial model downloads are stored in the extension’s IndexedDB. **Settings → Voice engine → Remove downloaded voice** clears both.
- Generated speech is cached in the browser for replay, up to 500 MB per storage origin. Use **Clear cache** in the player settings or clear the relevant site data in Chrome. Removing the extension clears its own settings and model cache. Replay audio stored with a website is cleared with that website's data.

## Permissions

- Access to websites lets Reader Buddy find readable text, show the player, and highlight words on a page you choose. It also lets the extension fetch requested online PDFs and voice assets.
- The offscreen permission lets Chrome run the built-in voice in a background worker.
- Storage saves settings. Context menus provide commands for starting a read. Alarms help check for the optional local server. Active tab access lets toolbar and keyboard commands act on the current tab.

## Contact

Use the [Reader Buddy issue tracker](https://github.com/ajeetgill/reader-buddy/issues) for privacy questions. Issues may be public, so omit personal information and document content.
