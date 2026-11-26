// Which voice backend reads: the local server or the built-in voice.
// Real background_streaming.js and both backends, with a mocked chrome,
// WebSocket (the server) and offscreen document (the built-in engine).
const fs = require('fs'); const vm = require('vm');
const EXT = require('path').join(__dirname, '../../extension/js/') + '';
const ok = c => c ? 'OK  ' : 'FAIL';
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

function boot({ engineLocation, serverUp, stored = {}, engineDelay = 0, startupGrace = 4000 }) {
  const w = { tabs: [], sockets: [], enginePosts: [], documents: 0, closed: 0, serverUp, stored: { ...stored } };
  const ev = (set) => ({ addListener: set });
  let onMessage, onStorage, onConnect, onRemoved;
  // the offscreen document: connects a port as soon as it is created
  const openEngine = () => {
    const port = { name: 'reader-buddy-engine', postMessage: (m) => w.enginePosts.push(m),
      onMessage: ev(f => port.toWorker = f), onDisconnect: ev(() => {}) };
    w.engineSays = (m) => port.toWorker(m);
    onConnect(port);
  };
  const chrome = {
    runtime: { getURL: p => 'chrome-extension://abc/' + p, onMessage: ev(f => onMessage = f), onInstalled: ev(() => {}), onConnect: ev(f => onConnect = f),
      sendMessage: () => Promise.resolve(), lastError: null,
      getContexts: () => Promise.resolve(w.documents ? [{}] : []) },
    offscreen: { createDocument: () => { w.documents++; setTimeout(openEngine, engineDelay); return Promise.resolve(); }, closeDocument: () => { w.documents = 0; w.closed++; return Promise.resolve(); } },
    tabs: { sendMessage: (id, m) => { w.tabs.push([id, m]); return Promise.resolve(); }, query: (q, cb) => cb([{ id: 1, url: 'https://news.example/a' }]),
      create: () => Promise.resolve({ id: 99 }), get: (id) => Promise.resolve({ id, index: 0, windowId: 1 }),
      onUpdated: ev(() => {}), onRemoved: ev(f => onRemoved = f) },
    storage: { session: { get: () => Promise.resolve({}), set: () => Promise.resolve() },
      local: { get: () => Promise.resolve({ ...(engineLocation ? { engineLocation } : {}), ...w.stored }),
        set: (o) => { Object.assign(w.stored, o); return Promise.resolve(); },
        remove: (k) => { delete w.stored[k]; return Promise.resolve(); } }, onChanged: ev(f => onStorage = f) },
    commands: { onCommand: ev(() => {}) },
    contextMenus: { onClicked: ev(() => {}), create() {}, removeAll(cb) { cb && cb(); } },
    alarms: { create() {}, onAlarm: ev(() => {}) }
  };
  class WS { constructor() { w.sockets.push(this); this.readyState = 1; this.sent = []; setTimeout(() => this.onopen && this.onopen(), 0); }
    send(m) { this.sent.push(JSON.parse(m)); } close() {} }
  WS.OPEN = 1; WS.CONNECTING = 0;
  const ctx = { chrome, WebSocket: WS, console: { log() {}, error() {}, warn() {} }, setTimeout: (fn, ms) => setTimeout(fn, ms === 4000 ? startupGrace : ms), clearTimeout, setInterval, clearInterval,
    fetch: () => { w.healthChecks = (w.healthChecks || 0) + 1; return w.serverUp ? Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok' }) }) : Promise.reject(new Error('refused')); },
    AbortController, self: {} };
  vm.createContext(ctx);
  ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(fs.readFileSync(EXT + f, 'utf8'), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(EXT + 'background_streaming.js', 'utf8'), ctx);
  let nextRead = 0;
  w.read = (tabId, text = 'Hello.') => onMessage({ action: 'readText', requestId: `read-${++nextRead}`, text, voice: 'af_bella', speed: 1 }, { tab: { id: tabId }, url: 'https://news.example/a' }, () => {});
  w.stop = (tabId) => onMessage({ action: 'stopReading' }, { tab: { id: tabId }, url: 'https://news.example/a' }, () => {});
  w.ask = (action) => new Promise(res => { if (onMessage({ action }, { tab: { id: 1 } }, res) !== true) res(undefined); });
  w.set = (value) => {
    w.stored.engineLocation = value;
    onStorage({ engineLocation: { newValue: value } }, 'local');
  };
  w.closeTab = (id) => onRemoved(id);
  w.socket = () => w.sockets.at(-1);
  w.serverTts = () => w.sockets.flatMap(s => s.sent).filter(m => m.type === 'tts');
  w.engineTts = () => w.enginePosts.filter(m => m.type === 'tts');
  w.errors = () => w.tabs.filter(([, m]) => m.action === 'readFailed').map(([id, m]) => [id, m.message]);
  return w;
}

(async () => {
  // --- Automatic, server running: the server reads
  let w = boot({ serverUp: true }); await tick(20);
  w.read(1); await tick(20);
  console.log(ok(w.serverTts().length === 1 && w.engineTts().length === 0 && w.documents === 0), 'Automatic, server running: the server reads; the built-in engine is never opened');
  let st = await w.ask('checkBackend');
  console.log(ok(st.backend === 'server' && st.status === 'ok' && st.engineLocation === 'auto'), 'status says the local server is in use');
  w.socket().onmessage({ data: JSON.stringify({ type: 'voices', voices: [{ id: 'af_bella', engine: 'kokoro' }, { id: 'supertonic:F1', engine: 'supertonic' }] }) });
  let v = await w.ask('getVoices');
  console.log(ok(v.voices.length === 2 && v.voices[1].id === 'supertonic:F1'), 'voices come from the server when it is connected (including its extra models)');

  // the server stops in the middle of that read
  const rid = w.serverTts()[0].requestId;
  w.socket().onmessage({ data: JSON.stringify({ type: 'stream_start', requestId: rid, sampleRate: 24000 }) });
  w.tabs.length = 0; w.serverUp = false;
  w.socket().onclose(); await tick(20);
  const stopped = w.errors();
  console.log(ok(stopped.length === 1 && stopped[0][0] === 1 && /local server stopped/.test(stopped[0][1]) &&
    w.tabs.some(([, m]) => m.action === 'connectionStatus' && m.connected === true && m.backend === 'browser')),
    'the server stops mid-read: that tab is told once, and the built-in voice takes over', JSON.stringify(stopped));
  w.read(1); await tick(30);
  console.log(ok(w.engineTts().length === 1 && w.documents === 1), 'the next read uses the built-in voice');

  // --- Automatic, no server: the built-in voice reads
  w = boot({ serverUp: false }); await tick(20);
  w.read(1, 'First.'); await tick(30);
  const e = w.engineTts();
  console.log(ok(e.length === 1 && e[0].text === 'First.' && e[0].voice === 'af_bella' && e[0].requestId && w.serverTts().length === 0 && w.errors().length === 0),
    'Automatic, no server: the built-in voice reads, with no error message');
  st = await w.ask('checkBackend');
  console.log(ok(st.backend === 'browser' && st.status === 'ok' && st.engine.state === 'idle'), 'status says the built-in voice is in use');
  v = await w.ask('getVoices');
  console.log(ok(v.voices.length === 11 && v.voices[0].id === 'af_bella' && v.voices.every(x => x.engine === 'kokoro')), 'the built-in voice offers the same 11 Kokoro voices');
  w.engineSays({ type: 'engine_status', state: 'downloading', loaded: 50, total: 200 });
  console.log(ok(w.tabs.some(([id, m]) => id === 1 && m.action === 'engineStatus'
    && m.requestId === e[0].requestId && m.state === 'downloading' && m.loaded === 50)),
    'download progress is addressed to the waiting browser read');
  w.tabs.length = 0;
  w.engineSays({ type: 'stream_start', requestId: e[0].requestId, sampleRate: 24000, timing: 'exact', wordTimings: true });
  w.engineSays({ type: 'audio_chunk', requestId: e[0].requestId, chunk: 'AA==', chunkIndex: 0, samples: 1, words: [{ text: 'First.', start: 0, end: 1 }] });
  w.engineSays({ type: 'engine_status', state: 'downloading', loaded: 60, total: 200 });
  console.log(ok(w.tabs.filter(([id]) => id === 1).map(([, m]) => m.action).join() === 'streamStart,audioChunk'),
    'once streaming begins, only stream events reach that read');
  w.read(1, 'Second.'); await tick(20);
  const cancel = w.enginePosts.find(m => m.type === 'cancel');
  console.log(ok(cancel && cancel.requestIds.join() === e[0].requestId && w.documents === 1), 'a new read in the same tab cancels the old one in the engine (one engine, reused)');
  w.enginePosts.length = 0; w.closeTab(1);
  console.log(ok(w.enginePosts.some(m => m.type === 'cancel')), 'closing the tab cancels its read in the engine');

  // the server is started later: picked up for the next read
  w.serverUp = true; w.read(2, 'Third.'); await tick(40);
  w.enginePosts.length = 0;
  w.read(2, 'Fourth.'); await tick(20);
  console.log(ok(w.serverTts().some(m => m.text === 'Fourth.') && w.enginePosts.some(m => m.type === 'cancel') && !w.enginePosts.some(m => m.type === 'tts')),
    'the server is started later: the next read uses it, and the engine\'s read is cancelled');

  // --- "In the browser": never the server
  w = boot({ engineLocation: 'browser', serverUp: true }); await tick(30);
  w.read(1); await tick(30);
  console.log(ok(w.engineTts().length === 1 && w.sockets.length === 0 && !w.healthChecks), '"In the browser": the built-in voice reads and the server is never looked for');

  // --- "Local server": never the built-in voice
  w = boot({ engineLocation: 'server', serverUp: false }); await tick(30);
  w.read(1); await tick(30);
  console.log(ok(w.errors().length === 1 && /server isn't running/.test(w.errors()[0][1]) && w.documents === 0 && w.engineTts().length === 0),
    '"Local server" with no server: the usual "start the server" message, and the built-in voice stays off');
  st = await w.ask('checkBackend');
  console.log(ok(st.backend === 'server' && st.status === 'error'), 'status says the server is not running');

  // changing the setting takes effect on the next read
  w.set('auto'); w.read(1); await tick(30);
  console.log(ok(w.engineTts().length === 1), 'switching the setting to Automatic: the next read works, with the built-in voice');

  // the engine reports this browser can't run it
  w.engineSays({ type: 'engine_status', state: 'unsupported', error: 'WebGPU is not available in this browser' });
  w.tabs.length = 0; w.read(1); await tick(20);
  console.log(ok(w.errors().length === 1 && /needs WebGPU/.test(w.errors()[0][1])), 'a browser that can\'t run the built-in voice gets a clear message');

  // removing the downloaded voice closes the engine
  w = boot({ serverUp: false }); await tick(20);
  w.read(1); await tick(30);
  const r = await w.ask('unloadEngine');
  console.log(ok(r && r.ok && w.closed === 1 && w.documents === 0), 'the options page can close the engine (to remove the downloaded voice)');
  w.read(1); await tick(30);
  console.log(ok(w.documents === 1), 'and the next read opens it again');

  // --- Downloading the voice before the first read
  w = boot({ serverUp: false }); await tick(20);
  await w.ask('unloadEngine');
  console.log(ok(w.stored.voiceRemoved === true), 'removing the voice in Settings is remembered');
  w = boot({ engineLocation: 'browser', serverUp: false }); await tick(30);
  console.log(ok(w.documents === 1 && w.enginePosts.some(m => m.type === 'prepare') && w.engineTts().length === 0),
    'the service worker starts and the voice isn\'t downloaded: it starts downloading with no read');
  w = boot({ engineLocation: 'browser', serverUp: false, stored: { voiceRemoved: true } }); await tick(30);
  console.log(ok(w.documents === 0 && !w.enginePosts.length), 'after Remove downloaded voice, it isn\'t downloaded again by itself');
  w.read(1); await tick(30);
  console.log(ok(w.engineTts().length === 1 && !('voiceRemoved' in w.stored)), 'pressing play downloads it again, and later starts may download it too');
  w = boot({ engineLocation: 'browser', serverUp: false, stored: { voiceRemoved: true } }); await tick(20);
  await w.ask('prepareEngine');
  console.log(ok(!('voiceRemoved' in w.stored)), '"Download now" in Settings does the same');
  w = boot({ engineLocation: 'server', serverUp: false }); await tick(30);
  console.log(ok(w.documents === 0 && !w.enginePosts.length), '"Local server": the built-in voice is never downloaded');
  w = boot({ engineLocation: 'browser', serverUp: false, stored: { voiceRemoved: true }, engineDelay: 40 });
  await tick(5);
  w.read(1, 'Stopped before connect.'); await tick(5);
  w.stop(1);
  w.read(2, 'Closed before connect.'); await tick(5);
  w.closeTab(2);
  w.read(3, 'Replaced before connect.'); await tick(5);
  w.read(3, 'Replacement.'); await tick(60);
  console.log(ok(w.engineTts().map(m => m.text).join() === 'Replacement.' &&
    !w.enginePosts.some(m => m.type === 'cancel')), 'only the surviving request is sent after the engine connects');

  w = boot({ serverUp: false, startupGrace: 40 });
  await tick(5); w.set('server'); await tick(60);
  console.log(ok(w.documents === 0), 'choosing Local server during automatic startup prevents the browser download');
  process.exit(0);
})();
