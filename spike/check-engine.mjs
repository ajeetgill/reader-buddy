// Deeper check of the built-in voice in the real extension (no server):
// long text, word timings, cancel, another voice and speed, an over-long sentence.
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const EXT = path.join(ROOT, 'extension');
const ok = c => c ? 'OK  ' : 'FAIL';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ARTICLE = `Reader Buddy reads web pages aloud with natural sounding voices, and it runs entirely on your own computer. Nothing you read is sent anywhere. Dr. Smith said the results were, in a word, extraordinary.

In 1998, the company earned $4.5 million, which was 20 percent more than the year before. It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness. What do you think about that? The model predicts a duration for every phoneme, and those durations decide how long each word lasts.

She sells sea shells by the sea shore, and the shells she sells are surely sea shells. The quick brown fox jumps over the lazy dog. A second paragraph gives the chunker something to group, so that later pieces are larger than the first ones. That is the whole point of the ramp: start quickly, then settle into longer pieces that sound more natural. The end.`;
const LONG = 'This is one very long sentence without any full stop ' + Array.from({ length: 22 }, (_, i) => `and then clause number ${i + 1} adds a few more ordinary words to it`).join(', ') + ' until it finally ends here.';

const site = spawn('python3', ['-m', 'http.server', '8123', '-d', path.join(ROOT, 'tests', 'browser')], { stdio: 'ignore' });
let ctx;
try {
  await sleep(1500);
  ctx = await chromium.launchPersistentContext(path.join(HERE, '.profile-ext'), { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu', '--use-angle=metal'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage();
  await page.goto('http://localhost:8123/page.html'); await sleep(800);
  const tabId = await sw.evaluate(() => chrome.tabs.query({ active: true }).then(t => t[0].id));
  // record what the tab is sent
  await sw.evaluate(() => {
    self.sent = [];
    const real = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (id, m, ...rest) => { if (m && /^(streamStart|audioChunk|streamEnd|showError)$/.test(m.action)) self.sent.push({ at: performance.now(), action: m.action, requestId: m.requestId, samples: m.samples, words: m.words, duration: m.duration, timing: m.timing, message: m.message, chunkBytes: m.chunk ? m.chunk.length : 0 }); return real(id, m, ...rest); };
  });
  const read = (rid, text, voice, speed) => sw.evaluate(({ rid, text, voice, speed, tabId }) => {
    pendingRequests.set(rid, { tabId, backend: browserBackend, timestamp: Date.now() });
    self.t0 = performance.now();
    return browserBackend.tts({ requestId: rid, text, voice, speed });
  }, { rid, text, voice, speed, tabId });
  const wait = async (rid, until = 'streamEnd', limit = 240) => {
    for (let i = 0; i < limit * 4; i++) {
      const st = await sw.evaluate(({ rid, until }) => ({ done: self.sent.some(m => m.requestId === rid && m.action === until) || self.sent.some(m => m.action === 'showError'), t0: self.t0, sent: self.sent.filter(m => m.requestId === rid || m.action === 'showError') }), { rid, until });
      if (st.done) return st;
      await sleep(250);
    }
    return await sw.evaluate(({ rid }) => ({ done: false, t0: self.t0, sent: self.sent.filter(m => m.requestId === rid) }), { rid });
  };
  const words = t => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));

  // 0. load (cached model) with a tiny read
  let t = Date.now();
  await read('warm', 'Ready.', 'af_bella', 1); let r = await wait('warm');
  console.log(ok(r.done && !r.sent.some(m => m.action === 'showError')), `model loads from the browser cache and reads: ${((Date.now() - t) / 1000).toFixed(1)}s`, r.sent.filter(m => m.action === 'showError').map(m => m.message));

  // 1. article
  await read('a', ARTICLE, 'af_bella', 1); r = await wait('a');
  let chunks = r.sent.filter(m => m.action === 'audioChunk'), start = r.sent.find(m => m.action === 'streamStart'), end = r.sent.find(m => m.action === 'streamEnd');
  const first = chunks[0] ? Math.round(chunks[0].at - r.t0) : -1, total = end ? (end.at - r.t0) / 1000 : 0;
  console.log(ok(first > 0 && first < 2000), `first audio after ${first} ms (first piece ${(chunks[0]?.samples / 24000).toFixed(1)}s)`);
  console.log(ok(end && end.duration / total > 2), `${chunks.length} chunks, ${end?.duration.toFixed(1)}s of audio in ${total.toFixed(1)}s = ${(end?.duration / total).toFixed(1)}x real time`);
  const all = chunks.flatMap(c => c.words), want = words(ARTICLE);
  console.log(ok(all.length === want.length && all.every((w, i) => w.text === want[i])), `every word is timed, in order: ${all.length}/${want.length}`);
  const inOrder = chunks.every(c => c.words.every((w, i) => w.start >= (i ? c.words[i - 1].start : 0) && w.end >= w.start && w.end <= c.samples / 24000 + 0.05));
  console.log(ok(inOrder && start?.timing === 'exact'), 'word times rise within each chunk and stay inside its audio; timing reported as', start?.timing);
  console.log('     chunk sizes (s):', chunks.map(c => (c.samples / 24000).toFixed(1)).join(' '), '| first words:', chunks[1]?.words.slice(0, 5).map(w => `${w.text}@${w.start}`).join(' '));

  // 2. cancel after the first chunk
  await read('c', ARTICLE, 'af_bella', 1); await wait('c', 'audioChunk');
  await sw.evaluate(() => { self.cancelAt = performance.now(); cancelTabRequests; browserBackend.cancel(['c']); });
  await sleep(2500);
  const afterCancel = await sw.evaluate(() => ({ late: self.sent.filter(m => m.requestId === 'c' && m.at > self.cancelAt + 1500).length, ended: self.sent.some(m => m.requestId === 'c' && m.action === 'streamEnd'), sessions: streamingSessions.size, pending: pendingRequests.size }));
  console.log(ok(afterCancel.late === 0 && !afterCancel.ended && afterCancel.sessions === 0 && afterCancel.pending === 0), 'cancel stops generation within a sentence and clears the session', JSON.stringify(afterCancel));

  // 3. British voice at 2x
  const S = 'The quick brown fox jumps over the lazy dog. Nothing you read is sent anywhere; everything runs on your own computer.';
  await read('n', S, 'af_bella', 1); const n = await wait('n');
  await read('b', S, 'bf_emma', 2); const b = await wait('b');
  const dn = n.sent.find(m => m.action === 'streamEnd')?.duration, db = b.sent.find(m => m.action === 'streamEnd')?.duration;
  console.log(ok(db && dn && db < dn * 0.7), `British voice at 2x: ${db?.toFixed(1)}s against ${dn?.toFixed(1)}s at 1x`);

  // 4. a sentence too long for one model call
  await read('l', LONG, 'af_bella', 1); const l = await wait('l');
  const lw = l.sent.filter(m => m.action === 'audioChunk').flatMap(c => c.words), le = l.sent.find(m => m.action === 'streamEnd');
  const lastStart = l.sent.filter(m => m.action === 'audioChunk').at(-1)?.words.at(-1);
  console.log(ok(le && lw.length === words(LONG).length && le.duration > words(LONG).length * 0.2), `a ${words(LONG).length}-word sentence is read to the end: ${lw.length} words timed, ${le?.duration.toFixed(1)}s of audio, last word "${lastStart?.text}"`);
  const errs = await sw.evaluate(() => self.sent.filter(m => m.action === 'showError').map(m => m.message));
  console.log(ok(!errs.length), 'no errors shown', errs);
} finally {
  if (ctx) await ctx.close();
  site.kill();
}
