// Runs the bench page in Chromium with the spike extension loaded.
//   node run.mjs webgpu fp32        node run.mjs wasm q8
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, 'ext');
const [device = 'webgpu', dtype = 'fp32', model = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped', speed = '1'] = process.argv.slice(2);
const headed = process.env.HEADED === '1';

const ctx = await chromium.launchPersistentContext(path.join(HERE, '.profile'), {
  headless: !headed, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal']
});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
// Chromium may keep running an older cached copy of sw.js from the profile, so the
// runner adds the listener it needs itself.
await sw.evaluate(() => {
  self.lastBench = null;
  chrome.runtime.onMessage.addListener((m) => { if (m && m.bench && m.bench.where === 'offscreen') self.lastBench = m.bench; });
});
const id = new URL(sw.url()).host;
const page = await ctx.newPage();
page.on('console', m => { console.log('  [page]', m.text().slice(0, 300)); });
const offscreen = process.env.OFFSCREEN === '1';
const query = `?device=${device}&dtype=${dtype}&model=${encodeURIComponent(model)}&speed=${speed}`;
if (offscreen) {
  console.log('offscreen document:', await sw.evaluate((qs) => self.ensureOffscreen(qs + '&where=offscreen'), query));
} else {
  await page.goto(`chrome-extension://${id}/bench.html${query}`);
}
const limit = Date.now() + (parseInt(process.env.LIMIT_S || '420', 10) * 1000);
let shown = 0, res;
for (;;) {
  res = offscreen ? await sw.evaluate(() => self.lastBench) : await page.evaluate(() => window.__results || null);
  if (res) { for (; shown < res.log.length; shown++) console.log(res.log[shown]); }
  if (res && res.done) break;
  if (Date.now() > limit) { console.log('TIMED OUT; stage:', res && res.stage); break; }
  await new Promise(r => setTimeout(r, 2000));
}
mkdirSync(path.join(HERE, 'results'), { recursive: true });
const name = `${offscreen ? 'offscreen-' : ''}${device}-${dtype}${speed !== '1' ? `-x${speed}` : ''}${model.includes('timestamped') ? '' : '-plain'}.json`;
writeFileSync(path.join(HERE, 'results', name), JSON.stringify(res, null, 1));
console.log('saved results/' + name);
await ctx.close();
