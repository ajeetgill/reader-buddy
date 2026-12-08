// The player's controls once the voice has finished generating (audit F1, F8):
// the real content scripts, the real StreamingAudioPlayer and the real player
// UI in jsdom, on the reader page as reader.html loads them. Only the audio
// output is a stand-in, an AudioContext whose clock the test moves.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const fs = require('fs');
const EXT = new URL('../../extension/', import.meta.url).pathname;
const ok = c => c ? 'OK  ' : 'FAIL';
process.on('unhandledRejection', () => {});

const html = fs.readFileSync(EXT + 'reader.html', 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
let inlined = html.replace(/<script[^>]*><\/script>\n?/g, '');
const readerJs = fs.readFileSync(EXT + 'js/reader.js', 'utf8').replace(/^import \* as pdfjsLib.*$/m, 'const pdfjsLib = { GlobalWorkerOptions: {} };');
inlined = inlined.replace('</body>', srcs.map(s => `<script>${fs.readFileSync(EXT + s, 'utf8').replace(/<\/script>/g, '<\\/script>')}</script>`).join('\n')
  + `\n<script>{\n${readerJs}\n}</script>\n</body>`);

const sent = [], listeners = [], gains = [];
const dom = new JSDOM(inlined, {
  url: 'chrome-extension://abc/reader.html', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(w) {
    w.chrome = {
      runtime: { getURL: p => 'chrome-extension://abc/' + p, lastError: null,
        sendMessage: (m, cb) => { sent.push(m); if (typeof cb === 'function') cb(); return Promise.resolve(); },
        onMessage: { addListener: f => listeners.push(f) } },
      tabs: { getCurrent: cb => cb({ id: 42 }) },
      storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.indexedDB = { open() { const req = {}; setTimeout(() => req.onerror && req.onerror({ target: { error: new Error('no idb') } })); return req; } };
    class Src { constructor() { this.playbackRate = { value: 1 }; } connect() {} disconnect() {} start() {} stop() {} }
    w.AudioContext = class { constructor() { this.state = 'running'; this.destination = {}; this.currentTime = 0; } resume() { return Promise.resolve(); }
      createGain() { const g = { connect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {} } }; gains.push(g); return g; }
      createBuffer(c, n, sr) { const d = new Float32Array(Math.max(1, n)); return { duration: n / sr, length: n, sampleRate: sr, numberOfChannels: 1, getChannelData: () => d, copyToChannel() {} }; }
      createBufferSource() { return new Src(); } };
    w.IntersectionObserver = class { observe() {} disconnect() {} };
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.Range.prototype.getClientRects = () => [{ left: 1, top: 1, width: 5, height: 5 }];
    w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 5, height: 5 });
    w.scrollBy = () => {};
    w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
    w.console.log = () => {}; w.console.warn = () => {};
  }
});
const w = dom.window, d = w.document;
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(50);
const deliver = (m) => listeners.forEach(f => f({ ...m, readerTabId: 42 }, {}, () => {}));
const E = (js) => w.eval(js);

const TEXT = 'The first sentence is here. The second sentence follows it. A third one ends the text.';
await w.ReaderBuddyReader.openBuffer('notes.txt', 'text/plain', new w.TextEncoder().encode(TEXT).buffer);
E('ensureWidget(); startArticleRead()'); await sleep(30);
const read = sent.filter(m => m.action === 'readText').pop();
const words = TEXT.split(/\s+/).map(x => x.replace(/[^\w]/g, ''));
const SECONDS = 20;
deliver({ action: 'streamStart', requestId: read.requestId, sampleRate: 24000, wordTimings: true });
deliver({ action: 'audioChunk', requestId: read.requestId, chunkIndex: 0, samples: 24000 * SECONDS,
  chunk: Buffer.alloc(24000 * SECONDS * 2).toString('base64'),
  words: words.map((t, k) => ({ text: t, start: k, end: k + 0.8 })) });
await sleep(30);
deliver({ action: 'streamEnd', requestId: read.requestId, duration: SECONDS });
await sleep(30);
const ctx = E('streamingPlayer.audioContext');
const pos = () => E('streamingPlayer.getAudioPosition()');
const click = async (sel) => { d.querySelector(sel).click(); await sleep(320); };   // past the 300 ms double-click guard

console.log(ok(E('audioState') === 'playing' && E('isGenerating') === false),
  `generation has ended and the audio is playing (state ${E('audioState')}, generating ${E('isGenerating')})`);
ctx.currentTime = 3;
const before = pos();
await click('.btn-play-pause');
const paused = pos();
console.log(ok(E('audioState') === 'paused' && E('streamingPlayer.isPaused') === true),
  `Pause after generation ended pauses the player (state ${E('audioState')}, player paused ${E('streamingPlayer.isPaused')})`);
ctx.currentTime = 7;
console.log(ok(Math.abs(pos() - paused) < 1e-9 && paused > 2 && paused <= before + 0.01),
  `while paused the position holds (${paused.toFixed(2)}s, then ${pos().toFixed(2)}s 4 s later)`);
const bar = d.querySelector('.progress-section').style.display;
console.log(ok(bar === 'flex'), `while paused the progress bar stays (display ${bar})`);
E('skipAudio(5)');
const skipped = pos();
console.log(ok(E('audioState') === 'paused' && Math.abs(skipped - (paused + 5)) < 0.01),
  `skip while paused moves the position and stays paused (${paused.toFixed(2)}s -> ${skipped.toFixed(2)}s)`);
await click('.btn-play-pause');
console.log(ok(E('audioState') === 'playing' && E('streamingPlayer.isPaused') === false), `Play resumes (state ${E('audioState')})`);
ctx.currentTime += 1.05;
const resumed = pos();
console.log(ok(resumed > skipped + 0.9 && resumed < skipped + 1.1),
  `it carries on from where it was (${skipped.toFixed(2)}s -> ${resumed.toFixed(2)}s one second later), not from the start`);
console.log(ok(sent.filter(m => m.action === 'readText').length === 1), 'resuming asks the voice for nothing new');
const slider = d.querySelector('.volume-slider-compact');
slider.value = '0.3'; slider.dispatchEvent(new w.Event('input', { bubbles: true }));
const gain = E('streamingPlayer.gainNode.gain.value');
console.log(ok(Math.abs(gain - 0.3) < 1e-9), `the volume slider reaches the playing audio after generation ended (gain ${gain})`);
d.querySelector('.volume-icon').click();
console.log(ok(E('streamingPlayer.gainNode.gain.value') === 0), 'the mute button reaches the playing audio');
process.exit(0);
