# Real Chromium with the extension loaded:
#  1. server notices (with "Local server" chosen): none while switched off,
#     none with the player closed, one clear message with the player open
#  2. with the server running: select text, press play, words light up
#  3. with no server: the built-in voice prepares on install and reload,
#     then reads and lights up words (a stand-in engine avoids downloading)
#  4. selection, dragging, resizing, and settings keep the player in view
#  5. while the built-in voice downloads, this computer's voice reads (chrome.tts
#     stubbed), and Switch moves to the built-in voice once it's ready
# Needs: pip install playwright && playwright install chromium
# Ports 8000, 8001 and 8123 must be free (stop your own server first).
import asyncio, os, shutil, subprocess, sys, tempfile
from pathlib import Path
from playwright.async_api import Error, async_playwright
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

async def launch(p, ext):
    ctx = await p.chromium.launch_persistent_context('', headless=True, channel='chromium',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--autoplay-policy=no-user-gesture-required'])
    sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto('http://localhost:8123/page.html'); await asyncio.sleep(1)
    return ctx, sw, page, errors

async def notices(p, be_python, ext):
    ctx, sw, page, _ = await launch(p, ext)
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

async def playback(p, be_python, ext):
    server = subprocess.Popen([be_python, os.path.join(HERE, 'serve_fake_server.py')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        await asyncio.sleep(4)
        ctx, sw, page, errors = await launch(p, ext)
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

async def built_in_voice(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        status = await sw.evaluate("self.getConnectionStatus()")
        print(ok(status['backend'] == 'browser' and status['connected']), 'no server: the built-in voice is the backend', status)
        for event in ('install', 'reload'):
            await sw.evaluate("""async () => {
                const deadline = Date.now() + 12000;
                while (browserBackend.engineStatus().state !== 'ready' && Date.now() < deadline)
                    await new Promise(resolve => setTimeout(resolve, 100));
            }""")
            state = await sw.evaluate("browserBackend.engineStatus().state")
            print(ok(state == 'ready'), f'{event}: voice prepares with an empty cache before selection or Play ({state})')
            if event == 'install':
                # A command-line unpacked extension is allowed on launch, but
                # Chromium disables it on reload if developer mode is off.
                manager = await ctx.new_page()
                await manager.goto('chrome://extensions')
                await manager.evaluate("chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })")
                async with ctx.expect_event('serviceworker', predicate=lambda worker: worker.url == sw.url) as new_worker:
                    try:
                        await sw.evaluate("chrome.runtime.reload()")
                    except Error as error:
                        if 'closed' not in str(error) and 'destroyed' not in str(error):
                            raise
                sw = await new_worker.value
                await manager.close()
        await page.reload()
        await select_paragraph(page); await press_play(sw)
        lit = 0
        for _ in range(24):
            await asyncio.sleep(0.25)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        player = await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        notices = await page.evaluate("document.querySelectorAll('.reader-buddy-error').length")
        print(ok(player and lit > 0 and notices == 0), 'no server: press play, the built-in voice reads and words light up (no error)')
        tip = await page.evaluate("(document.querySelector('.connection-status') || {}).title")
        print(ok(tip == 'Built-in voice ready'), 'the status icon names the built-in voice:', tip)
        docs = await sw.evaluate("chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] }).then(c => c.length)")
        print(ok(docs == 1), 'one engine document is open')
        print(ok(not errors), f'no page errors {errors[:2]}')

        await sw.evaluate('removeDownloadedVoice()')
        await page.reload()
        await select_paragraph(page)
        await press_play(sw)
        lit = 0
        for _ in range(24):
            await asyncio.sleep(0.25)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        removed = await sw.evaluate("chrome.storage.local.get('voiceRemoved').then(s => s.voiceRemoved)")
        print(ok(lit > 0 and not removed), 'Play after Remove downloaded voice downloads it again and reads (I5)')
    finally:
        await ctx.close()

async def system_voice(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'browser' })")
        # Let install-time preparation finish, then remove the voice: it isn't downloaded now
        await sw.evaluate("""async () => {
            for (let i = 0; i < 60 && browserBackend.engineStatus().state !== 'ready'; i++) await new Promise(r => setTimeout(r, 200));
            await removeDownloadedVoice();
        }""")
        # This computer's voice, stubbed: one word every 300 ms
        await sw.evaluate("""() => {
            self.spokenTexts = [];
            chrome.tts.getVoices = (cb) => cb([
                { voiceName: 'Online Voice', lang: 'en-US', remote: true, eventTypes: ['start', 'word', 'end'] },
                { voiceName: 'Test Voice', lang: 'en-US', remote: false, eventTypes: ['start', 'word', 'end'] }]);
            chrome.tts.speak = (text, options, cb) => {
                self.spokenTexts.push({ text, voiceName: options.voiceName });
                let stopped = false;
                self.stopTts = () => { stopped = true; };
                const starts = [...text.matchAll(/\\S+/g)].map(m => m.index);
                setTimeout(() => !stopped && options.onEvent({ type: 'start', charIndex: 0 }), 50);
                starts.forEach((at, i) => setTimeout(() => !stopped && options.onEvent({ type: 'word', charIndex: at }), 100 + i * 300));
                setTimeout(() => !stopped && options.onEvent({ type: 'end', charIndex: text.length }), 200 + starts.length * 300);
                cb && cb();
            };
            chrome.tts.stop = () => self.stopTts && self.stopTts();
            chrome.tts.pause = () => {};
            chrome.tts.resume = () => {};
        }""")
        await page.reload()
        await select_paragraph(page)
        await press_play(sw)
        note = page.locator('.rb-voice-note')
        await note.wait_for(state='visible', timeout=5000)
        spoken = await sw.evaluate("self.spokenTexts")
        print(ok(len(spoken) == 1 and spoken[0]['voiceName'] == 'Test Voice' and 'this computer' in (await note.inner_text())),
              'built-in voice not downloaded: this computer\'s (local) voice reads at once, and the player says so', spoken)
        lit = 0
        for _ in range(8):
            await asyncio.sleep(0.25)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        print(ok(lit > 0), 'words light up as this computer\'s voice speaks them')
        switch = page.locator('.rb-voice-note-switch')
        await switch.wait_for(state='visible', timeout=8000)
        print(ok('ready' in (await note.inner_text())), 'the built-in voice finishes downloading meanwhile, and the player offers to switch')
        await switch.click()
        await page.wait_for_function("!document.querySelector('.rb-voice-note')", timeout=5000)
        await page.wait_for_function("document.querySelector('.btn-play-pause')?.getAttribute('aria-label') === 'Pause'", timeout=8000)
        lit = 0
        for _ in range(8):
            await asyncio.sleep(0.25)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        engine = await sw.evaluate("browserBackend.engineStatus().state")
        print(ok(lit > 0 and engine == 'ready' and len(await sw.evaluate("self.spokenTexts")) == 1),
              'Switch carries on with the built-in voice, and this computer\'s voice isn\'t used again')
        print(ok(not errors), f'no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def player_position(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    player = page.locator('.reader-buddy-widget')
    in_view = """() => {
        const widget = document.querySelector('.reader-buddy-widget');
        if (!widget) return false;
        const r = widget.getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    }"""
    try:
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'server' })")
        await page.set_viewport_size({'width': 360, 'height': 260})
        await page.evaluate("""() => {
            document.body.style.minHeight = '1600px';
            Object.assign(document.getElementById('p').style, {
                position: 'absolute', top: '810px', right: '0', width: '120px', margin: '0'
            });
            window.scrollTo(0, 700);
        }""")
        await select_paragraph(page)
        print(ok(await page.evaluate(in_view)), 'selection near the right edge of a scrolled, short page stays in view')
        await player.locator('.widget-close').click()
        await player.wait_for(state='detached')
        await sw.evaluate("chrome.storage.local.set({ readerBuddyPrefs: { position: { x: 1500, y: -300 } } })")
        await page.reload()
        await select_paragraph(page)
        print(ok(await page.evaluate(in_view)), 'old off-screen saved coordinates are clamped on open')
        await player.locator('.widget-header').dispatch_event('mousedown', {'button': 0, 'clientX': 40, 'clientY': 20})
        await page.locator('body').dispatch_event('mousemove', {'clientX': -200, 'clientY': 500})
        await page.locator('body').dispatch_event('mouseup')
        print(ok(await page.evaluate(in_view)), 'dragging beyond the viewport keeps the player in view')
        await player.locator('.widget-settings').click()
        await page.set_viewport_size({'width': 250, 'height': 145})
        await page.wait_for_function(in_view)
        scrolls = await player.locator('.widget-content').evaluate("el => el.scrollHeight > el.clientHeight")
        header = await player.locator('.widget-header').bounding_box()
        print(ok(scrolls and header['y'] >= 0 and header['height'] + header['y'] <= 145),
              'resizing with settings open keeps the header in view and makes controls scrollable')
        await player.locator('.widget-minimize').click()
        await player.locator('.btn-expand').click()
        await page.wait_for_function(in_view)
        print(ok(await page.evaluate(in_view)), 'expanding the minimized player stays in view')
    finally:
        await ctx.close()

async def wait_for_checkpoint(page, scenario):
    for _ in range(100):
        if await page.evaluate('(scenario) => checkpointBytes(scenario)', scenario) == 4 * 1024 * 1024:
            return
        await asyncio.sleep(0.05)
    raise AssertionError(f'{scenario} never committed its first chunk')

async def download_checkpoints(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        base = sw.url.split('/js/', 1)[0]
        await page.goto(f'{base}/model-download-fixture.html')
        await page.wait_for_function('() => typeof runDownload === "function"')
        # The first committed 4 MiB is roughly 11% of this model. Reloading
        # the extension page destroys its transfer and leaves IndexedDB intact.
        await page.evaluate("() => { void runDownload('reload', 'pause', 36 * 1024 * 1024); }")
        await wait_for_checkpoint(page, 'reload')
        await page.reload()
        await page.wait_for_function('() => typeof runDownload === "function"')
        result = await page.evaluate("runDownload('reload', 'resume', 36 * 1024 * 1024)")
        print(ok(result == {'requests': [None, 'bytes=4194304-'], 'saved': True, 'size': 36 * 1024 * 1024}),
              'download interrupted near 11% resumes from the committed byte after navigation', result)

        for mode, expected in [
            ('ignore-range', [None, 'bytes=4194304-']),
            ('bad-range', [None, 'bytes=4194304-', None])
        ]:
            await page.evaluate("(mode) => runDownload(mode, 'interrupt')", mode)
            result = await page.evaluate("(mode) => runDownload(mode, mode)", mode)
            print(ok(result.get('saved') and result['requests'] == expected), f'{mode} safely starts over', result)
        result = await page.evaluate("runDownload('checksum', 'bad-data')")
        print(ok(not result['retryable'] and result['requests'] == [None, None] and 'integrity' in result['error']),
              'bad SHA-256 is retried once and is never promoted')
        result = await page.evaluate("runDownload('stall', 'stall')")
        print(ok(result['retryable'] and 'stalled' in result['error']), 'a stalled transfer aborts with a retryable error')
        result = await page.evaluate("runDownload('storage', 'storage-failure')")
        print(ok(result == {'requests': [None], 'saved': False, 'size': 5 * 1024 * 1024}),
              'unavailable storage still permits a verified model for this session', result)

        result = await page.evaluate("""async () => {
            const { model, cachedResponse } = ReaderBuddyModels;
            const old = await caches.open(ReaderBuddyModels.legacyCacheName);
            await old.put(model.url.replace(ReaderBuddyModels.revision, 'main'),
                new Response('legacy fixture', {headers: {'Content-Length': String(model.bytes)}}));
            return (await cachedResponse()).text();
        }""")
        print(ok(result == 'legacy fixture'), 'a model downloaded by an older version (Transformers.js cache) is reused directly')
        await page.evaluate("() => { void runDownload('removal', 'pause'); }")
        await wait_for_checkpoint(page, 'removal')
        # The fixture runs on a page, so close it to model unloading the worker.
        await page.close()
        removed = await sw.evaluate("""async () => {
            await removeDownloadedVoice();
            const status = await builtInVoiceStatus();
            return !status.cachedBytes && !status.hasCheckpoints &&
                (await chrome.storage.local.get('voiceRemoved')).voiceRemoved;
        }""")
        print(ok(removed), 'removal clears completed models and interrupted transfers and remembers the choice')
    finally:
        await ctx.close()

async def main():
    be_python = sys.argv[1] if len(sys.argv) > 1 else sys.executable
    site = subprocess.Popen([sys.executable, '-m', 'http.server', '8123', '-d', HERE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with tempfile.TemporaryDirectory() as directory:
            ext = os.path.join(directory, 'extension')
            shutil.copytree(EXT, ext)
            shutil.copy(os.path.join(HERE, 'fake-engine-worker.js'), os.path.join(ext, 'js', 'engine', 'engine-worker.js'))
            shutil.copy(os.path.join(HERE, 'model-download-fixture.js'), ext)
            Path(ext, 'model-download-fixture.html').write_text('<script type="module" src="model-download-fixture.js"></script>')
            async with async_playwright() as p:
                await notices(p, be_python, ext)
                await playback(p, be_python, ext)
                await built_in_voice(p, ext)
                await system_voice(p, ext)
                await player_position(p, ext)
                await download_checkpoints(p, ext)
    finally:
        site.terminate()
if __name__ == '__main__':
    asyncio.run(main())
