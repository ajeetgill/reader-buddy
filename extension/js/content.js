// Content script for Reader Buddy
// Handles text selection and audio playback on web pages

let currentAudio = null;
let floatingButton = null;
let selectedTextCache = null;

// Create floating button for selected text
function createFloatingButton(x, y) {
  removeFloatingButton();
  
  floatingButton = document.createElement('div');
  floatingButton.className = 'reader-buddy-floating-button';
  floatingButton.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polygon points="5 3 19 12 5 21 5 3"></polygon>
    </svg>
    Read
  `;
  
  floatingButton.style.left = `${x}px`;
  floatingButton.style.top = `${y}px`;
  
  // Use mousedown instead of click to capture before selection is lost
  floatingButton.addEventListener('mousedown', (e) => {
    e.preventDefault(); // Prevent text deselection
    e.stopPropagation();
    
    const textToRead = selectedTextCache || window.getSelection().toString().trim();
    if (textToRead) {
      showStatus('Generating speech...');
      
      // Send message to background script
      chrome.runtime.sendMessage({
        action: 'readText',
        text: textToRead
      }, (response) => {
        if (chrome.runtime.lastError) {
          showError('Failed to communicate with extension. Please reload the page.');
          hideStatus();
        }
      });
    }
    removeFloatingButton();
  });
  
  document.body.appendChild(floatingButton);
}

// Remove floating button
function removeFloatingButton() {
  if (floatingButton) {
    floatingButton.remove();
    floatingButton = null;
    selectedTextCache = null;
  }
}

// Handle text selection
document.addEventListener('mouseup', (e) => {
  // Don't show button if clicking on the button itself
  if (e.target.closest('.reader-buddy-floating-button')) {
    return;
  }
  
  setTimeout(() => {
    const selectedText = window.getSelection().toString().trim();
    if (selectedText && selectedText.length > 0) {
      // Cache the selected text
      selectedTextCache = selectedText;
      
      // Get selection coordinates
      const selection = window.getSelection();
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      
      // Position button near selection
      const x = rect.left + window.scrollX;
      const y = rect.bottom + window.scrollY + 5;
      
      createFloatingButton(x, y);
    } else {
      removeFloatingButton();
    }
  }, 10);
});

// Hide button when selection is cleared
document.addEventListener('selectionchange', () => {
  const selectedText = window.getSelection().toString().trim();
  if (!selectedText && floatingButton) {
    removeFloatingButton();
  }
});

// Play audio
function playAudio(audioUrl) {
  stopAudio();
  showStatus('Loading audio...');
  
  currentAudio = new Audio(audioUrl);
  
  // Add error handling
  currentAudio.addEventListener('error', (e) => {
    console.error('Audio error:', e);
    showError('Failed to play audio. Make sure the backend server is running.');
    hideStatus();
  });
  
  currentAudio.addEventListener('loadeddata', () => {
    showStatus('Playing...');
  });
  
  currentAudio.addEventListener('play', () => {
    showStatus('Playing...');
  });
  
  currentAudio.play().catch(error => {
    console.error('Playback failed:', error);
    showError('Failed to play audio: ' + error.message);
    hideStatus();
  });
  
  // Highlight text being read
  const selection = window.getSelection();
  if (selection.rangeCount > 0) {
    const range = selection.getRangeAt(0);
    const span = document.createElement('span');
    span.className = 'reader-buddy-reading';
    
    try {
      range.surroundContents(span);
    } catch (e) {
      // Handle complex selections
      console.warn('Could not highlight selection:', e);
    }
  }
  
  currentAudio.addEventListener('ended', () => {
    // Remove highlight when done
    const highlights = document.querySelectorAll('.reader-buddy-reading');
    highlights.forEach(el => {
      const parent = el.parentNode;
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
    });
    hideStatus();
  });
}

// Stop audio
function stopAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
}

// Show error message
function showError(message) {
  const errorDiv = document.createElement('div');
  errorDiv.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: #f44336;
    color: white;
    padding: 15px 20px;
    border-radius: 4px;
    z-index: 10000;
    max-width: 300px;
    box-shadow: 0 2px 5px rgba(0,0,0,0.2);
  `;
  errorDiv.textContent = message;
  
  document.body.appendChild(errorDiv);
  
  setTimeout(() => {
    errorDiv.remove();
  }, 5000);
}

// Show status message
function showStatus(message) {
  hideStatus(); // Remove any existing status
  
  const statusDiv = document.createElement('div');
  statusDiv.id = 'reader-buddy-status';
  statusDiv.innerHTML = `
    <div style="display: flex; align-items: center; gap: 8px;">
      <div class="reader-buddy-spinner"></div>
      <span>${message}</span>
    </div>
  `;
  statusDiv.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    background-color: #2196F3;
    color: white;
    padding: 12px 24px;
    border-radius: 24px;
    box-shadow: 0 2px 10px rgba(0,0,0,0.2);
    z-index: 10001;
    font-family: Arial, sans-serif;
    font-size: 14px;
  `;
  
  // Add spinner animation
  if (!document.getElementById('reader-buddy-styles')) {
    const style = document.createElement('style');
    style.id = 'reader-buddy-styles';
    style.textContent = `
      .reader-buddy-spinner {
        width: 16px;
        height: 16px;
        border: 2px solid #ffffff30;
        border-top-color: white;
        border-radius: 50%;
        animation: reader-buddy-spin 1s linear infinite;
      }
      @keyframes reader-buddy-spin {
        to { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(style);
  }
  
  document.body.appendChild(statusDiv);
}

// Hide status message
function hideStatus() {
  const statusDiv = document.getElementById('reader-buddy-status');
  if (statusDiv) {
    statusDiv.remove();
  }
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'playAudio') {
    playAudio(request.audioUrl);
  } else if (request.action === 'stopAudio') {
    stopAudio();
  } else if (request.action === 'showError') {
    showError(request.message);
  } else if (request.action === 'getSelectedText') {
    const selectedText = window.getSelection().toString().trim();
    sendResponse({ text: selectedText });
  }
});

// Clean up on page unload
window.addEventListener('unload', () => {
  stopAudio();
  removeFloatingButton();
});
