// engine-worker.js — the built-in voice engine.
//
// A worker inside the extension's offscreen document. It owns the model,
// takes read requests from the service worker (relayed by offscreen.js) and
// answers with the same messages the local server sends.
//
//   in:  { type: 'tts', requestId, text, voice, speed, lang }
//        { type: 'cancel', requestIds }
//        { type: 'prepare' }            start the model before the first read
//        { type: 'get_status' }
//   out: stream_start / audio_chunk / stream_end / stream_cancelled / error
//        { type: 'engine_status', state, loaded, total, error }
//          state: 'idle' | 'starting' | 'ready' | 'unsupported' | 'failed'
//
// The model's files ship inside the extension (D-009), so starting it reads
// them from the package: nothing is downloaded.

import './model-catalog.js';
import { KokoroEngine, UnsupportedError, SAMPLE_RATE, effectiveSpeed } from './kokoro.js';
import { streamRead } from './stream.js';

const kokoro = new KokoroEngine();
const engine = {
  id: 'kokoro',
  name: 'Kokoro',
  sampleRate: SAMPLE_RATE,
  exactTimings: true,
  effectiveSpeed,
  synthesize: (sentence, voice, speed) => kokoro.synthesize(sentence, voice, speed)
};

let status = { state: 'idle', loaded: 0, total: 0, error: null };
let loading = null;
const cancelled = new Set();
let queue = Promise.resolve();   // one read at a time, in the order they arrive

function setStatus(change) {
  status = { ...status, ...change };
  self.postMessage({ type: 'engine_status', ...status });
}

// Start the model. Reads and 'prepare' both call this, so pressing Play
// always works: it starts the voice if it isn't running yet.
function ensureLoaded() {
  if (loading) return loading;
  if (status.state === 'unsupported') return Promise.reject(new UnsupportedError(status.error));
  if (status.state === 'ready') return Promise.resolve();
  loading = loadVoice().finally(() => { loading = null; });
  return loading;
}

async function loadVoice() {
  setStatus({ state: 'starting', error: null });
  try {
    await kokoro.load(setStatus);
    setStatus({ state: 'ready', error: null });
    const { startMs, warmupMs } = kokoro.timings;
    console.info(`[Reader Buddy] voice started in ${((startMs + warmupMs) / 1000).toFixed(1)} s`);
  } catch (e) {
    const message = e && e.message || String(e);
    setStatus({ state: e instanceof UnsupportedError ? 'unsupported' : 'failed', error: message });
    throw e;
  }
}

function read(request) {
  const run = async () => {
    const id = request.requestId;
    if (cancelled.delete(id)) {
      self.postMessage({ type: 'stream_cancelled', requestId: id });
      return;
    }
    try {
      await ensureLoaded();
    } catch (e) {
      const error = e instanceof UnsupportedError
        ? 'This browser can\'t run the built-in voice (it needs WebGPU). You can use the Reader Buddy local server instead.'
        : `The built-in voice couldn't start: ${e && e.message || e}`;
      self.postMessage({ type: 'error', requestId: id, error, reason: e instanceof UnsupportedError ? 'unsupported' : 'failed' });
      return;
    }
    await streamRead(request, engine, (m) => self.postMessage(m), () => cancelled.has(id));
    cancelled.delete(id);
  };
  queue = queue.then(run, run);
}

self.onmessage = (event) => {
  const msg = event.data || {};
  switch (msg.type) {
    case 'tts':
      read(msg);
      break;
    case 'cancel':
      for (const id of msg.requestIds || []) cancelled.add(id);
      break;
    case 'prepare':
      ensureLoaded().catch(() => {});
      break;
    case 'get_status':
      self.postMessage({ type: 'engine_status', ...status });
      break;
  }
};

self.postMessage({ type: 'engine_status', ...status });
