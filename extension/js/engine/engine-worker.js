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

import { KokoroEngine, UnsupportedError, CompatibleVoiceError, VoiceSetupRequiredError,
  SAMPLE_RATE, effectiveSpeed } from './kokoro.js';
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

function ensureLoaded(policy = {}, allowDownload = false) {
  if (loading) {
    if (!allowDownload) return loading;
    return loading.catch(error => {
      if (!(error instanceof VoiceSetupRequiredError)) throw error;
      return ensureLoaded(policy, true);
    });
  }
  if (status.state === 'unsupported') return Promise.reject(new UnsupportedError(status.error));
  if (status.state === 'ready') return Promise.resolve();
  loading = loadVoice(policy, allowDownload).finally(() => { loading = null; });
  return loading;
}

async function loadVoice(policy, allowDownload) {
  const previous = status;
  setStatus({ state: 'checking', model: null, loaded: 0, total: 0, etaSeconds: null,
    saved: undefined, error: null, retryable: false, needsCompatibleVoice: false });
  try {
    await kokoro.load(policy, setStatus, allowDownload);
    setStatus({ state: 'ready', error: null });
  } catch (e) {
    if (e instanceof VoiceSetupRequiredError) {
      status = previous;
      setStatus(status);
      throw e;
    }
    const message = e && e.message || String(e);
    setStatus({ state: e instanceof UnsupportedError ? 'unsupported' : 'failed', error: message,
      needsCompatibleVoice: e instanceof CompatibleVoiceError, retryable: e.retryable === true });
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
      if (request.modelPolicy?.voiceRemoved) throw new VoiceSetupRequiredError();
      await ensureLoaded(request.modelPolicy);
    } catch (e) {
      const error = e instanceof UnsupportedError
        ? 'This browser can\'t run the built-in voice (it needs WebGPU). You can use the Reader Buddy local server instead.'
        : e instanceof VoiceSetupRequiredError ? e.message : `The built-in voice couldn't start: ${e && e.message || e}`;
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
      ensureLoaded(msg.modelPolicy, true).catch(() => {});
      break;
    case 'get_status':
      self.postMessage({ type: 'engine_status', ...status });
      break;
  }
};

self.postMessage({ type: 'engine_status', ...status });
