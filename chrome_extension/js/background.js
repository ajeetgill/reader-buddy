// Background service worker for Reader Buddy
// Handles communication between content scripts, popup, and backend server

const BACKEND_URL = 'http://localhost:8000';

// Check if backend server is running
async function checkBackendStatus() {
  try {
    const response = await fetch(`${BACKEND_URL}/health`);
    return response.ok;
  } catch (error) {
    return false;
  }
}

// Create context menu item
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'reader-buddy-read',
    title: 'Read with Reader Buddy',
    contexts: ['selection']
  });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'reader-buddy-read' && info.selectionText) {
    sendToTTS(info.selectionText, tab.id);
  }
});

// Send text to TTS backend
async function sendToTTS(text, tabId) {
  try {
    // Check backend status first
    const isBackendRunning = await checkBackendStatus();
    if (!isBackendRunning) {
      chrome.tabs.sendMessage(tabId, {
        action: 'showError',
        message: 'Backend server is not running. Please start the server.'
      });
      return;
    }

    // Send to backend
    const response = await fetch(`${BACKEND_URL}/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text,
        voice: 'af_bella', // Default voice, will be configurable later
        speed: 1.0
      })
    });

    if (response.ok) {
      const audioBlob = await response.blob();
      
      // Convert blob to base64 data URL (required for Manifest V3)
      const reader = new FileReader();
      reader.onloadend = function() {
        const base64data = reader.result;
        
        // Send base64 audio data to content script
        chrome.tabs.sendMessage(tabId, {
          action: 'playAudio',
          audioUrl: base64data
        }, (response) => {
          if (chrome.runtime.lastError) {
            console.error('Error sending audio to tab:', chrome.runtime.lastError);
          } else {
            console.log('Audio sent successfully');
          }
        });
      };
      reader.readAsDataURL(audioBlob);
    } else {
      const error = await response.text();
      throw new Error(`TTS request failed: ${error}`);
    }
  } catch (error) {
    console.error('TTS error:', error);
    chrome.tabs.sendMessage(tabId, {
      action: 'showError',
      message: 'Failed to generate speech. Please try again.'
    });
  }
}

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'readText') {
    // Get tab ID from sender (content script) or request (popup)
    const tabId = sender.tab?.id || request.tabId;
    
    if (tabId) {
      // Call sendToTTS and wait for it to complete
      sendToTTS(request.text, tabId).then(() => {
        sendResponse({ success: true });
      }).catch((error) => {
        sendResponse({ success: false, error: error.message });
      });
    } else {
      sendResponse({ success: false, error: 'No tab ID found' });
    }
    return true; // Keep message channel open for async response
  } else if (request.action === 'checkBackend') {
    checkBackendStatus().then(status => {
      sendResponse({ isRunning: status });
    });
    return true; // Keep message channel open for async response
  } else if (request.action === 'stopReading') {
    // Send stop message to all tabs
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { action: 'stopAudio' });
      });
    });
    sendResponse({ success: true });
  }
});

// Handle extension icon click
chrome.action.onClicked.addListener((tab) => {
  // Get selected text from active tab
  chrome.tabs.sendMessage(tab.id, { action: 'getSelectedText' }, (response) => {
    if (response && response.text) {
      sendToTTS(response.text, tab.id);
    }
  });
});
