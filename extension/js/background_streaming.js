// Background service worker for Reader Buddy with streaming support
// Handles communication between content scripts, popup, and the voice backend

// Voice backends: each turns a read request into stream_start / audio_chunk /
// stream_end messages. See js/backends/.
if (typeof importScripts === 'function') {
  importScripts('engine/model-catalog.js', 'backends/server-backend.js', 'backends/browser-backend.js',
    'backends/system-backend.js');
}

let voiceRemoval = null;

// Settings an earlier version stored for its fp16 voice (D-001); removed at startup
const OBSOLETE_VOICE_KEYS = ['voiceFP16FailedRevision', 'voiceFP32ApprovedRevision'];

let pendingRequests = new Map(); // Track pending TTS requests
let streamingSessions = new Map(); // Track active streaming sessions

// ---- Reader page (reader.html: PDF / Word files) ----
// Extension pages don't run content scripts, so the reader page gets its
// messages through the runtime, tagged with its tab id. Web tabs are sent
// messages exactly as before.
const READER_URL = chrome.runtime.getURL('reader.html');
const readerTabs = new Set();
chrome.storage.session?.get('readerTabs').then(({ readerTabs: saved }) => {
  (saved || []).forEach(id => readerTabs.add(id)); // survive service worker restarts
}).catch(() => {});

function isReaderUrl(url) {
  return typeof url === 'string' && url.startsWith(READER_URL);
}

function rememberReaderTab(tabId) {
  if (tabId == null || readerTabs.has(tabId)) return;
  readerTabs.add(tabId);
  chrome.storage.session?.set({ readerTabs: [...readerTabs] }).catch(() => {});
}

function forgetReaderTab(tabId) {
  if (!readerTabs.delete(tabId)) return;
  chrome.storage.session?.set({ readerTabs: [...readerTabs] }).catch(() => {});
}

// Send a message to a tab: web tabs via tabs.sendMessage (unchanged), reader tabs via the runtime
function sendToTab(tabId, message, options) {
  if (readerTabs.has(tabId)) {
    return chrome.runtime.sendMessage({ ...message, readerTabId: tabId }).catch(() => {});
  }
  return options ? chrome.tabs.sendMessage(tabId, message, options) : chrome.tabs.sendMessage(tabId, message);
}

// Tell every tab (web and reader) something
function broadcast(message) {
  chrome.tabs.query({}, (tabs) => {
    tabs.forEach(tab => {
      if (!readerTabs.has(tab.id)) chrome.tabs.sendMessage(tab.id, message).catch(() => {});
    });
  });
  if (readerTabs.size) chrome.runtime.sendMessage({ ...message, readerTabId: '*' }).catch(() => {});
}

function looksLikePdf(url) {
  return /\.pdf($|[?#])/i.test(url || '');
}

// Open a file URL in the reader page (in the same tab) and start reading
// Opens in a new tab next to the original, so the original page stays as it was
async function openReader(tabId, src) {
  const url = `${READER_URL}?src=${encodeURIComponent(src)}&autoplay=1`;
  if (tabId == null) return chrome.tabs.create({ url });
  try {
    const tab = await chrome.tabs.get(tabId);
    return await chrome.tabs.create({ url, index: tab.index + 1, windowId: tab.windowId, openerTabId: tabId });
  } catch (e) {
    return chrome.tabs.create({ url });
  }
}

// "Read this page": reader tabs and web pages handle it; a PDF tab without a
// content script (e.g. a file:// PDF) is opened in the reader directly
function readPageInTab(tab) {
  if (!tab || tab.id == null) return;
  if (isReaderUrl(tab.url)) rememberReaderTab(tab.id);
  if (readerTabs.has(tab.id)) {
    sendToTab(tab.id, { action: 'readPage' });
    return;
  }
  chrome.tabs.sendMessage(tab.id, { action: 'readPage' }).catch(() => {
    if (looksLikePdf(tab.url)) openReader(tab.id, tab.url);
  });
}

// The popup's on/off switch: while off, don't look for the server at all
let extensionOn = true;

// Where the voice runs (Options → "Voice engine runs"):
//   'auto'     the local server when it is running, otherwise the built-in voice
//   'browser'  always the built-in voice; never look for the server
//   'server'   always the local server
let engineLocation = 'auto';
const ENGINE_LOCATIONS = ['auto', 'browser', 'server'];

const serverBackend = createServerBackend({
  isEnabled: () => extensionOn && engineLocation !== 'browser',
  onEvent: handleBackendEvent,
  onConnection(connected, wasConnected) {
    if (connected) {
      broadcast({ action: 'connectionStatus', connected: true, backend: 'server' });
      return;
    }
    for (const [requestId, request] of pendingRequests) {
      if (request.backend === serverBackend) {
        handleErrorResponse({
          requestId,
          error: engineLocation === 'auto'
            ? 'The local server stopped. Press play again to use the built-in voice.'
            : 'Lost connection to the Reader Buddy server. Check that it is still running.'
        });
      }
    }
    if (wasConnected) {
      const backend = activeBackend();
      broadcast({ action: 'connectionStatus', connected: backend.isReady(), backend: backend.id });
    }
  },
  onUnreachable() {
    // Only worth saying when the server is the only way to read
    if (engineLocation === 'server') broadcast({ action: 'connectionFailed', maxAttemptsReached: true });
  }
});

const browserBackend = createBrowserBackend({
  onEvent: handleBackendEvent,
  onEngineStatus(status) {
    // Settings shows where the last setup's time went (D-003)
    if (status.state === 'ready' && status.timings) {
      chrome.storage.local.set({ voiceSetupTimings: status.timings }).catch(() => {});
    }
    // Tabs reading with this computer's voice show how the download is going,
    // and offer to switch when it's ready (D-004)
    for (const [requestId, request] of pendingRequests) {
      if (request.backend === systemBackend) {
        sendToTab(request.tabId, { action: 'naturalVoiceStatus', requestId, ...naturalVoiceProgress(status) }).catch(() => {});
      }
    }
    for (const [requestId, request] of pendingRequests) {
      if (request.backend === browserBackend && !streamingSessions.has(requestId)) {
        sendBrowserProgress(request.tabId, requestId, status);
      }
    }
  },
  onDisconnect() {
    for (const [requestId, request] of pendingRequests) {
      if (request.backend === browserBackend) {
        handleErrorResponse({ requestId, error: 'The built-in voice stopped. Press play to try again.' });
      }
    }
  }
});

// This computer's own voice, read with while the built-in voice downloads (D-004)
const systemBackend = createSystemBackend({ onEvent: handleBackendEvent });

function naturalVoiceProgress(status = browserBackend.engineStatus()) {
  const { state, loaded, total, etaSeconds, retryInSeconds, error } = status;
  return { state, loaded, total, etaSeconds, retryInSeconds, error };
}

// The computer's voice to read with while the built-in voice downloads, or
// null to wait for the built-in voice
async function systemFallbackVoice(request) {
  const { systemVoiceFallback } = await chrome.storage.local.get('systemVoiceFallback');
  if (systemVoiceFallback === false) return null;   // Settings: wait for the natural voice
  // Already downloaded, so it's only starting (a second or two): wait for it
  if (await ReaderBuddyModels.isDownloaded().catch(() => true)) return null;
  return systemBackend.voiceFor(request.lang).catch(() => null);
}

// Relay this computer's voice's progress to the tab reading with it
function handleSystemSpeech(data) {
  const read = pendingRequests.get(data.requestId);
  if (!read || read.backend !== systemBackend) return;
  sendToTab(read.tabId, { action: 'systemSpeech', requestId: data.requestId, event: data.event,
    charIndex: data.charIndex, error: data.error }).catch(() => {});
  if (SYSTEM_SPEECH_DONE.includes(data.event)) pendingRequests.delete(data.requestId);
}

function sendBrowserProgress(tabId, requestId, status) {
  sendToTab(tabId, { action: 'engineStatus', requestId, ...status }).catch(() => {});
}

// The backend that handles new reads
function activeBackend() {
  if (engineLocation === 'server') return serverBackend;
  if (engineLocation === 'browser') return browserBackend;
  return serverBackend.isReady() ? serverBackend : browserBackend;
}

function applyEngineLocation(value) {
  engineLocation = ENGINE_LOCATIONS.includes(value) ? value : 'auto';
  if (!extensionOn || engineLocation === 'browser') serverBackend.stop();
  else serverBackend.restart();
}

chrome.storage.local.get(['readerBuddyEnabled', 'engineLocation']).then(({ readerBuddyEnabled, engineLocation: saved }) => {
  extensionOn = readerBuddyEnabled !== false;
  applyEngineLocation(saved);   // starts looking for the server, unless the setting says not to
}).catch(() => applyEngineLocation('auto'));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.engineLocation) applyEngineLocation(changes.engineLocation.newValue);
  if (changes.readerBuddyEnabled) {
    extensionOn = changes.readerBuddyEnabled.newValue !== false;
    if (extensionOn && engineLocation !== 'browser') serverBackend.restart();
    else serverBackend.stop();
  }
  if ((changes.engineLocation || changes.readerBuddyEnabled) && extensionOn && engineLocation !== 'server') {
    prepareBuiltInVoice('voice settings changed');
  }
});

// A stream message from a backend (the same shapes whichever backend sent it)
function handleBackendEvent(data) {
  switch (data.type) {
    case 'stream_start':
      handleStreamStart(data);
      break;

    case 'audio_chunk':
      handleAudioChunk(data);
      break;

    case 'stream_end':
      handleStreamEnd(data);
      break;

    case 'audio':
      handleAudioResponse(data);
      break;

    case 'error':
      handleErrorResponse(data);
      break;

    case 'system_speech':
      handleSystemSpeech(data);
      break;

    case 'stream_cancelled':
      // Backend stopped synthesis after a cancel; session already dropped
      streamingSessions.delete(data.requestId);
      pendingRequests.delete(data.requestId);
      break;
  }
}

// Handle stream start message
function handleStreamStart(data) {
  const { requestId, sampleRate, format, totalSentences } = data;
  const request = pendingRequests.get(requestId);
  
  if (!request) {
    return;
  }
  
  // Create streaming session
  const session = {
    tabId: request.tabId,
    backend: request.backend,
    requestId: requestId,
    sampleRate: sampleRate,
    format: format,
    totalSentences: totalSentences,
    startTime: Date.now()
  };
  
  streamingSessions.set(requestId, session);
  
  // Notify content script that streaming has started
  sendToTab(request.tabId, {
    action: 'streamStart',
    requestId: requestId,
    sampleRate: sampleRate,
    format: format,
    totalSentences: totalSentences,
    wordTimings: data.wordTimings === true,
    timing: data.timing,
    engineName: data.engineName,
    speed: data.speed,
    effectiveSpeed: data.effectiveSpeed
  }).catch(error => {
    console.error('Failed to notify tab of stream start:', error);
  });
  
  console.log(`Stream started for request ${requestId}: ${totalSentences} sentences`);
}

// Handle audio chunk message
function handleAudioChunk(data) {
  const { requestId, chunk, chunkIndex, batchStart, batchEnd, samples, batchComplete, words } = data;
  const session = streamingSessions.get(requestId);
  
  if (!session) {
    return;
  }
  
  // Forward chunk to content script with batch information
  sendToTab(session.tabId, {
    action: 'audioChunk',
    requestId: requestId,
    chunk: chunk,
    chunkIndex: chunkIndex,
    batchStart: batchStart,
    batchEnd: batchEnd,
    samples: samples,
    batchComplete: batchComplete,
    words: words || []
  }).catch(error => {
    console.error('Failed to send audio chunk to tab:', error);
  });
  
  // The local server says which sentences a chunk covers; the built-in voice doesn't
  const batch = batchStart != null && batchEnd != null ? ` (sentences ${batchStart}-${batchEnd})` : '';
  console.log(`Audio chunk ${chunkIndex} received for request ${requestId}${batch}`);
}

// Handle stream end message
function handleStreamEnd(data) {
  const { requestId, totalChunks, totalSamples, duration } = data;
  const session = streamingSessions.get(requestId);
  
  if (!session) {
    return;
  }
  
  // Calculate streaming performance
  const streamingDuration = (Date.now() - session.startTime) / 1000;
  console.log(`Stream completed for request ${requestId}:
    - Total chunks: ${totalChunks}
    - Total samples: ${totalSamples}
    - Audio duration: ${duration.toFixed(2)}s
    - Streaming time: ${streamingDuration.toFixed(2)}s
    - Efficiency: ${(duration / streamingDuration * 100).toFixed(1)}%`);
  
  // Notify content script that streaming has ended
  sendToTab(session.tabId, {
    action: 'streamEnd',
    requestId: requestId,
    totalChunks: totalChunks,
    totalSamples: totalSamples,
    duration: duration
  }).catch(error => {
    console.error('Failed to notify tab of stream end:', error);
  });
  
  // Clean up
  streamingSessions.delete(requestId);
  pendingRequests.delete(requestId);
}

// Handle non-streaming audio response (fallback)
function handleAudioResponse(data) {
  const request = pendingRequests.get(data.requestId);
  if (!request) {
    console.error('No pending request found for audio:', data.requestId);
    return;
  }
  
  // Send audio to the requesting tab
  sendToTab(request.tabId, {
    action: 'playAudio',
    requestId: data.requestId,
    audioUrl: data.audio,
    format: data.format || 'wav',
    sampleRate: data.sampleRate || 24000
  }).catch(error => {
    console.error('Failed to send audio to tab:', error);
  });
  
  // Clean up
  pendingRequests.delete(data.requestId);
}

// Handle error response
function handleErrorResponse(data) {
  const request = pendingRequests.get(data.requestId);
  if (!request) {
    return;
  }
  
  // Send error to the requesting tab
  sendToTab(request.tabId, {
    action: 'readFailed',
    requestId: data.requestId,
    message: data.error || 'TTS generation failed'
  }).catch(error => {
    console.error('Failed to send error to tab:', error);
  });
  
  // Clean up
  pendingRequests.delete(data.requestId);
  streamingSessions.delete(data.requestId);
}

// Drop a tab's in-flight requests locally and ask the backend to stop
// synthesizing them, so it doesn't keep burning CPU on audio nobody hears.
function cancelTabRequests(tabId, onlyRequestId) {
  const byBackend = new Map(); // backend -> request ids it is working on
  const note = (requestId, backend) => {
    const b = backend || activeBackend();
    if (!byBackend.has(b)) byBackend.set(b, []);
    if (!byBackend.get(b).includes(requestId)) byBackend.get(b).push(requestId);
  };
  for (const [requestId, req] of pendingRequests) {
    if (req.tabId !== tabId || (onlyRequestId && onlyRequestId !== requestId)) continue;
    if (req.dispatched) note(requestId, req.backend);
    else pendingRequests.delete(requestId);
  }
  for (const [requestId, session] of streamingSessions) {
    if (session.tabId === tabId && (!onlyRequestId || onlyRequestId === requestId)) note(requestId, session.backend);
  }
  for (const [backend, ids] of byBackend) {
    ids.forEach(id => {
      pendingRequests.delete(id);
      streamingSessions.delete(id);
    });
    backend.cancel(ids);
  }
}

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Each read starts with a message from the page doing the reading, so the
  // route for its tab is always right (even after Back from the reader page)
  if (sender.tab && isReaderUrl(sender.url)) rememberReaderTab(sender.tab.id);
  else if (sender.tab && request.action === 'readText') forgetReaderTab(sender.tab.id);
  if (request.action === 'registerReader') {
    return;
  } else if (request.action === 'openReader') {
    const tabId = request.tabId != null ? request.tabId : (sender.tab ? sender.tab.id : null);
    if (request.url) openReader(tabId, request.url);
    return;
  } else if (request.action === 'readText') {
    if (!sender.tab) return;
    const tabId = sender.tab.id;
    const requestId = request.requestId || `${tabId}_${Date.now()}`;
    cancelTabRequests(tabId);
    const read = { tabId, backend: activeBackend() };
    pendingRequests.set(requestId, read);

    const dispatch = () => {
      if (pendingRequests.get(requestId) !== read) return;
      startRead(request, requestId, read);
    };
    // Give install/reload preparation first access to the engine. Automatic
    // mode may also discover a local server before the read is dispatched.
    if (read.backend === browserBackend && preparationTask) preparationTask.then(dispatch);
    else dispatch();
  } else if (request.action === 'getVoices') {
    // The backend's voice list (null if it can't say within a few seconds)
    activeBackend().getVoices().then(voices => sendResponse({ voices: voices || null }));
    return true; // respond asynchronously
  } else if (request.action === 'checkBackend') {
    // Is the voice backend ready? (popup and widget)
    const backend = activeBackend();
    backend.status().then(result => {
      sendResponse({ ...result, backend: backend.id, ready: backend.isReady(), engineLocation });
    });
    return true; // Keep message channel open for async response
  } else if (request.action === 'getBuiltInVoiceStatus') {
    builtInVoiceStatus().then(sendResponse, () => sendResponse({ state: 'idle' }));
    return true;
  } else if (request.action === 'prepareEngine') {
    prepareVoiceFromSettings().then(
      () => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  } else if (request.action === 'unloadEngine') {
    voiceRemoval ||= removeDownloadedVoice().finally(() => { voiceRemoval = null; });
    voiceRemoval.then(
      () => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  } else if (request.action === 'systemSpeechControl') {
    // Pause or resume this computer's voice (see system-speech.js)
    if (request.command === 'pause') systemBackend.pause(request.requestId);
    else if (request.command === 'resume') systemBackend.resume(request.requestId);
  } else if (request.action === 'stopReading') {
    // Content script already stopped its audio; cancel server-side work.
    // (No stopAudio echo back to the tab — that would loop.)
    if (sender.tab && sender.tab.id) {
      cancelTabRequests(sender.tab.id, request.requestId);
    }
  }
});

function startRead(request, requestId, read) {
  const backend = activeBackend();
  // The built-in voice isn't downloaded yet: read with this computer's voice
  // meanwhile, if there is one (D-004)
  if (backend === browserBackend && !voiceRemoval && browserBackend.isReady() &&
      browserBackend.engineStatus().state !== 'ready' && systemBackend.isReady()) {
    systemFallbackVoice(request).then(voice => {
      if (pendingRequests.get(requestId) !== read) return;   // stopped or replaced meanwhile
      if (voice) startSystemRead(request, requestId, read, voice);
      else startBackendRead(request, requestId, read, activeBackend());
    });
    return;
  }
  startBackendRead(request, requestId, read, backend);
}

function startSystemRead(request, requestId, read, voice) {
  read.backend = systemBackend;
  read.dispatched = true;
  // The built-in voice downloads meanwhile: Play is consent to that (AGENTS.md I5)
  chrome.storage.local.remove('voiceRemoved').catch(() => {});
  browserBackend.prepare();
  if (engineLocation === 'auto') serverBackend.start();
  sendToTab(read.tabId, { action: 'systemSpeech', requestId, event: 'chosen', text: request.text,
    voiceName: voice.voiceName, natural: naturalVoiceProgress() }).catch(() => {});
  systemBackend.speak({ requestId, text: request.text, speed: request.speed, voice });
  console.log(`Reading with this computer's voice (${voice.voiceName}) while the built-in voice downloads:`, requestId);
}

function startBackendRead(request, requestId, read, backend) {
  read.backend = backend;
  if (backend === browserBackend && voiceRemoval) {
    handleErrorResponse({ requestId, error: 'The built-in voice is being removed. Try again when it finishes.' });
    return;
  }
  // Pressing Play with the built-in voice is consent to download it again,
  // even after "Remove downloaded voice" (AGENTS.md I5)
  if (backend === browserBackend) chrome.storage.local.remove('voiceRemoved').catch(() => {});
  if (engineLocation === 'auto' && backend !== serverBackend) serverBackend.start();
  if (!backend.isReady()) {
    const error = backend === serverBackend
      ? "The Reader Buddy server isn't running. Start it with ./start_streaming.sh in the backend folder, then press play again."
      : "This browser can't run the built-in voice (it needs WebGPU). You can use the Reader Buddy local server instead.";
    handleErrorResponse({ requestId, error });
    backend.start();
    return;
  }
  if (backend === browserBackend) sendBrowserProgress(read.tabId, requestId, backend.engineStatus());

  const failed = error => {
    if (pendingRequests.get(requestId) !== read) return;
    console.error('Failed to send TTS request:', error);
    handleErrorResponse({ requestId, error: backend === serverBackend
      ? 'Failed to send request to server'
      : 'The built-in voice could not be started. Reload the extension and try again.' });
  };
  try {
    read.dispatched = true;
    const sent = backend.tts({
      text: request.text,
      voice: request.voice || 'af_bella',
      speed: request.speed || 1.0,
      lang: request.lang || undefined,
      requestId,
      streaming: request.streaming !== false
    });
    if (sent && typeof sent.then === 'function') sent.catch(failed);
  } catch (error) {
    failed(error);
  }
}

async function prepareVoiceFromSettings() {
  await voiceRemoval;
  await chrome.storage.local.remove('voiceRemoved');
  await browserBackend.prepare();
}

async function builtInVoiceStatus() {
  const [downloaded, databases] = await Promise.all([
    ReaderBuddyModels.isDownloaded(), indexedDB.databases().catch(() => [])
  ]);
  return { ...browserBackend.engineStatus(), cachedBytes: downloaded ? ReaderBuddyModels.model.bytes : 0,
    hasCheckpoints: databases.some(db => db.name === ReaderBuddyModels.checkpointDatabase) };
}

async function removeDownloadedVoice() {
  await chrome.storage.local.set({ voiceRemoved: true });
  await browserBackend.unload();
  await Promise.all([
    chrome.storage.local.remove(OBSOLETE_VOICE_KEYS),
    ...[ReaderBuddyModels.cacheName, ReaderBuddyModels.legacyCacheName, 'kokoro-voices'].map(name => caches.delete(name)),
    new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(ReaderBuddyModels.checkpointDatabase);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
    })
  ]);
}

// Keep service worker alive
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'keepAlive') return;
  if (engineLocation !== 'browser') serverBackend.keepAlive();
  if (automaticPreparationAttempted && !preparationRetried && browserBackend.engineStatus().retryable) {
    prepareBuiltInVoice('retrying voice preparation', { retry: true });
  }
});

// ---- Downloading the built-in voice before the first read ----
const VOICE_PREPARATION_SETTINGS = ['engineLocation', 'voiceRemoved', 'readerBuddyEnabled'];
let preparationTask = null;
let warmCachedVoice = false;
let automaticPreparationAttempted = false;
let preparationRetried = false;

function autoPreparationEnabled(settings) {
  return !voiceRemoval && settings.readerBuddyEnabled !== false && settings.engineLocation !== 'server' && !settings.voiceRemoved;
}

async function canAutoPrepareVoice() {
  const settings = await chrome.storage.local.get(VOICE_PREPARATION_SETTINGS);
  return autoPreparationEnabled(settings) && (settings.engineLocation === 'browser' || !serverBackend.isReady());
}

function prepareBuiltInVoice(reason, { evenIfDownloaded = false, retry = false } = {}) {
  warmCachedVoice ||= evenIfDownloaded;
  if (preparationTask) return preparationTask;
  // Install/update and worker startup can happen together. Only install/update
  // warms an already downloaded model.
  preparationTask = (async () => {
    const settings = await chrome.storage.local.get(VOICE_PREPARATION_SETTINGS);
    if (!autoPreparationEnabled(settings)) return;
    if (settings.engineLocation !== 'browser' && await serverBackend.waitForStartup()) return;
    const cached = await ReaderBuddyModels.isDownloaded();
    if (cached && (retry || !warmCachedVoice)) return;
    if (!(await canAutoPrepareVoice())) return;
    const state = browserBackend.engineStatus().state;
    if (state !== 'idle' && state !== 'failed') return;
    if (retry && state !== 'failed') return;
    automaticPreparationAttempted = true;
    if (retry) preparationRetried = true;
    console.log(`Built-in voice: preparing it now (${reason})`);
    await browserBackend.prepare(canAutoPrepareVoice);
  })().catch(error => {
    console.warn('Built-in voice: could not check automatic preparation:', error);
  }).finally(() => {
    preparationTask = null;
    warmCachedVoice = false;
  });
  return preparationTask;
}

// Handle extension install/update
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('Reader Buddy installed!');
  } else if (details.reason === 'update') {
    console.log('Reader Buddy updated!');
  }
  
  // Install or update: download the voice and load it, so the first read starts quickly
  if (details.reason === 'install' || details.reason === 'update') prepareBuiltInVoice(details.reason, { evenIfDownloaded: true });

  // Context menu items (removeAll first: they survive extension updates)
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'reader-buddy-read',
      title: 'Read with Reader Buddy',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: 'reader-buddy-read-from-here',
      title: 'Read from here',
      contexts: ['page', 'link']
    });
    chrome.contextMenus.create({
      id: 'reader-buddy-read-page',
      title: 'Read this page',
      contexts: ['page', 'link']
    });
  });
});

chrome.runtime.onStartup?.addListener(() => prepareBuiltInVoice('Chrome started'));

// Free the files and settings earlier versions left behind: the fp16 model
// (D-001) and its partial downloads. Idempotent and cheap, so it runs every
// time the service worker starts.
async function cleanupObsoleteModels() {
  const { obsoleteURLs, cacheName, checkpointDatabase } = ReaderBuddyModels;
  await chrome.storage.local.remove(OBSOLETE_VOICE_KEYS).catch(() => {});
  if (await caches.has(cacheName).catch(() => false)) {
    const cache = await caches.open(cacheName);
    for (const url of obsoleteURLs) {
      if (await cache.delete(url).catch(() => false)) console.log('Built-in voice: removed an unused model file', url);
    }
  }
  const databases = await indexedDB.databases().catch(() => []);
  if (!databases.some(db => db.name === checkpointDatabase)) return;
  await new Promise(resolve => {
    const request = indexedDB.open(checkpointDatabase);
    request.onerror = () => resolve();
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('chunks')) { db.close(); resolve(); return; }
      const tx = db.transaction('chunks', 'readwrite');
      for (const url of obsoleteURLs) {
        tx.objectStore('chunks').delete(IDBKeyRange.bound([url, 0], [url, Number.MAX_SAFE_INTEGER]));
      }
      tx.oncomplete = tx.onabort = () => { db.close(); resolve(); };
    };
  });
}
cleanupObsoleteModels().catch(error => console.warn('Built-in voice: could not remove unused files:', error));

// Reloading an unpacked extension can start a worker without an install event.
prepareBuiltInVoice('service worker started');

// Handle keyboard shortcut commands
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab && isReaderUrl(tab.url)) rememberReaderTab(tab.id);
  if (command === 'read-selection' && tab?.id) {
    Promise.resolve(sendToTab(tab.id, { action: 'readSelectedText' })).catch(() => {});
  } else if (command === 'read-page' && tab?.id) {
    readPageInTab(tab);
  }
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;
  const action = {
    'reader-buddy-read': 'readSelectedText',
    'reader-buddy-read-from-here': 'readFromHere',
    'reader-buddy-read-page': 'readPage'
  }[info.menuItemId];
  if (!action) return;
  if (isReaderUrl(tab.url)) rememberReaderTab(tab.id);
  if (action === 'readPage') {
    readPageInTab(tab);
    return;
  }
  Promise.resolve(sendToTab(tab.id, { action }, { frameId: info.frameId || 0 })).catch(error => {
    console.error('Failed to send message to content script:', error);
  });
});

// Export for debugging
self.getConnectionStatus = () => ({
  engineLocation,
  backend: activeBackend().id,
  connected: activeBackend().isReady(),
  pendingRequests: pendingRequests.size,
  streamingSessions: streamingSessions.size
});
// Closing a tab cancels whatever the backend was still generating for it
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  if (isReaderUrl(changeInfo.url)) rememberReaderTab(tabId);
  else forgetReaderTab(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  cancelTabRequests(tabId);
  forgetReaderTab(tabId);
});
