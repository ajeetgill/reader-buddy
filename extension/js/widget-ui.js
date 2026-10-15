// widget-ui.js — Widget creation, lifecycle, and UI updates for Reader Buddy

// Create the floating TTS control widget near the text selection
function createFloatingWidget(x, y) {
  removeFloatingWidget();

  floatingWidget = document.createElement('div');
  floatingWidget.className = 'reader-buddy-widget';
  floatingWidget.setAttribute('role', 'application');
  floatingWidget.setAttribute('aria-label', 'Text to Speech Controls');
  floatingWidget.setAttribute('data-theme', getTheme());

  // Position: use saved position if available, otherwise near the selection
  if (userPreferences.position) {
    floatingWidget.style.left = `${userPreferences.position.x}px`;
    floatingWidget.style.top = `${userPreferences.position.y}px`;
  } else {
    floatingWidget.style.left = `${x - window.scrollX}px`;
    floatingWidget.style.top = `${y - window.scrollY}px`;
  }

  const icons = window.lucideIcons || {
    createIconElement: () => '<svg width="24" height="24"></svg>'
  };

  floatingWidget.innerHTML = `
    <div class="widget-header">
      <div class="widget-drag-handle">
        ${icons.createIconElement('gripVertical', { size: 16 })}
      </div>
      <span class="widget-title">Reader Buddy</span>
      <div class="widget-header-actions">
        <span class="connection-status ${isBackendConnected ? 'connected' : ''}"
              title="${isBackendConnected ? 'Connected' : 'Disconnected'}">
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
      <div class="primary-controls">
        <div class="playback-controls">
          <button class="control-btn btn-skip-back" aria-label="Skip backward 5 seconds" title="Skip -5s">
            ${icons.createIconElement('skipBack', { size: 18 })}
          </button>
          <button class="control-btn btn-play-pause primary" aria-label="Play">
            <span class="play-icon">${icons.createIconElement('play', { size: 28 })}</span>
            <span class="pause-icon" style="display:none">${icons.createIconElement('pause', { size: 28 })}</span>
            <span class="loading-icon" style="display:none">${icons.createIconElement('loader', { size: 28, class: 'lucide-spin' })}</span>
          </button>
          <button class="control-btn btn-skip-forward" aria-label="Skip forward 5 seconds" title="Skip +5s">
            ${icons.createIconElement('skipForward', { size: 18 })}
          </button>
          <button class="control-btn btn-stop" aria-label="Stop" title="Stop">
            ${icons.createIconElement('square', { size: 18 })}
          </button>
        </div>

        <div class="volume-control-compact">
          <button class="volume-icon" aria-label="Volume">
            ${icons.createIconElement('volume2', { size: 18 })}
          </button>
          <input type="range" class="volume-slider-compact" min="0" max="1" step="0.05"
                 value="${currentVolume}" aria-label="Volume"/>
        </div>
      </div>

      <div class="progress-section" style="display:none">
        <div class="progress-container">
          <div class="progress-bar" role="slider" aria-label="Playback progress"
               aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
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

      <div class="settings-panel" style="display:none">
        <div class="settings-section">
          <button class="section-header" data-section="playback">
            <span class="section-icon">${icons.createIconElement('play', { size: 16 })}</span>
            <span class="section-title">Playback</span>
            <span class="section-arrow">${icons.createIconElement('chevronDown', { size: 16, class: 'section-arrow-icon' })}</span>
          </button>
          <div class="section-content" id="playback-section">
            <div class="control-row">
              <label for="speed-control" class="control-label">Speed</label>
              <div class="control-input">
                <input type="range" id="speed-control" class="speed-slider"
                       min="0.5" max="4" step="0.25" value="${currentSpeed}" aria-label="Playback speed"/>
                <span class="speed-value">${currentSpeed}x</span>
              </div>
            </div>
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

        <div class="settings-section">
          <button class="section-header" data-section="advanced">
            <span class="section-icon">${icons.createIconElement('settings2', { size: 16 })}</span>
            <span class="section-title">Advanced</span>
            <span class="section-arrow">${icons.createIconElement('chevronDown', { size: 16, class: 'section-arrow-icon' })}</span>
          </button>
          <div class="section-content collapsed" id="advanced-section">
            <div class="control-row">
              <label class="checkbox-label">
                <input type="checkbox" id="crossfading-toggle"
                       ${userPreferences.crossfadingEnabled ? 'checked' : ''}
                       aria-label="Enable smooth audio crossfading"/>
                <span class="checkbox-custom"></span>
                <div class="checkbox-text-group">
                  <span class="checkbox-text">Smooth Crossfading</span>
                  <span class="checkbox-hint">Eliminates audio gaps</span>
                </div>
              </label>
            </div>
            <div class="control-row">
              <label for="initial-delay-select" class="control-label">Initial Delay</label>
              <select id="initial-delay-select" class="control-select" aria-label="Select initial playback delay">
                <option value="0"    ${userPreferences.initialPlaybackDelay === 0    ? 'selected' : ''}>None</option>
                <option value="250"  ${userPreferences.initialPlaybackDelay === 250  ? 'selected' : ''}>250ms</option>
                <option value="500"  ${userPreferences.initialPlaybackDelay === 500  ? 'selected' : ''}>500ms</option>
                <option value="750"  ${userPreferences.initialPlaybackDelay === 750  ? 'selected' : ''}>750ms</option>
                <option value="1000" ${userPreferences.initialPlaybackDelay === 1000 ? 'selected' : ''}>1 second</option>
              </select>
            </div>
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

    <div class="widget-minimized" style="display:none">
      <div class="widget-drag-handle-mini">
        ${icons.createIconElement('moreHorizontal', { size: 12 })}
      </div>
      <button class="btn-expand" aria-label="Expand">
        ${icons.createIconElement('maximize2', { size: 16 })}
      </button>
      <button class="btn-play-pause-mini" aria-label="Play">
        <span class="play-icon">${icons.createIconElement('play', { size: 16 })}</span>
        <span class="pause-icon" style="display:none">${icons.createIconElement('pause', { size: 16 })}</span>
        <span class="loading-icon" style="display:none">${icons.createIconElement('loader', { size: 16, class: 'lucide-spin' })}</span>
      </button>
      <button class="btn-stop-mini" aria-label="Stop">
        ${icons.createIconElement('square', { size: 16 })}
      </button>
      <button class="btn-close-mini" aria-label="Close">
        ${icons.createIconElement('x', { size: 16 })}
      </button>
    </div>
  `;

  const voiceSelect = floatingWidget.querySelector('#voice-select');
  if (voiceSelect) voiceSelect.value = currentVoice;

  setupWidgetEventListeners();

  document.body.appendChild(floatingWidget);
  requestAnimationFrame(() => floatingWidget.classList.add('widget-visible'));
}

// Attach all event listeners to the widget's controls
function setupWidgetEventListeners() {
  if (!floatingWidget) return;

  // Drag — entire header is draggable except buttons
  const widgetHeader = floatingWidget.querySelector('.widget-header');
  if (widgetHeader) {
    widgetHeader.addEventListener('mousedown', (e) => {
      if (e.target.closest('.widget-minimize, .widget-close, .widget-settings')) return;
      startDragging(e);
    });
  }
  floatingWidget.querySelector('.widget-drag-handle-mini')
    ?.addEventListener('mousedown', startDragging);

  // Header buttons
  floatingWidget.querySelector('.widget-close')?.addEventListener('click', () => removeFloatingWidget(true));
  floatingWidget.querySelector('.widget-minimize')?.addEventListener('click', toggleMinimize);
  floatingWidget.querySelector('.widget-settings')?.addEventListener('click', toggleSettings);
  floatingWidget.querySelector('.btn-expand')?.addEventListener('click', toggleMinimize);

  // Playback buttons (full + mini)
  floatingWidget.querySelector('.btn-play-pause')?.addEventListener('click', togglePlayPause);
  floatingWidget.querySelector('.btn-play-pause-mini')?.addEventListener('click', togglePlayPause);
  floatingWidget.querySelector('.btn-stop')?.addEventListener('click', stopAudio);
  floatingWidget.querySelector('.btn-stop-mini')?.addEventListener('click', stopAudio);
  floatingWidget.querySelector('.btn-close-mini')?.addEventListener('click', () => removeFloatingWidget(true));
  floatingWidget.querySelector('.btn-skip-back')?.addEventListener('click', () => skipAudio(-5));
  floatingWidget.querySelector('.btn-skip-forward')?.addEventListener('click', () => skipAudio(5));

  // Speed slider
  floatingWidget.querySelector('.speed-slider')?.addEventListener('input', (e) => {
    const newSpeed = parseFloat(e.target.value);
    if (newSpeed === currentSpeed) return;
    currentSpeed = newSpeed;
    userPreferences.speed = currentSpeed;
    const speedValue = floatingWidget.querySelector('.speed-value');
    if (speedValue) speedValue.textContent = `${currentSpeed}x`;
    if (currentAudio && !isStreamingMode) currentAudio.playbackRate = currentSpeed;
    if (isStreamingMode && streamingPlayer &&
        (audioState === AudioState.PLAYING || audioState === AudioState.PAUSED)) {
      setAudioState(AudioState.LOADING);
      showStatus(`Adjusting speed to ${currentSpeed}x...`);
      stopAudioOnly();
      setTimeout(() => playSelectedText(), 100);
    }
    if (simpleTextSync?.getState().isActive) simpleTextSync.updateSpeed(currentSpeed);
    savePreferences();
  });

  // Volume icon — mute / unmute toggle
  let volumeBeforeMute = currentVolume;
  const volSlider = floatingWidget.querySelector('.volume-slider-compact');
  floatingWidget.querySelector('.volume-icon')?.addEventListener('click', () => {
    if (currentVolume > 0) {
      volumeBeforeMute = currentVolume;
      currentVolume = 0;
    } else {
      currentVolume = volumeBeforeMute || 1;
    }
    if (volSlider) volSlider.value = currentVolume;
    userPreferences.volume = currentVolume;
    if (currentAudio) currentAudio.volume = currentVolume;
    if (isStreamingMode && streamingPlayer) streamingPlayer.setVolume(currentVolume);
    savePreferences();
  });

  // Volume slider (compact, always-visible one)
  volSlider?.addEventListener('input', (e) => {
    currentVolume = parseFloat(e.target.value);
    userPreferences.volume = currentVolume;
    if (currentAudio) currentAudio.volume = currentVolume;
    if (isStreamingMode && streamingPlayer) streamingPlayer.setVolume(currentVolume);
    savePreferences();
  });

  // Voice selector
  floatingWidget.querySelector('#voice-select')?.addEventListener('change', (e) => {
    currentVoice = e.target.value;
    userPreferences.voice = currentVoice;
    savePreferences();
  });

  // Crossfading toggle
  floatingWidget.querySelector('#crossfading-toggle')?.addEventListener('change', (e) => {
    userPreferences.crossfadingEnabled = e.target.checked;
    if (streamingPlayer?.setCrossfadingEnabled) {
      streamingPlayer.setCrossfadingEnabled(userPreferences.crossfadingEnabled);
    }
    savePreferences();
  });

  // Initial delay selector
  floatingWidget.querySelector('#initial-delay-select')?.addEventListener('change', (e) => {
    userPreferences.initialPlaybackDelay = parseInt(e.target.value);
    if (streamingPlayer?.setInitialDelay) {
      streamingPlayer.setInitialDelay(userPreferences.initialPlaybackDelay);
    }
    savePreferences();
  });

  // Clear cache button
  floatingWidget.querySelector('#clear-cache-btn')?.addEventListener('click', async () => {
    if (!audioCache) return;
    try {
      await audioCache.clearAll();
      showStatus('Audio cache cleared');
      updateCacheSize();
    } catch (error) {
      console.error('[Reader Buddy] Failed to clear cache:', error);
      showError('Failed to clear cache');
    }
  });

  // Collapsible settings sections
  floatingWidget.querySelectorAll('.section-header').forEach(header => {
    header.addEventListener('click', () => {
      const section = header.dataset.section;
      const content = floatingWidget.querySelector(`#${section}-section`);
      const arrow = header.querySelector('.section-arrow-icon');
      if (content) content.classList.toggle('collapsed');
      if (arrow) arrow.classList.toggle('rotated');
    });
  });

  // Progress bar seek
  floatingWidget.querySelector('.progress-bar')?.addEventListener('click', (e) => {
    if (currentAudio && audioDuration > 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      currentAudio.currentTime = ((e.clientX - rect.left) / rect.width) * audioDuration;
    }
  });

  // Local keyboard shortcuts
  floatingWidget.addEventListener('keydown', handleWidgetKeyboard);

  // Check backend connection (guarded for invalidated extension context)
  try {
    chrome.runtime.sendMessage({ action: 'checkBackend' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        updateConnectionStatus(false);
      } else {
        updateConnectionStatus(response.status === 'ok');
      }
    });
  } catch (e) {
    updateConnectionStatus(false);
  }

  updateCacheSize();
}

// Remove the widget from the DOM with a fade-out.
// Pass true only when the user explicitly closes it (X button / Escape) so that
// re-selecting the same text doesn't immediately re-open the widget.
function removeFloatingWidget(userInitiated = false) {
  if (!floatingWidget) return;
  if (userInitiated) userDismissedText = selectedTextCache;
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

// Return the active theme ('light' | 'dark')
function getTheme() {
  if (userPreferences.theme === 'auto') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return userPreferences.theme;
}

// Toggle between full and minimized widget views
function toggleMinimize() {
  if (!floatingWidget) return;
  isMinimized = !isMinimized;
  const content = floatingWidget.querySelector('.widget-content');
  const minimized = floatingWidget.querySelector('.widget-minimized');
  const header = floatingWidget.querySelector('.widget-header');
  if (!content || !minimized || !header) return;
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

// Toggle the settings panel open/closed
function toggleSettings() {
  if (!floatingWidget) return;
  const settingsPanel = floatingWidget.querySelector('.settings-panel');
  const settingsBtn = floatingWidget.querySelector('.widget-settings');
  if (!settingsPanel || !settingsBtn) return;

  const isExpanded = settingsPanel.style.display !== 'none';
  if (isExpanded) {
    settingsPanel.style.display = 'none';
    settingsPanel.classList.remove('expanded');
    settingsBtn.classList.remove('active');
  } else {
    settingsPanel.style.display = 'block';
    settingsPanel.offsetHeight; // force reflow for CSS transition
    settingsPanel.classList.add('expanded');
    settingsBtn.classList.add('active');
    // Show progress bar if audio is currently active
    const progressSection = floatingWidget.querySelector('.progress-section');
    if (progressSection &&
        (audioState === AudioState.PLAYING || audioState === AudioState.LOADING)) {
      progressSection.style.display = 'flex';
    }
  }
}

// Handle keyboard shortcuts while the widget has focus
function handleWidgetKeyboard(e) {
  switch (e.key) {
    case ' ':
      e.preventDefault();
      togglePlayPause();
      break;
    case 'Escape':
      e.preventDefault();
      removeFloatingWidget(true);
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
      if (e.shiftKey) { e.preventDefault(); skipAudio(-5); }
      break;
    case 'ArrowRight':
      if (e.shiftKey) { e.preventDefault(); skipAudio(5); }
      break;
  }
}

// Nudge playback speed by delta, dispatching through the speed slider
function adjustSpeed(delta) {
  const newSpeed = Math.max(0.5, Math.min(4, currentSpeed + delta));
  const speedSlider = floatingWidget?.querySelector('.speed-slider');
  if (speedSlider) {
    speedSlider.value = newSpeed;
    speedSlider.dispatchEvent(new Event('input'));
  }
}

// Sync the play/pause/loading button state to audioState
function updatePlayPauseButton() {
  if (!floatingWidget) return;

  const isShowingPause = audioState === AudioState.PLAYING;
  const isLoading = audioState === AudioState.LOADING;

  // Show/hide the progress bar row
  const progressSection = floatingWidget.querySelector('.progress-section');
  if (progressSection) {
    progressSection.style.display =
      (audioState === AudioState.PLAYING || audioState === AudioState.PAUSED) ? 'flex' : 'none';
  }

  // Helper to update a play/pause button pair
  const applyButtonState = (playEl, pauseEl, loadEl, btn) => {
    if (!playEl || !pauseEl || !btn) return;
    if (isLoading && loadEl) {
      playEl.style.display = 'none';
      pauseEl.style.display = 'none';
      loadEl.style.display = 'inline';
      btn.setAttribute('aria-label', 'Loading...');
    } else if (isShowingPause) {
      playEl.style.display = 'none';
      pauseEl.style.display = 'inline';
      if (loadEl) loadEl.style.display = 'none';
      btn.setAttribute('aria-label', 'Pause');
    } else {
      playEl.style.display = 'inline';
      pauseEl.style.display = 'none';
      if (loadEl) loadEl.style.display = 'none';
      btn.setAttribute('aria-label', 'Play');
    }
    btn.disabled = isLoading;
    btn.style.opacity = isLoading ? '0.7' : '1';
  };

  applyButtonState(
    floatingWidget.querySelector('.btn-play-pause .play-icon'),
    floatingWidget.querySelector('.btn-play-pause .pause-icon'),
    floatingWidget.querySelector('.btn-play-pause .loading-icon'),
    floatingWidget.querySelector('.btn-play-pause')
  );
  applyButtonState(
    floatingWidget.querySelector('.btn-play-pause-mini .play-icon'),
    floatingWidget.querySelector('.btn-play-pause-mini .pause-icon'),
    floatingWidget.querySelector('.btn-play-pause-mini .loading-icon'),
    floatingWidget.querySelector('.btn-play-pause-mini')
  );
}

// Update the wifi icon and connected class in the widget header
function updateConnectionStatus(connected) {
  isBackendConnected = connected;
  if (!floatingWidget) return;
  const statusEl = floatingWidget.querySelector('.connection-status');
  if (!statusEl) return;
  const icons = window.lucideIcons;
  if (connected) {
    statusEl.classList.add('connected');
    statusEl.title = 'Connected to TTS server';
    statusEl.innerHTML = icons
      ? icons.createIconElement('wifi', { size: 16 })
      : '';
  } else {
    statusEl.classList.remove('connected');
    statusEl.title = 'Disconnected from TTS server';
    statusEl.innerHTML = icons
      ? icons.createIconElement('wifiOff', { size: 16 })
      : '';
  }
}

// Show a transient error toast
function showError(message) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'reader-buddy-error';
  errorDiv.textContent = message;
  document.body.appendChild(errorDiv);
  setTimeout(() => errorDiv.remove(), 5000);
}

// Show a loading status toast
function showStatus(message) {
  hideStatus();
  const statusDiv = document.createElement('div');
  statusDiv.id = 'reader-buddy-status';
  statusDiv.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px">
      <div class="reader-buddy-spinner"></div>
      <span>${message}</span>
    </div>
  `;
  document.body.appendChild(statusDiv);
}

// Remove the status toast
function hideStatus() {
  document.getElementById('reader-buddy-status')?.remove();
}

// Refresh the cache size display in the settings panel
async function updateCacheSize() {
  if (!audioCache || !floatingWidget) return;
  const cacheSpan = floatingWidget.querySelector('#cache-size');
  if (!cacheSpan) return;
  try {
    const sizeInfo = await audioCache.getCacheSize();
    const totalMB = (sizeInfo.totalUsage / (1024 * 1024)).toFixed(1);
    cacheSpan.textContent = `Cache: ${totalMB} MB (${sizeInfo.dbEntries} items)`;
  } catch {
    cacheSpan.textContent = 'Cache: Error loading';
  }
}
