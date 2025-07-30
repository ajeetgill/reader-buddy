// Content script for Reader Buddy
// Handles text selection and audio playback on web pages

let currentAudio = null;
let floatingWidget = null;
let selectedTextCache = null;
let widgetPosition = { x: null, y: null };
let isDragging = false;
let dragOffset = { x: 0, y: 0 };

// Unified audio state management
const AudioState = {
  STOPPED: 'stopped',
  PLAYING: 'playing',
  PAUSED: 'paused',
  LOADING: 'loading'
};

let audioState = AudioState.STOPPED;
let lastButtonClickTime = 0;
const BUTTON_DEBOUNCE_MS = 300;

let currentSpeed = 1.0;
let currentVoice = 'af_bella';
let currentVolume = 1.0;
let audioDuration = 0;
let currentTime = 0;
let progressInterval = null;
let isMinimized = false;

// New highlighting and synchronization system
let textHighlighter = null;
let sentenceHighlighter = null;
let audioSyncManager = null;
let sentenceAudioSync = null;
let simpleTextSync = null; // New simple sync system
let paragraphDetector = null;
let visualFeedbackManager = null;
let streamingPlayer = null;
let audioCache = null; // Audio cache manager
let currentStreamCache = null; // Current stream cache accumulator
let isHighlightingEnabled = true; // Enable by default
let currentPlayingContainer = null;
let isStreamingMode = false;
let progressOverlay = null;
let isBackendConnected = false; // Track backend connection status

// Performance monitoring
let performanceStats = {
  highlightingTime: 0,
  wordCount: 0,
  lastUpdate: Date.now()
};
let userPreferences = {
  speed: 1.0,
  voice: 'af_bella',
  volume: 1.0,
  theme: 'auto',
  position: null,
  crossfadingEnabled: true,
  initialPlaybackDelay: 500 // Default 500ms initial delay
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
  
  // Set position (convert to viewport coordinates)
  if (userPreferences.position) {
    floatingWidget.style.left = `${userPreferences.position.x}px`;
    floatingWidget.style.top = `${userPreferences.position.y}px`;
  } else {
    // Convert document coordinates to viewport coordinates
    const viewportX = x - window.scrollX;
    const viewportY = y - window.scrollY;
    floatingWidget.style.left = `${viewportX}px`;
    floatingWidget.style.top = `${viewportY}px`;
  }
  
  // Use lucide icons if available
  const icons = window.lucideIcons || {
    createIconElement: (name, attrs) => {
      console.warn(`Lucide icons not loaded, using placeholder for ${name}`);
      return '<svg width="24" height="24"></svg>';
    }
  };
  
  floatingWidget.innerHTML = `
    <div class="widget-header">
      <div class="widget-drag-handle">
        ${icons.createIconElement('gripVertical', { size: 16 })}
      </div>
      <span class="widget-title">Reader Buddy</span>
      <div class="widget-header-actions">
        <span class="connection-status ${isBackendConnected ? 'connected' : ''}" title="${isBackendConnected ? 'Connected' : 'Disconnected'}">
          ${icons.createIconElement(isBackendConnected ? 'wifi' : 'wifiOff', { size: 16 })}
        </span>
        <button class="widget-settings" aria-label="Settings" title="Settings">
          ${icons.createIconElement('settings', { size: 16 })}
        </button>
        <button class="widget-minimize" aria-label="Minimize" title="Minimize">
          ${icons.createIconElement('minus', { size: 16 })}
        </button>
        <button class="widget-close" aria-label="Close" title="Close">
          ${icons.createIconElement('x', { size: 16 })}
        </button>
      </div>
    </div>
    
    <div class="widget-content">
      <!-- Primary controls section (always visible) -->
      <div class="primary-controls">
        <div class="playback-controls">
          <button class="control-btn btn-skip-back" aria-label="Skip backward 5 seconds" title="Skip -5s">
            ${icons.createIconElement('skipBack', { size: 18 })}
          </button>
          <button class="control-btn btn-play-pause primary" aria-label="Play">
            <span class="play-icon">
              ${icons.createIconElement('play', { size: 28 })}
            </span>
            <span class="pause-icon" style="display: none;">
              ${icons.createIconElement('pause', { size: 28 })}
            </span>
            <span class="loading-icon" style="display: none;">
              ${icons.createIconElement('loader', { size: 28, class: 'lucide-spin' })}
            </span>
          </button>
          <button class="control-btn btn-skip-forward" aria-label="Skip forward 5 seconds" title="Skip +5s">
            ${icons.createIconElement('skipForward', { size: 18 })}
          </button>
          <button class="control-btn btn-stop" aria-label="Stop" title="Stop">
            ${icons.createIconElement('square', { size: 18 })}
          </button>
        </div>
        
        <!-- Volume control (always visible) -->
        <div class="volume-control-compact">
          <button class="volume-icon" aria-label="Volume">
            ${icons.createIconElement('volume2', { size: 18 })}
          </button>
          <input type="range" class="volume-slider-compact" min="0" max="1" step="0.05" value="${currentVolume}" aria-label="Volume"/>
        </div>
      </div>
      
      <!-- Progress bar (visible when playing) -->
      <div class="progress-section" style="display: none;">
        <div class="progress-container">
          <div class="progress-bar" role="slider" aria-label="Playback progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div class="progress-fill"></div>
            <div class="progress-handle"></div>
          </div>
        </div>
        <div class="progress-time">
          <span class="time-current">0:00</span>
          <span class="time-separator">/</span>
          <span class="time-duration">0:00</span>
        </div>
      </div>
      
      <!-- Settings panel (hidden by default) -->
      <div class="settings-panel" style="display: none;">
        <!-- Playback settings section -->
        <div class="settings-section">
          <button class="section-header" data-section="playback">
            <span class="section-icon">${icons.createIconElement('play', { size: 16 })}</span>
            <span class="section-title">Playback</span>
            <span class="section-arrow">${icons.createIconElement('chevronDown', { size: 16, class: 'section-arrow-icon' })}</span>
          </button>
          <div class="section-content" id="playback-section">
            <!-- Speed control -->
            <div class="control-row">
              <label for="speed-control" class="control-label">Speed</label>
              <div class="control-input">
                <input type="range" id="speed-control" class="speed-slider" min="0.5" max="4" step="0.25" value="${currentSpeed}" aria-label="Playback speed"/>
                <span class="speed-value">${currentSpeed}x</span>
              </div>
            </div>
            
            <!-- Voice selection -->
            <div class="control-row">
              <label for="voice-select" class="control-label">Voice</label>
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
        </div>
        
        <!-- Advanced settings section -->
        <div class="settings-section">
          <button class="section-header" data-section="advanced">
            <span class="section-icon">${icons.createIconElement('settings2', { size: 16 })}</span>
            <span class="section-title">Advanced</span>
            <span class="section-arrow">${icons.createIconElement('chevronDown', { size: 16, class: 'section-arrow-icon' })}</span>
          </button>
          <div class="section-content collapsed" id="advanced-section">
            <!-- Crossfading toggle -->
            <div class="control-row">
              <label class="checkbox-label">
                <input type="checkbox" id="crossfading-toggle" ${userPreferences.crossfadingEnabled ? 'checked' : ''} aria-label="Enable smooth audio crossfading"/>
                <span class="checkbox-custom"></span>
                <div class="checkbox-text-group">
                  <span class="checkbox-text">Smooth Crossfading</span>
                  <span class="checkbox-hint">Eliminates audio gaps</span>
                </div>
              </label>
            </div>
            
            <!-- Initial delay -->
            <div class="control-row">
              <label for="initial-delay-select" class="control-label">Initial Delay</label>
              <select id="initial-delay-select" class="control-select" aria-label="Select initial playback delay">
                <option value="0" ${userPreferences.initialPlaybackDelay === 0 ? 'selected' : ''}>None</option>
                <option value="250" ${userPreferences.initialPlaybackDelay === 250 ? 'selected' : ''}>250ms</option>
                <option value="500" ${userPreferences.initialPlaybackDelay === 500 ? 'selected' : ''}>500ms</option>
                <option value="750" ${userPreferences.initialPlaybackDelay === 750 ? 'selected' : ''}>750ms</option>
                <option value="1000" ${userPreferences.initialPlaybackDelay === 1000 ? 'selected' : ''}>1 second</option>
              </select>
            </div>
            
            <!-- Cache management -->
            <div class="control-row cache-row">
              <div class="cache-info">
                <span class="control-label">Audio Cache</span>
                <span id="cache-size" class="cache-size">Calculating...</span>
              </div>
              <button id="clear-cache-btn" class="clear-cache-btn">
                ${icons.createIconElement('trash2', { size: 14 })}
                Clear
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    
    <div class="widget-minimized" style="display: none;">
      <div class="widget-drag-handle-mini">
        ${icons.createIconElement('moreHorizontal', { size: 12 })}
      </div>
      <button class="btn-expand" aria-label="Expand">
        ${icons.createIconElement('maximize2', { size: 16 })}
      </button>
      <button class="btn-play-pause-mini" aria-label="Play">
        <span class="play-icon">
          ${icons.createIconElement('play', { size: 16 })}
        </span>
        <span class="pause-icon" style="display: none;">
          ${icons.createIconElement('pause', { size: 16 })}
        </span>
        <span class="loading-icon" style="display: none;">
          ${icons.createIconElement('loader', { size: 16, class: 'lucide-spin' })}
        </span>
      </button>
      <button class="btn-stop-mini" aria-label="Stop">
        ${icons.createIconElement('square', { size: 16 })}
      </button>
      <button class="btn-close-mini" aria-label="Close">
        ${icons.createIconElement('x', { size: 16 })}
      </button>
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
  
  // Drag functionality - make entire header draggable
  const widgetHeader = floatingWidget.querySelector('.widget-header');
  if (widgetHeader) {
    widgetHeader.addEventListener('mousedown', (e) => {
      // Don't start dragging if clicking on buttons
      if (e.target.closest('.widget-minimize') || e.target.closest('.widget-close') || e.target.closest('.widget-settings')) {
        return;
      }
      startDragging(e);
    });
  }
  
  // Also keep drag handle for minimized state
  const dragHandleMini = floatingWidget.querySelector('.widget-drag-handle-mini');
  if (dragHandleMini) {
    dragHandleMini.addEventListener('mousedown', startDragging);
  }
  
  // Control buttons
  const closeBtn = floatingWidget.querySelector('.widget-close');
  if (closeBtn) closeBtn.addEventListener('click', removeFloatingWidget);
  
  const minimizeBtn = floatingWidget.querySelector('.widget-minimize');
  if (minimizeBtn) minimizeBtn.addEventListener('click', toggleMinimize);
  
  // Settings button
  const settingsBtn = floatingWidget.querySelector('.widget-settings');
  if (settingsBtn) settingsBtn.addEventListener('click', toggleSettings);
  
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
      const newSpeed = parseFloat(e.target.value);
      
      // Only update if speed actually changed
      if (newSpeed === currentSpeed) return;
      
      currentSpeed = newSpeed;
      userPreferences.speed = currentSpeed;
      const speedValue = floatingWidget.querySelector('.speed-value');
      if (speedValue) speedValue.textContent = `${currentSpeed}x`;
      
      // For natural speed (not pitch shift), we need to regenerate audio
      // Only apply playback rate to regular audio for compatibility
      if (currentAudio && !isStreamingMode) {
        currentAudio.playbackRate = currentSpeed;
      }
      
      // For streaming mode, regenerate with new speed instead of pitch shifting
      if (isStreamingMode && streamingPlayer && (audioState === AudioState.PLAYING || audioState === AudioState.PAUSED)) {
        console.log('[Reader Buddy] Speed changed during streaming - regenerating audio');
        
        // Set loading state immediately
        audioState = AudioState.LOADING;
        updatePlayPauseButton();
        showStatus(`Adjusting speed to ${currentSpeed}x...`);
        
        // Stop current playback
        stopAudioOnly();
        
        // Regenerate with new speed after a brief delay
        setTimeout(() => {
          playSelectedText();
        }, 100);
      }
      
      // Update simple sync speed
      if (simpleTextSync && simpleTextSync.getState().isActive) {
        simpleTextSync.updateSpeed(currentSpeed);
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
      // Update streaming player volume
      if (isStreamingMode && streamingPlayer) {
        streamingPlayer.setVolume(currentVolume);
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
  
  // Crossfading toggle
  const crossfadingToggle = floatingWidget.querySelector('#crossfading-toggle');
  if (crossfadingToggle) {
    crossfadingToggle.addEventListener('change', (e) => {
      userPreferences.crossfadingEnabled = e.target.checked;
      
      // Apply crossfading setting to streaming player
      if (streamingPlayer && streamingPlayer.setCrossfadingEnabled) {
        streamingPlayer.setCrossfadingEnabled(userPreferences.crossfadingEnabled);
        console.log(`[Content] Crossfading ${userPreferences.crossfadingEnabled ? 'enabled' : 'disabled'}`);
      }
      
      savePreferences();
    });
  }
  
  // Initial delay select
  const initialDelaySelect = floatingWidget.querySelector('#initial-delay-select');
  if (initialDelaySelect) {
    initialDelaySelect.addEventListener('change', (e) => {
      userPreferences.initialPlaybackDelay = parseInt(e.target.value);
      
      // Apply initial delay setting to streaming player
      if (streamingPlayer && streamingPlayer.setInitialDelay) {
        streamingPlayer.setInitialDelay(userPreferences.initialPlaybackDelay);
        console.log(`[Content] Initial playback delay set to ${userPreferences.initialPlaybackDelay}ms`);
      }
      
      savePreferences();
    });
  }
  
  // Cache management
  const clearCacheBtn = floatingWidget.querySelector('#clear-cache-btn');
  if (clearCacheBtn) {
    clearCacheBtn.addEventListener('click', async () => {
      if (audioCache) {
        try {
          await audioCache.clearAll();
          showStatus('Audio cache cleared');
          updateCacheSize();
        } catch (error) {
          console.error('[Reader Buddy] Failed to clear cache:', error);
          showError('Failed to clear cache');
        }
      }
    });
  }
  
  // Update cache size display
  updateCacheSize();
  
  // Collapsible sections
  const sectionHeaders = floatingWidget.querySelectorAll('.section-header');
  sectionHeaders.forEach(header => {
    header.addEventListener('click', () => {
      const section = header.dataset.section;
      const content = floatingWidget.querySelector(`#${section}-section`);
      const arrow = header.querySelector('.section-arrow-icon');
      
      if (content) {
        content.classList.toggle('collapsed');
        arrow.classList.toggle('rotated');
      }
    });
  });
  
  // Volume control in primary section
  const volumeSliderCompact = floatingWidget.querySelector('.volume-slider-compact');
  if (volumeSliderCompact) {
    volumeSliderCompact.addEventListener('input', (e) => {
      currentVolume = parseFloat(e.target.value);
      userPreferences.volume = currentVolume;
      
      if (currentAudio) {
        currentAudio.volume = currentVolume;
      }
      
      if (isStreamingMode && streamingPlayer) {
        streamingPlayer.setVolume(currentVolume);
      }
      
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
  
  // Check backend connection status
  chrome.runtime.sendMessage({ action: 'checkBackend' }, (response) => {
    if (chrome.runtime.lastError) {
      updateConnectionStatus(false);
    } else if (response && response.isRunning) {
      updateConnectionStatus(true);
    } else {
      updateConnectionStatus(false);
    }
  });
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

// Toggle settings panel visibility
function toggleSettings() {
  if (!floatingWidget) return;
  
  const settingsPanel = floatingWidget.querySelector('.settings-panel');
  const settingsBtn = floatingWidget.querySelector('.widget-settings');
  const progressSection = floatingWidget.querySelector('.progress-section');
  
  if (!settingsPanel || !settingsBtn) return;
  
  // Toggle the settings panel
  const isExpanded = settingsPanel.style.display !== 'none';
  
  if (isExpanded) {
    settingsPanel.style.display = 'none';
    settingsPanel.classList.remove('expanded');
    settingsBtn.classList.remove('active');
  } else {
    settingsPanel.style.display = 'block';
    // Force a reflow to ensure the transition works
    settingsPanel.offsetHeight;
    settingsPanel.classList.add('expanded');
    settingsBtn.classList.add('active');
    
    // Show progress section if audio is playing
    if (progressSection && (isPlaying || isLoading)) {
      progressSection.style.display = 'flex';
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
          // Use viewport coordinates directly
          let x = rect.left;
          let y = rect.bottom + 10;
          
          // Adjust position to keep widget in viewport
          const widgetWidth = 320;
          const widgetHeight = 280;
          
          if (x + widgetWidth > window.innerWidth) {
            x = window.innerWidth - widgetWidth - 20;
          }
          
          if (y + widgetHeight > window.innerHeight) {
            y = rect.top - widgetHeight - 10;
          }
          
          // Convert back to document coordinates for createFloatingWidget
          x += window.scrollX;
          y += window.scrollY;
          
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
  
  // Use viewport coordinates for fixed positioning
  const x = e.clientX - dragOffset.x;
  const y = e.clientY - dragOffset.y;
  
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

// Toggle play/pause with debouncing and state validation
function togglePlayPause() {
  if (!floatingWidget) return;
  
  // Debounce rapid clicks
  const now = Date.now();
  if (now - lastButtonClickTime < BUTTON_DEBOUNCE_MS) {
    console.log('[Reader Buddy] Button click debounced');
    return;
  }
  lastButtonClickTime = now;
  
  console.log(`[Reader Buddy] Toggle play/pause - Current state: ${audioState}`);
  
  try {
    switch (audioState) {
      case AudioState.PLAYING:
        pauseAudio();
        break;
      case AudioState.PAUSED:
        resumeAudio();
        break;
      case AudioState.STOPPED:
        playSelectedText();
        break;
      case AudioState.LOADING:
        console.log('[Reader Buddy] Audio is loading, please wait...');
        showStatus('Loading audio, please wait...');
        break;
      default:
        console.warn('[Reader Buddy] Unknown audio state:', audioState);
        audioState = AudioState.STOPPED;
        updatePlayPauseButton();
    }
  } catch (error) {
    console.error('[Reader Buddy] Error in togglePlayPause:', error);
    showError('Failed to toggle playback');
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

// Initialize simple text sync for highlighting
function initializeSimpleTextSync(textToRead) {
  if (!simpleTextSync || !textToRead.trim()) {
    return false;
  }
  
  const startTime = performance.now();
  const wordCount = textToRead.split(/\s+/).length;
  
  console.log('[Reader Buddy] Initializing simple text sync...');
  console.log(`[Reader Buddy] Text length: ${textToRead.length}, Word count: ${wordCount}`);
  
  try {
    // Find the container for the selected text
    const selection = window.getSelection();
    let container = null;
    
    if (selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      container = range.commonAncestorContainer;
      if (container.nodeType === Node.TEXT_NODE) {
        container = container.parentElement;
      }
    }
    
    if (container) {
      const success = simpleTextSync.initialize(textToRead, container);
      if (success) {
        isHighlightingEnabled = true;
        currentPlayingContainer = container;
        
        // Set up progress callback
        simpleTextSync.onProgress((progress) => {
          console.log(`[Reader Buddy] Sync progress:`, progress);
          // Update progress bar if visible
          if (floatingWidget) {
            const progressBar = floatingWidget.querySelector('.progress-fill');
            if (progressBar) {
              progressBar.style.width = `${progress.progress}%`;
            }
            const currentTimeSpan = floatingWidget.querySelector('.time-current');
            if (currentTimeSpan) {
              currentTimeSpan.textContent = formatTime(progress.elapsed);
            }
          }
        });
        
        // Track performance
        const endTime = performance.now();
        performanceStats.highlightingTime = endTime - startTime;
        performanceStats.wordCount = wordCount;
        performanceStats.lastUpdate = Date.now();
        
        console.log(`[Reader Buddy] Simple sync initialized successfully:`, {
          time: `${performanceStats.highlightingTime.toFixed(2)}ms`,
          sentences: simpleTextSync.getState().sentences
        });
        
        return true;
      } else {
        console.warn('[Reader Buddy] Simple sync initialization failed');
      }
    } else {
      console.warn('[Reader Buddy] No container found for selected text');
    }
  } catch (error) {
    console.error('[Reader Buddy] Error initializing simple text sync:', error);
  }
  
  return false;
}

// Play cached audio
async function playCachedAudio(cachedData) {
  // Set state
  setAudioState(AudioState.LOADING);
  showStatus('Loading cached audio...');
  
  // Initialize streaming components if needed
  initializeStreamingComponents();
  
  // Convert cached data to streaming format
  const streamingData = cachedData.toStreamingFormat();
  
  // Start streaming player with cached data
  streamingPlayer.startStreaming(streamingData.sampleRate || 24000, userPreferences.initialPlaybackDelay);
  
  // Feed chunks to player
  for (let i = 0; i < streamingData.chunks.length; i++) {
    const chunk = streamingData.chunks[i];
    // Convert ArrayBuffer back to base64 for compatibility with existing player
    const uint8Array = new Uint8Array(chunk.buffer);
    const binaryString = uint8Array.reduce((acc, byte) => acc + String.fromCharCode(byte), '');
    const base64 = btoa(binaryString);
    
    await streamingPlayer.addChunk(base64, i, i === streamingData.chunks.length - 1);
  }
  
  // End streaming
  streamingPlayer.endStreaming();
  
  // Set streaming mode
  isStreamingMode = true;
  setAudioState(AudioState.PLAYING);
  
  // Initialize text sync if enabled
  if (isHighlightingEnabled && selectedTextCache && simpleTextSync) {
    const success = initializeSimpleTextSync(selectedTextCache);
    if (success) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      
      if (currentPlayingContainer) {
        currentPlayingContainer.classList.add('rb-playing');
      }
    }
  }
  
  hideStatus();
  console.log('[Reader Buddy] Cached audio playback started');
}

// Play selected text
async function playSelectedText() {
  const textToRead = selectedTextCache || window.getSelection().toString().trim();
  if (!textToRead) {
    showError('No text selected');
    return;
  }
  
  // Check text size limits
  const textLength = textToRead.length;
  const wordCount = textToRead.split(/\s+/).length;
  const MAX_TEXT_LENGTH = 50000;
  const MAX_WORD_COUNT = 8000;
  
  if (textLength > MAX_TEXT_LENGTH || wordCount > MAX_WORD_COUNT) {
    showError(`Selected text is too large (${wordCount} words). Please select a smaller portion (max ${MAX_WORD_COUNT} words).`);
    return;
  }
  
  // Check cache first
  if (audioCache) {
    try {
      const cachedData = await audioCache.get(textToRead, currentVoice, currentSpeed);
      if (cachedData) {
        console.log('[Reader Buddy] Playing from cache');
        await playCachedAudio(cachedData);
        return;
      }
    } catch (error) {
      console.error('[Reader Buddy] Cache lookup failed:', error);
      // Continue with normal flow
    }
  }
  
  // Set loading state for fresh audio generation
  setAudioState(AudioState.LOADING);
  showStatus('Generating speech...');
  
  // Initialize simple text sync for highlighting
  initializeSimpleTextSync(textToRead);
  
  // Send message to background script with voice and speed
  chrome.runtime.sendMessage({
    action: 'readText',
    text: textToRead,
    voice: currentVoice,
    speed: currentSpeed,
    streaming: true  // Enable streaming by default
  }, (response) => {
    // Note: chrome.runtime.lastError can occur even on successful operations
    // due to async nature of message passing. Only clean up highlighting
    // if we have a real error and no audio is playing
    if (chrome.runtime.lastError && !isPlaying) {
      console.warn('[Reader Buddy] Runtime error:', chrome.runtime.lastError);
      // Only show error and cleanup if we're sure it's a real failure
      if (chrome.runtime.lastError.message && 
          chrome.runtime.lastError.message.includes('Could not establish connection')) {
        showError('Failed to communicate with extension. Please:\n1. Reload the page (Ctrl/Cmd + R)\n2. If the issue persists, disable and re-enable the extension\n3. Check if other extensions are interfering.');
        hideStatus();
        cleanupHighlighting();
      }
    }
  });
}

// Clean up highlighting and synchronization
function cleanupHighlighting() {
  if (textHighlighter) {
    textHighlighter.cleanup();
  }
  
  if (sentenceHighlighter) {
    sentenceHighlighter.cleanup();
  }
  
  if (audioSyncManager) {
    audioSyncManager.cleanup();
  }
  
  if (sentenceAudioSync) {
    sentenceAudioSync.reset();
  }
  
  if (simpleTextSync) {
    simpleTextSync.cleanup();
  }
  
  if (currentPlayingContainer) {
    currentPlayingContainer.classList.remove('rb-text-interactive', 'rb-playing', 'rb-text-synced');
    currentPlayingContainer = null;
  }
  
  // Progress overlay disabled
  // removeProgressOverlay();
  
  isHighlightingEnabled = true; // Keep enabled for next use
}

// Clean up all extension systems (when extension is disabled/removed)
function cleanupAllSystems() {
  cleanupHighlighting();
  
  if (paragraphDetector) {
    paragraphDetector.cleanup();
  }
  
  if (visualFeedbackManager) {
    visualFeedbackManager.cleanup();
  }
}

// Pause audio
function pauseAudio() {
  if (audioState !== AudioState.PLAYING) {
    console.warn('[Reader Buddy] Cannot pause - not currently playing');
    return;
  }
  
  try {
    if (isStreamingMode && streamingPlayer) {
      streamingPlayer.pause();
      setAudioState(AudioState.PAUSED);
      
      // Pause synchronization
      if (audioSyncManager) {
        audioSyncManager.pause();
      }
      
      if (sentenceAudioSync) {
        sentenceAudioSync.pause();
      }
      
      if (simpleTextSync) {
        simpleTextSync.pause();
      }
      
      console.log('[Reader Buddy] Streaming audio paused');
    } else if (currentAudio) {
      currentAudio.pause();
      setAudioState(AudioState.PAUSED);
      clearInterval(progressInterval);
      
      // Pause synchronization
      if (audioSyncManager) {
        audioSyncManager.pause();
      }
      
      if (simpleTextSync) {
        simpleTextSync.pause();
      }
      
      console.log('[Reader Buddy] Audio paused, highlighting preserved');
    } else {
      console.error('[Reader Buddy] No audio to pause');
      setAudioState(AudioState.STOPPED);
    }
  } catch (error) {
    console.error('[Reader Buddy] Error pausing audio:', error);
    showError('Failed to pause audio. The audio stream may have been interrupted. Try stopping and restarting.');
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

// Resume audio
function resumeAudio() {
  if (audioState !== AudioState.PAUSED) {
    console.warn('[Reader Buddy] Cannot resume - not currently paused');
    return;
  }
  
  try {
    if (isStreamingMode && streamingPlayer) {
      streamingPlayer.resume(); // Use proper resume method
      audioState = AudioState.PLAYING;
      updatePlayPauseButton();
      
      // Resume synchronization
      if (audioSyncManager) {
        audioSyncManager.resume();
      }
      
      if (sentenceAudioSync) {
        sentenceAudioSync.resume();
      }
      
      if (simpleTextSync) {
        simpleTextSync.resume();
      }
      
      console.log('[Reader Buddy] Streaming audio resumed');
    } else if (currentAudio) {
      currentAudio.play().then(() => {
        setAudioState(AudioState.PLAYING);
        startProgressTracking();
        
        // Resume synchronization
        if (audioSyncManager) {
          audioSyncManager.resume();
        }
        
        if (simpleTextSync) {
          simpleTextSync.resume();
        }
        
        console.log('[Reader Buddy] Audio resumed');
      }).catch(error => {
        console.error('[Reader Buddy] Resume failed:', error);
        showError('Failed to resume audio. The audio session may have expired. Please select the text and try again.');
        audioState = AudioState.STOPPED;
        updatePlayPauseButton();
      });
    } else {
      console.error('[Reader Buddy] No audio to resume');
      setAudioState(AudioState.STOPPED);
    }
  } catch (error) {
    console.error('[Reader Buddy] Error resuming audio:', error);
    showError('Failed to resume audio. The audio session may have expired. Please select the text and try again.');
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

// Skip audio forward/backward
function skipAudio(seconds) {
  if (currentAudio) {
    currentAudio.currentTime = Math.max(0, Math.min(audioDuration, currentAudio.currentTime + seconds));
    updateProgress();
  }
}

// Helper function to safely set audio state
function setAudioState(newState) {
  const oldState = audioState;
  audioState = newState;
  console.log(`[Reader Buddy] Audio state changed: ${oldState} -> ${newState}`);
  updatePlayPauseButton();
}

// Update play/pause button
function updatePlayPauseButton() {
  if (!floatingWidget) return;
  
  const isShowingPause = audioState === AudioState.PLAYING;
  const isLoading = audioState === AudioState.LOADING;
  
  // Update progress section visibility
  const progressSection = floatingWidget.querySelector('.progress-section');
  if (progressSection) {
    if (audioState === AudioState.PLAYING || audioState === AudioState.PAUSED) {
      progressSection.style.display = 'flex';
    } else if (audioState === AudioState.IDLE) {
      progressSection.style.display = 'none';
    }
  }
  
  // Update main play/pause button
  const playIcon = floatingWidget.querySelector('.btn-play-pause .play-icon');
  const pauseIcon = floatingWidget.querySelector('.btn-play-pause .pause-icon');
  const loadingIcon = floatingWidget.querySelector('.btn-play-pause .loading-icon');
  const button = floatingWidget.querySelector('.btn-play-pause');
  
  if (playIcon && pauseIcon && button) {
    if (isLoading && loadingIcon) {
      playIcon.style.display = 'none';
      pauseIcon.style.display = 'none';
      loadingIcon.style.display = 'inline';
      button.setAttribute('aria-label', 'Loading...');
    } else if (isShowingPause) {
      playIcon.style.display = 'none';
      pauseIcon.style.display = 'inline';
      if (loadingIcon) loadingIcon.style.display = 'none';
      button.setAttribute('aria-label', 'Pause');
    } else {
      playIcon.style.display = 'inline';
      pauseIcon.style.display = 'none';
      if (loadingIcon) loadingIcon.style.display = 'none';
      button.setAttribute('aria-label', 'Play');
    }
    button.disabled = isLoading;
    button.style.opacity = isLoading ? '0.7' : '1';
  }
  
  // Update mini play/pause button
  const playIconMini = floatingWidget.querySelector('.btn-play-pause-mini .play-icon');
  const pauseIconMini = floatingWidget.querySelector('.btn-play-pause-mini .pause-icon');
  const loadingIconMini = floatingWidget.querySelector('.btn-play-pause-mini .loading-icon');
  const buttonMini = floatingWidget.querySelector('.btn-play-pause-mini');
  
  if (playIconMini && pauseIconMini && buttonMini) {
    if (isLoading && loadingIconMini) {
      playIconMini.style.display = 'none';
      pauseIconMini.style.display = 'none';
      loadingIconMini.style.display = 'inline';
      buttonMini.setAttribute('aria-label', 'Loading...');
    } else if (isShowingPause) {
      playIconMini.style.display = 'none';
      pauseIconMini.style.display = 'inline';
      if (loadingIconMini) loadingIconMini.style.display = 'none';
      buttonMini.setAttribute('aria-label', 'Pause');
    } else {
      playIconMini.style.display = 'inline';
      pauseIconMini.style.display = 'none';
      if (loadingIconMini) loadingIconMini.style.display = 'none';
      buttonMini.setAttribute('aria-label', 'Play');
    }
    buttonMini.disabled = isLoading;
    buttonMini.style.opacity = isLoading ? '0.7' : '1';
  }
}

// Play audio with enhanced features
function playAudio(audioUrl) {
  // Only stop the audio, not the highlighting
  stopAudioOnly();
  showStatus('Loading audio...');
  setAudioState(AudioState.LOADING);
  
  currentAudio = new Audio(audioUrl);
  currentAudio.playbackRate = currentSpeed;
  currentAudio.volume = currentVolume;
  
  // Add error handling
  currentAudio.addEventListener('error', (e) => {
    console.error('Audio error:', e);
    showError('Failed to play audio. Please ensure:\n1. The TTS server is running (start with: python server.py)\n2. The server is accessible at http://localhost:8000\n3. Check the browser console for detailed errors.');
    hideStatus();
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  });
  
  currentAudio.addEventListener('loadedmetadata', () => {
    audioDuration = currentAudio.duration;
    updateProgress();
    
    // Start simple sync if not already started
    if (simpleTextSync && isHighlightingEnabled && !simpleTextSync.getState().isActive) {
      console.log('[Reader Buddy] Starting simple sync after metadata loaded');
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      
      if (currentPlayingContainer) {
        currentPlayingContainer.classList.add('rb-playing');
      }
    }
  });
  
  currentAudio.addEventListener('play', () => {
    showStatus('Playing...');
    audioState = AudioState.PLAYING;
    updatePlayPauseButton();
    startProgressTracking();
    
    console.log('[Reader Buddy] Audio started playing, highlighting status:', {
      isHighlightingEnabled,
      hasSimpleSync: !!simpleTextSync,
      syncActive: simpleTextSync?.getState().isActive
    });
    
    // Start simple text synchronization
    if (simpleTextSync && isHighlightingEnabled) {
      console.log('[Reader Buddy] Starting simple text sync with speed:', currentSpeed);
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      
      // Add playing indicator to container
      if (currentPlayingContainer) {
        currentPlayingContainer.classList.add('rb-playing');
      }
      
      // Show visual feedback for reading progress
      if (visualFeedbackManager) {
        visualFeedbackManager.showProgressBar();
        visualFeedbackManager.addTextInteractionFeedback(currentPlayingContainer);
      }
      
      console.log('[Reader Buddy] Simple text synchronization started successfully');
    } else {
      console.log('[Reader Buddy] Sync not started:', {
        hasSimpleSync: !!simpleTextSync,
        isHighlightingEnabled
      });
    }
    
    setTimeout(hideStatus, 1000);
  });
  
  currentAudio.play().catch(error => {
    console.error('Playback failed:', error);
    showError(`Failed to play audio: ${error.message}\n\nTroubleshooting:\n1. Check if the TTS server is running\n2. Try selecting a smaller text portion\n3. Check browser console for details`);
    hideStatus();
    isPlaying = false;
    updatePlayPauseButton();
  });
  
  currentAudio.addEventListener('ended', () => {
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
    clearInterval(progressInterval);
    currentTime = 0;
    updateProgress();
    
    // Hide visual feedback
    if (visualFeedbackManager) {
      visualFeedbackManager.hideProgressBar();
    }
    
    // Clean up highlighting only when audio naturally ends
    cleanupHighlighting();
    
    console.log('[Reader Buddy] Audio playback ended, highlighting cleaned up');
  });
}

// Start progress tracking
function startProgressTracking() {
  clearInterval(progressInterval);
  progressInterval = setInterval(updateProgress, 250); // Optimized for better performance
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

// Stop audio only (without cleaning up highlighting)
function stopAudioOnly() {
  try {
    if (isStreamingMode && streamingPlayer) {
      streamingPlayer.stop();
      isStreamingMode = false;
    }
    
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    
    // Clear cache accumulator if audio was stopped before completion
    currentStreamCache = null;
    
    audioState = AudioState.STOPPED;
    currentTime = 0;
    clearInterval(progressInterval);
    updatePlayPauseButton();
    updateProgress();
    
    // Pause synchronization but don't clean it up
    if (audioSyncManager) {
      audioSyncManager.pause();
    }
    
    if (simpleTextSync) {
      simpleTextSync.pause();
    }
  } catch (error) {
    console.error('[Reader Buddy] Error in stopAudioOnly:', error);
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

// Stop audio and clean up everything
function stopAudio() {
  stopAudioOnly();
  
  // Hide visual feedback
  if (visualFeedbackManager) {
    visualFeedbackManager.hideProgressBar();
  }
  
  // Clean up highlighting and synchronization
  cleanupHighlighting();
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

// Create progress overlay for streaming
function createProgressOverlay() {
  if (progressOverlay) return;
  
  progressOverlay = document.createElement('div');
  progressOverlay.className = 'rb-progress-overlay';
  progressOverlay.style.opacity = '0';
  progressOverlay.innerHTML = `
    <span class="rb-progress-text">Sentence 1 of 1</span>
    <div class="rb-progress-bar-mini">
      <div class="rb-progress-fill-mini" style="width: 0%"></div>
    </div>
  `;
  
  document.body.appendChild(progressOverlay);
  
  // Fade in
  setTimeout(() => {
    progressOverlay.style.opacity = '1';
  }, 100);
}

// Update progress overlay
function updateProgressOverlay(current, total, percentage) {
  if (!progressOverlay) return;
  
  const textElement = progressOverlay.querySelector('.rb-progress-text');
  const fillElement = progressOverlay.querySelector('.rb-progress-fill-mini');
  
  if (textElement) {
    textElement.textContent = `Sentence ${current + 1} of ${total}`;
  }
  
  if (fillElement) {
    fillElement.style.width = `${percentage}%`;
  }
}

// Remove progress overlay
function removeProgressOverlay() {
  if (!progressOverlay) return;
  
  progressOverlay.style.opacity = '0';
  setTimeout(() => {
    if (progressOverlay && progressOverlay.parentNode) {
      progressOverlay.remove();
      progressOverlay = null;
    }
  }, 300);
}

// Update connection status indicator
function updateConnectionStatus(connected) {
  isBackendConnected = connected;
  
  if (floatingWidget) {
    const statusElement = floatingWidget.querySelector('.connection-status');
    const iconElement = floatingWidget.querySelector('.connection-icon');
    
    if (statusElement && iconElement) {
      if (connected) {
        statusElement.classList.add('connected');
        statusElement.title = 'Connected to TTS server';
        // Replace the icon content with wifi icon
        const newIcon = window.lucideIcons ? 
          window.lucideIcons.createIconElement('wifi', { size: 16, class: 'connection-icon' }) :
          '<path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line>';
        statusElement.innerHTML = newIcon;
      } else {
        statusElement.classList.remove('connected');
        statusElement.title = 'Disconnected from TTS server';
        // Replace the icon content with wifi-off icon
        const newIcon = window.lucideIcons ?
          window.lucideIcons.createIconElement('wifiOff', { size: 16, class: 'connection-icon' }) :
          '<line x1="1" y1="1" x2="23" y2="23"></line><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path><path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line>';
        statusElement.innerHTML = newIcon;
      }
    }
  }
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'streamStart') {
    handleStreamStart(request);
  } else if (request.action === 'audioChunk') {
    handleAudioChunk(request);
  } else if (request.action === 'streamEnd') {
    handleStreamEnd(request);
  } else if (request.action === 'playAudio') {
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
    updateConnectionStatus(request.connected);
    
    if (!request.connected && floatingWidget) {
      showError('Lost connection to TTS server. Attempting to reconnect...\n\nIf this persists:\n1. Check if the server is still running\n2. Restart the server with: python server.py\n3. Reload this page');
    }
  } else if (request.action === 'connectionFailed') {
    // Handle final connection failure
    updateConnectionStatus(false);
    if (request.maxAttemptsReached) {
      showError('Failed to connect to TTS server after multiple attempts.\n\nPlease:\n1. Start the server with: python server.py\n2. Check that port 8001 is not blocked\n3. Reload this page after the server is running');
    }
  }
});

// Handle streaming start
function handleStreamStart(data) {
  console.log('[Reader Buddy] Stream started:', data);
  isStreamingMode = true;
  audioState = AudioState.PLAYING;  // Set playing state
  
  if (streamingPlayer) {
    streamingPlayer.startStreaming(data.sampleRate || 24000, userPreferences.initialPlaybackDelay);
    // Set initial volume only (speed is handled at TTS generation level)
    streamingPlayer.setVolume(currentVolume);
    // Note: Don't set playback rate here - speed should be handled by TTS backend
  }
  
  // Use simple text sync for streaming
  if (isHighlightingEnabled && selectedTextCache && simpleTextSync) {
    // Simple sync is already initialized in playSelectedText
    // Just ensure it's started
    if (!simpleTextSync.getState().isActive) {
      console.log('[Reader Buddy] Starting simple sync for streaming');
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
    }
  }
  
  // Progress overlay disabled - no longer showing sentence counter
  // createProgressOverlay();
  // updateProgressOverlay(0, data.totalSentences || 1, 0);
  
  // Don't show excessive notifications
  // Only show brief status
  showStatus('Starting...');
  setTimeout(hideStatus, 1000);
  updatePlayPauseButton();  // Update button state
}

// Handle audio chunk
function handleAudioChunk(data) {
  if (!streamingPlayer || !isStreamingMode) {
    console.warn('[Reader Buddy] Received audio chunk but not in streaming mode');
    return;
  }
  
  // Initialize cache accumulator on first chunk
  if (data.chunkIndex === 0) {
    currentStreamCache = {
      chunks: [],
      metadata: {
        sampleRate: 24000, // Default sample rate
        chunkDurations: [],
        totalSamples: 0
      }
    };
  }
  
  // Decode and store chunk for caching
  if (currentStreamCache && data.chunk) {
    try {
      const binaryString = atob(data.chunk);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      currentStreamCache.chunks.push(bytes.buffer);
      // Estimate duration from samples (PCM16 at 24kHz)
      const samples = data.samples || (bytes.length / 2); // 16-bit = 2 bytes per sample
      const duration = samples / 24000;
      currentStreamCache.metadata.chunkDurations.push(duration);
      currentStreamCache.metadata.totalSamples += samples;
    } catch (error) {
      console.error('[Reader Buddy] Error accumulating chunk for cache:', error);
    }
  }
  
  // Add chunk to streaming player with batch information
  streamingPlayer.addChunk(data.chunk, data.chunkIndex, data.batchComplete);
  
  // Hide status after first chunk
  if (data.chunkIndex === 0) {
    hideStatus();
  }
  
  // Log batch information for debugging
  if (data.batchComplete) {
    console.log(`[Reader Buddy] Batch complete: sentences ${data.batchStart}-${data.batchEnd}`);
  }
  
  // Simple sync handles timing automatically
}

// Handle streaming end
function handleStreamEnd(data) {
  console.log('[Reader Buddy] Stream ended:', data);
  isStreamingMode = false;
  
  if (streamingPlayer) {
    streamingPlayer.endStreaming();
  }
  
  // Store complete audio in cache
  if (currentStreamCache && audioCache && selectedTextCache) {
    try {
      // Calculate total duration
      currentStreamCache.metadata.duration = currentStreamCache.metadata.chunkDurations.reduce((a, b) => a + b, 0);
      if (data.duration) {
        currentStreamCache.metadata.duration = data.duration;
      }
      
      // Create cached audio data
      const audioData = new CachedAudioData(currentStreamCache.chunks, currentStreamCache.metadata);
      
      // Store in cache
      audioCache.store(selectedTextCache, currentVoice, currentSpeed, audioData)
        .then(() => {
          console.log('[Reader Buddy] Audio cached successfully');
          // Log cache stats
          const stats = audioCache.getStats();
          console.log(`[Reader Buddy] Cache stats - Hit rate: ${(stats.hitRate * 100).toFixed(1)}%, Total cached: ${stats.stores}`);
          // Update cache size display
          updateCacheSize();
        })
        .catch(err => {
          console.error('[Reader Buddy] Failed to cache audio:', err);
        });
    } catch (error) {
      console.error('[Reader Buddy] Error preparing audio for cache:', error);
    }
    
    // Clear cache accumulator
    currentStreamCache = null;
  }
  
  // Progress overlay disabled
  // setTimeout(() => {
  //   removeProgressOverlay();
  // }, 2000);
  
  // Don't show completion toast - let the audio speak for itself
  console.log(`[Reader Buddy] Audio duration: ${data.duration.toFixed(1)}s`);
}

// Update progress for streaming audio
function updateStreamingProgress(progress) {
  if (!floatingWidget) return;
  
  const progressFill = floatingWidget.querySelector('.progress-fill');
  const progressHandle = floatingWidget.querySelector('.progress-handle');
  const currentTimeSpan = floatingWidget.querySelector('.time-current');
  const durationSpan = floatingWidget.querySelector('.time-duration');
  
  if (progressFill) progressFill.style.width = `${progress.progress}%`;
  if (progressHandle) progressHandle.style.left = `${progress.progress}%`;
  if (currentTimeSpan) currentTimeSpan.textContent = formatTime(progress.currentTime);
  if (durationSpan) durationSpan.textContent = formatTime(progress.duration);
  
  // Update ARIA attributes
  const progressBar = floatingWidget.querySelector('.progress-bar');
  if (progressBar) progressBar.setAttribute('aria-valuenow', Math.round(progress.progress));
  
  // Update visual feedback manager progress
  if (visualFeedbackManager) {
    visualFeedbackManager.updateProgress(progress.progress);
  }
}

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
  cleanupAllSystems();
});

// Initialize highlighting and synchronization systems
function initializeHighlightingSystem() {
  if (!textHighlighter) {
    textHighlighter = new TextHighlighter();
  }
  
  if (!simpleTextSync) {
    simpleTextSync = new SimpleTextSync();
  }
  
  if (!audioSyncManager) {
    audioSyncManager = new AudioSyncManager();
    audioSyncManager.initialize(textHighlighter);
    
    // Set up callbacks for synchronization events
    audioSyncManager.setCallbacks(
      (wordIndex, wordTiming) => {
        // Word change callback
        console.log(`Current word: ${wordIndex}`, wordTiming);
      },
      (progress, currentTime) => {
        // Progress callback - update the existing progress system
        updateProgressFromSync(progress, currentTime);
      }
    );
  }
  
  if (!paragraphDetector) {
    paragraphDetector = new ParagraphDetector();
    
    // Initialize with callback to handle paragraph play button clicks
    paragraphDetector.initialize((text, element) => {
      handleParagraphPlay(text, element);
    });
  }
  
  if (!visualFeedbackManager) {
    visualFeedbackManager = new VisualFeedbackManager();
    visualFeedbackManager.initialize();
  }
  
  if (!streamingPlayer) {
    streamingPlayer = new StreamingAudioPlayer();
    
    // Apply crossfading preference
    if (streamingPlayer.setCrossfadingEnabled) {
      streamingPlayer.setCrossfadingEnabled(userPreferences.crossfadingEnabled);
      console.log(`[Content] Initialized streaming player with crossfading ${userPreferences.crossfadingEnabled ? 'enabled' : 'disabled'}`);
    }
    
    // Apply initial playback delay
    if (streamingPlayer.setInitialDelay) {
      streamingPlayer.setInitialDelay(userPreferences.initialPlaybackDelay);
      console.log(`[Content] Set initial playback delay to ${userPreferences.initialPlaybackDelay}ms`);
    }
    
    // Set up streaming player callbacks
    streamingPlayer.setCallbacks(
      () => {
        // onPlay
        console.log('[Reader Buddy] Streaming playback started');
        isPlaying = true;
        isPaused = false;
        updatePlayPauseButton();
      },
      () => {
        // onEnded
        console.log('[Reader Buddy] Streaming playback ended');
        audioState = AudioState.STOPPED;
        updatePlayPauseButton();
        cleanupHighlighting();
        if (visualFeedbackManager) {
          visualFeedbackManager.hideProgressBar();
        }
      },
      (error) => {
        // onError
        console.error('[Reader Buddy] Streaming error:', error);
        showError(`Audio streaming error: ${error.message}\n\nThis may be due to:\n1. Server overload - try again in a moment\n2. Network issues - check your connection\n3. Large text size - try a smaller selection`);
      },
      (progress) => {
        // onProgress
        updateStreamingProgress(progress);
      }
    );
  }
}

// Handle paragraph play button clicks
function handleParagraphPlay(text, element) {
  console.log('Playing paragraph:', text.substring(0, 50) + '...');
  
  // Stop any current playback
  stopAudio();
  
  // Cache the paragraph text
  selectedTextCache = text;
  
  // Create or show the widget near the paragraph
  if (!floatingWidget) {
    const rect = element.getBoundingClientRect();
    // Use viewport coordinates directly
    let x = rect.left;
    let y = rect.top - 10;
    
    // Adjust position to keep widget in viewport
    const widgetWidth = 320;
    const widgetHeight = 280;
    
    if (x + widgetWidth > window.innerWidth) {
      x = window.innerWidth - widgetWidth - 20;
    }
    
    if (y < 0) {
      y = rect.bottom + 10;
    }
    
    // Convert back to document coordinates for createFloatingWidget
    x += window.scrollX;
    y += window.scrollY;
    
    createFloatingWidget(x, y);
  }
  
  // Start playing the paragraph
  setTimeout(() => {
    playSelectedText();
  }, 100);
}

// Handle word click events from the highlighter
document.addEventListener('readerBuddyWordClick', (event) => {
  const { wordIndex, timestamp } = event.detail;
  
  if (audioSyncManager && currentAudio && isPlaying) {
    // Jump to the clicked word position
    audioSyncManager.jumpToWord(wordIndex);
  }
});

// Update progress bar from sync manager
function updateProgressFromSync(progress, currentTime) {
  if (!floatingWidget) return;
  
  const progressFill = floatingWidget.querySelector('.progress-fill');
  const progressHandle = floatingWidget.querySelector('.progress-handle');
  const currentTimeSpan = floatingWidget.querySelector('.time-current');
  
  if (progressFill) progressFill.style.width = `${progress}%`;
  if (progressHandle) progressHandle.style.left = `${progress}%`;
  if (currentTimeSpan) currentTimeSpan.textContent = formatTime(currentTime);
  
  // Update ARIA attributes
  const progressBar = floatingWidget.querySelector('.progress-bar');
  if (progressBar) progressBar.setAttribute('aria-valuenow', Math.round(progress));
  
  // Update visual feedback manager progress
  if (visualFeedbackManager) {
    visualFeedbackManager.updateProgress(progress);
  }
}

// Update cache size display
async function updateCacheSize() {
  if (!audioCache || !floatingWidget) return;
  
  try {
    const sizeInfo = await audioCache.getCacheSize();
    const totalMB = (sizeInfo.totalUsage / (1024 * 1024)).toFixed(1);
    const cacheSpan = floatingWidget.querySelector('#cache-size');
    if (cacheSpan) {
      cacheSpan.textContent = `Cache: ${totalMB} MB (${sizeInfo.dbEntries} items)`;
    }
  } catch (error) {
    console.error('[Reader Buddy] Failed to get cache size:', error);
    const cacheSpan = floatingWidget.querySelector('#cache-size');
    if (cacheSpan) {
      cacheSpan.textContent = 'Cache: Error loading';
    }
  }
}

// Initialize audio cache
async function initializeAudioCache() {
  try {
    audioCache = new AudioCacheManager();
    console.log('[Reader Buddy] Audio cache initialized');
    // Optionally show cache stats in console
    setTimeout(async () => {
      const stats = await audioCache.getCacheSize();
      console.log('[Reader Buddy] Cache size:', audioCache.formatSize(stats.totalUsage));
    }, 1000);
  } catch (error) {
    console.error('[Reader Buddy] Failed to initialize audio cache:', error);
    // Continue without cache - non-critical feature
  }
}

// Initialize preferences and systems on load
loadPreferences();
initializeHighlightingSystem();
initializeAudioCache();

// Listen for theme changes
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (floatingWidget && userPreferences.theme === 'auto') {
    floatingWidget.setAttribute('data-theme', getTheme());
  }
});