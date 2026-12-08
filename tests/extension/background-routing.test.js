// Real background_streaming.js (and its server backend) with a mocked chrome + WebSocket
const fs = require('fs'); const vm = require('vm');
const EXT = require('path').join(__dirname, '../../extension/js/') + '';
const READER = 'chrome-extension://abc/reader.html';
let onStorage, fetchCalls = 0;
const log = { tabs: [], runtime: [], updated: [], created: [], menus: {}, badge: null };
let onMessage, onCommand, onMenu, onUpdated, onRemoved, socket;
const ev = (set) => ({ addListener: set });
const chrome = {
  runtime: { getURL: p => 'chrome-extension://abc/' + p, onMessage: ev(f => onMessage = f), onInstalled: ev(() => {}), onConnect: ev(() => {}),
    sendMessage: (m) => { log.runtime.push(m); return Promise.resolve(); }, lastError: null },
  tabs: { sendMessage: (id, m) => { log.tabs.push([id, m]); return Promise.resolve(); },
    query: (q, cb) => cb([{ id: 1, url: 'https://news.example/a' }, { id: 2, url: READER }]),
    update: (id, p) => { log.updated.push([id, p.url]); return Promise.resolve(); },
    create: (p) => { log.created.push(p); return Promise.resolve({ id: 99 }); },
    get: (id) => Promise.resolve({ id, index: 3, windowId: 1 }),
    onUpdated: ev(f => onUpdated = f), onRemoved: ev(f => onRemoved = f) },
  storage: { session: { get: () => Promise.resolve({}), set: () => Promise.resolve() },
    local: { get: () => Promise.resolve({}) }, onChanged: ev(f => onStorage = f) },
  commands: { onCommand: ev(f => onCommand = f) },
  contextMenus: { onClicked: ev(f => onMenu = f), create() {}, removeAll(cb) { cb && cb(); },
    update(id, p, cb) { log.menus[id] = p.visible; cb && cb(); } },
  action: { setBadgeText: (p) => { log.badge = p.text; return Promise.resolve(); }, setBadgeBackgroundColor: () => Promise.resolve() },
  alarms: { create() {}, onAlarm: ev(() => {}) }
};
class WS { constructor() { socket = this; this.readyState = 1; this.sent = []; setTimeout(() => this.onopen && this.onopen(), 0); }
  send(m) { this.sent.push(JSON.parse(m)); } close() {} }
WS.OPEN = 1;
const ctx = { chrome, WebSocket: WS, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => { fetchCalls++; return Promise.resolve({ ok: !globalThis.serverDown }); }, AbortController, self: {} };
vm.createContext(ctx);
ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(fs.readFileSync(EXT + f, 'utf8'), ctx, { filename: f }));
vm.runInContext(fs.readFileSync(EXT + 'background_streaming.js', 'utf8'), ctx);
const ok = c => c ? 'OK  ' : 'FAIL';
const tick = () => new Promise(r => setTimeout(r, 5));
const serverSays = (m) => socket.onmessage({ data: JSON.stringify(m) });
(async () => {
  await tick(); log.tabs.length = 0; log.runtime.length = 0;
  // --- web tab read (tab 1): same path as before
  onMessage({ action: 'readText', text: 'Hello web.', voice: 'af_bella', speed: 1 }, { tab: { id: 1 }, url: 'https://news.example/a' }, () => {});
  const ridWeb = socket.sent.find(m => m.type === 'tts').requestId;
  serverSays({ type: 'stream_start', requestId: ridWeb, sampleRate: 24000 });
  serverSays({ type: 'audio_chunk', requestId: ridWeb, chunk: 'AA==', chunkIndex: 0, samples: 1, words: [] });
  serverSays({ type: 'stream_end', requestId: ridWeb, duration: 1 });
  console.log(ok(log.tabs.filter(([id]) => id === 1).map(([, m]) => m.action).join() === 'streamStart,audioChunk,streamEnd' && log.runtime.length === 0),
    'web tab: audio goes to the tab with tabs.sendMessage, exactly as before');
  // --- reader tab read (tab 2)
  log.tabs.length = 0; log.runtime.length = 0;
  onMessage({ action: 'registerReader' }, { tab: { id: 2 }, url: READER + '?src=x' }, () => {});
  onMessage({ action: 'readText', text: 'Hello pdf.', voice: 'af_bella', speed: 1 }, { tab: { id: 2 }, url: READER }, () => {});
  const ridR = socket.sent.filter(m => m.type === 'tts').pop().requestId;
  serverSays({ type: 'stream_start', requestId: ridR, sampleRate: 24000 });
  serverSays({ type: 'audio_chunk', requestId: ridR, chunk: 'AA==', chunkIndex: 0, samples: 1, words: [] });
  serverSays({ type: 'stream_end', requestId: ridR, duration: 1 });
  console.log(ok(log.tabs.length === 0 && log.runtime.map(m => m.action + ':' + m.readerTabId).join() === 'streamStart:2,audioChunk:2,streamEnd:2'),
    'reader tab: audio goes through the runtime, tagged for tab 2');
  // --- connection status reaches both kinds
  log.tabs.length = 0; log.runtime.length = 0;
  socket.onclose();
  console.log(ok(log.tabs.some(([id, m]) => id === 1 && m.action === 'connectionStatus') && !log.tabs.some(([id]) => id === 2) &&
    log.runtime.some(m => m.action === 'connectionStatus' && m.readerTabId === '*')), 'connection status: web tab via tabs, reader via runtime');
  await new Promise(r => setTimeout(r, 1500)); // reconnect
  // --- Back from the reader to a web page in the same tab: route goes back to tabs
  log.tabs.length = 0; log.runtime.length = 0;
  onUpdated(2, { url: 'https://news.example/b' });
  onMessage({ action: 'readText', text: 'Back on the web.', voice: 'af_bella', speed: 1 }, { tab: { id: 2 }, url: 'https://news.example/b' }, () => {});
  const ridB = socket.sent.filter(m => m.type === 'tts').pop().requestId;
  serverSays({ type: 'stream_start', requestId: ridB, sampleRate: 24000 });
  console.log(ok(log.tabs.some(([id, m]) => id === 2 && m.action === 'streamStart') && log.runtime.length === 0),
    'after Back to a web page, that tab gets audio the normal way again');
  // --- "Read this page" on a PDF tab with no content script (file:// PDF)
  chrome.tabs.sendMessage = (id, m) => { log.tabs.push([id, m]); return Promise.reject(new Error('no receiver')); };
  onCommand('read-page', { id: 5, url: 'file:///Users/me/paper.pdf' }); await tick();
  await tick();
  const c0 = log.created[0] || {};
  console.log(ok(log.updated.length === 0 && c0.url === READER + '?src=' + encodeURIComponent('file:///Users/me/paper.pdf') + '&autoplay=1' && c0.index === 4 && c0.openerTabId === 5),
    'Alt+Shift+P on a PDF without a content script opens the reader in a new tab beside it (original tab untouched)');
  // --- content script on a web PDF asks to open the reader
  onMessage({ action: 'openReader', url: 'https://x.org/p.pdf' }, { tab: { id: 6 }, url: 'https://x.org/p.pdf' }, () => {});
  await tick(); await tick();
  const c1 = log.created[1] || {};
  console.log(ok(log.updated.length === 0 && c1.url.includes(encodeURIComponent('https://x.org/p.pdf')) && c1.openerTabId === 6), '"Read this page" on a web PDF opens the reader in a new tab; the PDF tab stays');
  // --- "Read this page" on a normal web page: unchanged
  chrome.tabs.sendMessage = (id, m) => { log.tabs.push([id, m]); return Promise.resolve(); };
  log.updated.length = 0;
  onCommand('read-page', { id: 1, url: 'https://news.example/a' }); await tick();
  console.log(ok(log.tabs.some(([id, m]) => id === 1 && m.action === 'readPage') && log.updated.length === 0), '"Read this page" on a web page: sent to the page as before');
  // --- context menu on the reader tab
  log.runtime.length = 0;
  onMenu({ menuItemId: 'reader-buddy-read-from-here', frameId: 0 }, { id: 7, url: READER });
  console.log(ok(log.runtime.some(m => m.action === 'readFromHere' && m.readerTabId === 7)), 'right-click "Read from here" on the reader page reaches it');
  // --- the popup's on/off switch
  log.tabs.length = 0; log.runtime.length = 0;
  globalThis.serverDown = true;
  onMessage({ action: 'readText', requestId: 'r-live', text: 'Still reading.', voice: 'af_bella', speed: 1 }, { tab: { id: 1 }, url: 'https://news.example/a' }, () => {});
  const sentBefore = socket.sent.length;
  onStorage({ readerBuddyEnabled: { newValue: false } }, 'local');
  console.log(ok(socket.sent.slice(sentBefore).some(m => m.type === 'cancel' && m.requestIds.includes('r-live'))),
    'switched off: the read in progress is cancelled');
  console.log(ok(log.badge === 'OFF' && Object.keys(log.menus).length === 3 && Object.values(log.menus).every(v => v === false)),
    'switched off: the toolbar icon says OFF and the right-click items are hidden');
  log.tabs.length = 0;
  const ttsBefore = socket.sent.filter(m => m.type === 'tts').length;
  onMessage({ action: 'readText', requestId: 'r-off', text: 'Read me.', voice: 'af_bella', speed: 1 }, { tab: { id: 1 }, url: 'https://news.example/a' }, () => {});
  console.log(ok(socket.sent.filter(m => m.type === 'tts').length === ttsBefore &&
    log.tabs.some(([id, m]) => id === 1 && m.action === 'readFailed' && m.requestId === 'r-off')),
    'switched off: a new read is refused, and the page is told why');
  socket.onclose();                       // server stops while the extension is off
  const before = fetchCalls;
  await new Promise(r => setTimeout(r, 2500));
  console.log(ok(fetchCalls === before), `switched off: stops looking for the server (${fetchCalls - before} checks in 2.5s)`);
  onStorage({ readerBuddyEnabled: { newValue: true } }, 'local'); await tick();
  console.log(ok(fetchCalls > before), 'switched back on: looks for the server again right away');
  console.log(ok(log.badge === '' && Object.values(log.menus).every(v => v === true)), 'switched back on: badge cleared, right-click items shown');
  process.exit(0);
})();
