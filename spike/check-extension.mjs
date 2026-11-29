// Real Chromium with the real extension and the test suite's stand-in server:
// the service worker boots, connects, a read plays and words light up.
// (Node version of tests/browser/extension.test.py's playback check.)
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import { mkdtempSync } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const EXT = path.join(ROOT, 'extension');
const ok = c => c ? 'OK  ' : 'FAIL';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const withServer = process.argv[2] !== 'no-server';

const site = spawn('python3', ['-m', 'http.server', '8123', '-d', path.join(ROOT, 'tests', 'browser')], { stdio: 'ignore' });
const server = withServer ? spawn(path.join(ROOT, 'backend', 'venv', 'bin', 'python'), [path.join(ROOT, 'tests', 'browser', 'serve_fake_server.py')], { stdio: 'ignore' }) : null;
let ctx;
try {
  await sleep(4000);
  ctx = await chromium.launchPersistentContext(withServer ? mkdtempSync(path.join(os.tmpdir(), 'rb-')) : path.join(HERE, '.profile-ext'), { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu', '--use-angle=metal'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const swErrors = [];
  sw.on('console', m => { if (m.type() === 'error') swErrors.push(m.text().slice(0, 200)); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('http://localhost:8123/page.html'); await sleep(1000);
  if (withServer) {
    let ready = false;
    for (let i = 0; i < 20 && !ready; i++) { ready = await sw.evaluate(() => serverBackend.isReady()); if (!ready) await sleep(1000); }
    console.log(ok(ready), 'service worker boots and connects to the server by itself');
  }
  const status = await page.evaluate(() => 0).then(() => sw.evaluate(() => new Promise(res => {
    // ask the same way the popup does
    const fake = { tab: null };
    chrome.runtime.onMessage.hasListeners() ? res(self.getConnectionStatus()) : res(null);
  })));
  console.log(ok(status && (!withServer || status.connected)), 'status:', JSON.stringify(status));
  await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('p'));
    getSelection().removeAllRanges(); getSelection().addRange(r);
    document.getElementById('p').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 100, clientY: 40 })); });
  await sleep(500);
  const tid = await sw.evaluate(() => chrome.tabs.query({ active: true }).then(t => t[0].id));
  await sw.evaluate((id) => chrome.tabs.sendMessage(id, { action: 'readSelectedText' }), tid);
  let lit = 0, lastState = '';
  const wait = parseInt(process.env.WAIT_S || '8', 10);
  for (let i = 0; i < wait * 2; i++) { await sleep(500);
    if (!withServer) { const st = await sw.evaluate(() => browserBackend.engineStatus()); const line = `${st.state}${st.total ? ' ' + Math.round(100 * st.loaded / st.total) + '%' : ''}${st.error ? ' ' + st.error : ''}`; if (line !== lastState && (st.state !== 'downloading' || i % 10 === 0)) { console.log('  engine:', line); lastState = line; } }
    lit = Math.max(lit, await page.evaluate(() => [...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length)); if (lit && i > 6) break; }
  const player = await page.evaluate(() => !!document.querySelector('.reader-buddy-widget'));
  const notices = await page.evaluate(() => [...document.querySelectorAll('.reader-buddy-error')].map(e => e.textContent.trim().slice(0, 120)));
  console.log(ok(player && lit > 0), `select text and press play: player ${player ? 'opens' : 'missing'}, ${lit} word(s) lit`, notices.length ? `| notices: ${JSON.stringify(notices)}` : '');
  const words = await page.evaluate(() => (window.wordSync && window.wordSync.events ? window.wordSync.events.length : null));
  console.log(ok(!errors.length), 'no page errors', errors.slice(0, 2));
  console.log(ok(!swErrors.length), 'no service worker errors', swErrors.slice(0, 3));
} finally {
  if (ctx) await ctx.close();
  site.kill(); if (server) server.kill();
}
