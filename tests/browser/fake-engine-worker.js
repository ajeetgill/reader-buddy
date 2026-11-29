// Stand-in for extension/js/engine/engine-worker.js in the real-browser test:
// the same messages and the real chunking and streaming code, but a tone
// instead of the Kokoro model (so nothing is downloaded).
import { streamRead } from './stream.js';

const engine = {
  id: 'kokoro', name: 'Kokoro', sampleRate: 24000, exactTimings: true,
  effectiveSpeed: (s) => Math.max(0.5, Math.min(4, Number(s) || 1)),
  async *synthesize(sentence) {
    const words = sentence.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
    const audio = new Float32Array(Math.round(24000 * 0.3 * Math.max(1, words.length)));
    for (let i = 0; i < audio.length; i++) audio[i] = 0.05 * Math.sin(i / 20);
    yield { audio, words: words.map((text, i) => ({ text, start: 0.3 * i, end: 0.3 * (i + 1) })) };
  }
};
const cancelled = new Set();
let status = { state: 'idle', loaded: 0, total: 0, error: null };
const setStatus = (change) => { status = { ...status, ...change }; self.postMessage({ type: 'engine_status', ...status }); };
let queue = Promise.resolve();
let loading;

function prepare() {
  loading ??= (async () => {
    setStatus({ state: 'downloading', loaded: 50, total: 100 });
    await new Promise(resolve => setTimeout(resolve, 500));
    setStatus({ state: 'ready', loaded: 100, total: 100 });
  })();
  return loading;
}

self.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type === 'cancel') for (const id of msg.requestIds || []) cancelled.add(id);
  if (msg.type === 'get_status') self.postMessage({ type: 'engine_status', ...status });
  if (msg.type === 'prepare') prepare();
  if (msg.type === 'tts') {
    const run = async () => {
      if (!loading || msg.modelPolicy?.voiceRemoved) {
        self.postMessage({ type: 'error', requestId: msg.requestId, error: 'Open Voice engine settings and choose Download now.' });
        return;
      }
      await loading;
      await streamRead(msg, engine, (m) => self.postMessage(m), () => cancelled.has(msg.requestId));
    };
    queue = queue.then(run, run);
  }
};
self.postMessage({ type: 'engine_status', ...status });
