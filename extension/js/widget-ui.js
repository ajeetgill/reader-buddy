// widget-ui.js — Widget creation, lifecycle, and UI updates for Reader Buddy

// Keep --range-fill in sync so the CSS gradient fill aligns with the thumb
function syncRangeStyle(input) {
  const min = parseFloat(input.min) || 0;
  const max = parseFloat(input.max) || 1;
  const val = parseFloat(input.value) || 0;
  const pct = ((val - min) / (max - min)) * 100;
  input.style.setProperty('--range-fill', `${pct}%`);
}

const WIDGET_MARGIN = 8;
let widgetSizeObserver;

function widgetViewport() {
  const viewport = window.visualViewport;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  // Shrink the margin in extremely small windows to leave room for controls.
  const insetX = Math.min(WIDGET_MARGIN, width / 8);
  const insetY = Math.min(WIDGET_MARGIN, height / 8);
  return { left: left + insetX, top: top + insetY,
    right: left + width - insetX, bottom: top + height - insetY };
}

// Fixed positioning and selection rectangles both use viewport coordinates.
function positionWidget(x, y, selection) {
  const widget = floatingWidget;
  const bounds = widgetViewport();
  widget.style.maxWidth = `${bounds.right - bounds.left}px`;
  widget.style.maxHeight = `${bounds.bottom - bounds.top}px`;
  const width = widget.offsetWidth;
  const height = widget.offsetHeight;
  if (selection) {
    const below = selection.bottom + 10;
    const above = selection.top - 10 - height;
    const roomBelow = bounds.bottom - below;
    const roomAbove = selection.top - 10 - bounds.top;
    x = selection.left;
    y = roomBelow >= height || (roomAbove < height && roomBelow >= roomAbove) ? below : above;
  }
  x = Math.max(bounds.left, Math.min(x, bounds.right - width));
  y = Math.max(bounds.top, Math.min(y, bounds.bottom - height));
  widget.style.left = `${x}px`;
  widget.style.top = `${y}px`;
  return { x, y };
}

function keepWidgetInView() {
  if (!floatingWidget) return;
  positionWidget(parseFloat(floatingWidget.style.left), parseFloat(floatingWidget.style.top));
}

window.addEventListener('resize', keepWidgetInView);
window.visualViewport?.addEventListener('resize', keepWidgetInView);
window.visualViewport?.addEventListener('scroll', keepWidgetInView);

// Create the floating TTS control widget near the text selection
function createFloatingWidget(selection) {
  removeFloatingWidget();

  floatingWidget = ownElement(document.createElement('div'));
  isMinimized = false;
  floatingWidget.className = 'reader-buddy-widget';
  floatingWidget.setAttribute('role', 'application');
  floatingWidget.setAttribute('aria-label', 'Text to Speech Controls');
  floatingWidget.setAttribute('data-theme', getTheme());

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
            <div class="control-row model-row" style="display:none">
              <label for="model-select" class="control-label">Model</label>
              <select id="model-select" class="voice-dropdown" aria-label="Voice model"></select>
            </div>
            <div class="control-row">
              <label for="voice-select" class="control-label">Voice</label>
              <select id="voice-select" class="voice-dropdown" aria-label="Voice selection"></select>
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
              <label class="checkbox-label">
                <input type="checkbox" id="continue-toggle"
                       ${userPreferences.continueAfterSelection ? 'checked' : ''}
                       aria-label="Keep reading after the selection"/>
                <span class="checkbox-custom"></span>
                <div class="checkbox-text-group">
                  <span class="checkbox-text">Keep Reading</span>
                  <span class="checkbox-hint">Continue past the selection to the end of the article</span>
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
                <span class="control-label">Saved audio on this site</span>
                <span id="cache-size" class="cache-size">Calculating...</span>
              </div>
              <button id="clear-cache-btn" class="clear-cache-btn" title="Clear the audio saved on this site" aria-label="Clear the audio saved on this site">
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

  refreshVoiceControls(null);
  if (window.ReaderBuddyVoices) {
    // Kokoro voices right away, then the server's list once it answers
    ReaderBuddyVoices.fetchVoices().then((voices) => {
      if (floatingWidget) refreshVoiceControls(voices);
    });
  }

  setupWidgetEventListeners();

  // Sync initial fill positions so sliders render correctly on open
  floatingWidget.querySelectorAll('input[type="range"]').forEach(syncRangeStyle);

  const widget = floatingWidget;
  document.documentElement.appendChild(widget);
  const saved = userPreferences.position;
  if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
    positionWidget(saved.x, saved.y);
  } else {
    const bounds = widgetViewport();
    positionWidget((bounds.left + bounds.right) / 2, bounds.top + 52, selection);
  }
  widgetSizeObserver = new ResizeObserver(keepWidgetInView);
  widgetSizeObserver.observe(widget);
  requestAnimationFrame(() => {
    if (floatingWidget === widget) widget.classList.add('widget-visible');
  });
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
    syncRangeStyle(e.target);
    applySpeed(parseFloat(e.target.value));
  });

  // Volume icon — mute / unmute toggle
  let volumeBeforeMute = currentVolume;
  floatingWidget.querySelector('.volume-icon')?.addEventListener('click', () => {
    if (currentVolume > 0) {
      volumeBeforeMute = currentVolume;
      applyVolume(0);
    } else {
      applyVolume(volumeBeforeMute || 1);
    }
  });

  // Volume slider (compact, always-visible one)
  floatingWidget.querySelector('.volume-slider-compact')?.addEventListener('input', (e) => {
    syncRangeStyle(e.target);
    applyVolume(parseFloat(e.target.value));
  });

  // Model selector: one engine at a time; its voices fill the Voice list
  floatingWidget.querySelector('#model-select')?.addEventListener('change', (e) => {
    const engine = e.target.value;
    const remembered = (userPreferences.voicePerEngine || {})[engine];
    const voices = widgetVoices || ReaderBuddyVoices.FALLBACK;
    const ofEngine = voices.filter(v => ReaderBuddyVoices.engineOf(v.id) === engine);
    const next = ofEngine.find(v => v.id === remembered) || ofEngine[0];
    if (!next) return;
    setCurrentVoice(next.id);
    refreshVoiceControls(widgetVoices);
    restartWithNewSettings(`Switching to ${next.engineName || engine}...`);
  });

  // Voice selector
  floatingWidget.querySelector('#voice-select')?.addEventListener('change', (e) => applyVoice(e.target.value));

  // Keep reading after the selection
  floatingWidget.querySelector('#continue-toggle')?.addEventListener('change', (e) => applyContinue(e.target.checked));

  // Crossfading toggle
  floatingWidget.querySelector('#crossfading-toggle')?.addEventListener('change', (e) => applyCrossfading(e.target.checked));

  // Initial delay selector
  floatingWidget.querySelector('#initial-delay-select')?.addEventListener('change', (e) => applyStartDelay(parseInt(e.target.value)));

  // Clear cache button
  floatingWidget.querySelector('#clear-cache-btn')?.addEventListener('click', async () => {
    if (!audioCache) return;
    try {
      await audioCache.clearAll();
      showStatus('Cleared the audio saved on this site');
      updateCacheSize();
    } catch (error) {
      console.error('[Reader Buddy] Failed to clear cache:', error);
      showError("Couldn't clear the audio saved on this site");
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

  // Progress bar: click or drag the handle to seek
  const progressBar = floatingWidget.querySelector('.progress-bar');
  if (progressBar) {
    const fractionAt = (e) => {
      const rect = progressBar.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    };
    // Streaming: the bar is the whole selection, by words (see read-timeline.js)
    const canSeek = () => !!(streamingPlayer && streamingPlayer.isPlaying);
    const showAt = (e) => {
      const f = fractionAt(e);
      const snap = timelineSnapshot();
      updateProgressDisplay(f * 100, snap ? snap.position : 0, snap ? snap.total : null);
    };
    progressBar.addEventListener('pointerdown', (e) => {
      if (!canSeek()) return;
      isDraggingProgress = true;
      progressBar.setPointerCapture(e.pointerId);
      showAt(e);
    });
    progressBar.addEventListener('pointermove', (e) => {
      if (!isDraggingProgress) return;
      showAt(e);
    });
    const finish = (e) => {
      if (!isDraggingProgress) return;
      isDraggingProgress = false;
      seekToFraction(fractionAt(e));
    };
    progressBar.addEventListener('pointerup', finish);
    progressBar.addEventListener('pointercancel', () => { isDraggingProgress = false; });
  }

  // Local keyboard shortcuts
  floatingWidget.addEventListener('keydown', handleWidgetKeyboard);

  // Check backend connection (guarded for invalidated extension context)
  try {
    chrome.runtime.sendMessage({ action: 'checkBackend' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        updateConnectionStatus(false);
      } else {
        updateConnectionStatus(response.status === 'ok', response.backend);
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
  const widget = floatingWidget;
  if (isDragging) stopDragging();
  widgetSizeObserver?.disconnect();
  widgetSizeObserver = null;
  widget.classList.remove('widget-visible');
  setTimeout(() => {
    widget.remove();
    if (floatingWidget === widget) floatingWidget = null;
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
    content.style.display = 'flex';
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

// Which backend reads: 'server' (local Python server) or 'browser' (built-in voice)
let voiceBackend = 'server';

// Update the wifi icon and connected class in the widget header
function updateConnectionStatus(connected, backend) {
  isBackendConnected = connected;
  if (backend) voiceBackend = backend;
  if (!floatingWidget) return;
  const statusEl = floatingWidget.querySelector('.connection-status');
  if (!statusEl) return;
  const icons = window.lucideIcons;
  if (connected) {
    statusEl.classList.add('connected');
    statusEl.title = voiceBackend === 'browser' ? 'Built-in voice ready' : 'Connected to the local server';
    statusEl.innerHTML = icons
      ? icons.createIconElement('wifi', { size: 16 })
      : '';
  } else {
    statusEl.classList.remove('connected');
    statusEl.title = voiceBackend === 'browser' ? 'The built-in voice isn\'t available' : 'The local server isn\'t running';
    statusEl.innerHTML = icons
      ? icons.createIconElement('wifiOff', { size: 16 })
      : '';
  }
}

// Show a transient error toast
function showError(message) {
  hideStatus();   // an error ends whatever "Generating speech..." was waiting for
  const errorDiv = ownElement(document.createElement('div'));
  errorDiv.className = 'reader-buddy-error';
  errorDiv.setAttribute('data-theme', getTheme());   // Settings → Theme, like the player (audit F9)
  errorDiv.textContent = message;
  document.body.appendChild(errorDiv);
  setTimeout(() => errorDiv.remove(), 5000);
}

// Show a loading status toast
function showStatus(message) {
  hideStatus();
  const statusDiv = ownElement(document.createElement('div'));
  statusDiv.id = 'reader-buddy-status';
  statusDiv.setAttribute('data-theme', getTheme());
  // Built from elements, with the message as text: one message carries the
  // local server's engine name, which must not be read as HTML
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;gap:8px';
  const spinner = document.createElement('div');
  spinner.className = 'reader-buddy-spinner';
  const text = document.createElement('span');
  text.textContent = message;
  row.append(spinner, text);
  statusDiv.appendChild(row);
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


// ---- Model & voice controls ----

let widgetVoices = null; // server's voice list (null until it answers)

function setCurrentVoice(voiceId, { save = true } = {}) {
  currentVoice = voiceId;
  userPreferences.voice = voiceId;
  const engine = ReaderBuddyVoices.engineOf(voiceId);
  userPreferences.voicePerEngine = { ...(userPreferences.voicePerEngine || {}), [engine]: voiceId };
  if (save) savePreferences({ voice: voiceId, voicePerEngine: userPreferences.voicePerEngine });
}

// ---- Applying a setting ----
// One way to change each setting, whether it comes from the player's own
// controls or from the Settings page (content.js, applyStoredPreferences):
// the value, the open player's controls, and the audio now playing all follow
// it. Speed and voice carry on from the current sentence. `save: false` is
// for changes that came from storage, which are saved already.

function applySpeed(speed, { save = true } = {}) {
  if (!(speed > 0) || speed === currentSpeed) return;
  currentSpeed = speed;
  userPreferences.speed = speed;
  const slider = floatingWidget?.querySelector('.speed-slider');
  if (slider && parseFloat(slider.value) !== speed) { slider.value = String(speed); syncRangeStyle(slider); }
  const label = floatingWidget?.querySelector('.speed-value');
  if (label) label.textContent = `${speed}x`;
  restartAtNewSpeed();   // from the current sentence, also after generation has ended
  if (save) savePreferences({ speed });
}

function applyVolume(volume, { save = true } = {}) {
  if (!(volume >= 0)) return;
  currentVolume = volume;
  userPreferences.volume = volume;
  const slider = floatingWidget?.querySelector('.volume-slider-compact');
  if (slider && parseFloat(slider.value) !== volume) { slider.value = String(volume); syncRangeStyle(slider); }
  if (streamingPlayer) streamingPlayer.setVolume(volume);   // also after generation has ended
  if (save) savePreferences({ volume });
}

function applyVoice(voiceId, { save = true } = {}) {
  if (!voiceId || voiceId === currentVoice) return;
  setCurrentVoice(voiceId, { save });
  refreshVoiceControls(widgetVoices);
  restartWithNewSettings('Switching voice...');
}

function applyTheme() {
  if (floatingWidget) floatingWidget.setAttribute('data-theme', getTheme());
}

function applyContinue(on, { save = true } = {}) {
  userPreferences.continueAfterSelection = !!on;
  const box = floatingWidget?.querySelector('#continue-toggle');
  if (box) box.checked = !!on;
  if (save) savePreferences({ continueAfterSelection: !!on });
}

function applyCrossfading(on, { save = true } = {}) {
  userPreferences.crossfadingEnabled = !!on;
  const box = floatingWidget?.querySelector('#crossfading-toggle');
  if (box) box.checked = !!on;
  streamingPlayer?.setCrossfadingEnabled?.(!!on);
  if (save) savePreferences({ crossfadingEnabled: !!on });
}

function applyStartDelay(ms, { save = true } = {}) {
  if (!(ms >= 0)) return;
  userPreferences.initialPlaybackDelay = ms;
  const select = floatingWidget?.querySelector('#initial-delay-select');
  if (select) select.value = String(ms);
  streamingPlayer?.setInitialDelay?.(ms);
  if (save) savePreferences({ initialPlaybackDelay: ms });
}

// Fill the Model and Voice dropdowns. Only the current model's voices are
// listed; the Model row is hidden when just one engine is installed.
function refreshVoiceControls(voices) {
  if (!floatingWidget || !window.ReaderBuddyVoices) return;
  if (voices) widgetVoices = voices;
  const list = widgetVoices || ReaderBuddyVoices.FALLBACK;
  const modelSelect = floatingWidget.querySelector('#model-select');
  const voiceSelect = floatingWidget.querySelector('#voice-select');
  const engine = ReaderBuddyVoices.populateModels(modelSelect, list, ReaderBuddyVoices.engineOf(currentVoice));
  const modelRow = floatingWidget.querySelector('.model-row');
  if (modelRow) modelRow.style.display = ReaderBuddyVoices.listEngines(list).length > 1 ? '' : 'none';
  const chosen = ReaderBuddyVoices.populate(voiceSelect, list, currentVoice, engine);
  if (chosen && chosen !== currentVoice) setCurrentVoice(chosen); // saved voice no longer installed

  // Speed range of the current model (e.g. Supertonic tops out around 1.9x)
  const info = list.find(v => v.id === chosen);
  const slider = floatingWidget.querySelector('.speed-slider');
  if (slider && info && info.maxSpeed) {
    slider.max = String(Math.min(4, Math.floor(info.maxSpeed * 4) / 4));
    if (currentSpeed > parseFloat(slider.max)) {
      slider.value = slider.max;
      slider.dispatchEvent(new Event('input'));
    }
    syncRangeStyle(slider);
  } else if (slider) {
    slider.max = '4';
    syncRangeStyle(slider);
  }
}
