---
title: Reader Buddy privacy policy
permalink: /privacy.html
---

# Reader Buddy privacy policy

Last updated November 28, 2026.

Reader Buddy reads selected text, articles, and documents aloud. It has no accounts, analytics, or advertising. Reader Buddy's developers do not receive the content you read.

## How reading works

- **Built-in voice.** Chrome converts the text to speech on your device. Reader Buddy uses the text to generate speech and highlight the words as they are spoken. The voice model (about 331 MB) is part of the extension you install, so the built-in voice makes no network requests.
- **Optional local server.** If you run the Reader Buddy server, the extension sends the text to that program on the same device at `localhost`. The program generates the speech locally.

## Network requests

- **Online PDFs.** When you ask Reader Buddy to open a PDF from a URL, it fetches the document from that URL, using browser credentials where available. The website hosting the PDF receives the request. A file you select from your device is read directly from that device.
- **Server availability.** In Automatic and Local server modes, the extension checks for the optional server on your device. The server may obtain model or voice files from their providers when first needed.

## What Reader Buddy stores

- Settings such as voice, speed, volume, and theme are stored in Chrome's extension storage.
- The voice model is stored with the extension itself and is removed when you remove the extension. Earlier versions downloaded it into the extension's browser storage; the current version deletes those copies.
- Generated speech is cached in the browser for replay, up to 500 MB per storage origin. Each website keeps its own: **Clear** next to "Saved audio on this site" in the player's settings clears the audio saved on the site you're on. To clear it everywhere, clear site data in Chrome. Removing the extension clears its own settings and model cache. Replay audio stored with a website is cleared with that website's data.

## Permissions

- Access to websites lets Reader Buddy find readable text, show the player, and highlight words on a page you choose. It also lets the extension fetch online PDFs you ask it to read.
- The offscreen permission lets Chrome run the built-in voice in a background worker.
- Storage saves settings. Context menus provide commands for starting a read. Alarms help check for the optional local server. Scripting lets Reader Buddy start in a tab that was open before it was installed or updated, when you ask it to read there; it adds only its own page scripts.

## Contact

Use the [Reader Buddy issue tracker](https://github.com/ajeetgill/reader-buddy/issues) for privacy questions. Issues may be public, so omit personal information and document content.
