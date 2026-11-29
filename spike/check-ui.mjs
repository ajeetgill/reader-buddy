// Popup, options page and player messages for the built-in voice (no server).
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const EXT = path.join(ROOT, 'extension');
const SHOTS = process.env.SHOTS || HERE;
const ok = c => c ? 'OK  ' : 'FAIL';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const site = spawn('python3', ['-m', 'http.server', '8123', '-d', path.join(ROOT, 'tests', 'browser')], { stdio: 'ignore' });
let ctx;
try {
  await sleep(1500);
  ctx = await chromium.launchPersistentContext(path.join(HERE, '.profile-ext'), { headless: true, channel: 'chromium', viewport: { width: 900, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu', '--use-angle=metal'] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const errors = [];
  const watch = (p, name) => { p.on('pageerror', e => errors.push(`${name}: ${e}`)); p.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 160)}`); }); };

  const options = await ctx.newPage(); watch(options, 'options');
  await options.goto(`chrome-extension://${id}/options.html`); await sleep(1200);
  const status = () => options.locator('#engine-status').textContent();
  const visible = sel => options.locator(sel).isVisible();
  console.log(ok(/downloaded \(\d+ MB|ready \(\d+ MB/.test(await status())), 'options: shows the downloaded voice:', await status());
  console.log(ok(await options.locator('#engine-location').inputValue() === 'auto'), 'options: engine setting defaults to Automatic;', await options.locator('#engine-hint').textContent());
  await options.screenshot({ path: path.join(SHOTS, 'options.png'), fullPage: true });

  // remove the downloaded voice
  await options.click('#engine-remove'); await sleep(2500);
  console.log(ok(/not downloaded yet/.test(await status()) && await visible('#engine-download') && !(await visible('#engine-remove'))), 'options: Remove deletes it:', await status());

  // press play on a page: the player says it is downloading
  const page = await ctx.newPage(); watch(page, 'page');
  await page.goto('http://localhost:8123/page.html'); await sleep(800);
  await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('p'));
    getSelection().removeAllRanges(); getSelection().addRange(r);
    document.getElementById('p').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 100, clientY: 40 })); });
  await sleep(500);
  const tid = await page.evaluate(() => 0).then(() => sw.evaluate(() => chrome.tabs.query({ active: true }).then(t => t[0].id)));
  await sw.evaluate((t) => chrome.tabs.sendMessage(t, { action: 'readSelectedText' }), tid);
  const seen = new Set(); let lit = 0, shot = false;
  for (let i = 0; i < 600; i++) {
    await sleep(300);
    const text = await page.evaluate(() => document.getElementById('reader-buddy-status')?.textContent.trim().replace(/\s+/g, ' ') || '');
    if (text) seen.add(text.replace(/\d+%/, 'N%'));
    if (!shot && /Downloading/.test(text)) { shot = true; await page.screenshot({ path: path.join(SHOTS, 'player-downloading.png') }); }
    lit = Math.max(lit, await page.evaluate(() => [...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length));
    if (lit) break;
  }
  console.log(ok([...seen].some(t => /Downloading the voice/.test(t)) && lit > 0), 'player: says it is downloading, then reads:', JSON.stringify([...seen]));
  await page.screenshot({ path: path.join(SHOTS, 'player-reading.png') });
  const tip = await page.evaluate(() => document.querySelector('.connection-status')?.title);
  console.log(ok(tip === 'Built-in voice ready'), 'player: status icon says:', tip);

  // popup
  const popup = await ctx.newPage(); watch(popup, 'popup');
  await popup.setViewportSize({ width: 320, height: 420 });
  await popup.goto(`chrome-extension://${id}/popup.html`); await sleep(1200);
  const ptext = await popup.locator('#status').textContent();
  console.log(ok(ptext === 'Built-in voice ready' && !(await popup.locator('#read-page').isDisabled())), 'popup:', ptext);
  await popup.screenshot({ path: path.join(SHOTS, 'popup.png') });

  // options again: ready, with Remove offered
  await options.bringToFront(); await sleep(5500);
  console.log(ok(/ready \(\d+ MB/.test(await status()) && await visible('#engine-remove')), 'options: after the read:', await status());

  // Local server only, with no server: popup says so and the read buttons are off
  await options.selectOption('#engine-location', 'server'); await sleep(600);
  await popup.reload(); await sleep(1500);
  const p2 = await popup.locator('#status').textContent();
  console.log(ok(p2 === 'Local server not running' && await popup.locator('#read-page').isDisabled()), 'popup with "Local server" chosen and no server:', p2);
  await options.selectOption('#engine-location', 'browser'); await sleep(600);
  await popup.reload(); await sleep(1500);
  console.log(ok(await popup.locator('#status').textContent() === 'Built-in voice ready'), 'popup with "In the browser" chosen:', await popup.locator('#status').textContent());
  await options.selectOption('#engine-location', 'auto'); await sleep(400);
  console.log(ok(!errors.length), 'no errors on any page', errors.slice(0, 4));
} finally {
  if (ctx) await ctx.close();
  site.kill();
}
