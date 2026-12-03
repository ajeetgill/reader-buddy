# Screenshots of Reader Buddy's UI, for comparing designs before and after a change.
# Not a test: it checks nothing, it only takes pictures.
#
#   ~/.venvs/rb-tests/bin/python tests/browser/screenshots.py before
#   -> tests/browser/screenshots/before/*.png  (gitignored)
#
# Uses the stand-in engine (fake-engine-worker.js), so it needs no voice files
# and no server. Port 8124 must be free.
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.abspath(os.path.join(HERE, '..', '..', 'extension'))
PORT = 8124

ARTICLE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>On reading slowly</title>
<style>
  body { margin: 0; background: #fff; color: #222; font: 18px/1.6 Georgia, serif; }
  article { max-width: 640px; margin: 48px auto; padding: 0 24px; }
  h1 { font-size: 34px; line-height: 1.2; margin: 0 0 8px; }
  .meta { color: #777; font: 14px system-ui, sans-serif; margin-bottom: 32px; }
</style></head><body><article>
<h1>On reading slowly</h1>
<div class="meta">An essay, eight minutes</div>
<p id="p">Most of what we read today arrives in a hurry, and we read it the same way. A slower pace changes what a page can do: sentences get room to land, and an argument can be followed instead of skimmed.</p>
<p>Listening while reading is one way to set that pace. The voice holds you to the speed of speech, and the highlighted word keeps your eyes in step with your ears, so attention has fewer places to wander.</p>
<p>None of this needs anything clever. It needs a quiet tool that stays out of the way until it is wanted, and then does one thing well.</p>
</article></body></html>"""

async def select_paragraph(page):
    await page.evaluate("""() => { const p = document.getElementById('p'); const r = document.createRange(); r.selectNodeContents(p);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      const b = p.getBoundingClientRect();
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: b.left + 40, clientY: b.bottom })); }""")
    await asyncio.sleep(0.8)

async def shoot(page, out, name):
    await page.screenshot(path=os.path.join(out, f'{name}.png'))
    print('  ', name)

async def player_states(ctx, sw, out, theme):
    page = await ctx.new_page()
    await page.set_viewport_size({'width': 1000, 'height': 700})
    await page.emulate_media(color_scheme=theme)
    await page.goto(f'http://localhost:{PORT}/article.html'); await asyncio.sleep(1)
    await select_paragraph(page)
    await shoot(page, out, f'{theme}-1-player-idle')
    tid = await sw.evaluate("chrome.tabs.query({ active: true }).then(t => t[0].id)")
    await sw.evaluate(f"chrome.tabs.sendMessage({tid}, {{ action: 'readSelectedText' }})")
    try:
        await page.wait_for_function("[...document.querySelectorAll('.rb-word-box')].some(b => b.offsetWidth > 0)", timeout=15000)
    except Exception:
        print('   (no word highlight appeared)')
    await asyncio.sleep(0.6)
    await shoot(page, out, f'{theme}-2-player-playing')
    await page.locator('.reader-buddy-widget .widget-settings').click(); await asyncio.sleep(0.4)
    await shoot(page, out, f'{theme}-3-settings-open')
    await page.locator('.reader-buddy-widget .widget-settings').click()
    await page.locator('.reader-buddy-widget .widget-minimize').click(); await asyncio.sleep(0.4)
    await shoot(page, out, f'{theme}-4-player-minimized')
    await page.close()

async def extension_pages(ctx, ext_id, out, theme):
    for name, path, size in (('5-popup', 'popup.html', (320, 300)),
                             ('6-options', 'options.html', (560, 900)),
                             ('7-reader', 'reader.html', (1000, 700))):
        page = await ctx.new_page()
        await page.set_viewport_size({'width': size[0], 'height': size[1]})
        await page.emulate_media(color_scheme=theme)
        await page.goto(f'chrome-extension://{ext_id}/{path}'); await asyncio.sleep(0.8)
        await page.screenshot(path=os.path.join(out, f'{theme}-{name}.png'), full_page=True)
        print('  ', f'{theme}-{name}')
        await page.close()

async def main():
    label = sys.argv[1] if len(sys.argv) > 1 else 'current'
    out = os.path.join(HERE, 'screenshots', label)
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory:
        site = os.path.join(directory, 'site'); os.makedirs(site)
        with open(os.path.join(site, 'article.html'), 'w') as f: f.write(ARTICLE)
        server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', site],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            ext = os.path.join(directory, 'extension')
            shutil.copytree(EXT, ext, ignore=shutil.ignore_patterns('models'))
            shutil.copy(os.path.join(HERE, 'fake-engine-worker.js'), os.path.join(ext, 'js', 'engine', 'engine-worker.js'))
            async with async_playwright() as p:
                ctx = await p.chromium.launch_persistent_context('', headless=True, channel='chromium', device_scale_factor=2,
                    args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--autoplay-policy=no-user-gesture-required'])
                sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
                ext_id = sw.url.split('/')[2]
                await sw.evaluate("""async () => {
                    const deadline = Date.now() + 12000;
                    while (browserBackend.engineStatus().state !== 'ready' && Date.now() < deadline)
                        await new Promise(resolve => setTimeout(resolve, 100));
                }""")
                for page in ctx.pages: await page.close()
                for theme in ('light', 'dark'):
                    await player_states(ctx, sw, out, theme)
                    await extension_pages(ctx, ext_id, out, theme)
                await ctx.close()
        finally:
            server.terminate()
    print('Saved to', out)

if __name__ == '__main__':
    asyncio.run(main())
