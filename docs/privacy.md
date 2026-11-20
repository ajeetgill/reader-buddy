# Reader Buddy privacy policy

*Draft for the Chrome Web Store listing. Fill in the contact line and the date before publishing.*

Reader Buddy reads text aloud on your own computer. It has no accounts, no analytics and no advertising, and its authors receive no data from it.

## What it does with the text you read

- **Built-in voice:** the text is turned into speech inside your browser. It is not sent anywhere.
- **Local server (optional):** if you install and run the Reader Buddy server, the text is sent to that program on your own computer (`localhost`) and nowhere else.

## The network requests it makes

- **Downloading the voice, once.** Right after the extension is installed (unless "Voice engine runs" is set to the local server only), it downloads the voice model (about 330 MB) and the voice you chose from Hugging Face (`huggingface.co`). Like any download, this shows Hugging Face your IP address. No text you read, and nothing about the pages you visit, is part of that request. The files are then kept in your browser and reused.
- **Opening a file you asked it to read.** When you use "Read this page" on a PDF, the extension fetches that same PDF again from its own address, to read its text.
- **Looking for the local server.** Unless you set "Voice engine runs" to "In the browser", the extension checks `localhost` on your computer to see whether the server is running.

It makes no other requests.

## What it keeps on your computer

- Your settings (voice, speed, volume, theme and similar), in the browser's extension storage.
- The downloaded voice files, in the extension's cache. Settings → Voice engine → "Remove downloaded voice" deletes them.
- Audio you have already listened to, so it replays without being generated again (up to 500 MB, in the browser's storage for the site you were reading).

Removing the extension removes its settings and the downloaded voice. The replay audio is stored with each site's own data and goes when you clear that site's data in the browser.

## Permissions

- **Read and change data on all websites:** to show the player and highlight the words being read on whatever page you choose to read. The page's text is used only when you ask for it to be read.
- **Offscreen document:** a hidden page that runs the voice model.
- **Storage, context menus, alarms, active tab:** settings, the right-click "Read with Reader Buddy" items, and keeping the connection to the optional local server alive.

## Contact

*(add an email address or a link to the project's issue tracker)*
