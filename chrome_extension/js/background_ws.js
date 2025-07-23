// Background service worker for Reader Buddy with native WebSocket support
// Handles communication between content scripts, popup, and backend server

const BACKEND_URL = 'http://localhost:8000';
const WS_URL = 'ws://localhost:8001';

let socket = null;
let isConnected = false;
let pendingRequests = new Map(); // Track pending TTS requests
let reconnectTimer = null;

// Initialize WebSocket connection
function initializeWebSocket() {
  console.log('Initializing WebSocket connection...');
  
  try {
    socket = new WebSocket(WS_URL);
    
    socket.onopen = () => {
      console.log('WebSocket connected');
      isConnected = true;
      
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
      
      // Notify all tabs of disconnection
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, { 
            action: 'connectionStatus', 
            connected: false 
          }).catch(() => {});
        });
      });
      
      // Attempt to reconnect after 3 seconds
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          initializeWebSocket();
        }, 3000);
      }
    };
    
    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log('WebSocket message received:', data.type);
        
        switch (data.type) {
          case 'connected':
            console.log('Server confirmed connection');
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
    
    // Retry connection after 3 seconds
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        initializeWebSocket();
      }, 3000);
    }
  }
}

// Handle audio response from server
function handleAudioResponse(data) {
  const request = pendingRequests.get(data.requestId);
  if (request) {
    // Send audio to the requesting tab
    chrome.tabs.sendMessage(request.tabId, {
      action: 'playAudio',
      audioUrl: data.audio
    }).catch((error) => {
      console.error('Error sending audio to tab:', error);
    });
    
    pendingRequests.delete(data.requestId);
  }
}

// Handle error response from server
function handleErrorResponse(data) {
  const request = pendingRequests.get(data.requestId);
  if (request) {
    chrome.tabs.sendMessage(request.tabId, {
      action: 'showError',
      message: data.error || 'Failed to generate speech'
    }).catch(() => {});
    
    pendingRequests.delete(data.requestId);
  }
}

// Check if backend server is running (HTTP health check)
async function checkBackendStatus() {
  try {
    const response = await fetch(`${BACKEND_URL}/health`);
    const data = await response.json();
    return response.ok && data.websocket === true;
  } catch (error) {
    return false;
  }
}

// Send text to TTS backend via WebSocket
function sendToTTS(text, tabId, voice = 'af_bella', speed = 1.0) {
  if (!isConnected || !socket || socket.readyState !== WebSocket.OPEN) {
    console.error('WebSocket not connected');
    chrome.tabs.sendMessage(tabId, {
      action: 'showError',
      message: 'Not connected to TTS server. Please ensure the server is running.'
    }).catch(() => {});
    
    // Try to reconnect
    if (!socket || socket.readyState === WebSocket.CLOSED) {
      initializeWebSocket();
    }
    return;
  }
  
  // Generate unique request ID
  const requestId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  
  // Store request info
  pendingRequests.set(requestId, {
    tabId: tabId,
    text: text,
    timestamp: Date.now()
  });
  
  // Send TTS request via WebSocket
  const message = {
    type: 'tts',
    text: text,
    voice: voice,
    speed: speed,
    requestId: requestId
  };
  
  socket.send(JSON.stringify(message));
  console.log('Sent TTS request:', requestId, 'Voice:', voice, 'Speed:', speed);
  
  // Timeout after 30 seconds
  setTimeout(() => {
    if (pendingRequests.has(requestId)) {
      pendingRequests.delete(requestId);
      chrome.tabs.sendMessage(tabId, {
        action: 'showError',
        message: 'TTS request timed out'
      }).catch(() => {});
    }
  }, 30000);
}

// Create context menu item
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'reader-buddy-read',
    title: 'Read with Reader Buddy',
    contexts: ['selection']
  });
  
  // Initialize WebSocket on install
  initializeWebSocket();
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'reader-buddy-read' && info.selectionText) {
    sendToTTS(info.selectionText, tab.id, 'af_bella', 1.0);
  }
});

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background received message:', request.action, 'from:', sender);
  
  if (request.action === 'readText') {
    // Get tab ID from sender (content script) or request (popup)
    const tabId = sender.tab?.id || request.tabId;
    const voice = request.voice || 'af_bella';
    const speed = request.speed || 1.0;
    console.log('readText received - Tab ID:', tabId, 'Text length:', request.text?.length, 'Voice:', voice, 'Speed:', speed);
    
    if (tabId) {
      sendToTTS(request.text, tabId, voice, speed);
      sendResponse({ success: true });
    } else {
      console.error('No tab ID found for readText request');
      sendResponse({ success: false, error: 'No tab ID found' });
    }
    return true; // Keep message channel open
  } else if (request.action === 'checkBackend') {
    // Check both HTTP health and WebSocket connection
    checkBackendStatus().then(httpOk => {
      sendResponse({ 
        isRunning: httpOk && isConnected,
        websocket: isConnected 
      });
    });
    return true; // Keep message channel open for async response
  } else if (request.action === 'stopReading') {
    // Send stop message to all tabs
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { action: 'stopAudio' }).catch(() => {});
      });
    });
    sendResponse({ success: true });
  } else if (request.action === 'getVoices') {
    // Request voices list via WebSocket
    if (isConnected && socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'get_voices' }));
      // For simplicity, return default voices for now
      sendResponse({ 
        voices: [
          {id: 'af_bella', name: 'Bella (American Female)'},
          {id: 'af_nicole', name: 'Nicole (American Female)'},
          {id: 'am_adam', name: 'Adam (American Male)'}
        ] 
      });
    } else {
      sendResponse({ voices: [] });
    }
  }
});

// Initialize WebSocket on startup
initializeWebSocket();

// Reconnect WebSocket if extension wakes up
chrome.runtime.onStartup.addListener(() => {
  if (!isConnected) {
    initializeWebSocket();
  }
});

// Clean up pending requests periodically
setInterval(() => {
  const now = Date.now();
  for (const [requestId, request] of pendingRequests.entries()) {
    if (now - request.timestamp > 60000) { // Remove requests older than 1 minute
      pendingRequests.delete(requestId);
    }
  }
}, 30000);

// Send periodic ping to keep connection alive
setInterval(() => {
  if (isConnected && socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'ping' }));
  }
}, 20000);