// offscreen.js — the hidden page that hosts the built-in voice engine.
//
// A service worker can't run the model itself (no WebGPU there, and it is
// stopped when idle), so the model lives in a worker started from this
// offscreen document. This file only passes messages between the two.

let worker;
let port = null;
const waiting = [];   // messages from the worker while the service worker is restarting

function startWorker() {
  const instance = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
  instance.onmessage = (event) => send(event.data);
  instance.onerror = (event) => {
    instance.terminate();
    worker = null;
    send({ type: 'engine_status', state: 'failed', loaded: 0, total: 0,
      error: event.message || 'The voice engine stopped unexpectedly' });
  };
  worker = instance;
}

function connect(reconnecting = false) {
  port = chrome.runtime.connect({ name: 'reader-buddy-engine' });
  port.onMessage.addListener((message) => {
    if (!worker && (message.type === 'prepare' || message.type === 'tts')) startWorker();
    worker?.postMessage(message);
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    port = null;
    // The service worker was stopped or restarted: connecting again wakes it
    setTimeout(() => connect(true), 250);
  });
  while (waiting.length && port) send(waiting.shift());
  if (reconnecting) worker?.postMessage({ type: 'get_status' });
}

function send(message) {
  if (!port) { waiting.push(message); return; }
  try { port.postMessage(message); }
  catch { waiting.push(message); }
}

startWorker();
connect();
