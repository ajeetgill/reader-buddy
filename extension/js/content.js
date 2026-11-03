// content.js — Global state, initialization, and event wiring for Reader Buddy

// ---- Global state ----

let currentAudio = null;
let floatingWidget = null;
let selectedTextCache = null;
let userDismissedText = null;
let widgetPosition = { x: null, y: null };
let isDragging = false;
let dragOffset = { x: 0, y: 0 };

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
let audioDuration = 0;
let currentTime = 0;
let progressInterval = null;
let isMinimized = false;

let textHighlighter = null;
let simpleTextSync = null;
let wordSync = null;          // real-timing word highlighter (word-sync.js)
let lastSelectionRange = null; // range of the text the user last selected
let pendingReadRange = null;   // range to read next (set when resuming after a speed change)
let visualFeedbackManager = null;
let streamingPlayer = null;
let audioCache = null;
let currentStreamCache = null;
let isHighlightingEnabled = true;
let currentPlayingContainer = null;
let isStreamingMode = false;
let isBackendConnected = false;

let userPreferences = {
  speed: 1.0,
  voice: 'af_bella',
  volume: 1.0,
  theme: 'auto',
  position: null,
  crossfadingEnabled: true,
  initialPlaybackDelay: 0,
  continueAfterSelection: false,
  prefsVersion: 2
};

// Stored as its own key so widget preference saves never overwrite it.
let extensionEnabled = true;

// ---- Preferences ----

async function loadPreferences() {
  try {
    const stored = await chrome.storage.local.get(['readerBuddyPrefs', 'readerBuddyEnabled']);
    if (stored.readerBuddyPrefs) {
      const saved = { ...stored.readerBuddyPrefs };
      // v2: the start delay default went from 500 ms to none (audio now starts
      // after the first sentence). Only change it if it was never customised.
      if ((saved.prefsVersion || 1) < 2) {
        if (saved.initialPlaybackDelay === 500) saved.initialPlaybackDelay = 0;
        saved.prefsVersion = 2;
        chrome.storage.local.set({ readerBuddyPrefs: { ...userPreferences, ...saved } }).catch(() => {});
      }
      userPreferences = { ...userPreferences, ...saved };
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

async function savePreferences() {
  try {
    await chrome.storage.local.set({ readerBuddyPrefs: userPreferences });
  } catch (error) {
    console.error('[Reader Buddy] Failed to save preferences:', error);
  }
}

// ---- Dragging ----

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
  const x = e.clientX - dragOffset.x;
  const y = e.clientY - dragOffset.y;
  floatingWidget.style.left = `${x}px`;
  floatingWidget.style.top  = `${y}px`;
  widgetPosition.x = x;
  widgetPosition.y = y;
}

function stopDragging() {
  isDragging = false;
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', stopDragging);
  if (floatingWidget) {
    floatingWidget.style.transition = '';
    userPreferences.position = { x: widgetPosition.x, y: widgetPosition.y };
    savePreferences();
  }
}

// ---- Text sync initialization ----

function initializeSimpleTextSync(textToRead) {
  if (!simpleTextSync || !textToRead.trim()) return false;

  console.log('[Reader Buddy] Initializing simple text sync…');

  try {
    const selection = window.getSelection();
    let container = null;
    if (selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      container = range.commonAncestorContainer;
      if (container.nodeType === Node.TEXT_NODE) container = container.parentElement;
    }

    if (!container) {
      console.warn('[Reader Buddy] No container found for selected text');
      // Clean up any leftover state from a previous chunk so the next
      // streaming session starts with a blank slate.
      simpleTextSync.cleanup();
      return false;
    }

    const success = simpleTextSync.initialize(textToRead, container);
    if (!success) {
      console.warn('[Reader Buddy] Simple sync initialization failed');
      return false;
    }

    isHighlightingEnabled = true;
    currentPlayingContainer = container;

    console.log('[Reader Buddy] Simple sync initialized:', {
      sentences: simpleTextSync.getState().sentences
    });
    return true;
  } catch (error) {
    console.error('[Reader Buddy] Error initializing simple text sync:', error);
    return false;
  }
}

// ---- System initialization ----

function initializeHighlightingSystem() {
  if (!textHighlighter) {
    textHighlighter = new TextHighlighter();
  }

  if (!simpleTextSync) {
    simpleTextSync = new SimpleTextSync();
  }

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
  if (e.target.closest('.reader-buddy-widget')) return;
  setTimeout(() => {
    try {
      const selectedText = window.getSelection().toString().trim();
      if (!selectedText) return;
      // Require at least 3 words to avoid triggering on accidental selections
      if (selectedText.split(/\s+/).length < 3) return;
      // Don't re-show after the user explicitly dismissed the widget for this text
      if (selectedText === userDismissedText) return;
      selectedTextCache = selectedText;
      const sel = window.getSelection();
      if (sel.rangeCount > 0) lastSelectionRange = sel.getRangeAt(0).cloneRange();
      if (floatingWidget) return;

      const selection = window.getSelection();
      if (selection.rangeCount === 0) return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();

      let x = rect.left;
      let y = rect.bottom + 10;
      if (x + 320 > window.innerWidth)  x = window.innerWidth - 340;
      if (y + 280 > window.innerHeight) y = rect.top - 290;

      createFloatingWidget(x + window.scrollX, y + window.scrollY);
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
  if (!floatingWidget) {
    createFloatingWidget(window.innerWidth / 2 + window.scrollX, 60 + window.scrollY);
  }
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
  if (e.target.closest && e.target.closest('.reader-buddy-widget, input, textarea, select, [contenteditable="true"]')) return;
  const point = caretAt(e.clientX, e.clientY);
  if (!point || point.node.nodeType !== Node.TEXT_NODE) return;
  e.preventDefault();   // Alt+click on a link would otherwise download it
  e.stopPropagation();
  readFromPoint(point);
}, true);

// Global spacebar shortcut
document.addEventListener('keydown', (e) => {
  if (floatingWidget && !e.target.matches('input, select, textarea')) {
    if (e.key === ' ' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      togglePlayPause();
    }
  }
});

// Stop audio when page is hidden (replaces blocked 'unload' in MV3)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    stopAudio();
    removeFloatingWidget();
    cleanupAllSystems();
  }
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
    case 'streamStart':       handleStreamStart(request);  break;
    case 'audioChunk':        handleAudioChunk(request);   break;
    case 'streamEnd':         handleStreamEnd(request);    break;
    case 'playAudio':         playAudio(request.audioUrl); break;
    case 'stopAudio':         stopAudio();                 break;
    case 'showError':         showError(request.message);  break;
    case 'getSelectedText': {
      const text = selectedTextCache || window.getSelection().toString().trim();
      sendResponse({ text });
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
        createFloatingWidget(
          window.innerWidth / 2 + window.scrollX,
          60 + window.scrollY
        );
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
    case 'connectionStatus':
      updateConnectionStatus(request.connected);
      if (!request.connected && floatingWidget) {
        showError('Lost connection to TTS server. Check if the server is still running.');
      }
      break;
    case 'connectionFailed':
      updateConnectionStatus(false);
      if (request.maxAttemptsReached) {
        showError('Failed to connect to TTS server. Start it with: python server_streaming.py');
      }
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
chrome.storage.onChanged.addListener((changes) => {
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
