# Every feature, end to end, in real Chromium with the extension and the
# stand-in engine (no voice files). Started as the December 2026 audit's
# probes (docs/agents/audit-2026-12.md); kept as a regression suite and run
# by `npm run test:browser`. One line per feature: OK, or FAIL with what was
# seen.
#
#   ~/.venvs/rb-tests/bin/python tests/browser/features.test.py [probe …]
# Port 8125 must be free. real_server and server_drop need the real local
# server running (backend/start_streaming.sh) and are skipped without it;
# server_drop stops that server.
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.abspath(os.path.join(HERE, '..', '..', 'extension'))
FIXTURES = os.path.abspath(os.path.join(HERE, '..', 'fixtures'))
PORT = 8125
ok = lambda c: 'OK  ' if c else 'FAIL'

PARAS = [
    "Most of what we read today arrives in a hurry, and we read it the same way.",
    "A slower pace changes what a page can do: sentences get room to land, and an argument can be followed.",
    "Listening while reading is one way to set that pace, because the voice holds you to the speed of speech.",
    "The highlighted word keeps your eyes in step with your ears, so attention has fewer places to wander.",
    "None of this needs anything clever, only a quiet tool that stays out of the way until it is wanted.",
    "Then it should do one thing well, and get out of the way again when the reading is done for the day.",
]
ARTICLE = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Audit article</title></head><body>'
           '<article><h1>On reading slowly</h1>' + ''.join(f'<p id="p{i}">{t}</p>' for i, t in enumerate(PARAS)) +
           '</article><p><a id="away" href="other.html">elsewhere</a></p></body></html>')
OTHER = '<!doctype html><html><body><p>Another page.</p></body></html>'

results = []
def report(cond, text):
    results.append(bool(cond)); print(ok(cond), text, flush=True)

async def select(page, pid='p0'):
    await page.evaluate("""(pid) => { const p = document.getElementById(pid); const r = document.createRange(); r.selectNodeContents(p);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      const b = p.getBoundingClientRect();
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: b.left + 20, clientY: b.bottom })); }""", pid)
    await asyncio.sleep(0.5)

async def tab_id(sw):
    return await sw.evaluate("chrome.tabs.query({ active: true, currentWindow: true }).then(t => t[0].id)")

async def send(sw, message):
    tid = await tab_id(sw)
    await sw.evaluate("([id, m]) => chrome.tabs.sendMessage(id, m).catch(() => {})", [tid, message])

async def wait_playing(page, timeout=10000):
    # Polls with evaluate: wait_for_function evaluates a string, which extension pages' CSP refuses
    for _ in range(int(timeout / 200)):
        if await page.evaluate("document.querySelector('.btn-play-pause')?.getAttribute('aria-label') === 'Pause'"):
            return True
        await asyncio.sleep(0.2)
    return False

def secs(text):
    try:
        m, s = (text or '0:00').split(':'); return int(m) * 60 + int(s)
    except Exception:
        return -1

async def current_time(page):
    return secs(await page.evaluate("document.querySelector('.time-current')?.textContent"))

async def stored_prefs(sw):
    return await sw.evaluate("chrome.storage.local.get('readerBuddyPrefs').then(r => r.readerBuddyPrefs || {})")

async def count_reads(sw):
    """Wrap the service worker's read entry so each readText is counted."""
    await sw.evaluate("""() => { if (self.__reads !== undefined) return; self.__reads = 0;
        const orig = startReadRequest; self.startReadRequest = (...a) => { self.__reads++; return orig(...a); }; }""")

async def launch(p, ext):
    ctx = await p.chromium.launch_persistent_context('', headless=True, channel='chromium',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--autoplay-policy=no-user-gesture-required'])
    sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
    await sw.evaluate("""async () => { const end = Date.now() + 12000;
        while (browserBackend.engineStatus().state !== 'ready' && Date.now() < end) await new Promise(r => setTimeout(r, 100)); }""")
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(f'http://localhost:{PORT}/article.html'); await asyncio.sleep(0.8)
    return ctx, sw, page, errors

# ---------------------------------------------------------------- probes

async def word_now(page):
    return await page.evaluate("""(() => { const b = [...document.querySelectorAll('.rb-word-box')].find(b => b.offsetWidth > 0);
        return b ? Math.round(b.getBoundingClientRect().left) + ',' + Math.round(b.getBoundingClientRect().top) : null; })()""")

async def player_controls(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await select(page)
        report(await page.evaluate("!!document.querySelector('.reader-buddy-widget')"), 'select 3+ words: the player appears')
        await page.evaluate("getSelection().removeAllRanges()")
        await send(sw, {'action': 'readPage'})        # the whole article: long enough to skip and seek
        report(await wait_playing(page), 'player Play: starts reading')
        await asyncio.sleep(3)
        await page.locator('.btn-play-pause').click(); await asyncio.sleep(0.5)
        t0 = await current_time(page); w0 = await word_now(page)
        await asyncio.sleep(2); t1 = await current_time(page); w1 = await word_now(page)
        bar = await page.evaluate("getComputedStyle(document.querySelector('.progress-section')).display")
        report(t0 == t1, f'Pause: the clock stops ({t0}s -> {t1}s over 2 s)')
        report(w0 == w1, f'Pause: the highlighted word stops moving ({w0} -> {w1})')
        report(bar != 'none', f'Pause: the progress bar stays visible, so you can seek while paused (display {bar})')
        await page.locator('.btn-play-pause').click()
        report(await wait_playing(page, 3000), 'Resume after pause')
        await asyncio.sleep(0.6)
        t2 = await current_time(page)
        report(t2 >= t0 and t2 <= t0 + 2, f'Resume carries on from where it paused (paused at {t0}s, now {t2}s)')
        await asyncio.sleep(3)
        before = await current_time(page)
        await page.locator('.btn-skip-forward').click(); await asyncio.sleep(0.4)
        after = await current_time(page)
        report(after >= before + 4, f'Skip +5s moves forward ({before}s -> {after}s)')
        await page.locator('.btn-skip-back').click(); await asyncio.sleep(0.4)
        back = await current_time(page)
        report(back <= after - 4, f'Skip -5s moves back ({after}s -> {back}s)')
        box = await page.locator('.progress-bar').bounding_box()
        if box:
            await page.mouse.click(box['x'] + box['width'] * 0.5, box['y'] + box['height'] / 2); await asyncio.sleep(0.6)
            dur = secs(await page.evaluate("document.querySelector('.time-duration')?.textContent"))
            seek = await current_time(page)
            report(dur > 0 and abs(seek - dur * 0.5) <= max(3, dur * 0.1), f'Seek bar: clicking at 50% jumps there ({seek}s of {dur}s)')
        else:
            report(False, 'Seek bar: not visible while playing')
        # Volume slider is wired to the player (value persists)
        await page.locator('.volume-slider-compact').fill('0.4'); await asyncio.sleep(0.4)
        prefs = await stored_prefs(sw)
        report(abs((prefs.get('volume') or 0) - 0.4) < 0.01, f'Volume slider saves ({prefs.get("volume")})')
        await page.locator('.volume-icon').click(); await asyncio.sleep(0.3)
        muted = await page.locator('.volume-slider-compact').input_value()
        await page.locator('.volume-icon').click(); await asyncio.sleep(0.3)
        unmuted = await page.locator('.volume-slider-compact').input_value()
        report(float(muted) == 0 and float(unmuted) > 0, f'Volume icon mutes and unmutes ({muted} -> {unmuted})')
        # Minimise and expand
        await page.locator('.widget-minimize').click(); await asyncio.sleep(0.3)
        mini = await page.evaluate("getComputedStyle(document.querySelector('.widget-minimized')).display !== 'none' && getComputedStyle(document.querySelector('.widget-content')).display === 'none'")
        await asyncio.sleep(0.4); await page.locator('.btn-play-pause-mini').click(); await asyncio.sleep(0.4)
        mini_paused = await page.locator('.btn-play-pause').get_attribute('aria-label') == 'Play'
        await page.locator('.btn-play-pause-mini').click(); await asyncio.sleep(0.4)
        await page.locator('.btn-expand').click(); await asyncio.sleep(0.3)
        expanded = await page.evaluate("getComputedStyle(document.querySelector('.widget-content')).display !== 'none'")
        report(mini and mini_paused and expanded, f'Minimise, mini play/pause, expand (mini {mini}, paused {mini_paused}, expanded {expanded})')
        # Settings panel and its sections
        await page.locator('.widget-settings').click(); await asyncio.sleep(0.3)
        shown = await page.evaluate("getComputedStyle(document.querySelector('.settings-panel')).display !== 'none'")
        await page.locator('.section-header[data-section="advanced"]').click(); await asyncio.sleep(0.3)
        adv = await page.evaluate("!document.getElementById('advanced-section').classList.contains('collapsed')")
        report(shown and adv, f'Settings panel opens; Advanced section expands ({shown}, {adv})')
        # Mid-read speed change
        reads0 = await sw.evaluate("self.__reads ?? -1")
        await count_reads(sw)
        await page.locator('.speed-slider').fill('1.5'); await page.locator('.speed-slider').dispatch_event('change'); await asyncio.sleep(1.5)
        reads = await sw.evaluate("self.__reads")
        playing = await wait_playing(page, 4000)
        report(reads >= 1 and playing, f'Speed change mid-read restarts at the new speed ({reads} new reads, playing {playing})')
        # Keyboard while the player has focus
        await page.locator('.btn-play-pause').focus()
        await page.keyboard.press('Escape'); await asyncio.sleep(0.5)
        esc = await page.evaluate("({ open: !!document.querySelector('.reader-buddy-widget'), label: document.querySelector('.btn-play-pause')?.getAttribute('aria-label') })")
        report(not esc['open'] or esc['label'] == 'Play', f'Esc with the player focused stops or closes ({esc})')
        if esc['open']:
            await page.locator('.btn-stop').click(); await asyncio.sleep(0.4)
        # Stop then Play again reads from the start
        await select(page); await send(sw, {'action': 'readSelectedText'}); await wait_playing(page)
        await page.locator('.btn-stop').click(); await asyncio.sleep(0.5)
        label = await page.locator('.btn-play-pause').get_attribute('aria-label')
        await page.locator('.btn-play-pause').click()
        again = await wait_playing(page, 5000)
        report(label == 'Play' and again, f'Stop, then Play reads again ({label}, {again})')
        # Close, then select again: the player comes back
        await page.locator('.widget-close').click(); await asyncio.sleep(0.4)
        gone = not await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        await select(page, 'p2')
        back = await page.evaluate("!!document.querySelector('.reader-buddy-widget')")
        report(gone and back, f'Close removes the player; a new selection brings it back ({gone}, {back})')
        report(not errors, f'no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def selection_state(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        await select(page); await send(sw, {'action': 'readSelectedText'}); await wait_playing(page)
        await page.locator('.btn-stop').click(); await asyncio.sleep(0.3)
        await page.evaluate("getSelection().removeAllRanges()")
        await page.mouse.click(5, 5); await asyncio.sleep(0.3)
        tid = await tab_id(sw)
        got = await sw.evaluate("(id) => chrome.tabs.sendMessage(id, { action: 'getSelectedText' })", tid)
        report(not (got or {}).get('text'), f'after the selection is cleared, the popup sees no selection (it saw {((got or {}).get("text") or "")[:40]!r})')
    finally:
        await ctx.close()

async def settings_sync(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        await select(page)   # player open, its preferences loaded
        options = await ctx.new_page()
        await options.goto(f'chrome-extension://{ext_id}/options.html'); await asyncio.sleep(0.8)
        await options.locator('#speed').fill('1.5'); await options.locator('#speed').dispatch_event('change'); await asyncio.sleep(0.5)
        await options.locator('#theme').select_option('dark'); await asyncio.sleep(0.5)
        await options.close()
        await page.bring_to_front(); await asyncio.sleep(0.3)
        theme = await page.evaluate("document.querySelector('.reader-buddy-widget')?.getAttribute('data-theme')")
        report(theme == 'dark', f'Settings → Theme reaches an open player without reloading (data-theme {theme})')
        await page.locator('.widget-settings').click(); await asyncio.sleep(0.3)
        speed = await page.locator('.speed-slider').input_value()
        report(float(speed) == 1.5, f'Settings → Speed reaches an open player without reloading (slider {speed})')
        # The player saving any setting must not undo what Settings saved
        await page.locator('.volume-slider-compact').fill('0.6'); await asyncio.sleep(0.5)
        prefs = await stored_prefs(sw)
        report(prefs.get('speed') == 1.5 and prefs.get('theme') == 'dark',
               f'a player change keeps Settings changes (stored speed {prefs.get("speed")}, theme {prefs.get("theme")})')
    finally:
        await ctx.close()

async def background_tab(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        await select(page); await send(sw, {'action': 'readSelectedText'})
        await wait_playing(page)
        other = await ctx.new_page(); await other.goto(f'http://localhost:{PORT}/other.html'); await other.bring_to_front()
        await asyncio.sleep(1.5)
        hidden = await page.evaluate("document.visibilityState")
        await page.bring_to_front(); await asyncio.sleep(0.3)
        state = await page.evaluate("({ open: !!document.querySelector('.reader-buddy-widget'), label: document.querySelector('.btn-play-pause')?.getAttribute('aria-label') })")
        if hidden != 'hidden':
            # Headless Chromium never hides a tab; page-lifecycle.test.mjs covers the logic
            print(f'skip background_tab: headless Chrome left the page {hidden}')
            return
        report(state['open'] and state['label'] == 'Pause',
               f'switching to another tab keeps reading (page was {hidden}; after: {state})')
    finally:
        await ctx.close()

async def read_paths(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await send(sw, {'action': 'readPage'})
        report(await wait_playing(page), 'Read this page (popup, Alt+Shift+P, right-click) starts an article read')
        await page.locator('.btn-stop').click(); await page.locator('.widget-close').click(); await asyncio.sleep(0.3)
        b = await page.locator('#p3').bounding_box()
        await page.mouse.click(b['x'] + 5, b['y'] + 5, button='right'); await page.keyboard.press('Escape')
        await send(sw, {'action': 'readFromHere'})
        report(await wait_playing(page), 'right-click "Read from here" starts reading')
        await page.locator('.btn-stop').click(); await page.locator('.widget-close').click(); await asyncio.sleep(0.3)
        await page.keyboard.down('Alt'); await page.mouse.click(b['x'] + 5, b['y'] + 5); await page.keyboard.up('Alt')
        report(await wait_playing(page), 'Alt+click starts reading from that sentence')
        await page.locator('.btn-stop').click(); await page.locator('.widget-close').click(); await asyncio.sleep(0.3)
        await select(page); await send(sw, {'action': 'readSelectedText'})
        report(await wait_playing(page), 'Read selection (popup, Alt+Shift+R, right-click) starts reading')
        # Navigating away mid-read: no errors, no stray audio
        await page.locator('#away').click(); await asyncio.sleep(1)
        report(not errors, f'navigating away mid-read: no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def replay_cache(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        await count_reads(sw)
        await select(page, 'p1'); await send(sw, {'action': 'readSelectedText'})
        await wait_playing(page)
        await page.wait_for_function("document.querySelector('.btn-play-pause')?.getAttribute('aria-label') === 'Play'", timeout=60000)
        first = await sw.evaluate("self.__reads")
        await page.reload(); await asyncio.sleep(0.8)
        await select(page, 'p1'); await send(sw, {'action': 'readSelectedText'})
        played = await wait_playing(page)
        second = await sw.evaluate("self.__reads") - first
        report(played and second == 0, f'same text after reload replays from the cache ({second} new voice reads)')
        await page.locator('.btn-stop').click()
        await page.locator('.widget-settings').click(); await asyncio.sleep(0.2)
        await page.locator('.section-header[data-section="advanced"]').click(); await asyncio.sleep(0.2)
        await page.locator('#clear-cache-btn').click(); await asyncio.sleep(0.8)
        await page.locator('.widget-settings').click(); await asyncio.sleep(0.2)
        await page.locator('.btn-play-pause').click(); await wait_playing(page)
        third = await sw.evaluate("self.__reads") - first
        report(third >= 1, f'Clear (saved audio on this site): the next read is generated again ({third} voice reads)')
    finally:
        await ctx.close()

async def engine_recovery(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        # The engine document goes away mid-session (crash, GPU reset): Play must recover
        await sw.evaluate("chrome.offscreen.closeDocument()"); await asyncio.sleep(0.5)
        await select(page); await send(sw, {'action': 'readSelectedText'})
        first = await wait_playing(page, 6000)
        if not first:
            await page.locator('.btn-play-pause').click()
        recovered = first or await wait_playing(page, 15000)
        notice = await page.evaluate("(document.querySelector('.reader-buddy-error') || {}).textContent || ''")
        report(recovered, f'engine closed underneath: Play still reads (first try {first}; notice {notice.strip()[:60]!r})')
        spinner = await page.evaluate("getComputedStyle(document.querySelector('.btn-play-pause .loading-icon')).display !== 'none'")
        report(not spinner, 'no spinner left after recovering')
    finally:
        await ctx.close()

async def server_choice(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'server' })"); await asyncio.sleep(0.5)
        await select(page); await send(sw, {'action': 'readSelectedText'})
        try:
            await page.locator('.reader-buddy-error').first.wait_for(timeout=8000); notice = True
        except Exception:
            notice = False
        spinner = await page.evaluate("getComputedStyle(document.querySelector('.btn-play-pause .loading-icon')).display !== 'none'")
        report(notice and not spinner, f'"Local server" chosen with no server: a clear message, no endless spinner (notice {notice}, spinner {spinner})')
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'auto' })"); await asyncio.sleep(0.5)
        await page.evaluate("document.querySelectorAll('.reader-buddy-error').forEach(e => e.remove())")
        await page.locator('.btn-play-pause').click()
        report(await wait_playing(page, 8000), 'switching back to Automatic: Play works again without reloading the page')
    finally:
        await ctx.close()

async def reader_page(p, ext):
    ctx, sw, page, errors = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        reader = await ctx.new_page()
        rerr = []
        reader.on('pageerror', lambda e: rerr.append(str(e)))
        rlog = []
        reader.on('console', lambda m: rlog.append(m.text))
        for name, expect in (('paper.pdf', True), ('twocol.pdf', True), ('notes.docx', True), ('notes.txt', True)):
            await reader.goto(f'chrome-extension://{ext_id}/reader.html'); await asyncio.sleep(0.5)
            await reader.locator('#file-input').set_input_files(os.path.join(SITE, name)); await asyncio.sleep(2.5)
            if rerr and not any(e.startswith('[') for e in rerr): rerr[:] = [f'[{name}] ' + e for e in rerr]
            words = await reader.evaluate("(document.getElementById('doc').innerText || '').split(/\\s+/).filter(Boolean).length")
            enabled = await reader.evaluate("!document.getElementById('play-doc').disabled")
            report(words > 5 and enabled, f'reader page opens {name} ({words} words, Read enabled {enabled})')
            if name == 'paper.pdf':
                await reader.locator('#play-doc').click()
                played = await wait_playing(reader, 25000)
                report(played, 'reader page: "Read from the top" reads' + ('' if played else f' (console: {[l for l in rlog if "Reader" in l or "rror" in l][-4:]})'))
                await reader.locator('.btn-stop').click()
        await reader.goto(f'chrome-extension://{ext_id}/reader.html'); await asyncio.sleep(0.5)
        await reader.locator('#file-input').set_input_files(os.path.join(SITE, 'bad.pdf')); await asyncio.sleep(2)
        status = await reader.evaluate("document.getElementById('reader-status').textContent")
        report(bool(status.strip()), f'reader page: a broken file says so ({status.strip()[:60]!r})')
        await reader.goto(f'chrome-extension://{ext_id}/reader.html?src=' + f'http://localhost:{PORT}/paper.pdf' + '&autoplay=1')
        report(await wait_playing(reader, 25000), 'reader page: ?src= with autoplay opens and reads (as "Read this page" on a PDF does)')
        report(not rerr, f'reader page: no page errors {rerr[:2]}')
    finally:
        await ctx.close()

async def popup(p, ext):
    ctx, sw, page, _ = await launch(p, ext)
    try:
        ext_id = sw.url.split('/')[2]
        await page.bring_to_front()
        # Opened as a tab, the popup's "active tab" would be itself: aim it at the article
        async def open_popup():
            pop = await ctx.new_page()
            await pop.add_init_script(f"""{{ const query = chrome.tabs.query.bind(chrome.tabs);
                chrome.tabs.query = async (q) => (await query({{}})).filter(t => (t.url || '').startsWith('http://localhost:{PORT}/article')).slice(0, 1); }}""")
            await pop.goto(f'chrome-extension://{ext_id}/popup.html'); await asyncio.sleep(0.8)
            return pop
        pop = await open_popup()
        st = await pop.evaluate("document.getElementById('status').textContent")
        report('ready' in st.lower() or 'built-in' in st.lower(), f'popup: shows the voice status ({st!r})')
        async with ctx.expect_page() as newp:
            await pop.locator('#open-file').click()
        opened = await newp.value
        report('reader.html' in opened.url, f'popup: Open a file… opens the reader page ({opened.url[-30:]})')
        pop = await open_popup()
        async with ctx.expect_page() as newp:
            await pop.locator('#open-options').click()
        opt = await newp.value
        report('options.html' in opt.url or ext_id in opt.url, f'popup: Settings opens the Settings page ({opt.url[-30:]})')
    finally:
        await ctx.close()

async def real_server(p, ext):
    """Needs the real local server running (backend/start_streaming.sh); skipped otherwise."""
    import urllib.request
    try:
        urllib.request.urlopen('http://localhost:8000/health', timeout=2)
    except Exception:
        print('skip real_server: no local server on :8000'); return
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'server' })")
        await sw.evaluate("""async () => { const end = Date.now() + 15000;
            while (!serverBackend.isReady() && Date.now() < end) await new Promise(r => setTimeout(r, 200)); }""")
        await page.reload(); await asyncio.sleep(0.8)
        await select(page, 'p1'); await send(sw, {'action': 'readSelectedText'})
        played = await wait_playing(page, 60000)
        lit = 0
        for _ in range(16):
            await asyncio.sleep(0.25)
            lit = max(lit, await page.evaluate("[...document.querySelectorAll('.rb-word-box')].filter(b => b.offsetWidth > 0).length"))
        report(played and lit > 0, f'local server (Kokoro): reads and words light up (playing {played}, word boxes {lit})')
        await page.locator('.btn-stop').click()
        await page.locator('.widget-settings').click(); await asyncio.sleep(1)
        engines = await page.evaluate("[...document.querySelectorAll('#model-select option')].map(o => o.value)")
        report(len(engines) > 1, f'local server: the player offers its engines ({engines})')
        other = next((e for e in engines if e != 'kokoro'), None)
        if other:
            await page.locator('#model-select').select_option(other); await asyncio.sleep(0.5)
            await page.locator('.widget-settings').click()
            await page.locator('.btn-play-pause').click()
            played = await wait_playing(page, 120000)
            report(played, f'local server: reading with {other} works')
            await page.locator('.btn-stop').click()
            await page.locator('.widget-settings').click(); await asyncio.sleep(0.3)
            await page.locator('#model-select').select_option('kokoro'); await asyncio.sleep(0.3)
            await page.locator('.widget-settings').click()
        # Automatic: the server is preferred while running
        await sw.evaluate("chrome.storage.local.set({ engineLocation: 'auto' })"); await asyncio.sleep(1)
        backend = await sw.evaluate("activeBackend().id")
        report(backend == 'server', f'Automatic with the server running uses the server ({backend})')
        report(not errors, f'no page errors {errors[:2]}')
    finally:
        await ctx.close()

async def server_drop(p, ext):
    """Stops the real local server mid-read (Automatic); skipped without one."""
    import urllib.request, signal
    try:
        urllib.request.urlopen('http://localhost:8000/health', timeout=2)
    except Exception:
        print('skip server_drop: no local server on :8000'); return
    ctx, sw, page, errors = await launch(p, ext)
    try:
        await sw.evaluate("""async () => { const end = Date.now() + 15000;
            while (!serverBackend.isReady() && Date.now() < end) await new Promise(r => setTimeout(r, 200)); }""")
        await page.evaluate("""() => { const r = document.createRange(); r.setStartBefore(document.getElementById('p0')); r.setEndAfter(document.getElementById('p5'));
            getSelection().removeAllRanges(); getSelection().addRange(r); document.getElementById('p5').dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }""")
        await asyncio.sleep(0.5); await send(sw, {'action': 'readSelectedText'})
        await wait_playing(page, 60000)
        pid = subprocess.run(['lsof', '-t', '-iTCP:8001', '-sTCP:LISTEN'], capture_output=True, text=True).stdout.split()
        for x in pid: os.kill(int(x), signal.SIGTERM)
        await asyncio.sleep(4)
        notice = await page.evaluate("(document.querySelector('.reader-buddy-error') || {}).textContent || ''")
        label = await page.locator('.btn-play-pause').get_attribute('aria-label')
        spinner = await page.evaluate("getComputedStyle(document.querySelector('.btn-play-pause .loading-icon')).display !== 'none'")
        report(not spinner, f'server stopped mid-read: no endless spinner (button {label}, notice {notice.strip()[:70]!r})')
        await page.evaluate("document.querySelectorAll('.reader-buddy-error').forEach(e => e.remove())")
        if label == 'Pause':
            await page.wait_for_function("document.querySelector('.btn-play-pause')?.getAttribute('aria-label') === 'Play'", timeout=120000)
        await page.locator('.btn-play-pause').click()
        played = await wait_playing(page, 15000)
        backend = await sw.evaluate("activeBackend().id")
        report(played and backend == 'browser', f'after the server stops, Play reads with the built-in voice ({played}, {backend})')
    finally:
        await ctx.close()

SITE = None
async def main():
    global SITE
    only = sys.argv[1:] or None
    with tempfile.TemporaryDirectory() as directory:
        SITE = os.path.join(directory, 'site'); os.makedirs(SITE)
        with open(os.path.join(SITE, 'article.html'), 'w') as f: f.write(ARTICLE)
        with open(os.path.join(SITE, 'other.html'), 'w') as f: f.write(OTHER)
        with open(os.path.join(SITE, 'notes.txt'), 'w') as f: f.write('\n\n'.join(PARAS))
        with open(os.path.join(SITE, 'bad.pdf'), 'wb') as f: f.write(b'%PDF-1.4 this is not really a pdf')
        for name in ('paper.pdf', 'twocol.pdf', 'notes.docx'):
            shutil.copy(os.path.join(FIXTURES, name), SITE)
        server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', SITE],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            ext = os.path.join(directory, 'extension')
            shutil.copytree(EXT, ext, ignore=shutil.ignore_patterns('models'))
            shutil.copy(os.path.join(HERE, 'fake-engine-worker.js'), os.path.join(ext, 'js', 'engine', 'engine-worker.js'))
            probes = [player_controls, selection_state, settings_sync, background_tab, read_paths,
                      replay_cache, engine_recovery, server_choice, reader_page, popup, real_server, server_drop]
            async with async_playwright() as p:
                for probe in probes:
                    if only and probe.__name__ not in only: continue
                    print(f'-- {probe.__name__}', flush=True)
                    try:
                        await probe(p, ext)
                    except Exception as e:
                        report(False, f'{probe.__name__} stopped: {type(e).__name__}: {str(e).splitlines()[0][:160]}')
        finally:
            server.terminate()
    print(f'\n{results.count(True)} passed, {results.count(False)} failed')
    sys.exit(1 if results.count(False) else 0)

if __name__ == '__main__':
    asyncio.run(main())
