import os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'fakes'))        # stand-in voice models, no downloads
sys.path.insert(0, os.path.join(HERE, '..', '..', 'backend'))
import asyncio, base64, json
import numpy as np
import kokoro, supertonic
import server_streaming as srv
from engines.supertonic_engine import SENTENCE_PAUSE_SECONDS
srv.LAST_ENGINE_FILE = os.path.join(tempfile.mkdtemp(), '.last_engine')  # never touch the real one

srv.app.run = lambda *a, **k: None
import websockets
ok = lambda c: 'OK  ' if c else 'FAIL'

async def recv_until(ws, types, timeout=30):
    out = []
    while True:
        m = json.loads(await asyncio.wait_for(ws.recv(), timeout)); out.append(m)
        if m['type'] in types: return out

async def client():
    async with websockets.connect("ws://localhost:8001", max_size=None) as ws:
        hello = json.loads(await ws.recv())
        print(ok('engines' in hello['features']), 'server advertises engines:', hello['features'])

        await ws.send(json.dumps({'type': 'get_voices'}))
        v = json.loads(await ws.recv())['voices']
        ids = [x['id'] for x in v]
        print(ok(len(v) == 21 and 'af_bella' in ids and 'supertonic:F2' in ids), f'{len(v)} voices; e.g.', ids[0], ids[-1],
              '| groups:', sorted({x["engineName"] for x in v}))
        st = [x for x in v if x['engine']=='supertonic'][0]
        print(ok(not st['exactTimings'] and st['maxSpeed'] == 1.9), 'Supertonic flagged estimated timings, max speed', st['maxSpeed'])

        # --- Supertonic, French page, speed 3x (above its max)
        text = "Bonjour à tous. M. Dupont est arrivé hier soir! Nous avons parlé longtemps de la ville. Fin du texte"
        await ws.send(json.dumps({'type':'tts','text':text,'voice':'supertonic:F2','speed':3,'lang':'fr-CA','requestId':'s1','streaming':True}))
        msgs = await recv_until(ws, {'stream_end','error'})
        start = [m for m in msgs if m['type']=='stream_start'][0]
        chunks = [m for m in msgs if m['type']=='audio_chunk']
        print(ok(start['engine']=='supertonic' and start['timing']=='estimated' and start['effectiveSpeed']==1.9 and start['sampleRate']==24000),
              'stream_start:', {k: start[k] for k in ('engineName','timing','speed','effectiveSpeed','sampleRate')})
        synths = [c for c in supertonic.CALLS if c[0]=='synth' and c[4] != 'Ready.']
        print(ok(all(c[1]=='fr' for c in synths) and all(abs(c[2]-1.995)<1e-6 for c in synths)), 'Supertonic got lang', synths[0][1], 'speed', synths[0][2])
        print(ok(len(synths)==4), 'one call per sentence (French rules kept "M. Dupont" together):', [c[4] for c in synths])
        # 44.1k -> 24k: expected samples per sentence
        source_rate, output_rate = 44100, 24000
        expected_samples = [
            round((int(0.12 * source_rate) + int(0.06 * len(sentence) / 1.995 * source_rate)
                   + int(0.2 * source_rate) + int(SENTENCE_PAUSE_SECONDS * source_rate))
                  * output_rate / source_rate)
            for sentence in srv.split_into_sentences(text, 'fr')
        ]
        print(ok([c['samples'] for c in chunks] == expected_samples
                 and all(len(base64.b64decode(c['chunk'])) == 2 * c['samples'] for c in chunks)),
              'each Supertonic chunk reports and contains the expected number of 24 kHz PCM samples',
              [c['samples'] for c in chunks], 'expected', expected_samples)
        words, off = [], 0.0
        for c in chunks:     # each chunk's timings start at 0: add the chunk's start
            words += [{**w, 'start': round(w['start'] + off, 3), 'end': round(w['end'] + off, 3)} for w in c['words']]
            off += c['samples'] / 24000
        total_s = sum(c['samples'] for c in chunks)/24000
        print(ok(len(words)==len(text.split())), f'{len(words)} estimated word timings for {len(text.split())} words; audio {total_s:.2f}s at 24 kHz')
        starts=[w['start'] for w in words]
        print(ok(starts==sorted(starts) and words[0]['start']>=0.1), f'timings in order; first word starts at {words[0]["start"]}s (after the model\'s leading silence)')
        print('   first words:', [(w['text'], w['start'], w['end']) for w in words[:4]])

        # --- Kokoro unchanged, plain old voice id
        kokoro.LOG.clear()
        await ws.send(json.dumps({'type':'tts','text':'Hello there. This is Kokoro.','voice':'af_bella','speed':1,'requestId':'k1','streaming':True}))
        msgs = await recv_until(ws, {'stream_end','error'})
        start = [m for m in msgs if m['type']=='stream_start'][0]
        w = [x for m in msgs if m['type']=='audio_chunk' for x in m['words']]
        print(ok(start['engine']=='kokoro' and start['timing']=='exact' and len(w)==5), 'Kokoro via old id "af_bella": exact timings,', len(w), 'words')

        # --- unknown engine falls back
        await ws.send(json.dumps({'type':'tts','text':'Fallback test here.','voice':'pocket:alba','speed':1,'requestId':'u1','streaming':True}))
        msgs = await recv_until(ws, {'stream_end','error'})
        print(ok([m for m in msgs if m['type']=='stream_start'][0]['engine']=='kokoro'), 'unknown engine "pocket:alba" falls back to Kokoro')

        # --- cancel a Supertonic read
        long = ' '.join(f'Phrase numéro {i} pour le test.' for i in range(30))
        n0 = len([c for c in supertonic.CALLS if c[0]=='synth'])
        await ws.send(json.dumps({'type':'tts','text':long,'voice':'supertonic:M1','speed':1,'lang':'fr','requestId':'c1','streaming':True}))
        await asyncio.sleep(0.9)
        await ws.send(json.dumps({'type':'cancel','requestIds':['c1']}))
        msgs = await recv_until(ws, {'stream_cancelled','stream_end'})
        await asyncio.sleep(0.6)
        n = len([c for c in supertonic.CALLS if c[0]=='synth']) - n0
        print(ok(msgs[-1]['type']=='stream_cancelled' and n < 10), f'cancel stopped Supertonic after {n} of 30 sentences')

    # model kwarg: was 'supertonic-3' requested?
    inits = [c for c in supertonic.CALLS if c[0]=='init']
    print(ok(inits and inits[0][1]=='supertonic-3'), 'Supertonic loaded with model', inits[0][1])

async def main():
    server = asyncio.create_task(srv.main()); await asyncio.sleep(0.5)
    await client(); server.cancel()
asyncio.run(main())

# resampler check
from engines.base import resample
sr=44100; t=np.arange(sr)/sr; x=(0.5*np.sin(2*np.pi*1000*t)).astype(np.float32)
y=resample(x, 44100, 24000)
f=np.argmax(np.abs(np.fft.rfft(y)))*24000/len(y)
print(ok(len(y)==24000 and abs(f-1000)<1 and abs(np.max(np.abs(y[1000:-1000]))-0.5)<0.02), f'resample 44.1k→24k: {len(y)} samples, tone at {f:.0f} Hz, amplitude {np.max(np.abs(y[1000:-1000])):.3f}')
