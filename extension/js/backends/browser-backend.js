// browser-backend.js — the built-in voice as a backend.
//
// The model runs in a worker inside an offscreen document (js/engine/). This
// backend opens that document when it is first needed and passes read requests
// to it; the engine answers with the same stream messages the local server
// sends. Nothing has to be installed.
//
// Loaded by the service worker (background_streaming.js) with importScripts.

const ENGINE_PORT_NAME = 'reader-buddy-engine';
const ENGINE_DOCUMENT = 'offscreen.html';

// Kept in step with VOICES in js/engine/kokoro.js
const BROWSER_VOICES = [
  ['af_bella', 'Bella (American Female)'],
  ['af_nicole', 'Nicole (American Female)'],
  ['af_sarah', 'Sarah (American Female)'],
  ['af_sky', 'Sky (American Female)'],
  ['af_heart', 'Heart (American Female)'],
  ['am_adam', 'Adam (American Male)'],
  ['am_michael', 'Michael (American Male)'],
  ['bf_emma', 'Emma (British Female)'],
  ['bf_isabella', 'Isabella (British Female)'],
  ['bm_george', 'George (British Male)'],
  ['bm_lewis', 'Lewis (British Male)'],
].map(([id, name]) => ({ id, name, engine: 'kokoro', engineName: 'Kokoro', exactTimings: true, minSpeed: 0.5, maxSpeed: 4.0 }));

// hooks:
//   onEvent(message)        a stream message from the engine
//   onEngineStatus(status)  { state, loaded, total, error } whenever it changes
function createBrowserBackend(hooks) {
  let port = null;
  let opening = null;       // the offscreen document being created
  const portWaiters = new Set();
  const queuedReads = new Set();
  let engineStatus = { state: 'idle', loaded: 0, total: 0, error: null };

  chrome.runtime.onConnect.addListener((p) => {
    if (p.name !== ENGINE_PORT_NAME) return;
    port = p;
    p.onMessage.addListener((message) => {
      if (message && message.type === 'engine_status') {
        const { type, ...status } = message;
        engineStatus = status;
        if (hooks.onEngineStatus) hooks.onEngineStatus(engineStatus);
        return;
      }
      hooks.onEvent(message);
    });
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port !== p) return;
      port = null;
      hooks.onDisconnect?.();
    });
    for (const ready of portWaiters) ready(p);
    portWaiters.clear();
  });

  async function hasDocument() {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    return contexts.length > 0;
  }

  // The port to the engine, opening the offscreen document if it isn't there
  async function enginePort() {
    if (port) return port;
    if (!opening) {
      opening = (async () => {
        if (!(await hasDocument())) {
          await chrome.offscreen.createDocument({
            url: ENGINE_DOCUMENT,
            reasons: ['WORKERS'],
            justification: 'Runs the text-to-speech voice model in a worker, on this computer.'
          });
        }
      })().finally(() => { opening = null; });
    }
    await opening;
    if (port) return port;
    return new Promise((resolve, reject) => {
      const ready = (p) => { clearTimeout(timer); resolve(p); };
      const timer = setTimeout(() => {
        portWaiters.delete(ready);
        reject(new Error('The voice engine did not start'));
      }, 15000);
      portWaiters.add(ready);
    });
  }

  async function post(message) {
    (await enginePort()).postMessage(message);
  }

  return {
    id: 'browser',
    name: 'Built-in voice',

    start() {},
    restart() {},
    stop() {},
    keepAlive() {},

    // It can take a read at any time (the model loads on the first one),
    // unless this browser turned out not to support it
    isReady() { return engineStatus.state !== 'unsupported'; },

    // Send a read request; rejects if the engine can't be reached
    async tts(request) {
      const { requestId } = request;
      queuedReads.add(requestId);
      try {
        const connectedPort = await enginePort();
        if (queuedReads.delete(requestId)) connectedPort.postMessage({ type: 'tts', ...request });
      } finally {
        queuedReads.delete(requestId);
      }
    },

    cancel(requestIds) {
      const sentIds = requestIds.filter(id => !queuedReads.delete(id));
      if (!sentIds.length || !port) return;
      try { port.postMessage({ type: 'cancel', requestIds: sentIds }); } catch {}
    },

    getVoices() { return Promise.resolve(BROWSER_VOICES); },

    // Start downloading / loading the model before the first read
    prepare() { return post({ type: 'prepare' }).catch(() => {}); },

    // Close the engine and free the model (the next read starts it again)
    async unload() {
      queuedReads.clear();
      port = null;
      hooks.onDisconnect?.();
      try { if (await hasDocument()) await chrome.offscreen.closeDocument(); } catch {}
      engineStatus = { state: 'idle', loaded: 0, total: 0, error: null };
      if (hooks.onEngineStatus) hooks.onEngineStatus(engineStatus);
    },

    engineStatus() { return engineStatus; },

    async status() {
      const ok = engineStatus.state !== 'unsupported' && engineStatus.state !== 'failed';
      return { status: ok ? 'ok' : 'error', engine: engineStatus, error: engineStatus.error || undefined };
    }
  };
}
