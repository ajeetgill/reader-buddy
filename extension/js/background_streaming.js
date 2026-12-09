// Background service worker for Reader Buddy with streaming support
// Handles communication between content scripts, popup, and the voice backend

// Voice backends: each turns a read request into stream_start / audio_chunk /
// stream_end messages. See js/backends/.
if (typeof importScripts === 'function') {
  importScripts('engine/model-catalog.js', 'backends/server-backend.js', 'backends/browser-backend.js');
}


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

// ---- Making sure a tab can be read (audit F5) ----
// Pages open before Reader Buddy was installed, updated or reloaded have no
// content scripts until they're refreshed. Rather than doing nothing there,
// put the scripts in now (the `scripting` permission, D-014). The list comes
// from the manifest, so it can't drift from what Chrome injects normally.
const PAGE_SCRIPTS = (chrome.runtime.getManifest?.().content_scripts || [])[0] || { js: [], css: [] };
const injecting = new Map();   // tabId -> the injection under way

function pingTab(tabId) {
  return Promise.resolve(chrome.tabs.sendMessage(tabId, { action: 'ping' }, { frameId: 0 }))
    .then(reply => !!(reply && reply.pong)).catch(() => false);
}

// 'ready' (scripts were there), 'injected' (just put in) or 'unreadable'
// (Chrome's own pages, the Web Store, file:// without file access, …)
async function ensurePageScripts(tab) {
  if (!tab || tab.id == null) return 'unreadable';
  if (isReaderUrl(tab.url)) rememberReaderTab(tab.id);
  if (readerTabs.has(tab.id)) return 'ready';
  if (await pingTab(tab.id)) return 'ready';
  if (!injecting.has(tab.id)) {
    injecting.set(tab.id, (async () => {
      try {
        if (PAGE_SCRIPTS.css?.length) await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: PAGE_SCRIPTS.css });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PAGE_SCRIPTS.js });
      } catch (error) {
        console.log(`Reader Buddy can't run in tab ${tab.id}:`, error.message || error);
        return 'unreadable';
      }
      return (await pingTab(tab.id)) ? 'injected' : 'unreadable';
    })().finally(() => injecting.delete(tab.id)));
  }
  return injecting.get(tab.id);
}

// Every open web page gets the current scripts. Tabs Chrome has unloaded
// (discarded) are skipped: they load the scripts when they come back.
async function refreshOpenTabs() {
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'] }); } catch {}
  await Promise.all(tabs.filter(tab => !tab.discarded && !isReaderUrl(tab.url)).map(tab => ensurePageScripts(tab).catch(() => {})));
}

// A shortcut pressed where nothing can be read: open the popup, which says
// why (the user's choice, 2026-12-08). If Chrome won't open it, show "!" on
// the icon for a few seconds with the reason in its tooltip.
async function explainUnreadable(tab) {
  try {
    await chrome.action.openPopup(tab && tab.windowId != null ? { windowId: tab.windowId } : undefined);
    return;
  } catch {}
  chrome.action?.setBadgeText?.({ text: '!', tabId: tab.id })?.catch?.(() => {});
  chrome.action?.setTitle?.({ title: "Reader Buddy can't read this page", tabId: tab.id })?.catch?.(() => {});
  setTimeout(() => {
    chrome.action?.setBadgeText?.({ text: extensionOn ? '' : 'OFF', tabId: tab.id })?.catch?.(() => {});
    chrome.action?.setTitle?.({ title: '', tabId: tab.id })?.catch?.(() => {});
  }, 4000);
}

// "Read this page": reader tabs and web pages handle it; a PDF tab Reader
// Buddy can't run in (e.g. a file:// PDF) is opened in the reader directly.
// Resolves to 'reading', 'opened-reader' or 'unreadable'.
async function readPageInTab(tab) {
  if (!tab || tab.id == null) return 'unreadable';
  const state = await ensurePageScripts(tab);
  if (state === 'unreadable') {
    if (looksLikePdf(tab.url)) { openReader(tab.id, tab.url); return 'opened-reader'; }
    return 'unreadable';
  }
  Promise.resolve(sendToTab(tab.id, { action: 'readPage' })).catch(() => {});
  return 'reading';
}

// The selection if there is one, otherwise the page (the popup's Read button)
async function readInTab(tab) {
  const state = await ensurePageScripts(tab);
  if (state === 'unreadable') return readPageInTab(tab);
  const reply = await Promise.resolve(sendToTab(tab.id, { action: 'getSelectedText' })).catch(() => null);
  if (reply && reply.text) {
    Promise.resolve(sendToTab(tab.id, { action: 'readSelectedText' })).catch(() => {});
    return 'reading';
  }
  return readPageInTab(tab);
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

// Off means off, not only a hidden player: no reads are accepted, reads in
// progress are cancelled, the built-in voice is unloaded (freeing its memory),
// the server isn't looked for, the right-click items are hidden, and the
// toolbar icon says OFF. Pages stop and close their player themselves.
let onOffKnown = false;          // false until the stored switch has been read
const onOffReady = [];           // reads that arrived before that

function showOnOff() {
  chrome.action?.setBadgeText?.({ text: extensionOn ? '' : 'OFF' })?.catch?.(() => {});
  chrome.action?.setBadgeBackgroundColor?.({ color: '#56605A' })?.catch?.(() => {});
  for (const id of ['reader-buddy-read', 'reader-buddy-read-from-here', 'reader-buddy-read-page']) {
    chrome.contextMenus.update?.(id, { visible: extensionOn }, () => void chrome.runtime.lastError);
  }
}

function switchOff() {
  const tabs = new Set([...pendingRequests.values(), ...streamingSessions.values()].map(r => r.tabId));
  tabs.forEach(tabId => cancelTabRequests(tabId));
  pendingRequests.clear();
  streamingSessions.clear();
  browserBackend.unload().catch(() => {});
}

function setOnOff(on) {
  const wasOn = extensionOn;
  extensionOn = on;
  onOffKnown = true;
  onOffReady.splice(0).forEach(run => run());
  showOnOff();
  if (wasOn && !on) switchOff();
}

chrome.storage.local.get(['readerBuddyEnabled', 'engineLocation']).then(({ readerBuddyEnabled, engineLocation: saved }) => {
  setOnOff(readerBuddyEnabled !== false);
  applyEngineLocation(saved);   // starts looking for the server, unless the setting says not to
}).catch(() => { setOnOff(true); applyEngineLocation('auto'); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.engineLocation) applyEngineLocation(changes.engineLocation.newValue);
  if (changes.readerBuddyEnabled) {
    setOnOff(changes.readerBuddyEnabled.newValue !== false);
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

// A read request from a page (or the reader page). Refused while switched off.
function startReadRequest(request, sender) {
  const tabId = sender.tab.id;
  const requestId = request.requestId || `${tabId}_${Date.now()}`;
  if (!extensionOn) {
    sendToTab(tabId, { action: 'readFailed', requestId,
      message: 'Reader Buddy is switched off. Turn it on from its toolbar button.' })?.catch?.(() => {});
    return;
  }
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
    if (!onOffKnown) { onOffReady.push(() => startReadRequest(request, sender)); return; }
    startReadRequest(request, sender);
  } else if (request.action === 'inspectTab' || request.action === 'readInTab') {
    // The popup: can this tab be read, and is text selected? / Read it.
    chrome.tabs.get(request.tabId).then(async (tab) => {
      if (request.action === 'readInTab') return sendResponse({ result: await readInTab(tab) });
      const state = await ensurePageScripts(tab);
      if (state === 'unreadable') return sendResponse({ readable: looksLikePdf(tab.url), selection: false });
      const reply = await Promise.resolve(sendToTab(tab.id, { action: 'getSelectedText' })).catch(() => null);
      sendResponse({ readable: true, selection: !!(reply && reply.text) });
    }).catch(() => sendResponse({ readable: false, selection: false }));
    return true; // respond asynchronously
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
    // Settings: is the built-in voice running? (Its files ship with the extension.)
    sendResponse({ ...browserBackend.engineStatus(), bytes: ReaderBuddyModels.voiceBytes });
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
  read.backend = backend;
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

// Keep service worker alive
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'keepAlive') return;
  if (engineLocation !== 'browser') serverBackend.keepAlive();
  if (automaticPreparationAttempted && !preparationRetried && browserBackend.engineStatus().retryable) {
    prepareBuiltInVoice('retrying voice preparation', { retry: true });
  }
});

// ---- Starting the built-in voice before the first read ----
// Its files ship with the extension (D-009), so this only loads the model (a
// second or two), and only after an install or update, or after switching to
// the built-in voice, so the first read then starts at once. Otherwise the
// model starts on the first Play, which keeps its memory free until needed.
const VOICE_PREPARATION_SETTINGS = ['engineLocation', 'readerBuddyEnabled'];
let preparationTask = null;
let automaticPreparationAttempted = false;
let preparationRetried = false;

function autoPreparationEnabled(settings) {
  return settings.readerBuddyEnabled !== false && settings.engineLocation !== 'server';
}

async function canAutoPrepareVoice() {
  const settings = await chrome.storage.local.get(VOICE_PREPARATION_SETTINGS);
  return autoPreparationEnabled(settings) && (settings.engineLocation === 'browser' || !serverBackend.isReady());
}

function prepareBuiltInVoice(reason, { retry = false } = {}) {
  if (preparationTask) return preparationTask;
  preparationTask = (async () => {
    const settings = await chrome.storage.local.get(VOICE_PREPARATION_SETTINGS);
    if (!autoPreparationEnabled(settings)) return;
    // Automatic: if the local server is running, it reads, and this isn't needed
    if (settings.engineLocation !== 'browser' && await serverBackend.waitForStartup()) return;
    if (!(await canAutoPrepareVoice())) return;
    const state = browserBackend.engineStatus().state;
    if (state !== 'idle' && state !== 'failed') return;
    if (retry && state !== 'failed') return;
    automaticPreparationAttempted = true;
    if (retry) preparationRetried = true;
    console.log(`Built-in voice: starting it now (${reason})`);
    await browserBackend.prepare(canAutoPrepareVoice);
  })().catch(error => {
    console.warn('Built-in voice: could not start it ahead of the first read:', error);
  }).finally(() => {
    preparationTask = null;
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
  
  // Install or update: start the voice now, so the first read starts at once
  if (details.reason === 'install' || details.reason === 'update') prepareBuiltInVoice(details.reason);

  // ...and bring Reader Buddy into the tabs already open, so selecting text
  // there shows a working player. Without this, an old tab shows the cut-off
  // copy's player, whose Play does nothing; the new copy clears it away
  // (page-copy.js).
  if (details.reason === 'install' || details.reason === 'update') refreshOpenTabs();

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
    if (onOffKnown) showOnOff();   // hidden while switched off
  });
});

// Earlier versions downloaded the voice into browser storage; it now ships
// inside the extension (D-009). Delete what they left behind (about 330 MB
// for anyone who had it). Idempotent and cheap, so it runs whenever the
// service worker starts.
async function cleanupOldVoiceStorage() {
  const { caches: cacheNames, databases, settings } = ReaderBuddyModels.oldStorage;
  await chrome.storage.local.remove(settings).catch(() => {});
  for (const name of cacheNames) {
    if (await caches.delete(name).catch(() => false)) console.log('Built-in voice: freed storage used by an earlier version:', name);
  }
  const existing = await indexedDB.databases().catch(() => []);
  for (const name of databases) {
    if (!existing.some(db => db.name === name)) continue;
    await new Promise(resolve => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
  }
}
cleanupOldVoiceStorage().catch(error => console.warn('Built-in voice: could not free old storage:', error));

// Handle keyboard shortcut commands
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!tab || tab.id == null || !extensionOn) return;   // switched off: shortcuts do nothing
  if (command === 'read-selection') {
    const state = await ensurePageScripts(tab);
    if (state === 'unreadable') explainUnreadable(tab);
    else Promise.resolve(sendToTab(tab.id, { action: 'readSelectedText' })).catch(() => {});
  } else if (command === 'read-page') {
    if (await readPageInTab(tab) === 'unreadable') explainUnreadable(tab);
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
  if (action === 'readPage') {
    readPageInTab(tab);
    return;
  }
  ensurePageScripts(tab).then(state => {
    if (state === 'unreadable') return;
    // Just put in: the page didn't see the right-click, so it doesn't know where "here" is
    const message = state === 'injected' && action === 'readFromHere'
      ? { action: 'showError', message: 'Right-click again to read from there.' }
      : { action };
    return Promise.resolve(sendToTab(tab.id, message, { frameId: info.frameId || 0 }));
  }).catch(error => console.error('Failed to send message to content script:', error));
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
