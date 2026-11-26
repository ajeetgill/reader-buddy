// The reader page in jsdom: the real page scripts (as reader.html loads them),
// real PDF.js text extraction and real mammoth; only page drawing and the
// server are stand-ins.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const fs = require('fs');
const FIX = new URL('../fixtures/', import.meta.url).pathname;
const EXT = new URL('../../extension/', import.meta.url).pathname;
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const ok = c => c ? 'OK  ' : 'FAIL';
process.on('unhandledRejection', () => {});

const html = fs.readFileSync(EXT + 'reader.html', 'utf8');
// Inline every classic script so they share one global scope, like a browser
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
let inlined = html.replace(/<script[^>]*><\/script>\n?/g, '');
const readerJs = fs.readFileSync(EXT + 'js/reader.js', 'utf8')
  .replace(/^import \* as pdfjsLib.*$/m, 'const pdfjsLib = window.__pdfjs;');
const scripts = srcs.map(s => `<script>${fs.readFileSync(EXT + s, 'utf8').replace(/<\/script>/g, '<\\/script>')}</script>`).join('\n')
  + `\n<script>{\n${readerJs}\n}</script>`;
inlined = inlined.replace('</body>', scripts + '\n</body>');

const sent = [];
const listeners = [];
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
    w.AudioContext = class { constructor() { this.state = 'running'; this.destination = {}; this.currentTime = 0; } resume() {}
      createGain() { return { connect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {} } }; }
      createBuffer(c, n, sr) { const d = new Float32Array(Math.max(1, n)); return { duration: n / sr, length: n, sampleRate: sr, getChannelData: () => d }; }
      createBufferSource() { return new Src(); } };
    w.IntersectionObserver = class { observe() {} disconnect() {} };
    w.Range.prototype.getClientRects = () => [{ left: 1, top: 1, width: 5, height: 5 }];
    w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 5, height: 5 });
    w.scrollBy = () => {};
    w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
    // PDF.js stand-ins: real document from node, simple text layer (one span per item, like PDF.js)
    w.__pdfjs = {
      GlobalWorkerOptions: {},
      getDocument: (opts) => pdfjs.getDocument({ data: new Uint8Array(opts.data), isEvalSupported: false,
        standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url).pathname }),
      TextLayer: class {
        constructor({ textContentSource, container }) { this.tc = textContentSource; this.c = container; this.textDivs = []; }
        async render() {
          for (const it of this.tc.items) {
            const s = w.document.createElement('span'); s.textContent = it.str; this.textDivs.push(s);
            if (it.str) this.c.append(s);
            if (it.hasEOL) this.c.append(w.document.createElement('br'));
          }
        }
      }
    };
    w.console.log = () => {}; w.console.warn = () => {};
  }
});
const w = dom.window, d = w.document;
await new Promise(r => setTimeout(r, 50));
const R = w.ReaderBuddyReader;
const lastRead = () => sent.filter(m => m.action === 'readText').pop();
const deliver = (m) => listeners.forEach(f => f(m, {}, () => {}));
const buf = f => { const b = fs.readFileSync(f); return new w.Uint8Array(b).buffer; };

// ---- PDF
await R.openBuffer('paper.pdf', 'application/pdf', buf(FIX + 'paper.pdf'));
console.log(ok(d.querySelectorAll('.rb-pdf-page').length === 4 && !d.getElementById('play-doc').disabled), 'PDF opened: 4 pages, "Read from the top" enabled');
w.eval('startArticleRead()'); await new Promise(r => setTimeout(r, 20));
let t = lastRead().text;
console.log(ok(!t.includes('Speech Resources for Senegal') && !/\n\d+\n/.test('\n' + t + '\n')), 'reading the PDF skips the running header and page numbers');
console.log(ok(t.includes('local languages are') && t.includes('more accessible. Robust') && t.includes('Zelezny-Green et al.')), 'split words rejoined ("languages", "accessible"), real hyphen kept ("Zelezny-Green")');
console.log(ok(t.startsWith('1. Introduction (part 1)\nWhile information') && t.includes('(part 4)')), 'reads all 4 pages in order, paragraphs separated');
const joins = w.eval('wordSync.pageWords.filter(p => p.next === "join").length');
const words = (t.match(/\S+/g) || []).filter(x => /\w/.test(x)).length;
const onPage = w.eval('wordSync.pageWords.length');
console.log(ok(w.eval('readTimeline.totalWords') === onPage && onPage > words), `progress bar covers all ${onPage} words on the pages (a word split across lines or by a hyphen counts as two pieces)`);

// highlighting lines up through rejoined words: feed the server's words back
w.eval(`handleStreamStart({ sampleRate: 24000, wordTimings: true })`);
const spoken = t.match(/\S+/g).map(x => x.replace(/[^\w'-]/g, '')).filter(Boolean).flatMap(x => x.split('-').filter(Boolean));
const chunk = JSON.stringify({ chunk: '', chunkIndex: 0, samples: 24000 * 60, words: spoken.map((x, k) => ({ text: x, start: k * 0.3, end: k * 0.3 + 0.2 })) });
w.eval(`handleAudioChunk(${chunk})`);
const aligned = w.eval('wordSync.events.length'), pageWords = w.eval('wordSync.pageWords.length');
console.log(ok(aligned === pageWords - joins), `highlighting: every spoken word matched (${aligned} words; the ${joins} rejoined words light up both halves)`);
const jw = w.eval('wordSync.pageWords.findIndex(p => p.next === "join")');
w.eval(`wordSync.paint(${jw}, false)`);
const shown = [...d.querySelectorAll('rb-word-box')].filter(b => b.style.display === 'block').length;
console.log(ok(shown === 2), `a rejoined word ("${w.eval(`wordSync.pageWords[${jw}].range.toString()`)}" + "${w.eval(`wordSync.pageWords[${jw}+1].range.toString()`)}") is highlighted on both lines`);
w.eval('stopAudio()');

// Alt+click / "Read from here" in the middle of a paragraph
const span = [...d.querySelectorAll('.rb-pdf-page[data-page="2"] .textLayer span')].find(s => s.textContent.includes('Robust'));
w.__span = span.firstChild;
w.eval('startArticleRead(window.__span, window.__span.nodeValue.indexOf("speech"))'); await new Promise(r => setTimeout(r, 20));
t = lastRead().text;
console.log(ok(t.startsWith('Robust speech recognition') && t.includes('(part 4)') && !t.includes('(part 1)')), `"Read from here" on page 2 starts at that sentence: "${t.slice(0, 30)}…"`);
w.eval('stopAudio()');

// Selecting across a line break in the PDF: read cleanly
const p1 = [...d.querySelectorAll('.rb-pdf-page[data-page="1"] .textLayer span')];
const a = p1.find(s => s.textContent.includes('Research work')), b = p1.find(s => s.textContent.startsWith('sible'));
const r = d.createRange(); r.setStart(a.firstChild, 0); r.setEnd(b.firstChild, b.firstChild.nodeValue.indexOf(' Robust'));
w.getSelection().removeAllRanges(); w.getSelection().addRange(r);
w.eval('selectedTextCache = window.getSelection().toString().trim(); playSelectedText()'); await new Promise(r => setTimeout(r, 20));
t = lastRead().text;
console.log(ok(t === 'Research work shows that conversational voice services in local languages are a credible way of making services more accessible.'), `selection across lines reads cleanly: "${t}"`);
w.eval('stopAudio()'); w.getSelection().removeAllRanges();

// ---- Two-column PDF
await R.openBuffer('twocol.pdf', '', buf(FIX + 'twocol.pdf'));
w.eval('startArticleRead()'); await new Promise(r => setTimeout(r, 20));
t = lastRead().text;
console.log(ok(t.indexOf('left column nicely.') < t.indexOf('Right column begins') && t.startsWith('A Two Column')), 'two-column PDF: title, then left column, then right');
w.eval('stopAudio()');

// ---- Word
await R.openBuffer('notes.docx', '', buf(FIX + 'notes.docx'));
w.eval('startArticleRead()'); await new Promise(r => setTimeout(r, 20));
t = lastRead().text;
console.log(ok(t.startsWith('Field Notes on Wolof Speech\nLiteracy rate') && t.includes('such as Wolof, to communicate') && t.includes('Collect more recordings.\nTrain a speech')), 'Word document: headings, paragraphs (bold text included) and bullet points');
w.eval('stopAudio()');

// ---- Text file
await R.openBuffer('note.txt', 'text/plain', new w.Uint8Array(new TextEncoder().encode('First paragraph line one\nline two.\n\nSecond paragraph.')).buffer);
w.eval('startArticleRead()'); await new Promise(r => setTimeout(r, 20));
t = lastRead().text;
console.log(ok(t === 'First paragraph line one line two.\nSecond paragraph.'), `text file: "${t.replace('\n', '⏎')}"`);
w.eval('stopAudio()');

// ---- Unsupported file
await R.openBuffer('song.mp3', 'audio/mpeg', new w.Uint8Array([1, 2, 3, 4, 5]).buffer);
console.log(ok(/isn't supported/.test(d.getElementById('reader-status').textContent) && !d.getElementById('drop-zone').hidden), 'unsupported file: clear message, drop zone shown again');

// An image-only PDF still renders its pages but cannot be read, even on autoplay.
const realGetDocument = w.__pdfjs.getDocument;
w.__pdfjs.getDocument = () => ({ promise: Promise.resolve({
  numPages: 1,
  getMetadata: async () => ({}),
  getPage: async () => ({
    getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
    getTextContent: async () => ({ items: [] }),
  }),
}) });
const previousRead = lastRead();
await R.openBuffer('scan.pdf', 'application/pdf', buf(FIX + 'paper.pdf'), { autoplay: true });
console.log(ok(d.querySelectorAll('.rb-pdf-page').length === 1 &&
  d.getElementById('play-doc').disabled && !d.getElementById('reader-status').hidden &&
  /no text to read/.test(d.getElementById('reader-status').textContent) && lastRead() === previousRead),
'image-only PDF remains visible without playback or autoplay');
w.__pdfjs.getDocument = realGetDocument;

const realConvertToHtml = w.mammoth.convertToHtml;
for (const rejectOld of [false, true]) {
  let finishOld;
  w.mammoth.convertToHtml = () => new Promise((resolve, reject) => {
    finishOld = () => rejectOld ? reject(new Error('Old conversion failed')) : resolve({ value: '<p>Old Word text.</p>' });
  });
  const oldOpen = R.openBuffer('old.docx', '', buf(FIX + 'notes.docx'));
  await R.openBuffer('new.txt', 'text/plain', new w.TextEncoder().encode('Only the new file.').buffer);
  finishOld();
  await oldOpen;
  console.log(ok(d.title.startsWith('new.txt') && d.getElementById('doc').textContent === 'Only the new file.' &&
    !d.getElementById('play-doc').disabled && d.getElementById('reader-status').hidden),
  `a superseded Word conversion cannot change the current file when it ${rejectOld ? 'fails' : 'succeeds'}`);
}
w.mammoth.convertToHtml = realConvertToHtml;

let finishOldFile;
const oldFile = new Promise(resolve => { finishOldFile = resolve; });
const drop = (name, bytes) => {
  const event = new w.Event('drop', { cancelable: true });
  event.dataTransfer = { files: [{ name, type: 'text/plain', arrayBuffer: () => bytes }] };
  w.dispatchEvent(event);
};
drop('slow.txt', oldFile);
drop('fast.txt', Promise.resolve(new w.TextEncoder().encode('Latest drop.').buffer));
await new Promise(resolve => setTimeout(resolve, 0));
finishOldFile(new w.TextEncoder().encode('Earlier drop.').buffer);
await new Promise(resolve => setTimeout(resolve, 0));
console.log(ok(d.title.startsWith('fast.txt') && d.getElementById('doc').textContent === 'Latest drop.'),
  'drop ordering is decided before local file bytes arrive');

// ---- Message guard on the reader page
w.eval('window.lastErr = null; showError = (m) => { window.lastErr = m; }');
deliver({ action: 'showError', message: 'from another tab' });
deliver({ action: 'showError', message: 'for tab 7', readerTabId: 7 });
const ignored = w.lastErr === null;
deliver({ action: 'showError', message: 'for me', readerTabId: 42 });
console.log(ok(ignored && w.lastErr === 'for me'), 'reader page only acts on messages addressed to its own tab');
process.exit(0);
