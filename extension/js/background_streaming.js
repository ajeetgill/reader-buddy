// Background service worker for Reader Buddy with streaming support
// Handles communication between content scripts, popup, and backend server

const BACKEND_URL = 'http://localhost:8000';
const WS_URL = 'ws://localhost:8001';

// WebSocket reconnection configuration
const WS_RECONNECT_CONFIG = {
  initialDelay: 1000,      // Start with 1 second
  maxDelay: 30000,         // Max 30 seconds
  multiplier: 1.5,         // Exponential backoff multiplier
  maxAttempts: 10,         // Max reconnection attempts (0 = infinite)
  jitter: 0.3              // 30% jitter to prevent thundering herd
};

let socket = null;
let isConnected = false;
let pendingRequests = new Map(); // Track pending TTS requests
let streamingSessions = new Map(); // Track active streaming sessions
let reconnectTimer = null;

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
let reconnectAttempts = 0;
let currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;

// Initialize WebSocket connection
// Is the server running? Asked over HTTP first because a failed fetch is silent,
// while a refused WebSocket always lands in chrome://extensions → Errors.
const HEALTH_URL = 'http://localhost:8000/health';
let probing = false;
async function serverIsUp() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2000);
  try {
    const res = await fetch(HEALTH_URL, { cache: 'no-store', signal: ctrl.signal });
    return res.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// The popup's on/off switch: while off, don't look for the server at all
let extensionOn = true;
chrome.storage.local.get(['readerBuddyEnabled']).then(({ readerBuddyEnabled }) => {
  extensionOn = readerBuddyEnabled !== false;
  if (!extensionOn) stopLookingForServer();
}).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.readerBuddyEnabled) return;
  extensionOn = changes.readerBuddyEnabled.newValue !== false;
  if (extensionOn) {
    reconnectAttempts = 0;
    currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;
    initializeWebSocket();
  } else {
    stopLookingForServer();
  }
});
function stopLookingForServer() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
}

// "Server not running" is announced once per outage, not after every round of retries
let announcedServerDown = false;

async function initializeWebSocket() {
  if (!extensionOn) return;
  if (probing || (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING))) return;
  probing = true;
  const up = await serverIsUp();
  probing = false;
  if (!up) {
    console.log('Reader Buddy server is not running (start it with backend/start_streaming.sh); will check again');
    if (extensionOn) scheduleReconnect();
    return;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  console.log('Initializing WebSocket connection...');
  
  try {
    socket = new WebSocket(WS_URL);
    
    socket.onopen = () => {
      console.log('WebSocket connected');
      isConnected = true;
      announcedServerDown = false;
      try { socket.send(JSON.stringify({ type: 'get_voices' })); } catch {}
      
      // Reset reconnection state on successful connection
      reconnectAttempts = 0;
      currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;
      
      // Clear reconnect timer
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      
      // Notify all tabs of connection status
      broadcast({ action: 'connectionStatus', connected: true });
    };
    
    socket.onclose = () => {
      console.log('WebSocket disconnected');
      const wasConnected = isConnected;
      isConnected = false;
      socket = null;
      
      // Clear any active streaming sessions
      streamingSessions.clear();
      
      // Notify all tabs of disconnection (only if we actually had a connection)
      if (wasConnected) broadcast({ action: 'connectionStatus', connected: false });
      
      // Attempt to reconnect with exponential backoff
      if (extensionOn) scheduleReconnect();
    };
    
    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log('WebSocket message received:', data.type);
        
        switch (data.type) {
          case 'connected':
            serverHasWordTimings = Array.isArray(data.features) && data.features.includes('word-timings');
            console.log('Server confirmed connection', data.features,
              serverHasWordTimings ? '' : '— OLD SERVER: restart it to get word highlighting and cancel');
            break;
            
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
            // Server stopped synthesis after a cancel; session already dropped
            streamingSessions.delete(data.requestId);
            pendingRequests.delete(data.requestId);
            break;
            
          case 'voices':
            availableVoices = Array.isArray(data.voices) ? data.voices : null;
            voiceWaiters.splice(0).forEach(fn => fn(availableVoices));
            console.log('Voices from server:', availableVoices ? availableVoices.length : 0);
            break;
        }
      } catch (error) {
        console.error('Error parsing WebSocket message:', error);
      }
    };
    
    socket.onerror = (error) => {
      console.log('WebSocket error (the server may have stopped)');
    };
    
  } catch (error) {
    console.error('Failed to create WebSocket:', error);
    
    // Retry connection with exponential backoff
    scheduleReconnect();
  }
}

// Schedule WebSocket reconnection with exponential backoff
function scheduleReconnect() {
  // Check if we've exceeded max attempts
  if (WS_RECONNECT_CONFIG.maxAttempts > 0 && reconnectAttempts >= WS_RECONNECT_CONFIG.maxAttempts) {
    console.log(`Server not reachable after ${reconnectAttempts} attempts; checking again every 30 seconds`);
    
    // Tell the tabs once; they only show it if the player is open
    if (!announcedServerDown) {
      announcedServerDown = true;
      broadcast({ action: 'connectionFailed', maxAttemptsReached: true });
    }
    return;
  }
  
  // Clear any existing timer
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }
  
  // Calculate delay with jitter
  const jitter = currentReconnectDelay * WS_RECONNECT_CONFIG.jitter;
  const jitterValue = (Math.random() * 2 - 1) * jitter; // Random between -jitter and +jitter
  const delayWithJitter = Math.round(currentReconnectDelay + jitterValue);
  
  console.log(`Scheduling WebSocket reconnection attempt ${reconnectAttempts + 1} in ${delayWithJitter}ms`);
  
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectAttempts++;
    
    // Update delay for next attempt (exponential backoff)
    currentReconnectDelay = Math.min(
      currentReconnectDelay * WS_RECONNECT_CONFIG.multiplier,
      WS_RECONNECT_CONFIG.maxDelay
    );
    
    initializeWebSocket();
  }, delayWithJitter);
}

// Set from the server's 'connected' message
let serverHasWordTimings = false;

// Voice list from the server (all installed engines); see js/voices.js
let availableVoices = null;
const voiceWaiters = [];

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
  
  console.log(`Audio chunk ${chunkIndex} received for request ${requestId} (batch: ${batchStart}-${batchEnd})`);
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

// Drop a tab's in-flight requests locally and ask the server to stop
// synthesizing them, so it doesn't keep burning CPU on audio nobody hears.
function cancelTabRequests(tabId) {
  const ids = [];
  for (const [requestId, req] of pendingRequests) {
    if (req.tabId === tabId) ids.push(requestId);
  }
  for (const [requestId, session] of streamingSessions) {
    if (session.tabId === tabId && !ids.includes(requestId)) ids.push(requestId);
  }
  ids.forEach(id => {
    pendingRequests.delete(id);
    streamingSessions.delete(id);
  });
  if (ids.length && isConnected && socket && socket.readyState === WebSocket.OPEN) {
    try {
      socket.send(JSON.stringify({ type: 'cancel', requestIds: ids }));
      console.log('Sent cancel for', ids);
    } catch (error) {
      console.error('Failed to send cancel:', error);
    }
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
    if (!isConnected || !socket) {
      sendToTab(sender.tab.id, {
        action: 'showError',
        message: 'The Reader Buddy server isn\'t running. Start it with ./start_streaming.sh in the backend folder, then press play again.'
      });
      
      // Try to reconnect
      initializeWebSocket();
      return;
    }
    
    // A tab only ever plays one read at a time: stop whatever it had going
    cancelTabRequests(sender.tab.id);

    // Generate unique request ID
    const requestId = `${sender.tab.id}_${Date.now()}`;
    
    // Store request info
    pendingRequests.set(requestId, {
      tabId: sender.tab.id,
      timestamp: Date.now()
    });
    
    // Check if client wants streaming (default to true for better performance)
    const useStreaming = request.streaming !== false;
    
    // Send TTS request via WebSocket
    const message = {
      type: 'tts',
      text: request.text,
      voice: request.voice || 'af_bella',
      speed: request.speed || 1.0,
      lang: request.lang || undefined,
      requestId: requestId,
      streaming: useStreaming
    };
    
    try {
      socket.send(JSON.stringify(message));
      console.log(`TTS request sent (${useStreaming ? 'streaming' : 'non-streaming'}):`, requestId);
    } catch (error) {
      console.error('Failed to send TTS request:', error);
      handleErrorResponse({
        requestId: requestId,
        error: 'Failed to send request to server'
      });
    }
  } else if (request.action === 'getVoices') {
    if (availableVoices) {
      sendResponse({ voices: availableVoices });
      return;
    }
    // Not fetched yet: ask the server, answer when it replies (or after 3 s)
    let answered = false;
    const answer = (voices) => {
      if (answered) return;
      answered = true;
      sendResponse({ voices: voices || null });
    };
    voiceWaiters.push(answer);
    setTimeout(() => answer(null), 3000);
    if (isConnected && socket && socket.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify({ type: 'get_voices' })); } catch {}
    }
    return true; // respond asynchronously
  } else if (request.action === 'checkBackend') {
    // Check backend health
    fetch(`${BACKEND_URL}/health`)
      .then(response => response.json())
      .then(data => {
        sendResponse({ status: 'ok', data: data, wsConnected: isConnected });
      })
      .catch(error => {
        sendResponse({ status: 'error', error: error.message, wsConnected: isConnected });
      });
    return true; // Keep message channel open for async response
  } else if (request.action === 'stopReading') {
    // Content script already stopped its audio; cancel server-side work.
    // (No stopAudio echo back to the tab — that would loop.)
    if (sender.tab && sender.tab.id) {
      cancelTabRequests(sender.tab.id);
    }
  }
});

// Initialize WebSocket on service worker start
initializeWebSocket();

// Keep service worker alive
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'keepAlive') {
    // Send ping to keep WebSocket alive
    if (isConnected && socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'ping' }));
    } else if (extensionOn && !reconnectTimer) {
      // Server was off for a while: connect by itself once it's started
      reconnectAttempts = 0;
      currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;
      initializeWebSocket();
    }
  }
});

// Handle extension install/update
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('Reader Buddy installed!');
  } else if (details.reason === 'update') {
    console.log('Reader Buddy updated!');
  }
  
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
  connected: isConnected,
  pendingRequests: pendingRequests.size,
  streamingSessions: streamingSessions.size
});
// Closing a tab cancels whatever the server was still generating for it
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  if (isReaderUrl(changeInfo.url)) rememberReaderTab(tabId);
  else forgetReaderTab(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  cancelTabRequests(tabId);
  forgetReaderTab(tabId);
});
