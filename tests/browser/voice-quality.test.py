"""Real voice quality: the built-in voice, with the real model on WebGPU, reads
11 fixed sentences, and each is compared with a recorded fp32 baseline.

This is the check that catches a voice that "works" but sounds wrong, as fp16
did (docs/agents/DECISIONS.md D-001). Unit tests and the fake-engine browser
test can't catch that.

    cd tests && npm run test:voice            # needs Python Playwright and WebGPU
    python browser/voice-quality.test.py --record   # re-record the baseline (see below)
    READER_BUDDY_EXTENSION=<copy> python browser/voice-quality.test.py --compare
                                    # judge a candidate model against the fp32 baseline
                                    # (add --online for an old build that downloads its voice)

The voice ships inside the extension (D-009), so its files must be in
extension/models/ (run `node tools/fetch-model.mjs` once). Chromium runs with
every network lookup blocked, which proves the built-in voice needs no
network. WAV files of every sentence go to tests/voice/out/ so a person can
listen.

Re-record the baseline (--record) only after a deliberate model change that
the user approved by listening. The baseline names the model it was made with,
and the test refuses to compare against a different one.
"""
import asyncio, base64, json, os, sys, tempfile, time, wave
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
EXT = Path(os.environ.get('READER_BUDDY_EXTENSION', TESTS.parent / 'extension')).resolve()
OUT = TESTS / 'voice' / 'out'
BASELINE = TESTS / 'fixtures' / 'voice-quality-baseline.json'
RECORD = '--record' in sys.argv
COMPARE = '--compare' in sys.argv   # compare even if the model differs from the baseline's
ONLINE = '--online' in sys.argv     # allow the network (only for old builds that download the voice)

# The sentences the November 2026 engine spike measured (spike/results)
SENTENCES = [
    'Ready.',
    'The quick brown fox jumps over the lazy dog.',
    'Reader Buddy reads web pages aloud with natural sounding voices.',
    'She sells sea shells by the sea shore, and the shells she sells are surely sea shells.',
    'In 1998, the company earned $4.5 million, which was 20 percent more than the year before.',
    'Dr. Smith said the results were, in a word, extraordinary.',
    'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.',
    'What do you think about that?',
    'The model predicts a duration for every phoneme, and those durations decide how long each word lasts.',
    'Nothing you read is sent anywhere; everything runs on your own computer.',
    'Hello world.',
]
# Tolerances. fp32 and q8 agree within 3% on loudness; the noisy fp16 voice was
# off by up to 54% (D-001).
RMS_TOLERANCE = 0.10        # loudness within ±10% of the baseline
HF_RATIO_LIMIT = 1.5        # share of energy above 7 kHz at most 1.5× the baseline
DURATION_TOLERANCE = 0.10   # length within ±10%

def ok(c): return 'OK  ' if c else 'FAIL'

# Installed once in the service worker: keep the audio of reads whose id
# starts with "vq-" instead of sending it to a tab.
CAPTURE = """() => {
  if (self.__vq) return;
  self.__vq = {};
  const real = self.sendToTab;
  self.sendToTab = (tabId, message, options) => {
    const id = message && message.requestId;
    if (typeof id === 'string' && id.startsWith('vq-')) {
      const read = self.__vq[id] ||= { chunks: [], done: false, error: null };
      if (message.action === 'audioChunk') read.chunks.push(message.chunk);
      else if (message.action === 'streamEnd') { read.done = true; read.end = performance.now(); }
      else if (message.action === 'readFailed' || message.action === 'showError') { read.error = message.message || 'failed'; read.done = true; }
      return Promise.resolve();
    }
    return real(tabId, message, options);
  };
}"""

START = """({ id, text }) => {
  self.__vq[id] = { chunks: [], done: false, error: null, start: performance.now() };
  pendingRequests.set(id, { tabId: -1, backend: browserBackend, timestamp: Date.now() });
  browserBackend.tts({ requestId: id, text, voice: 'af_bella', speed: 1 })
    .catch(e => { self.__vq[id].error = String(e); self.__vq[id].done = true; });
}"""

# Loudness, peak, length, and the share of energy above 7 kHz (a 4th-order
# Butterworth high-pass: two RBJ biquads). Broadband noise raises that share.
METRICS = """(id) => {
  const read = self.__vq[id];
  const parts = read.chunks.map(b64 => {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Int16Array(bytes.buffer);
  });
  const n = parts.reduce((s, p) => s + p.length, 0);
  const x = new Float32Array(n);
  let at = 0;
  for (const p of parts) { for (let i = 0; i < p.length; i++) x[at + i] = p[i] / 32768; at += p.length; }
  const fs = 24000, f0 = 7000, w0 = 2 * Math.PI * f0 / fs, cos = Math.cos(w0), alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha, b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = b0, a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
  const highpass = input => {
    const y = new Float32Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < input.length; i++) {
      const v = b0 * input[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = input[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
  const high = highpass(highpass(x));
  let all = 0, hi = 0, peak = 0;
  for (let i = 0; i < n; i++) { all += x[i] * x[i]; hi += high[i] * high[i]; peak = Math.max(peak, Math.abs(x[i])); }
  return { samples: n, seconds: n / fs, rms: Math.sqrt(all / Math.max(1, n)), peak, hfShare: all ? hi / all : 0,
           speed: read.end ? (n / fs) / ((read.end - read.start) / 1000) : 0, pcm: read.chunks };
}"""

def write_wav(path, chunks):
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000)
        for c in chunks: w.writeframes(base64.b64decode(c))

async def main():
    if not ONLINE and not (EXT / 'models' / 'kokoro' / 'onnx' / 'model.onnx').exists():
        print('FAIL the voice files are not in extension/models/ → run: node tools/fetch-model.mjs')
        return
    OUT.mkdir(parents=True, exist_ok=True)
    args = [f'--disable-extensions-except={EXT}', f'--load-extension={EXT}',
            '--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal']
    if not ONLINE:
        args.append('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost')   # no network at all
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='rb-voice-'), headless=True,
            channel='chromium', args=args)
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
            await sw.evaluate("chrome.storage.local.set({ engineLocation: 'browser' })")
            # (older versions had several models: then the engine says which it loaded)
            model = await sw.evaluate("(({ model: m = {}, dtype }) => ({ file: m.path || m.file || null, sha256: m.sha256 || null, dtype: dtype || m.dtype || null }))(ReaderBuddyModels)")
            await sw.evaluate("browserBackend.prepare()")
            started = time.time()
            while True:
                st = await sw.evaluate("browserBackend.engineStatus()")
                if st['state'] in ('ready', 'failed', 'unsupported') or time.time() - started > 1200:
                    break
                await asyncio.sleep(0.5)
            model['dtype'] = model['dtype'] or st.get('model')
            model['file'] = model['file'] or f"the {model['dtype']} model"
            print(ok(st['state'] == 'ready'), f"the real voice ({model['dtype']}, {model['file']}) starts on WebGPU{'' if ONLINE else ' with no network'}: {st['state']}"
                  f"{' — ' + str(st.get('error')) if st.get('error') else ''} ({time.time() - started:.0f} s)")
            if st['state'] != 'ready':
                return

            await sw.evaluate(CAPTURE)
            results = []
            for i, text in enumerate(SENTENCES):
                rid = f'vq-{i}-{int(time.time() * 1000)}'
                await sw.evaluate(START, {'id': rid, 'text': text})
                for _ in range(240):
                    if await sw.evaluate("(id) => self.__vq[id].done", rid): break
                    await asyncio.sleep(0.25)
                err = await sw.evaluate("(id) => self.__vq[id].error", rid)
                m = await sw.evaluate(METRICS, rid)
                write_wav(OUT / f'{i:02d}.wav', m.pop('pcm'))
                m.update(text=text, error=err)
                results.append(m)

            if RECORD:
                data = {'model': model, 'recorded': time.strftime('%Y-%m-%d'),
                        'note': 'fp32 baseline. Re-record only after a model change the user approved by listening (D-001).',
                        'sentences': [{k: (round(v, 5) if isinstance(v, float) else v)
                                       for k, v in r.items() if k in ('text', 'rms', 'peak', 'hfShare', 'seconds')} for r in results]}
                BASELINE.write_text(json.dumps(data, indent=1) + '\n')
                for r in results:
                    print(ok(not r['error'] and r['rms'] > 0.005), f"recorded: rms {r['rms']:.4f}  >7 kHz {r['hfShare'] * 100:.2f}%  {r['seconds']:.2f} s  {r['text'][:40]}")
                print(f'baseline written to {BASELINE.relative_to(TESTS)}; listen to {OUT.relative_to(TESTS)}/*.wav')
                return

            base = json.loads(BASELINE.read_text())
            same = base['model']['sha256'] == model['sha256']
            if COMPARE and not same:
                print(f"comparing {model['dtype']} ({model['file']}) against the {base['model']['dtype']} baseline ({base['model']['file']})")
            else:
                print(ok(same), f"the baseline was recorded with this model ({base['model']['file']}, {base['recorded']})",
                      '' if same else '→ a different model: judge it with --compare and by listening; re-record only if the user approves (D-001)')
                if not same:
                    return
            for r, b in zip(results, base['sentences']):
                loud = abs(r['rms'] / b['rms'] - 1)
                hf = r['hfShare'] / b['hfShare'] if b['hfShare'] else 0
                dur = abs(r['seconds'] / b['seconds'] - 1)
                good = not r['error'] and loud <= RMS_TOLERANCE and hf <= HF_RATIO_LIMIT and dur <= DURATION_TOLERANCE
                print(ok(good), f"{r['text'][:44]:44s} loudness {r['rms'] / b['rms']:.2f}×  >7 kHz {hf:.2f}×  length {r['seconds'] / b['seconds']:.2f}×  {r['speed']:.1f}× real time"
                      f"{'  error: ' + r['error'] if r['error'] else ''}")
            total = sum(r['seconds'] for r in results) / sum(r['seconds'] / r['speed'] for r in results if r['speed'])
            print(f'synthesis speed overall: {total:.1f}× real time (fp32 on the reference Mac: about 6×)')
            print(f'WAV files: {OUT.relative_to(TESTS)}/00.wav … {len(SENTENCES) - 1:02d}.wav')
        finally:
            await ctx.close()

asyncio.run(main())
