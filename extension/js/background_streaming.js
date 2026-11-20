// Background service worker for Reader Buddy with streaming support
// Handles communication between content scripts, popup, and the voice backend

// Voice backends: each turns a read request into stream_start / audio_chunk /
// stream_end messages. See js/backends/.
if (typeof importScripts === 'function') importScripts('backends/server-backend.js', 'backends/browser-backend.js');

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
    // Reads the server was in the middle of are over
    const interrupted = new Set();
    for (const [requestId, session] of streamingSessions) {
      if (session.backend === serverBackend) { interrupted.add(session.tabId); streamingSessions.delete(requestId); }
    }
    for (const [requestId, req] of pendingRequests) {
      if (req.backend === serverBackend) { interrupted.add(req.tabId); pendingRequests.delete(requestId); }
    }
    if (!wasConnected) return;
    if (engineLocation === 'server') {
      // Notify all tabs of disconnection
      broadcast({ action: 'connectionStatus', connected: false, backend: 'server' });
      return;
    }
    // Automatic: the built-in voice takes over from the next read
    broadcast({ action: 'connectionStatus', connected: browserBackend.isReady(), backend: 'browser' });
    for (const tabId of interrupted) {
      Promise.resolve(sendToTab(tabId, {
        action: 'showError',
        message: 'The local server stopped. Press play again to carry on with the built-in voice.'
      })).catch(() => {});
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
    // Download / start-up progress, for the widget and popup
    broadcast({ action: 'engineStatus', ...status });
  }
});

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
  if (!changes.readerBuddyEnabled) return;
  extensionOn = changes.readerBuddyEnabled.newValue !== false;
  if (extensionOn && engineLocation !== 'browser') serverBackend.restart();
  else serverBackend.stop();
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

    case 'stream_cancelled':
      // Backend stopped synthesis after a cancel; session already dropped
      streamingSessions.delete(data.requestId);
      pendingRequests.delete(data.requestId);
      break;
  }
}

// Handle stream start message
function handleStreamStart(data) {
  const { requestId, sampleRate, channels, format, totalSentences } = data;
  const request = pendingRequests.get(requestId);
  
  if (!request) {
    console.error('No pending request found for stream start:', requestId);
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
    chunks: [],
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
    console.error('No streaming session found for chunk:', requestId);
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
  
  // Track chunk for session
  session.chunks.push({
    index: chunkIndex,
    batchStart: batchStart,
    batchEnd: batchEnd,
    samples: samples,
    receivedAt: Date.now()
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
    console.error('No streaming session found for stream end:', requestId);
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
    console.error('No pending request found for error:', data.requestId);
    return;
  }
  
  // Send error to the requesting tab
  sendToTab(request.tabId, {
    action: 'showError',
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
function cancelTabRequests(tabId) {
  const byBackend = new Map(); // backend -> request ids it is working on
  const note = (requestId, backend) => {
    const b = backend || activeBackend();
    if (!byBackend.has(b)) byBackend.set(b, []);
    if (!byBackend.get(b).includes(requestId)) byBackend.get(b).push(requestId);
  };
  for (const [requestId, req] of pendingRequests) {
    if (req.tabId === tabId) note(requestId, req.backend);
  }
  for (const [requestId, session] of streamingSessions) {
    if (session.tabId === tabId) note(requestId, session.backend);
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
    const backend = activeBackend();
    if (backend === browserBackend) chrome.storage.local.remove('voiceRemoved').catch(() => {});
    // Automatic and the server isn't connected: look for it, so the next read can use it
    if (engineLocation === 'auto' && backend !== serverBackend) serverBackend.start();
    if (!backend.isReady()) {
      sendToTab(sender.tab.id, {
        action: 'showError',
        message: backend === serverBackend
          ? 'The Reader Buddy server isn\'t running. Start it with ./start_streaming.sh in the backend folder, then press play again.'
          : 'This browser can\'t run the built-in voice (it needs WebGPU). You can use the Reader Buddy local server instead.'
      });
      
      // Try to reconnect
      backend.start();
      return;
    }
    
    // A tab only ever plays one read at a time: stop whatever it had going
    cancelTabRequests(sender.tab.id);

    // Generate unique request ID
    const requestId = `${sender.tab.id}_${Date.now()}`;
    
    // Store request info
    pendingRequests.set(requestId, {
      tabId: sender.tab.id,
      backend: backend,
      timestamp: Date.now()
    });
    
    // Check if client wants streaming (default to true for better performance)
    const useStreaming = request.streaming !== false;
    
    const failed = (error) => {
      console.error('Failed to send TTS request:', error);
      handleErrorResponse({
        requestId: requestId,
        error: backend === serverBackend ? 'Failed to send request to server' : 'The built-in voice could not be started. Reload the extension and try again.'
      });
    };
    try {
      // The server backend sends (or throws) right away; the built-in voice
      // answers with a promise, because it may have to open its engine first
      const sent = backend.tts({
        text: request.text,
        voice: request.voice || 'af_bella',
        speed: request.speed || 1.0,
        lang: request.lang || undefined,
        requestId: requestId,
        streaming: useStreaming
      });
      if (sent && typeof sent.then === 'function') sent.catch(failed);
      console.log(`TTS request sent to ${backend.id} (${useStreaming ? 'streaming' : 'non-streaming'}):`, requestId);
    } catch (error) {
      failed(error);
    }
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
  } else if (request.action === 'prepareEngine') {
    chrome.storage.local.remove('voiceRemoved').catch(() => {});
    // Options page: download / start the built-in voice now
    browserBackend.prepare();
  } else if (request.action === 'unloadEngine') {
    // Settings removed the voice's files: don't download them again by ourselves
    chrome.storage.local.set({ voiceRemoved: true }).catch(() => {});
    // Options page: stop the built-in voice so its downloaded files can be removed
    browserBackend.unload().then(() => sendResponse({ ok: true }));
    return true;
  } else if (request.action === 'stopReading') {
    // Content script already stopped its audio; cancel server-side work.
    // (No stopAudio echo back to the tab — that would loop.)
    if (sender.tab && sender.tab.id) {
      cancelTabRequests(sender.tab.id);
    }
  }
});

// Keep service worker alive
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'keepAlive' && engineLocation !== 'browser') serverBackend.keepAlive();
});

// ---- Downloading the built-in voice before the first read ----
// The download (about 330 MB) is the slow part of a first read, so it starts
// as soon as the extension runs instead. Not when only the local server is used.

// Where the engine's download code keeps the model; kept in step with
// MODEL_ID and the dtype in js/engine/kokoro.js
const VOICE_MODEL_CACHE = 'transformers-cache';
const VOICE_MODEL_URL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model.onnx';

const SERVER_CONNECT_GRACE_MS = 4000;

async function voiceDownloaded() {
  try {
    if (!(await caches.has(VOICE_MODEL_CACHE))) return false;
    return !!(await (await caches.open(VOICE_MODEL_CACHE)).match(VOICE_MODEL_URL));
  } catch { return false; }
}

// evenIfDownloaded: also load an already downloaded voice (after install or
// update). Otherwise only download a voice that isn't on this computer yet, so
// waking the service worker doesn't load the model when nobody is reading.
async function prepareBuiltInVoice(reason, { evenIfDownloaded = false } = {}) {
  try {
    const { engineLocation: saved, voiceRemoved } = await chrome.storage.local.get(['engineLocation', 'voiceRemoved']);
    if (saved === 'server') return;
    // Removed in Settings: wait until it is wanted again (play or "Download now")
    if (voiceRemoved) return;
    // Automatic: give the local server a moment to connect; while it is the
    // one reading, the built-in voice isn't needed
    if (saved !== 'browser') {
      await new Promise(r => setTimeout(r, SERVER_CONNECT_GRACE_MS));
      if (engineLocation !== 'browser' && serverBackend.isReady()) return;
    }
    if (!evenIfDownloaded && await voiceDownloaded()) return;
    console.log(`Built-in voice: preparing it now (${reason})`);
    browserBackend.prepare();
  } catch (e) {
    console.warn('Built-in voice: could not start preparing it:', e);
  }
}

// Every time the service worker starts (including after the extension is
// reloaded): make sure the voice is downloaded, whether or not Chrome sent
// onInstalled
prepareBuiltInVoice('service worker started');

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
