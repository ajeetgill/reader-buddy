// engine-worker.js — the built-in voice engine.
//
// A worker inside the extension's offscreen document. It owns the model,
// takes read requests from the service worker (relayed by offscreen.js) and
// answers with the same messages the local server sends.
//
//   in:  { type: 'tts', requestId, text, voice, speed, lang }
//        { type: 'cancel', requestIds }
//        { type: 'prepare' }            start downloading / loading the model
//        { type: 'get_status' }
//   out: stream_start / audio_chunk / stream_end / stream_cancelled / error
//        { type: 'engine_status', state, loaded, total, error }
//          state: 'idle' | 'checking' | 'downloading' | 'starting' | 'ready' | 'unsupported' | 'failed'

import './model-catalog.js';
import { KokoroEngine, UnsupportedError, SAMPLE_RATE, effectiveSpeed } from './kokoro.js';
import { streamRead } from './stream.js';
import { loadWithRetry } from './setup-retry.js';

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

// Download (if needed) and start the model. Reads and 'prepare' both call
// this, so pressing Play always starts or joins the download (AGENTS.md I5).
function ensureLoaded() {
  if (loading) return loading;
  if (status.state === 'unsupported') return Promise.reject(new UnsupportedError(status.error));
  if (status.state === 'ready') return Promise.resolve();
  loading = loadVoice().finally(() => { loading = null; });
  return loading;
}

async function loadVoice() {
  setStatus({ state: 'checking', model: null, loaded: 0, total: 0, etaSeconds: null,
    saved: undefined, error: null, retryable: false, retryInSeconds: null, timings: null });
  try {
    // An interrupted download resumes by itself after a short wait (D-003)
    await loadWithRetry(() => kokoro.load(setStatus), setStatus);
    setStatus({ state: 'ready', error: null, retryInSeconds: null, timings: kokoro.timings });
    console.info(`[Reader Buddy] voice setup: ${ReaderBuddyModels.setupSummary(kokoro.timings)}`);
  } catch (e) {
    const message = e && e.message || String(e);
    setStatus({ state: e instanceof UnsupportedError ? 'unsupported' : 'failed', error: message,
      retryable: e.retryable === true, retryInSeconds: null });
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
