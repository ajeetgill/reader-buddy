# Who may connect (the extension and local scripts, not web pages), and
# freeing the model after a while without reading.
import os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'fakes'))        # stand-in voice models, no downloads
sys.path.insert(0, os.path.join(HERE, '..', '..', 'backend'))
import asyncio, json
import server_streaming as srv, engines
srv.LAST_ENGINE_FILE = os.path.join(tempfile.mkdtemp(), '.last_engine')  # never touch the real one

srv.app.run = lambda *a, **k: None
srv.warm_up = lambda: None
import websockets
ok = lambda c: 'OK  ' if c else 'FAIL'
URL = "ws://localhost:8001"

async def connects(origin):
    try:
        async with websockets.connect(URL, origin=origin, max_size=None) as ws:
            return json.loads(await asyncio.wait_for(ws.recv(), 5)).get('type') == 'connected'
    except websockets.exceptions.InvalidStatus as e:
        return e.response.status_code
    except Exception as e:
        return repr(e)

async def read(ws, rid):
    await ws.send(json.dumps({'type': 'tts', 'text': 'One sentence here. And another one.', 'voice': 'af_bella', 'speed': 1, 'requestId': rid}))
    got_audio = False
    while True:
        m = json.loads(await asyncio.wait_for(ws.recv(), 20))
        got_audio = got_audio or m['type'] == 'audio_chunk'
        if m['type'] in ('stream_end', 'error'):
            return m['type'] == 'stream_end' and got_audio

async def client():
    r = await connects('chrome-extension://abcdefghijklmnopabcdefghijklmnop')
    print(ok(r is True), 'the extension may connect:', r)
    r = await connects(None)
    print(ok(r is True), 'a local script (no Origin) may connect:', r)
    for origin in ('https://example.com', 'http://localhost:3000', 'chrome-extension://short', 'null'):
        r = await connects(origin)
        print(ok(r == 403), f'a page at {origin} is refused:', r)

    loaded = lambda: {k: v.is_loaded() for k, v in engines.load_engines().items()}
    async with websockets.connect(URL, max_size=None) as ws:
        await ws.recv()
        print(ok(await read(ws, 'a') and loaded()['kokoro']), 'a read loads the model:', loaded())
        print(ok(srv.unload_if_idle(600) is False and loaded()['kokoro']), 'not idle long enough: model stays loaded')
        srv._last_used -= 3600
        print(ok(srv.unload_if_idle(600) is True and not any(loaded().values())), 'idle for an hour: model unloaded:', loaded())
        print(ok(await read(ws, 'b') and loaded()['kokoro']), 'the next read loads it again:', loaded())
        srv._last_used -= 3600
        srv._synth_lock.acquire()
        try:
            print(ok(srv.unload_if_idle(600) is False and loaded()['kokoro']), 'never unloads in the middle of a read')
        finally:
            srv._synth_lock.release()

async def main():
    server = asyncio.create_task(srv.main()); await asyncio.sleep(0.5)
    await client(); server.cancel()
asyncio.run(main())
