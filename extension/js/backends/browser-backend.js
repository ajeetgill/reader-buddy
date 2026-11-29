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
  let generation = 0;
  let replaceUnconnectedDocument = false;
  const portWaiters = new Set();
  const queuedReads = new Set();
  let engineStatus = { state: 'idle', loaded: 0, total: 0, error: null };

  function setEngineStatus(status) {
    engineStatus = status;
    hooks.onEngineStatus?.(status);
  }

  function reportStartFailure(error) {
    setEngineStatus({ state: 'failed', loaded: 0, total: 0, retryable: true,
      error: error.message || String(error) });
  }

  chrome.runtime.onConnect.addListener((p) => {
    if (p.name !== ENGINE_PORT_NAME) return;
    port = p;
    replaceUnconnectedDocument = false;
    p.onMessage.addListener((message) => {
      if (port !== p) return;
      if (message && message.type === 'engine_status') {
        const { type, ...status } = message;
        setEngineStatus(status);
        return;
      }
      hooks.onEvent(message);
    });
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port !== p) return;
      port = null;
      if (['checking', 'starting', 'downloading'].includes(engineStatus.state)) {
        reportStartFailure(new Error('The voice engine disconnected while starting'));
      }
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
        if (await hasDocument()) {
          if (!replaceUnconnectedDocument || port) return;
          await chrome.offscreen.closeDocument();
        }
        replaceUnconnectedDocument = false;
        await chrome.offscreen.createDocument({
          url: ENGINE_DOCUMENT,
          reasons: ['WORKERS'],
          justification: 'Runs the text-to-speech voice model in a worker, on this computer.'
        });
      })().finally(() => { opening = null; });
    }
    await opening;
    if (port) return port;
    return new Promise((resolve, reject) => {
      const ready = (p) => { clearTimeout(timer); resolve(p); };
      const timer = setTimeout(() => {
        portWaiters.delete(ready);
        replaceUnconnectedDocument = true;
        reject(new Error('The voice engine did not start'));
      }, 15000);
      portWaiters.add(ready);
    });
  }

  return {
    id: 'browser',
    name: 'Built-in voice',

    start() {},
    restart() {},
    stop() {},
    keepAlive() {},

    // A read can join setup unless this browser lacks WebGPU.
    isReady() { return engineStatus.state !== 'unsupported'; },

    // Send a read request; rejects if the engine can't be reached
    async tts(request) {
      const { requestId } = request;
      queuedReads.add(requestId);
      try {
        const [connectedPort, modelPolicy] = await Promise.all([enginePort(), hooks.modelPolicy()]);
        if (queuedReads.delete(requestId)) connectedPort.postMessage({ type: 'tts', ...request, modelPolicy });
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
    async prepare(canPrepare = () => true) {
      const canStart = () => ['idle', 'failed'].includes(engineStatus.state);
      if (!canStart()) return;
      const currentGeneration = generation;
      try {
        const connectedPort = await enginePort();
        const modelPolicy = await hooks.modelPolicy();
        if (!(await canPrepare()) || !canStart() || currentGeneration !== generation) return;
        connectedPort.postMessage({ type: 'prepare', modelPolicy });
        setEngineStatus({ state: 'checking', loaded: 0, total: 0, error: null });
      } catch (error) {
        if (currentGeneration === generation) reportStartFailure(error);
      }
    },

    // Close the engine and release the initialized model.
    async unload() {
      generation++;
      queuedReads.clear();
      port = null;
      await opening?.catch(() => {});
      port = null;
      hooks.onDisconnect?.();
      try { if (await hasDocument()) await chrome.offscreen.closeDocument(); } catch {}
      setEngineStatus({ state: 'idle', loaded: 0, total: 0, error: null });
    },

    engineStatus() { return engineStatus; },

    async status() {
      const ok = engineStatus.state !== 'unsupported' && engineStatus.state !== 'failed';
      return { status: ok ? 'ok' : 'error', engine: engineStatus, error: engineStatus.error || undefined };
    }
  };
}
