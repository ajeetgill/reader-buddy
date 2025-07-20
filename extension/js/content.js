// Content script for Reader Buddy
// Handles text selection and audio playback on web pages

let currentAudio = null;
let floatingWidget = null;
let selectedTextCache = null;
let widgetPosition = { x: null, y: null };
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let isPlaying = false;
let isPaused = false;
let currentSpeed = 1.0;
let currentVoice = 'af_bella';
let currentVolume = 1.0;
let audioDuration = 0;
let currentTime = 0;
let progressInterval = null;
let isMinimized = false;
let userPreferences = {
  speed: 1.0,
  voice: 'af_bella',
  volume: 1.0,
  theme: 'auto',
  position: null
};

// Load user preferences
async function loadPreferences() {
  try {
    const stored = await chrome.storage.local.get(['readerBuddyPrefs']);
    if (stored.readerBuddyPrefs) {
      userPreferences = { ...userPreferences, ...stored.readerBuddyPrefs };
      currentSpeed = userPreferences.speed;
      currentVoice = userPreferences.voice;
      currentVolume = userPreferences.volume;
    }
  } catch (error) {
    console.error('Failed to load preferences:', error);
  }
}

// Save user preferences
async function savePreferences() {
  try {
    await chrome.storage.local.set({ readerBuddyPrefs: userPreferences });
  } catch (error) {
    console.error('Failed to save preferences:', error);
  }
}

// Create enhanced floating widget
function createFloatingWidget(x, y) {
  removeFloatingWidget();
  
  floatingWidget = document.createElement('div');
  floatingWidget.className = 'reader-buddy-widget';
  floatingWidget.setAttribute('role', 'application');
  floatingWidget.setAttribute('aria-label', 'Text to Speech Controls');
  
  // Apply theme
  const theme = getTheme();
  floatingWidget.setAttribute('data-theme', theme);
  
  // Set position
  if (userPreferences.position) {
    floatingWidget.style.left = `${userPreferences.position.x}px`;
    floatingWidget.style.top = `${userPreferences.position.y}px`;
  } else {
    floatingWidget.style.left = `${x}px`;
    floatingWidget.style.top = `${y}px`;
  }
  
  floatingWidget.innerHTML = `
    <div class="widget-header">
      <div class="widget-drag-handle">⋮⋮</div>
      <span class="widget-title">Reader Buddy</span>
      <button class="widget-minimize" aria-label="Minimize">➖</button>
      <button class="widget-close" aria-label="Close">✖</button>
    </div>
    
    <div class="widget-content">
      <!-- Audio controls -->
      <div class="audio-controls">
        <button class="control-btn btn-skip-back" aria-label="Skip backward 5 seconds">⏪</button>
        <button class="control-btn btn-play-pause" aria-label="Play">
          <span class="play-icon">▶️</span>
          <span class="pause-icon" style="display: none;">⏸️</span>
        </button>
        <button class="control-btn btn-stop" aria-label="Stop">⏹️</button>
        <button class="control-btn btn-skip-forward" aria-label="Skip forward 5 seconds">⏩</button>
      </div>
      
      <!-- Progress bar -->
      <div class="progress-container">
        <span class="time-current">0:00</span>
        <div class="progress-bar" role="slider" aria-label="Playback progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="progress-fill"></div>
          <div class="progress-handle"></div>
        </div>
        <span class="time-duration">0:00</span>
      </div>
      
      <!-- Speed control -->
      <div class="control-group">
        <label for="speed-control">Speed:</label>
        <input type="range" id="speed-control" class="speed-slider" min="0.5" max="4" step="0.25" value="${currentSpeed}" aria-label="Playback speed"/>
        <span class="speed-value">${currentSpeed}x</span>
      </div>
      
      <!-- Volume control -->
      <div class="control-group">
        <label for="volume-control">Volume:</label>
        <input type="range" id="volume-control" class="volume-slider" min="0" max="1" step="0.1" value="${currentVolume}" aria-label="Volume"/>
        <span class="volume-value">${Math.round(currentVolume * 100)}%</span>
      </div>
      
      <!-- Voice selection -->
      <div class="control-group">
        <label for="voice-select">Voice:</label>
        <select id="voice-select" class="voice-dropdown" aria-label="Voice selection">
          <option value="af_bella">Bella (American Female)</option>
          <option value="af_nicole">Nicole (American Female)</option>
          <option value="af_sarah">Sarah (American Female)</option>
          <option value="af_sky">Sky (American Female)</option>
          <option value="am_adam">Adam (American Male)</option>
          <option value="am_michael">Michael (American Male)</option>
          <option value="bf_emma">Emma (British Female)</option>
          <option value="bf_isabella">Isabella (British Female)</option>
          <option value="bm_george">George (British Male)</option>
          <option value="bm_lewis">Lewis (British Male)</option>
          <option value="af_heart">Heart (American Female)</option>
        </select>
      </div>
    </div>
    
    <div class="widget-minimized" style="display: none;">
      <div class="widget-drag-handle-mini">⋮⋮</div>
      <button class="btn-expand" aria-label="Expand">🧩</button>
      <button class="btn-play-pause-mini" aria-label="Play">
        <span class="play-icon">▶️</span>
        <span class="pause-icon" style="display: none;">⏸️</span>
      </button>
      <button class="btn-stop-mini" aria-label="Stop">⏹️</button>
      <button class="btn-close-mini" aria-label="Close">✖</button>
    </div>
  `;
  
  // Set initial values
  const voiceSelect = floatingWidget.querySelector('#voice-select');
  if (voiceSelect) {
    voiceSelect.value = currentVoice;
  }
  
  // Add event listeners
  setupWidgetEventListeners();
  
  // Add to page with animation
  document.body.appendChild(floatingWidget);
  requestAnimationFrame(() => {
    floatingWidget.classList.add('widget-visible');
  });
}

// Setup widget event listeners
function setupWidgetEventListeners() {
  if (!floatingWidget) return;
  
  // Drag functionality
  const dragHandle = floatingWidget.querySelector('.widget-drag-handle');
  if (dragHandle) {
    dragHandle.addEventListener('mousedown', startDragging);
  }
  
  const dragHandleMini = floatingWidget.querySelector('.widget-drag-handle-mini');
  if (dragHandleMini) {
    dragHandleMini.addEventListener('mousedown', startDragging);
  }
  
  // Control buttons
  const closeBtn = floatingWidget.querySelector('.widget-close');
  if (closeBtn) closeBtn.addEventListener('click', removeFloatingWidget);
  
  const minimizeBtn = floatingWidget.querySelector('.widget-minimize');
  if (minimizeBtn) minimizeBtn.addEventListener('click', toggleMinimize);
  
  const expandBtn = floatingWidget.querySelector('.btn-expand');
  if (expandBtn) expandBtn.addEventListener('click', toggleMinimize);
  
  // Mini controls
  const playPauseMiniBtn = floatingWidget.querySelector('.btn-play-pause-mini');
  if (playPauseMiniBtn) playPauseMiniBtn.addEventListener('click', togglePlayPause);
  
  const stopMiniBtn = floatingWidget.querySelector('.btn-stop-mini');
  if (stopMiniBtn) stopMiniBtn.addEventListener('click', stopAudio);
  
  const closeMiniBtn = floatingWidget.querySelector('.btn-close-mini');
  if (closeMiniBtn) closeMiniBtn.addEventListener('click', removeFloatingWidget);
  
  const playPauseBtn = floatingWidget.querySelector('.btn-play-pause');
  if (playPauseBtn) playPauseBtn.addEventListener('click', togglePlayPause);
  
  const stopBtn = floatingWidget.querySelector('.btn-stop');
  if (stopBtn) stopBtn.addEventListener('click', stopAudio);
  
  const skipBackBtn = floatingWidget.querySelector('.btn-skip-back');
  if (skipBackBtn) skipBackBtn.addEventListener('click', () => skipAudio(-5));
  
  const skipForwardBtn = floatingWidget.querySelector('.btn-skip-forward');
  if (skipForwardBtn) skipForwardBtn.addEventListener('click', () => skipAudio(5));
  
  // Sliders
  const speedSlider = floatingWidget.querySelector('.speed-slider');
  if (speedSlider) {
    speedSlider.addEventListener('input', (e) => {
      currentSpeed = parseFloat(e.target.value);
      userPreferences.speed = currentSpeed;
      const speedValue = floatingWidget.querySelector('.speed-value');
      if (speedValue) speedValue.textContent = `${currentSpeed}x`;
      if (currentAudio) {
        currentAudio.playbackRate = currentSpeed;
      }
      savePreferences();
    });
  }
  
  const volumeSlider = floatingWidget.querySelector('.volume-slider');
  if (volumeSlider) {
    volumeSlider.addEventListener('input', (e) => {
      currentVolume = parseFloat(e.target.value);
      userPreferences.volume = currentVolume;
      const volumeValue = floatingWidget.querySelector('.volume-value');
      if (volumeValue) volumeValue.textContent = `${Math.round(currentVolume * 100)}%`;
      if (currentAudio) {
        currentAudio.volume = currentVolume;
      }
      savePreferences();
    });
  }
  
  // Voice selection
  const voiceSelect = floatingWidget.querySelector('#voice-select');
  if (voiceSelect) {
    voiceSelect.addEventListener('change', (e) => {
      currentVoice = e.target.value;
      userPreferences.voice = currentVoice;
      savePreferences();
    });
  }
  
  // Progress bar interaction
  const progressBar = floatingWidget.querySelector('.progress-bar');
  if (progressBar) {
    progressBar.addEventListener('click', (e) => {
      if (currentAudio && audioDuration > 0) {
        const rect = progressBar.getBoundingClientRect();
        const percent = (e.clientX - rect.left) / rect.width;
        currentAudio.currentTime = percent * audioDuration;
      }
    });
  }
  
  // Keyboard shortcuts (local to widget)
  floatingWidget.addEventListener('keydown', handleWidgetKeyboard);
}

// Remove floating widget
function removeFloatingWidget() {
  if (floatingWidget) {
    floatingWidget.classList.remove('widget-visible');
    setTimeout(() => {
      if (floatingWidget) {
        floatingWidget.remove();
        floatingWidget = null;
      }
    }, 300);
    selectedTextCache = null;
    stopAudio();
  }
}

// Get current theme
function getTheme() {
  if (userPreferences.theme === 'auto') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return userPreferences.theme;
}

// Toggle minimize/expand
function toggleMinimize() {
  if (!floatingWidget) return;
  
  isMinimized = !isMinimized;
  const content = floatingWidget.querySelector('.widget-content');
  const minimized = floatingWidget.querySelector('.widget-minimized');
  const header = floatingWidget.querySelector('.widget-header');
  
  if (content && minimized && header) {
    if (isMinimized) {
      content.style.display = 'none';
      minimized.style.display = 'flex';
      header.style.display = 'none';
      floatingWidget.classList.add('minimized');
    } else {
      content.style.display = 'block';
      minimized.style.display = 'none';
      header.style.display = 'flex';
      floatingWidget.classList.remove('minimized');
    }
  }
}

// Handle widget keyboard shortcuts
function handleWidgetKeyboard(e) {
  switch(e.key) {
    case ' ':
      e.preventDefault();
      togglePlayPause();
      break;
    case 'Escape':
      e.preventDefault();
      removeFloatingWidget();
      break;
    case 'ArrowUp':
      e.preventDefault();
      adjustSpeed(0.25);
      break;
    case 'ArrowDown':
      e.preventDefault();
      adjustSpeed(-0.25);
      break;
    case 'ArrowLeft':
      if (e.shiftKey) {
        e.preventDefault();
        skipAudio(-5);
      }
      break;
    case 'ArrowRight':
      if (e.shiftKey) {
        e.preventDefault();
        skipAudio(5);
      }
      break;
  }
}

// Adjust playback speed
function adjustSpeed(delta) {
  const newSpeed = Math.max(0.5, Math.min(4, currentSpeed + delta));
  if (floatingWidget) {
    const speedSlider = floatingWidget.querySelector('.speed-slider');
    if (speedSlider) {
      speedSlider.value = newSpeed;
      speedSlider.dispatchEvent(new Event('input'));
    }
  }
}

// Handle text selection
document.addEventListener('mouseup', (e) => {
  // Don't show widget if clicking on widget itself
  if (e.target.closest('.reader-buddy-widget')) {
    return;
  }
  
  setTimeout(() => {
    const selectedText = window.getSelection().toString().trim();
    if (selectedText && selectedText.length > 0) {
      // Cache the selected text
      selectedTextCache = selectedText;
      
      // Only create widget if one doesn't already exist
      if (!floatingWidget) {
        // Get selection coordinates
        const selection = window.getSelection();
        if (selection.rangeCount > 0) {
          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          
          // Position widget near selection with smart positioning
          let x = rect.left + window.scrollX;
          let y = rect.bottom + window.scrollY + 10;
          
          // Adjust position to keep widget in viewport
          const widgetWidth = 320;
          const widgetHeight = 280;
          
          if (x + widgetWidth > window.innerWidth + window.scrollX) {
            x = window.innerWidth + window.scrollX - widgetWidth - 20;
          }
          
          if (y + widgetHeight > window.innerHeight + window.scrollY) {
            y = rect.top + window.scrollY - widgetHeight - 10;
          }
          
          createFloatingWidget(x, y);
        }
      }
    }
  }, 10);
});

// Don't need selectionchange handler anymore since we're keeping the widget persistent

// Dragging functionality
function startDragging(e) {
  if (!floatingWidget) return;
  
  isDragging = true;
  const rect = floatingWidget.getBoundingClientRect();
  dragOffset.x = e.clientX - rect.left;
  dragOffset.y = e.clientY - rect.top;
  
  document.addEventListener('mousemove', onDrag);
  document.addEventListener('mouseup', stopDragging);
  
  floatingWidget.style.transition = 'none';
}

function onDrag(e) {
  if (!isDragging || !floatingWidget) return;
  
  const x = e.clientX - dragOffset.x + window.scrollX;
  const y = e.clientY - dragOffset.y + window.scrollY;
  
  floatingWidget.style.left = `${x}px`;
  floatingWidget.style.top = `${y}px`;
  
  widgetPosition.x = x;
  widgetPosition.y = y;
}

function stopDragging() {
  isDragging = false;
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', stopDragging);
  
  if (floatingWidget) {
    floatingWidget.style.transition = '';
    
    // Save position
    userPreferences.position = { x: widgetPosition.x, y: widgetPosition.y };
    savePreferences();
  }
}

// Toggle play/pause
function togglePlayPause() {
  if (!floatingWidget) return;
  
  if (isPlaying && !isPaused) {
    pauseAudio();
  } else if (isPaused) {
    resumeAudio();
  } else {
    playSelectedText();
  }
}

// Play selected text
function playSelectedText() {
  const textToRead = selectedTextCache || window.getSelection().toString().trim();
  if (!textToRead) return;
  
  showStatus('Generating speech...');
  
  // Send message to background script with voice and speed
  chrome.runtime.sendMessage({
    action: 'readText',
    text: textToRead,
    voice: currentVoice,
    speed: currentSpeed
  }, (response) => {
    if (chrome.runtime.lastError) {
      showError('Failed to communicate with extension. Please reload the page.');
      hideStatus();
    }
  });
}

// Pause audio
function pauseAudio() {
  if (currentAudio && isPlaying) {
    currentAudio.pause();
    isPaused = true;
    updatePlayPauseButton();
    clearInterval(progressInterval);
  }
}

// Resume audio
function resumeAudio() {
  if (currentAudio && isPaused) {
    currentAudio.play().catch(error => {
      console.error('Resume failed:', error);
    });
    isPaused = false;
    updatePlayPauseButton();
    startProgressTracking();
  }
}

// Skip audio forward/backward
function skipAudio(seconds) {
  if (currentAudio) {
    currentAudio.currentTime = Math.max(0, Math.min(audioDuration, currentAudio.currentTime + seconds));
    updateProgress();
  }
}

// Update play/pause button
function updatePlayPauseButton() {
  if (!floatingWidget) return;
  
  // Update main play/pause button
  const playIcon = floatingWidget.querySelector('.btn-play-pause .play-icon');
  const pauseIcon = floatingWidget.querySelector('.btn-play-pause .pause-icon');
  const button = floatingWidget.querySelector('.btn-play-pause');
  
  if (playIcon && pauseIcon && button) {
    if (isPlaying && !isPaused) {
      playIcon.style.display = 'none';
      pauseIcon.style.display = 'inline';
      button.setAttribute('aria-label', 'Pause');
    } else {
      playIcon.style.display = 'inline';
      pauseIcon.style.display = 'none';
      button.setAttribute('aria-label', 'Play');
    }
  }
  
  // Update mini play/pause button
  const playIconMini = floatingWidget.querySelector('.btn-play-pause-mini .play-icon');
  const pauseIconMini = floatingWidget.querySelector('.btn-play-pause-mini .pause-icon');
  const buttonMini = floatingWidget.querySelector('.btn-play-pause-mini');
  
  if (playIconMini && pauseIconMini && buttonMini) {
    if (isPlaying && !isPaused) {
      playIconMini.style.display = 'none';
      pauseIconMini.style.display = 'inline';
      buttonMini.setAttribute('aria-label', 'Pause');
    } else {
      playIconMini.style.display = 'inline';
      pauseIconMini.style.display = 'none';
      buttonMini.setAttribute('aria-label', 'Play');
    }
  }
}

// Play audio with enhanced features
function playAudio(audioUrl) {
  stopAudio();
  showStatus('Loading audio...');
  
  currentAudio = new Audio(audioUrl);
  currentAudio.playbackRate = currentSpeed;
  currentAudio.volume = currentVolume;
  
  // Add error handling
  currentAudio.addEventListener('error', (e) => {
    console.error('Audio error:', e);
    showError('Failed to play audio. Make sure the backend server is running.');
    hideStatus();
    isPlaying = false;
    updatePlayPauseButton();
  });
  
  currentAudio.addEventListener('loadedmetadata', () => {
    audioDuration = currentAudio.duration;
    updateProgress();
  });
  
  currentAudio.addEventListener('play', () => {
    showStatus('Playing...');
    isPlaying = true;
    isPaused = false;
    updatePlayPauseButton();
    startProgressTracking();
    setTimeout(hideStatus, 1000);
  });
  
  currentAudio.play().catch(error => {
    console.error('Playback failed:', error);
    showError('Failed to play audio: ' + error.message);
    hideStatus();
    isPlaying = false;
    updatePlayPauseButton();
  });
  
  currentAudio.addEventListener('ended', () => {
    isPlaying = false;
    isPaused = false;
    updatePlayPauseButton();
    clearInterval(progressInterval);
    currentTime = 0;
    updateProgress();
  });
}

// Start progress tracking
function startProgressTracking() {
  clearInterval(progressInterval);
  progressInterval = setInterval(updateProgress, 100);
}

// Update progress bar
function updateProgress() {
  if (!floatingWidget || !currentAudio) return;
  
  const current = currentAudio ? currentAudio.currentTime : 0;
  const duration = audioDuration || 0;
  const percent = duration > 0 ? (current / duration) * 100 : 0;
  
  const progressFill = floatingWidget.querySelector('.progress-fill');
  const progressHandle = floatingWidget.querySelector('.progress-handle');
  const currentTimeSpan = floatingWidget.querySelector('.time-current');
  const durationSpan = floatingWidget.querySelector('.time-duration');
  
  if (progressFill) progressFill.style.width = `${percent}%`;
  if (progressHandle) progressHandle.style.left = `${percent}%`;
  if (currentTimeSpan) currentTimeSpan.textContent = formatTime(current);
  if (durationSpan) durationSpan.textContent = formatTime(duration);
  
  // Update ARIA attributes
  const progressBar = floatingWidget.querySelector('.progress-bar');
  if (progressBar) progressBar.setAttribute('aria-valuenow', Math.round(percent));
}

// Format time in mm:ss
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Stop audio
function stopAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  
  isPlaying = false;
  isPaused = false;
  currentTime = 0;
  clearInterval(progressInterval);
  updatePlayPauseButton();
  updateProgress();
}

// Show error message
function showError(message) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'reader-buddy-error';
  errorDiv.textContent = message;
  
  document.body.appendChild(errorDiv);
  
  setTimeout(() => {
    if (errorDiv && errorDiv.parentNode) {
      errorDiv.remove();
    }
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
  
  document.body.appendChild(statusDiv);
}

// Hide status message
function hideStatus() {
  const statusDiv = document.getElementById('reader-buddy-status');
  if (statusDiv && statusDiv.parentNode) {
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
  } else if (request.action === 'connectionStatus') {
    // Handle connection status updates
    if (!request.connected && floatingWidget) {
      showError('Lost connection to TTS server. Trying to reconnect...');
    }
  }
});

// Global keyboard shortcuts
document.addEventListener('keydown', (e) => {
  // Only handle if widget is visible and not focused on an input
  if (floatingWidget && !e.target.matches('input, select, textarea')) {
    if (e.key === ' ' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      togglePlayPause();
    }
  }
});

// Clean up on page unload
window.addEventListener('unload', () => {
  stopAudio();
  removeFloatingWidget();
});

// Initialize preferences on load
loadPreferences();

// Listen for theme changes
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (floatingWidget && userPreferences.theme === 'auto') {
    floatingWidget.setAttribute('data-theme', getTheme());
  }
});