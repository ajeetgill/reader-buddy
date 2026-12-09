# Real Chromium with the extension loaded:
#  1. server notices (with "Local server" chosen): none while switched off,
#     none with the player closed, one clear message with the player open
#  2. with the server running: select text, press play, words light up
#  3. with no server: the built-in voice prepares on install and reload,
#     then reads and lights up words (a stand-in engine replaces the real model)
#  4. selection, dragging, resizing, and settings keep the player in view
#  5. with the player open, spaces typed into the page reach it (editors,
#     web-component text boxes) and don't toggle playback
#  6. the on/off switch: off stops the read, unloads the voice, refuses new
#     reads (page and reader page), and the popup says so; Settings → Theme
#     applies to the extension's own pages
#  7. Pause after the voice has finished generating: the audio, clock and
#     highlight stop, and Play carries on from there (audit F1)
#  8. the Settings page reaches an open player right away, and the player
#     saving a change keeps what Settings saved (audit F3); notices follow
#     Settings → Theme (audit F9)
#  9. a tab opened before the extension was reloaded: the popup's Read puts
#     Reader Buddy in and reads, with no refresh (audit F5); Chrome's own
#     pages say they can't be read
# Needs: pip install playwright && playwright install chromium
# Ports 8000, 8001 and 8123 must be free (stop your own server first).
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import Error, async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.abspath(os.path.join(HERE, '..', '..', 'extension'))
ok = lambda c: 'OK  ' if c else 'FAIL'

async def select_paragraph(page):
    await page.evaluate("""() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('p'));
      getSelection().removeAllRanges(); getSelection().addRange(r);
      document.getElementById('p').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 100, clientY: 40 })); }""")
    await asyncio.sleep(0.5)

# True when the player on screen is really playing: its clock moves. (A
# cut-off player flips its button to Pause before failing to send anything.)
async def clock_moves(page, seconds=8):
    start = await page.evaluate("document.querySelector('.reader-buddy-widget .time-current')?.textContent")
    for _ in range(int(seconds / 0.2)):
        await asyncio.sleep(0.2)
        now = await page.evaluate("document.querySelector('.reader-buddy-widget .time-current')?.textContent")
        if now and now != start: return True
    return False

async def press_play(sw):
    tid = await sw.evaluate("chrome.tabs.query({ active: true }).then(t => t[0].id)")
    await sw.evaluate(f"chrome.tabs.sendMessage({tid}, {{ action: 'readSelectedText' }})")

async def open_popup(ctx, ext_id, target_url):
    """popup.html in a tab, with "the active tab" being the page at target_url (as when the real popup opens over it)."""
    popup = await ctx.new_page()
    await popup.add_init_script(f"""{{ const query = chrome.tabs.query.bind(chrome.tabs);
        chrome.tabs.query = async (q) => (await query({{}})).filter(t => (t.url || '').startsWith({target_url!r})).slice(0, 1); }}""")
    await popup.goto(f'chrome-extension://{ext_id}/popup.html'); await asyncio.sleep(0.8)
    return popup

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
        await chrome.tabs.sendMessage(tab.id, {action:'engineStatus', requestId:'superseded', state:'starting', loaded:0, total:0});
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
            print(ok(state == 'ready'), f'{event}: the built-in voice starts before selection or Play ({state})')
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

async def typing_with_player_open(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    toggles = []
    page.on('console', lambda m: 'Toggle play/pause' in m.text and toggles.append(m.text))
    try:
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'server' })")
        await page.evaluate("""() => {
            const editor = Object.assign(document.createElement('div'), { id: 'editor', contentEditable: 'true' });
            editor.style.minHeight = '40px';
            document.body.append(editor);
            const host = document.createElement('div');
            host.id = 'host';
            host.attachShadow({ mode: 'open' }).innerHTML = '<textarea></textarea>';
            document.body.append(host);
        }""")
        await select_paragraph(page)
        player = page.locator('.reader-buddy-widget')
        await player.wait_for()
        await page.locator('#editor').click()
        await page.keyboard.type('one two three')
        typed = await page.locator('#editor').inner_text()
        print(ok(typed == 'one two three'), f'spaces reach an editor while the player is open ({typed!r})')
        await page.locator('#host textarea').focus()
        await page.keyboard.type('four five')
        typed = await page.locator('#host textarea').input_value()
        print(ok(typed == 'four five'), f'spaces reach a text box inside a web component ({typed!r})')
        print(ok(not toggles), 'typing on the page never toggles playback')
        await player.locator('.btn-play-pause').focus()
        await page.keyboard.press('Space')
        await asyncio.sleep(0.3)
        print(ok(len(toggles) == 1), 'Space with the player focused still toggles playback')
    finally:
        await ctx.close()

async def switched_off(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        await sw.evaluate("""async () => {
            const deadline = Date.now() + 12000;
            while (browserBackend.engineStatus().state !== 'ready' && Date.now() < deadline)
                await new Promise(resolve => setTimeout(resolve, 100));
        }""")
        await select_paragraph(page); await press_play(sw)
        await page.wait_for_function("[...document.querySelectorAll('.rb-word-box')].some(b => b.offsetWidth > 0)", timeout=10000)
        await sw.evaluate("chrome.storage.local.set({ readerBuddyEnabled: false })"); await asyncio.sleep(0.8)
        player = await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        docs = await sw.evaluate("chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] }).then(c => c.length)")
        badge = await sw.evaluate("chrome.action.getBadgeText({})")
        print(ok(not player and docs == 0 and badge == 'OFF'),
              f'switching off closes the player, unloads the voice and marks the icon (player {player}, engine documents {docs}, badge {badge!r})')
        # A read reaching the service worker anyway (e.g. from a page that missed the change) is refused
        refused = await sw.evaluate("""new Promise(resolve => {
            const tabs = chrome.tabs.query({ active: true });
            tabs.then(([tab]) => {
                const before = pendingRequests.size;
                startReadRequest({ action: 'readText', requestId: 'off-test', text: 'Hello.' }, { tab });
                setTimeout(() => resolve(pendingRequests.size === before && browserBackend.engineStatus().state === 'idle'), 300);
            });
        })""")
        print(ok(refused), 'switched off: the service worker refuses a read and keeps the voice unloaded')
        await select_paragraph(page)
        print(ok(not await page.evaluate("!!document.querySelector('.reader-buddy-widget')")), 'switched off: selecting text opens no player')
        reader = await ctx.new_page()
        await reader.goto(f'chrome-extension://{ext_id}/reader.html'); await asyncio.sleep(0.5)
        await reader.evaluate("(b => { b.disabled = false; b.click(); })(document.getElementById('play-doc'))"); await asyncio.sleep(0.5)
        r_player = await reader.evaluate("!!document.querySelector('.reader-buddy-widget')")
        r_notice = await reader.evaluate("(document.querySelector('.reader-buddy-error') || {}).textContent || ''")
        print(ok(not r_player and 'switched off' in r_notice), f'switched off: the reader page refuses to read and says why ({r_notice.strip()[:60]!r})')
        await reader.close()
        popup = await open_popup(ctx, ext_id, 'http://localhost:8123/page.html')
        state = await popup.evaluate("""({ status: document.getElementById('status').textContent,
            read: document.getElementById('read').disabled, stop: !!document.getElementById('stop-reading'),
            selection: !!document.getElementById('read-selection') })""")
        print(ok(state['status'] == 'Switched off' and state['read'] and not state['stop'] and not state['selection']),
              f'popup: one Read button, no Stop, disabled while off {state}')
        await popup.locator('.toggle').click(); await asyncio.sleep(0.6)
        state = await popup.evaluate("({ status: document.getElementById('status').textContent, read: document.getElementById('read').disabled })")
        badge = await sw.evaluate("chrome.action.getBadgeText({})")
        print(ok(state['status'] != 'Switched off' and not state['read'] and badge == ''), f'popup: switching on again enables Read {state}')
        await popup.emulate_media(color_scheme='light')
        checked = await popup.evaluate("document.querySelector('[data-theme-choice][aria-checked=\"true\"]')?.dataset.themeChoice")
        await popup.locator('[data-theme-choice="dark"]').click(); await asyncio.sleep(0.5)
        bg = await popup.evaluate("getComputedStyle(document.body).backgroundColor")
        stored = await sw.evaluate("chrome.storage.local.get('readerBuddyPrefs').then(r => (r.readerBuddyPrefs || {}).theme)")
        await page.evaluate("getSelection().removeAllRanges()"); await select_paragraph(page)
        player = await page.evaluate("document.querySelector('.reader-buddy-widget')?.getAttribute('data-theme')")
        print(ok(checked == 'auto' and bg == 'rgb(23, 29, 25)' and stored == 'dark' and player == 'dark'),
              f'popup theme control: Auto shown at first; Dark saves the setting, darkens the popup and the player on a light system (was {checked}; popup {bg}; stored {stored}; player {player})')
        await popup.close()
    finally:
        await ctx.close()

async def pause_after_generation(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await sw.evaluate("""async () => { const end = Date.now() + 12000;
            while (browserBackend.engineStatus().state !== 'ready' && Date.now() < end) await new Promise(r => setTimeout(r, 100)); }""")
        await select_paragraph(page); await press_play(sw)
        label = lambda: page.evaluate("document.querySelector('.btn-play-pause')?.getAttribute('aria-label')")
        clock = lambda: page.evaluate("document.querySelector('.time-current')?.textContent")
        word = lambda: page.evaluate("""(() => { const b = [...document.querySelectorAll('.rb-word-box')].find(b => b.offsetWidth > 0);
            return b ? Math.round(b.getBoundingClientRect().left) + ',' + Math.round(b.getBoundingClientRect().top) : null; })()""")
        for _ in range(50):
            if await label() == 'Pause': break
            await asyncio.sleep(0.2)
        await asyncio.sleep(1.2)   # the stand-in voice has generated the whole paragraph by now
        await page.locator('.btn-play-pause').click(); await asyncio.sleep(0.4)
        c0, w0 = await clock(), await word()
        await asyncio.sleep(1.5)
        c1, w1 = await clock(), await word()
        bar = await page.evaluate("getComputedStyle(document.querySelector('.progress-section')).display")
        print(ok(await label() == 'Play' and c0 == c1 and w0 == w1 and bar != 'none'),
              f'pause after generation ended: clock {c0} -> {c1}, word {w0} -> {w1}, progress bar {bar}')
        await page.locator('.btn-play-pause').click(); await asyncio.sleep(0.6)
        c2 = await clock()
        secs = lambda t: int(t.split(':')[0]) * 60 + int(t.split(':')[1])
        print(ok(await label() == 'Pause' and secs(c2) >= secs(c1)), f'Play carries on from {c1} (now {c2}), not from the start')
        print(ok(not errors), f'no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def settings_reach_open_pages(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        await select_paragraph(page)
        await page.locator('.reader-buddy-widget').wait_for()
        options = await ctx.new_page()
        await options.goto(f'chrome-extension://{ext_id}/options.html'); await asyncio.sleep(0.8)
        await options.locator('#speed').fill('1.5'); await options.locator('#speed').dispatch_event('change'); await asyncio.sleep(0.4)
        await options.locator('#theme').select_option('dark'); await asyncio.sleep(0.4)
        await options.close(); await asyncio.sleep(0.3)
        theme = await page.evaluate("document.querySelector('.reader-buddy-widget')?.getAttribute('data-theme')")
        speed = await page.evaluate("document.querySelector('.speed-slider')?.value")
        print(ok(theme == 'dark' and speed == '1.5'), f'Settings reach the open player without a reload (theme {theme}, speed {speed})')
        await page.emulate_media(color_scheme='light')
        tid = await sw.evaluate("chrome.tabs.query({ url: 'http://localhost:8123/*' }).then(([t]) => t.id)")
        await sw.evaluate("(id) => chrome.tabs.sendMessage(id, { action: 'showError', message: 'Test notice' })", tid); await asyncio.sleep(0.3)
        bg = await page.evaluate("getComputedStyle(document.querySelector('.reader-buddy-error')).backgroundColor")
        print(ok(bg == 'rgb(23, 29, 25)'), f'with Theme Dark on a light system, notices are dark too ({bg})')
        await page.locator('.volume-slider-compact').fill('0.6'); await asyncio.sleep(0.5)
        prefs = await sw.evaluate("chrome.storage.local.get('readerBuddyPrefs').then(r => r.readerBuddyPrefs || {})")
        print(ok(prefs.get('volume') == 0.6 and prefs.get('speed') == 1.5 and prefs.get('theme') == 'dark'),
              f'the player saving its volume keeps the Settings changes (volume {prefs.get("volume")}, speed {prefs.get("speed")}, theme {prefs.get("theme")})')
        print(ok(not errors), f'no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def tabs_from_before_a_reload(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        # This tab has used Reader Buddy: its player is open, paused, when the extension reloads
        await select_paragraph(page)
        await page.locator('.btn-play-pause').click(); await asyncio.sleep(1.5)
        await page.locator('.btn-play-pause').click(); await asyncio.sleep(0.3)
        # This one has only loaded the scripts (no player yet)
        quiet = await ctx.new_page(); await quiet.goto('http://localhost:8123/page.html'); await asyncio.sleep(0.8)
        await page.bring_to_front()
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
        await sw.evaluate("""async () => { const end = Date.now() + 12000;
            while (browserBackend.engineStatus().state !== 'ready' && Date.now() < end) await new Promise(r => setTimeout(r, 100)); }""")
        # The page was NOT refreshed: its old scripts are cut off, and the update
        # has put fresh ones in (refreshOpenTabs), which answer
        pinged = await sw.evaluate("""chrome.tabs.query({ url: 'http://localhost:8123/*' })
            .then(([t]) => chrome.tabs.sendMessage(t.id, { action: 'ping' }).then(() => true, () => false))""")
        popup = await open_popup(ctx, ext_id, 'http://localhost:8123/page.html')
        label = await popup.evaluate("document.getElementById('read').textContent")
        await popup.locator('#read').click(); await asyncio.sleep(0.5)
        playing = await clock_moves(page)
        players = await page.evaluate("document.querySelectorAll('.reader-buddy-widget').length")
        print(ok(pinged and playing and players == 1),
              f'after a reload, Read works on a tab opened before it, without a refresh, and the old player is gone (fresh scripts in place: {pinged}; reading {playing}; players {players}; button {label!r})')
        # In the other old tab, selecting text shows one player, and its Play reads
        # Text not read before: the first tab's read is in this site's replay
        # cache, which even a cut-off copy can play
        await quiet.bring_to_front()
        await quiet.evaluate("""() => { const p = document.getElementById('p'); p.textContent = 'A different sentence that nobody has read aloud here yet, so it needs the voice.';
          const r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r);
          p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 100, clientY: 40 })); }""")
        await asyncio.sleep(0.9)
        quiet_players = await quiet.evaluate("document.querySelectorAll('.reader-buddy-widget').length")
        await quiet.locator('.reader-buddy-widget .btn-play-pause').first.click()
        quiet_playing = await clock_moves(quiet)
        print(ok(quiet_players == 1 and quiet_playing),
              f'after a reload, selecting text in an old tab shows one player, and its Play reads (players {quiet_players}; reading {quiet_playing})')
        print(ok(not errors), f'no page errors {errors[:2]}')
        await manager.goto('chrome://version'); await asyncio.sleep(0.3)
        popup2 = await open_popup(ctx, ext_id, 'chrome://version')
        await asyncio.sleep(0.6)
        st = await popup2.evaluate("({ status: document.getElementById('status').textContent, read: document.getElementById('read').disabled })")
        print(ok(st['read'] and "can't read" in st['status']), f"popup on Chrome's own pages: says it can't read them {st}")
    finally:
        await ctx.close()

async def main():
    be_python = sys.argv[1] if len(sys.argv) > 1 else sys.executable
    site = subprocess.Popen([sys.executable, '-m', 'http.server', '8123', '-d', HERE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with tempfile.TemporaryDirectory() as directory:
            ext = os.path.join(directory, 'extension')
            # The stand-in engine needs no voice files, so leave the 330 MB behind
            shutil.copytree(EXT, ext, ignore=shutil.ignore_patterns('models'))
            shutil.copy(os.path.join(HERE, 'fake-engine-worker.js'), os.path.join(ext, 'js', 'engine', 'engine-worker.js'))
            async with async_playwright() as p:
                await notices(p, be_python, ext)
                await playback(p, be_python, ext)
                await built_in_voice(p, ext)
                await player_position(p, ext)
                await typing_with_player_open(p, ext)
                await switched_off(p, ext)
                await pause_after_generation(p, ext)
                await settings_reach_open_pages(p, ext)
                await tabs_from_before_a_reload(p, ext)
    finally:
        site.terminate()
if __name__ == '__main__':
    asyncio.run(main())
