// content.js — Global state, initialization, and event wiring for Reader Buddy

// ---- Global state ----

let floatingWidget = null;
let selectedTextCache = null;
let userDismissedText = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let draggedPosition = null;

const AudioState = {
  STOPPED: 'stopped',
  PLAYING: 'playing',
  PAUSED:  'paused',
  LOADING: 'loading'
};

let audioState = AudioState.STOPPED;
let lastButtonClickTime = 0;
const BUTTON_DEBOUNCE_MS = 300;

let currentSpeed = 1.0;
let currentVoice = 'af_bella';
let currentVolume = 1.0;
let isMinimized = false;
let isDraggingProgress = false; // the user is dragging the progress bar handle

let wordSync = null;          // real-timing word highlighter (word-sync.js)
let lastSelectionRange = null; // range of the text the user last selected
let pendingReadRange = null;   // range to read next (set when resuming after a speed change)
let visualFeedbackManager = null;
let streamingPlayer = null;
let audioCache = null;
let currentStreamCache = null;
let currentPlayingContainer = null;
let isGenerating = false;   // the voice is still producing the current read (playback may run longer)
let isBackendConnected = false;

let userPreferences = ReaderBuddyPrefs.migrate();

// Stored as its own key so widget preference saves never overwrite it.
let extensionEnabled = true;

// ---- Preferences ----

async function loadPreferences() {
  try {
    const stored = await chrome.storage.local.get(['readerBuddyPrefs', 'readerBuddyEnabled']);
    if (stored.readerBuddyPrefs) {
      const saved = stored.readerBuddyPrefs;
      userPreferences = ReaderBuddyPrefs.migrate(saved);
      if ((saved.prefsVersion || 1) < ReaderBuddyPrefs.version) {
        chrome.storage.local.set({ readerBuddyPrefs: userPreferences }).catch(() => {});
      }
      currentSpeed = userPreferences.speed;
      currentVoice = userPreferences.voice;
      currentVolume = userPreferences.volume;
    }
    if (typeof stored.readerBuddyEnabled === 'boolean') {
      extensionEnabled = stored.readerBuddyEnabled;
    }
  } catch (error) {
    console.error('[Reader Buddy] Failed to load preferences:', error);
  }
}

// Save only what changed (`patch`), merged into the stored copy. Writing the
// whole of this page's copy would undo changes made meanwhile in Settings or
// in another tab (audit F3).
const ownPreferenceWrites = [];   // [key, JSON value] this page saved, until storage echoes them back

async function savePreferences(patch) {
  if (!patch || !Object.keys(patch).length) return;
  try {
    for (const [key, value] of Object.entries(patch)) ownPreferenceWrites.push([key, JSON.stringify(value)]);
    if (ownPreferenceWrites.length > 50) ownPreferenceWrites.splice(0, ownPreferenceWrites.length - 50);
    const { readerBuddyPrefs: stored } = await chrome.storage.local.get(['readerBuddyPrefs']);
    await chrome.storage.local.set({ readerBuddyPrefs: { ...ReaderBuddyPrefs.migrate(stored || {}), ...patch } });
  } catch (error) {
    console.error('[Reader Buddy] Failed to save preferences:', error);
  }
}

// A preferences change in storage: from Settings, another tab, or this page.
// Apply what changed, right away, as if it were changed in this player.
// This page's own saves are skipped as they echo back, so dragging a slider
// doesn't jump back to a value it passed a moment ago.
function applyStoredPreferences(oldValue, newValue) {
  const next = ReaderBuddyPrefs.migrate(newValue || {});
  const old = oldValue ? ReaderBuddyPrefs.migrate(oldValue) : {};
  for (const key of Object.keys(next)) {
    const json = JSON.stringify(next[key]);
    if (json === JSON.stringify(old[key])) continue;
    const own = ownPreferenceWrites.findIndex(([k, v]) => k === key && v === json);
    if (own !== -1) { ownPreferenceWrites.splice(own, 1); continue; }
    switch (key) {
      case 'speed':                  applySpeed(next.speed, { save: false }); break;
      case 'volume':                 applyVolume(next.volume, { save: false }); break;
      case 'voice':                  applyVoice(next.voice, { save: false }); break;
      case 'continueAfterSelection': applyContinue(next.continueAfterSelection, { save: false }); break;
      case 'crossfadingEnabled':     applyCrossfading(next.crossfadingEnabled, { save: false }); break;
      case 'initialPlaybackDelay':   applyStartDelay(next.initialPlaybackDelay, { save: false }); break;
      case 'theme':                  userPreferences.theme = next.theme; applyTheme(); break;
      default:                       userPreferences[key] = next[key];   // position, voicePerEngine, …
    }
  }
}

// ---- Dragging ----

function startDragging(e) {
  if (!floatingWidget || e.button !== 0) return;
  isDragging = true;
  draggedPosition = null;
  const rect = floatingWidget.getBoundingClientRect();
  dragOffset.x = e.clientX - rect.left;
  dragOffset.y = e.clientY - rect.top;
  document.addEventListener('mousemove', onDrag);
  document.addEventListener('mouseup', stopDragging);
  floatingWidget.style.transition = 'none';
}

function onDrag(e) {
  if (!isDragging || !floatingWidget) return;
  draggedPosition = positionWidget(e.clientX - dragOffset.x, e.clientY - dragOffset.y);
}

function stopDragging() {
  isDragging = false;
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', stopDragging);
  if (floatingWidget) {
    floatingWidget.style.transition = '';
    if (draggedPosition) {
      userPreferences.position = draggedPosition;
      savePreferences({ position: draggedPosition });
    }
  }
  draggedPosition = null;
}

// ---- System initialization ----

function initializeHighlightingSystem() {
  if (!wordSync && window.WordSync) {
    wordSync = new WordSync();
  }

  if (!visualFeedbackManager) {
    visualFeedbackManager = new VisualFeedbackManager();
    visualFeedbackManager.initialize();
  }

  if (!streamingPlayer) {
    streamingPlayer = new StreamingAudioPlayer();

    if (streamingPlayer.setCrossfadingEnabled) {
      streamingPlayer.setCrossfadingEnabled(userPreferences.crossfadingEnabled);
    }
    if (streamingPlayer.setInitialDelay) {
      streamingPlayer.setInitialDelay(userPreferences.initialPlaybackDelay);
    }

    streamingPlayer.setCallbacks(
      () => {
        // onPlay
        console.log('[Reader Buddy] Streaming playback started');
        audioState = AudioState.PLAYING;
        updatePlayPauseButton();
      },
      () => {
        // onEnded — delegates to audio-playback.js to handle chunk queue or final cleanup
        console.log('[Reader Buddy] Streaming playback ended');
        onChunkEnded();
      },
      (error) => {
        // onError
        console.error('[Reader Buddy] Streaming error:', error);
        showError(`Audio streaming error: ${error.message}`);
      },
      (progress) => {
        // onProgress
        updateStreamingProgress(progress);
      }
    );
  }
}

async function initializeAudioCache() {
  try {
    audioCache = new AudioCacheManager();
    console.log('[Reader Buddy] Audio cache initialized');
    setTimeout(async () => {
      const stats = await audioCache.getCacheSize();
      console.log('[Reader Buddy] Cache size:', audioCache.formatSize(stats.totalUsage));
    }, 1000);
  } catch (error) {
    console.error('[Reader Buddy] Failed to initialize audio cache:', error);
  }
}

// ---- Event listeners ----

// Text selection → show widget
document.addEventListener('mouseup', (e) => {
  if (!extensionEnabled) return;
  if (!extensionAlive()) { removeFloatingWidget(); return; }   // cut off by a reload or update (page-copy.js)
  if (e.target.closest('.reader-buddy-widget')) return;
  setTimeout(() => {
    try {
      const selection = window.getSelection();
      const selectedText = selection.toString().trim();
      if (!selectedText) return;
      // Require at least 3 words to avoid triggering on accidental selections
      if (selectedText.split(/\s+/).length < 3) return;
      // Don't re-show after the user explicitly dismissed the widget for this text
      if (selectedText === userDismissedText) return;
      selectedTextCache = selectedText;
      if (!selection.rangeCount) return;
      lastSelectionRange = selection.getRangeAt(0).cloneRange();
      if (!floatingWidget) createFloatingWidget(lastSelectionRange.getBoundingClientRect());
    } catch (err) {
      console.error('[Reader Buddy] Widget creation failed:', err);
    }
  }, 10);
});

// ---- Reading without selecting ----

let lastContextPoint = null; // where the page was right-clicked ("Read from here")

function caretAt(x, y) {
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  return null;
}

function ensureWidget() {
  if (!floatingWidget) createFloatingWidget();
}

function readFromPoint(point) {
  if (!point || !point.node) {
    showError('Couldn\'t find text there');
    return;
  }
  ensureWidget();
  startArticleRead(point.node, point.offset);
}

document.addEventListener('contextmenu', (e) => {
  lastContextPoint = caretAt(e.clientX, e.clientY);
}, true);

// Alt (Option) + click on text: read from that sentence to the end of the article
document.addEventListener('click', (e) => {
  if (!extensionEnabled || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (!extensionAlive()) return;
  if (e.target.closest && e.target.closest('.reader-buddy-widget, input, textarea, select, [contenteditable="true"]')) return;
  const point = caretAt(e.clientX, e.clientY);
  if (!point || point.node.nodeType !== Node.TEXT_NODE) return;
  e.preventDefault();   // Alt+click on a link would otherwise download it
  e.stopPropagation();
  readFromPoint(point);
}, true);

// No page-wide keyboard shortcuts: keys belong to the page. A document-level
// Space handler used to swallow spaces typed into editors (contenteditable,
// shadow-DOM fields) while the player was open. The player's own shortcuts
// (widget-ui.js, handleWidgetKeyboard) work when it has focus.

// Stop when the page goes away (closed, navigated, or into the back-forward
// cache). Not on visibilitychange: that also fires when you switch tabs or
// minimise the window, and reading carries on then (audit F2). The highlight
// catches up on return by itself: word-sync.js reads the player's real
// position on every animation frame.
window.addEventListener('pagehide', () => {
  stopAudio();
  removeFloatingWidget();
  cleanupAllSystems();
});

// On Reader Buddy's own reader page (reader.html), messages come through the
// runtime and say which tab they're for; everything else isn't for us
const IS_READER_PAGE = location.protocol === 'chrome-extension:';
let readerTabId = null;
if (IS_READER_PAGE && chrome.tabs && chrome.tabs.getCurrent) {
  chrome.tabs.getCurrent((tab) => { readerTabId = tab ? tab.id : null; });
}

// Messages from background service worker
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (IS_READER_PAGE) {
    if (request.readerTabId === undefined) return;   // meant for the background or a web tab
    if (request.readerTabId !== '*' && request.readerTabId !== readerTabId) return; // another reader tab
  }
  switch (request.action) {
    case 'streamStart':
      if (request.requestId === activeReadId) handleStreamStart(request);
      break;
    case 'audioChunk':
      if (request.requestId === activeReadId) handleAudioChunk(request);
      break;
    case 'streamEnd':
      if (request.requestId === activeReadId) {
        activeReadId = null;
        handleStreamEnd(request);
      }
      break;
    case 'readFailed':
      if (request.requestId === activeReadId) {
        activeReadId = null;
        _abortPlayback(request.message);
      }
      break;
    case 'ping':              sendResponse({ pong: true }); break;   // the service worker checking the scripts are here
    case 'showError':         showError(request.message);  break;
    case 'getSelectedText': {
      // Only what is selected now: the cache keeps a selection that was read
      // (so the player's Play can read it again), but the popup asks about
      // the page as it is (audit F4)
      sendResponse({ text: window.getSelection().toString().trim() });
      break;
    }
    case 'readSelectedText': {
      if (!extensionEnabled) return;
      const text = window.getSelection().toString().trim() || selectedTextCache;
      if (!text) { showError('No text selected'); return; }
      selectedTextCache = text;
      const sel = window.getSelection();
      if (sel.rangeCount > 0 && !sel.isCollapsed) lastSelectionRange = sel.getRangeAt(0).cloneRange();
      if (!floatingWidget) {
        createFloatingWidget(lastSelectionRange?.getBoundingClientRect());
      }
      playSelectedText();
      break;
    }
    case 'readFromHere':
      if (!extensionEnabled) return;
      readFromPoint(lastContextPoint);
      break;
    case 'readPage':
      if (!extensionEnabled) return;
      // A PDF in Chrome's viewer can't be read in place: open it in the reader page
      if (!IS_READER_PAGE && document.contentType === 'application/pdf') {
        chrome.runtime.sendMessage({ action: 'openReader', url: location.href }, () => void chrome.runtime.lastError);
        break;
      }
      ensureWidget();
      startArticleRead();
      break;
    // Server notices only matter while the player is open, and never when the
    // extension is turned off
    case 'connectionStatus':
      updateConnectionStatus(request.connected, request.backend);
      break;
    // The built-in voice is starting: say so while a read is waiting for it
    case 'engineStatus':
      if (request.requestId !== activeReadId || !extensionEnabled || !floatingWidget ||
          audioState !== AudioState.LOADING) break;
      if (request.state === 'ready') showStatus('Generating speech...');
      else if (request.state === 'starting') showStatus('Starting the voice...');
      break;
    case 'connectionFailed':
      updateConnectionStatus(false);
      break;
  }
});

// Clear stale text cache on SPA navigation (popstate / hash change)
function onNavigationChange() {
  selectedTextCache = null;
  userDismissedText = null;
  if (floatingWidget) {
    stopAudio();
    removeFloatingWidget();
  }
}
window.addEventListener('popstate', onNavigationChange);
window.addEventListener('hashchange', onNavigationChange);

// React to preference changes from the popup or options page without a page reload
chrome.storage.onChanged.addListener((changes, area) => {
  if (area && area !== 'local') return;
  if (changes.readerBuddyPrefs) applyStoredPreferences(changes.readerBuddyPrefs.oldValue, changes.readerBuddyPrefs.newValue);
  if (changes.readerBuddyEnabled) {
    extensionEnabled = changes.readerBuddyEnabled.newValue !== false;
    if (!extensionEnabled && floatingWidget) {
      stopAudio();
      removeFloatingWidget();
    }
  }
});

// Reapply theme when OS dark-mode preference changes
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (floatingWidget && userPreferences.theme === 'auto') {
    floatingWidget.setAttribute('data-theme', getTheme());
  }
});

// ---- Bootstrap ----

loadPreferences();
initializeHighlightingSystem();
initializeAudioCache();
