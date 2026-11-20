import os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'fakes'))        # stand-in voice models, no downloads
sys.path.insert(0, os.path.join(HERE, '..', '..', 'backend'))
import asyncio, json, sys
import server_streaming as srv, engines
srv.LAST_ENGINE_FILE = os.path.join(tempfile.mkdtemp(), '.last_engine')  # never touch the real one

srv.app.run = lambda *a, **k: None
import websockets
ok = lambda c: 'OK  ' if c else 'FAIL'
async def read(ws, voice, rid):
    await ws.send(json.dumps({'type':'tts','text':'One sentence here. And another one.','voice':voice,'speed':1,'requestId':rid,'streaming':True}))
    while json.loads(await asyncio.wait_for(ws.recv(), 20))['type'] not in ('stream_end','error'): pass
    e = engines.load_engines()
    return {k: v.is_loaded() for k, v in e.items()}
async def client():
    async with websockets.connect("ws://localhost:8001", max_size=None) as ws:
        await ws.recv()
        s = await read(ws, 'af_bella', 'a'); print(ok(s=={'kokoro':True,'supertonic':False}), 'after a Kokoro read, loaded:', s)
        s = await read(ws, 'supertonic:F1', 'b'); print(ok(s=={'kokoro':False,'supertonic':True}), 'switch to Supertonic → Kokoro unloaded:', s)
        s = await read(ws, 'bf_emma', 'c'); print(ok(s=={'kokoro':True,'supertonic':False}), 'back to Kokoro → Supertonic unloaded:', s)
        s = await read(ws, 'af_sky', 'd'); print(ok(s=={'kokoro':True,'supertonic':False}), 'same model again → nothing reloaded:', s)
async def main():
    server = asyncio.create_task(srv.main()); await asyncio.sleep(0.5)
    await client(); server.cancel()
asyncio.run(main())
