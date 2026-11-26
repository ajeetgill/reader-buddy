# Real Chromium with the extension loaded:
#  1. server notices (with "Local server" chosen): none while switched off,
#     none with the player closed, one clear message with the player open
#  2. with the server running: select text, press play, words light up
#  3. with no server: the built-in voice reads (a stand-in engine, so nothing
#     is downloaded), says it is getting ready, and words light up
# Needs: pip install playwright && playwright install chromium
# Ports 8000, 8001 and 8123 must be free (stop your own server first).
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.abspath(os.path.join(HERE, '..', '..', 'extension'))
ok = lambda c: 'OK  ' if c else 'FAIL'

async def select_paragraph(page):
    await page.evaluate("""() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('p'));
      getSelection().removeAllRanges(); getSelection().addRange(r);
      document.getElementById('p').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 100, clientY: 40 })); }""")
    await asyncio.sleep(0.5)

async def press_play(sw):
    tid = await sw.evaluate("chrome.tabs.query({ active: true }).then(t => t[0].id)")
    await sw.evaluate(f"chrome.tabs.sendMessage({tid}, {{ action: 'readSelectedText' }})")

async def launch(p, ext=EXT):
    ctx = await p.chromium.launch_persistent_context('', headless=True, channel='chromium',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--autoplay-policy=no-user-gesture-required'])
    sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto('http://localhost:8123/page.html'); await asyncio.sleep(1)
    return ctx, sw, page, errors

async def notices(p, be_python):
    ctx, sw, page, _ = await launch(p)
    count = lambda: page.evaluate("document.querySelectorAll('.reader-buddy-error').length")
    clear = lambda: page.evaluate("document.querySelectorAll('.reader-buddy-error').forEach(e => e.remove())")
    down = "broadcast({ action: 'connectionFailed', maxAttemptsReached: true }); broadcast({ action: 'connectionStatus', connected: false });"
    # Only "Local server" has anything to say about a missing server; Automatic would use the built-in voice
    await sw.evaluate("chrome.storage.local.set({ engineLocation: 'server' })")
    await sw.evaluate("chrome.storage.local.set({ readerBuddyEnabled: false })"); await asyncio.sleep(0.5)
    await select_paragraph(page); await sw.evaluate(down); await asyncio.sleep(0.7)
    print(ok(await count() == 0), 'server off, extension switched off: no pop-ups while highlighting'); await clear()
    await sw.evaluate("chrome.storage.local.set({ readerBuddyEnabled: true })"); await asyncio.sleep(0.5)
    await page.evaluate("getSelection().removeAllRanges()")
    await sw.evaluate(down); await asyncio.sleep(0.7)
    print(ok(await count() == 0), 'server off, switched on, player closed: no pop-ups'); await clear()
    await select_paragraph(page)
    await press_play(sw)
    await page.locator('.reader-buddy-error').first.wait_for()
    await sw.evaluate("""async () => {
        const [tab] = await chrome.tabs.query({active:true});
        await chrome.tabs.sendMessage(tab.id, {action:'engineStatus', requestId:'superseded', state:'downloading', loaded:1, total:10});
    }""")
    button = page.locator('.btn-play-pause')
    await page.wait_for_function("document.querySelector('.btn-play-pause')?.getAttribute('aria-label') === 'Play'")
    spinner = await page.locator('#reader-buddy-status').count()
    print(ok(not spinner and await count() == 1), 'server off, pressing play: one clear message, no endless spinner')

    server = subprocess.Popen([be_python, os.path.join(HERE, 'serve_fake_server.py')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        await sw.evaluate("""async () => {
            serverBackend.start();
            for (let i = 0; i < 80 && !serverBackend.isReady(); i++) await new Promise(r => setTimeout(r, 250));
        }""")
        await clear()
        await press_play(sw)
        await page.locator('.rb-word-box').first.wait_for(state='visible')
        print(ok(await button.get_attribute('aria-label') == 'Pause' and await count() == 0),
              'starting the server allows the same player to retry successfully')
    finally:
        await ctx.close()
        server.terminate()
        server.wait(timeout=10)

async def playback(p, be_python):
    server = subprocess.Popen([be_python, os.path.join(HERE, 'serve_fake_server.py')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        await asyncio.sleep(4)
        ctx, sw, page, errors = await launch(p)
        for _ in range(20):
            if await sw.evaluate('serverBackend.isReady()'): break
            await asyncio.sleep(1)
        print(ok(await sw.evaluate('serverBackend.isReady()')), 'connects to the server by itself')
        await select_paragraph(page); await press_play(sw)
        lit = 0
        for _ in range(16):
            await asyncio.sleep(0.5)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        player = await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        print(ok(player and lit > 0), 'select text and press play: player opens and words light up')
        print(ok(not errors), f'no page errors {errors[:2]}')
        await ctx.close()
    finally:
        server.terminate()
        server.wait(timeout=10)

async def built_in_voice(p):
    # A copy of the extension with the model swapped for a stand-in engine
    ext = os.path.join(tempfile.mkdtemp(), 'extension')
    shutil.copytree(EXT, ext)
    shutil.copy(os.path.join(HERE, 'fake-engine-worker.js'), os.path.join(ext, 'js', 'engine', 'engine-worker.js'))
    ctx, sw, page, errors = await launch(p, ext)
    try:
        status = await sw.evaluate("self.getConnectionStatus()")
        print(ok(status['backend'] == 'browser' and status['connected']), 'no server: the built-in voice is the backend', status)
        await select_paragraph(page); await press_play(sw)
        lit, said = 0, set()
        for _ in range(24):
            await asyncio.sleep(0.25)
            said.add(await page.evaluate("(document.getElementById('reader-buddy-status') || {}).textContent || ''"))
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        player = await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        notices = await page.evaluate("document.querySelectorAll('.reader-buddy-error').length")
        print(ok(player and lit > 0 and notices == 0), 'no server: press play, the built-in voice reads and words light up (no error)')
        print(ok(any('Downloading the voice' in s for s in said)), 'the player says the voice is downloading while it gets ready')
        tip = await page.evaluate("(document.querySelector('.connection-status') || {}).title")
        print(ok(tip == 'Built-in voice ready'), 'the status icon names the built-in voice:', tip)
        docs = await sw.evaluate("chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] }).then(c => c.length)")
        print(ok(docs == 1), 'one engine document is open')
        print(ok(not errors), f'no page errors {errors[:2]}')
    finally:
        await ctx.close()
        shutil.rmtree(os.path.dirname(ext), ignore_errors=True)

async def main():
    be_python = sys.argv[1] if len(sys.argv) > 1 else sys.executable
    site = subprocess.Popen([sys.executable, '-m', 'http.server', '8123', '-d', HERE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        async with async_playwright() as p:
            await notices(p, be_python)
            await playback(p, be_python)
            await built_in_voice(p)
    finally:
        site.terminate()
asyncio.run(main())
