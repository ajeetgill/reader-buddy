// Shared by the jsdom tests that need the whole content-script stack: the
// reader page as reader.html loads it (every content script, the real player
// UI, the real StreamingAudioPlayer), with stand-ins only for what jsdom lacks:
// audio output (an AudioContext whose clock the test moves), IndexedDB,
// observers, and chrome.* (messages are recorded; storage is a shared store
// that fires onChanged like Chrome's). Not a test itself (no .test. in the name).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const fs = require('fs');
const EXT = new URL('../../extension/', import.meta.url).pathname;

export const ok = c => c ? 'OK  ' : 'FAIL';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// One chrome.storage.local shared by every page made with the same `store`
export function makeStore(initial = {}) {
  const data = structuredClone(initial);
  const listeners = [];
  return {
    data, listeners,
    async get(keys) {
      if (keys == null) return structuredClone(data);
      const out = {};
      for (const k of [].concat(keys)) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      setTimeout(() => listeners.forEach(f => f(structuredClone(changes), 'local')), 0);
    }
  };
}

export async function openPage({ store = makeStore(), tabId = 42 } = {}) {
  const html = fs.readFileSync(EXT + 'reader.html', 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  let inlined = html.replace(/<script[^>]*><\/script>\n?/g, '');
  const readerJs = fs.readFileSync(EXT + 'js/reader.js', 'utf8').replace(/^import \* as pdfjsLib.*$/m, 'const pdfjsLib = { GlobalWorkerOptions: {} };');
  inlined = inlined.replace('</body>', srcs.map(s => `<script>${fs.readFileSync(EXT + s, 'utf8').replace(/<\/script>/g, '<\\/script>')}</script>`).join('\n')
    + `\n<script>{\n${readerJs}\n}</script>\n</body>`);

  const sent = [], listeners = [];
  const dom = new JSDOM(inlined, {
    url: 'chrome-extension://abc/reader.html', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.chrome = {
        runtime: { getURL: p => 'chrome-extension://abc/' + p, lastError: null,
          sendMessage: (m, cb) => { sent.push(m); if (typeof cb === 'function') cb(); return Promise.resolve(); },
          onMessage: { addListener: f => listeners.push(f) } },
        tabs: { getCurrent: cb => cb({ id: tabId }) },
        storage: { local: { get: (k) => store.get(k), set: (i) => store.set(i) },
          onChanged: { addListener: f => store.listeners.push(f) } }
      };
      w.matchMedia = () => ({ matches: false, addEventListener() {} });
      w.indexedDB = { open() { const req = {}; setTimeout(() => req.onerror && req.onerror({ target: { error: new Error('no idb') } })); return req; } };
      class Src { constructor() { this.playbackRate = { value: 1 }; } connect() {} disconnect() {} start() {} stop() {} }
      w.AudioContext = class { constructor() { this.state = 'running'; this.destination = {}; this.currentTime = 0; } resume() { return Promise.resolve(); }
        createGain() { return { connect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {} } }; }
        createBuffer(c, n, sr) { const d = new Float32Array(Math.max(1, n)); return { duration: n / sr, length: n, sampleRate: sr, numberOfChannels: 1, getChannelData: () => d, copyToChannel() {} }; }
        createBufferSource() { return new Src(); } };
      w.IntersectionObserver = class { observe() {} disconnect() {} };
      w.ResizeObserver = class { observe() {} disconnect() {} };
      w.Range.prototype.getClientRects = () => [{ left: 1, top: 1, width: 5, height: 5 }];
      w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 5, height: 5 });
      w.scrollBy = () => {};
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.console.log = () => {}; w.console.warn = () => {}; w.console.error = () => {};
    }
  });
  const w = dom.window, d = w.document;
  await sleep(50);
  const E = (js) => w.eval(js);
  // Send a message to the page as the service worker would; returns the page's reply, if any
  const deliver = (m) => { let reply; listeners.forEach(f => f({ ...m, readerTabId: tabId }, {}, (r) => { reply = r; })); return reply; };

  // Open `text` in the reader page and read it: the voice "generates" it all
  // at once (one chunk of `seconds`, one second per word), then finishes.
  async function readAloud(text, seconds = 20) {
    await w.ReaderBuddyReader.openBuffer('notes.txt', 'text/plain', new w.TextEncoder().encode(text).buffer);
    E('ensureWidget(); startArticleRead()'); await sleep(30);
    const read = sent.filter(m => m.action === 'readText').pop();
    const words = text.split(/\s+/).map(x => x.replace(/[^\w]/g, ''));
    deliver({ action: 'streamStart', requestId: read.requestId, sampleRate: 24000, wordTimings: true });
    deliver({ action: 'audioChunk', requestId: read.requestId, chunkIndex: 0, samples: 24000 * seconds,
      chunk: Buffer.alloc(24000 * seconds * 2).toString('base64'),
      words: words.map((t, k) => ({ text: t, start: k, end: k + 0.8 })) });
    await sleep(30);
    deliver({ action: 'streamEnd', requestId: read.requestId, duration: seconds });
    await sleep(30);
    return read;
  }
  // Click a control, then wait out the player's 300 ms double-click guard
  const click = async (sel) => { d.querySelector(sel).click(); await sleep(320); };
  return { w, d, E, sent, deliver, readAloud, click, store };
}
