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
let reconnectAttempts = 0;
let currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;

// Initialize WebSocket connection
function initializeWebSocket() {
  console.log('Initializing WebSocket connection...');
  
  try {
    socket = new WebSocket(WS_URL);
    
    socket.onopen = () => {
      console.log('WebSocket connected');
      isConnected = true;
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
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, { 
            action: 'connectionStatus', 
            connected: true 
          }).catch(() => {}); // Ignore errors for inactive tabs
        });
      });
    };
    
    socket.onclose = () => {
      console.log('WebSocket disconnected');
      isConnected = false;
      socket = null;
      
      // Clear any active streaming sessions
      streamingSessions.clear();
      
      // Notify all tabs of disconnection
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, { 
            action: 'connectionStatus', 
            connected: false 
          }).catch(() => {});
        });
      });
      
      // Attempt to reconnect with exponential backoff
      scheduleReconnect();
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
      console.error('WebSocket error:', error);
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
    console.error(`WebSocket reconnection failed after ${reconnectAttempts} attempts`);
    
    // Notify all tabs that reconnection has failed
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { 
          action: 'connectionFailed',
          maxAttemptsReached: true 
        }).catch(() => {});
      });
    });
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
  chrome.tabs.sendMessage(request.tabId, {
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
  chrome.tabs.sendMessage(session.tabId, {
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
  chrome.tabs.sendMessage(session.tabId, {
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
  chrome.tabs.sendMessage(request.tabId, {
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
  chrome.tabs.sendMessage(request.tabId, {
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
  if (request.action === 'readText') {
    if (!isConnected || !socket) {
      chrome.tabs.sendMessage(sender.tab.id, {
        action: 'showError',
        message: 'Not connected to TTS server. Retrying...'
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
  if (command === 'read-selection' && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { action: 'readSelectedText' });
  } else if (command === 'read-page' && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { action: 'readPage' });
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
  chrome.tabs.sendMessage(tab.id, { action }, { frameId: info.frameId || 0 }).catch(error => {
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
chrome.tabs.onRemoved.addListener((tabId) => {
  cancelTabRequests(tabId);
});
