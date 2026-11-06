import os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'fakes'))        # stand-in voice models, no downloads
sys.path.insert(0, os.path.join(HERE, '..', '..', 'backend'))
import asyncio, json, sys, os
mode = sys.argv[1]
if mode == 'missing':
    import importlib.util
    real = importlib.util.find_spec
    importlib.util.find_spec = lambda name, *a, **k: None if name == 'supertonic' else real(name, *a, **k)
import server_streaming as srv, engines
srv.LAST_ENGINE_FILE = os.path.join(tempfile.mkdtemp(), '.last_engine')  # never touch the real one

srv.app.run = lambda *a, **k: None
import websockets
ok = lambda c: 'OK  ' if c else 'FAIL'
async def client():
    async with websockets.connect("ws://localhost:8001", max_size=None) as ws:
        await ws.recv()
        await ws.send(json.dumps({'type': 'get_voices'}))
        v = json.loads(await ws.recv())['voices']
        if mode == 'missing':
            print(ok(len(v)==11 and all(x['engine']=='kokoro' for x in v)), f'Supertonic not installed: {len(v)} voices, all Kokoro')
        await ws.send(json.dumps({'type':'tts','text':'Testing one two. Second sentence here.','voice':'supertonic:F1','speed':1,'requestId':'x','streaming':True}))
        while True:
            m = json.loads(await asyncio.wait_for(ws.recv(), 20))
            if m['type'] == 'stream_start': eng = m['engine']
            if m['type'] in ('stream_end','error'): break
        if mode == 'missing':
            print(ok(eng=='kokoro' and m['type']=='stream_end'), 'saved Supertonic voice with Supertonic uninstalled: reads with Kokoro instead')
        else:
            print(ok(m['type']=='error' and 'Supertonic 3 failed' in m['error']), 'Supertonic crash on first chunk → error shown to user:', m.get('error'))
async def main():
    server = asyncio.create_task(srv.main()); await asyncio.sleep(0.5)
    await client(); server.cancel()
asyncio.run(main())
