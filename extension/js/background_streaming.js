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
            console.log('Server confirmed connection');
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
            
          case 'voices':
            // Handle voices response if needed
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
    totalSentences: totalSentences
  }).catch(error => {
    console.error('Failed to notify tab of stream start:', error);
  });
  
  console.log(`Stream started for request ${requestId}: ${totalSentences} sentences`);
}

// Handle audio chunk message
function handleAudioChunk(data) {
  const { requestId, chunk, chunkIndex, batchStart, batchEnd, samples, batchComplete } = data;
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
    batchComplete: batchComplete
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
    // Handle stop request
    if (sender.tab && sender.tab.id) {
      chrome.tabs.sendMessage(sender.tab.id, { action: 'stopAudio' });
      
      // Cancel any active streaming sessions for this tab
      for (const [requestId, session] of streamingSessions) {
        if (session.tabId === sender.tab.id) {
          streamingSessions.delete(requestId);
          pendingRequests.delete(requestId);
        }
      }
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
  
  // Create context menu item
  chrome.contextMenus.create({
    id: 'reader-buddy-read',
    title: 'Read with Reader Buddy',
    contexts: ['selection']
  });
});

// Handle keyboard shortcut commands
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'read-selection' && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { action: 'readSelectedText' });
  }
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'reader-buddy-read' && info.selectionText) {
    // Send selected text to content script
    chrome.tabs.sendMessage(tab.id, {
      action: 'readSelection',
      text: info.selectionText
    }).catch(error => {
      console.error('Failed to send message to content script:', error);
    });
  }
});

// Export for debugging
self.getConnectionStatus = () => ({
  connected: isConnected,
  pendingRequests: pendingRequests.size,
  streamingSessions: streamingSessions.size
});