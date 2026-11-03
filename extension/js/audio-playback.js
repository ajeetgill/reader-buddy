// audio-playback.js — Audio state machine, playback control, and streaming for Reader Buddy

// ---- Chunk queue state ----

let chunkQueue = [];
let chunkQueueIndex = 0;
let currentChunkText = null; // text of the chunk being read (selectedTextCache stays the full selection)

// ---- Formatting & progress helpers ----

function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Single source of truth for all progress bar updates
function updateProgressDisplay(percent, currentTime, duration) {
  if (!floatingWidget) return;
  const progressFill   = floatingWidget.querySelector('.progress-fill');
  const progressHandle = floatingWidget.querySelector('.progress-handle');
  const currentTimeEl  = floatingWidget.querySelector('.time-current');
  const durationEl     = floatingWidget.querySelector('.time-duration');
  const progressBar    = floatingWidget.querySelector('.progress-bar');
  if (progressFill)   progressFill.style.width  = `${percent}%`;
  if (progressHandle) progressHandle.style.left = `${percent}%`;
  if (currentTimeEl)  currentTimeEl.textContent = formatTime(currentTime);
  if (durationEl && duration !== undefined) durationEl.textContent = duration === null ? '--:--' : formatTime(duration);
  if (progressBar)    progressBar.setAttribute('aria-valuenow', Math.round(percent));
  if (visualFeedbackManager) visualFeedbackManager.updateProgress(percent);
}

function updateProgress() {
  if (!floatingWidget || !currentAudio) return;
  const current  = currentAudio.currentTime;
  const duration = audioDuration || 0;
  updateProgressDisplay(duration > 0 ? (current / duration) * 100 : 0, current, duration);
}

function updateStreamingProgress(progress) {
  if (isDraggingProgress) return; // the user is moving the handle
  if (readTimeline && streamingPlayer) {
    refreshTimelineDisplay();
    return;
  }
  updateProgressDisplay(progress.progress, progress.currentTime, progress.duration);
}

// ---- Read timeline: estimated total for the whole selection (read-timeline.js) ----

let readTimeline = null;
let selectionRange = null;       // range of the whole selection being read
let selectionTotalWords = 0;     // words in the whole selection
let selectionSkip = null;        // what to skip inside it (article reads)
let pendingArticleRead = null;   // { range, skip } for the next playSelectedText()

// ---- Reading articles without selecting (article-finder.js) ----

// Read from a point on the page to the end of its article, or the whole
// article when no point is given
async function startArticleRead(fromNode = null, fromOffset = 0) {
  if (!window.ArticleFinder || !window.WordSync) return;
  const root = fromNode ? ArticleFinder.rootFor(fromNode) : ArticleFinder.findRoot();
  const skip = ArticleFinder.makeSkip(root);
  let range = ArticleFinder.rangeFrom(root);
  if (fromNode) {
    // Start at the beginning of the sentence that was clicked
    const ws = new WordSync();
    if (ws.prepare(range, skip)) {
      const i = ws.wordIndexAt(fromNode, fromOffset);
      if (i >= 0) {
        ws.currentWord = i;
        const rest = ws.remainingFromCurrentSentence();
        if (rest) range = rest.range;
      }
    }
  }
  stopAudio();
  selectedTextCache = null;
  pendingArticleRead = { range, skip };
  await playSelectedText();
}

// On the reader page (PDF/Word), a selection is read from the page itself, so
// skipped headers/page numbers stay skipped and split words are rejoined
function readerSelectionRange() {
  const rb = window.ReaderBuddyDocument;
  const root = rb && rb.root && rb.root();
  if (!root || !window.ArticleFinder) return null;
  const sel = window.getSelection();
  const r = (sel.rangeCount > 0 && !sel.isCollapsed) ? sel.getRangeAt(0) : lastSelectionRange;
  if (!r || !root.contains(r.commonAncestorContainer)) return null;
  return { range: r.cloneRange(), skip: ArticleFinder.makeSkip(root) };
}

// The selection extended to the end of the article it's in
function continueRangeFromSelection() {
  if (!window.ArticleFinder) return null;
  const sel = window.getSelection();
  const r = (sel.rangeCount > 0 && !sel.isCollapsed) ? sel.getRangeAt(0) : lastSelectionRange;
  if (!r) return null;
  try {
    const root = ArticleFinder.rootFor(r.startContainer);
    const range = ArticleFinder.rangeFrom(root, r.startContainer, r.startOffset);
    if (r.compareBoundaryPoints(Range.END_TO_END, range) > 0) range.setEnd(r.endContainer, r.endOffset);
    return { range, skip: ArticleFinder.makeSkip(root) };
  } catch (e) {
    return null; // selection no longer on the page
  }
}

function timelineSnapshot() {
  if (!readTimeline || !streamingPlayer) return null;
  return readTimeline.snapshot({
    streamPosition: streamingPlayer.getCurrentTime(),
    streamDuration: streamingPlayer.getDuration(),
    wordIndex: usingWordSync() ? wordSync.currentWord : null
  });
}

function refreshTimelineDisplay() {
  const snap = timelineSnapshot();
  if (!snap) return;
  updateProgressDisplay(snap.fraction * 100, snap.position, snap.total);
}

// Jump to a point in the text (0..1 of the whole selection). Inside the audio
// generated so far it's an instant seek; anywhere else the read restarts from
// the sentence at that point.
function seekToFraction(fraction) {
  if (!streamingPlayer || !streamingPlayer.isPlaying) return;
  if (!readTimeline || !usingWordSync() || !readTimeline.totalWords) {
    seekStreaming(fraction * streamingPlayer.getDuration()); // no word sync: time within generated audio
    return;
  }
  const target = Math.min(readTimeline.totalWords - 1, Math.floor(fraction * readTimeline.totalWords));
  const local = target - readTimeline.wordsBefore;
  if (local >= 0 && local < wordSync.pageWords.length) {
    const ev = wordSync.events.find(e => e.wordIndex >= local);
    if (ev && ev.wordIndex - local < 3 && ev.start < streamingPlayer.getDuration() - 0.05) {
      readTimeline.jumpedToWord(ev.wordIndex);
      seekStreaming(ev.start);
      return;
    }
  }
  const resume = sentenceAt(target);
  if (resume) restartWithNewSettings('Jumping ahead...', resume);
}

// { range, text } from the start of the sentence containing word `index` of the
// whole selection to its end
function sentenceAt(index) {
  if (!selectionRange || !window.WordSync) return null;
  try {
    const ws = new WordSync();
    if (!ws.prepare(selectionRange, selectionSkip)) return null;
    ws.currentWord = Math.max(0, Math.min(index, ws.pageWords.length - 1));
    return ws.remainingFromCurrentSentence();
  } catch (e) {
    return null; // page changed
  }
}

// ---- Audio state ----

function setAudioState(newState) {
  const oldState = audioState;
  audioState = newState;
  console.log(`[Reader Buddy] Audio state: ${oldState} → ${newState}`);
  updatePlayPauseButton();
}

// ---- Progress tracking ----

function startProgressTracking() {
  clearInterval(progressInterval);
  progressInterval = setInterval(updateProgress, 250);
}

// ---- Cleanup ----

function cleanupHighlighting() {
  if (wordSync) wordSync.cleanup();
  if (textHighlighter) textHighlighter.cleanup();
  if (simpleTextSync)  simpleTextSync.cleanup();
  if (currentPlayingContainer) {
    currentPlayingContainer.classList.remove('rb-text-interactive', 'rb-playing', 'rb-text-synced');
    currentPlayingContainer = null;
  }
  isHighlightingEnabled = true;
}

function cleanupAllSystems() {
  cleanupHighlighting();
  if (visualFeedbackManager) visualFeedbackManager.cleanup();
}

// ---- Playback controls ----

function togglePlayPause() {
  if (!floatingWidget) return;
  const now = Date.now();
  if (now - lastButtonClickTime < BUTTON_DEBOUNCE_MS) return;
  lastButtonClickTime = now;
  console.log(`[Reader Buddy] Toggle play/pause — state: ${audioState}`);
  try {
    switch (audioState) {
      case AudioState.PLAYING:  pauseAudio();       break;
      case AudioState.PAUSED:   resumeAudio();      break;
      case AudioState.STOPPED:  playSelectedText(); break;
      case AudioState.LOADING:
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

function pauseAudio() {
  if (audioState !== AudioState.PLAYING) {
    console.warn('[Reader Buddy] Cannot pause — not playing');
    return;
  }
  try {
    if (isStreamingMode && streamingPlayer) {
      streamingPlayer.pause();
      setAudioState(AudioState.PAUSED);
      if (simpleTextSync) simpleTextSync.pause();
      console.log('[Reader Buddy] Streaming audio paused');
    } else if (currentAudio) {
      currentAudio.pause();
      setAudioState(AudioState.PAUSED);
      clearInterval(progressInterval);
      if (simpleTextSync) simpleTextSync.pause();
      console.log('[Reader Buddy] Audio paused');
    } else {
      console.error('[Reader Buddy] No audio to pause');
      setAudioState(AudioState.STOPPED);
    }
  } catch (error) {
    console.error('[Reader Buddy] Error pausing audio:', error);
    showError('Failed to pause audio. Try stopping and restarting.');
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

function resumeAudio() {
  if (audioState !== AudioState.PAUSED) {
    console.warn('[Reader Buddy] Cannot resume — not paused');
    return;
  }
  try {
    if (isStreamingMode && streamingPlayer) {
      streamingPlayer.resume();
      audioState = AudioState.PLAYING;
      updatePlayPauseButton();
      if (simpleTextSync) simpleTextSync.resume();
      console.log('[Reader Buddy] Streaming audio resumed');
    } else if (currentAudio) {
      currentAudio.play()
        .then(() => {
          setAudioState(AudioState.PLAYING);
          startProgressTracking();
          if (simpleTextSync) simpleTextSync.resume();
          console.log('[Reader Buddy] Audio resumed');
        })
        .catch(error => {
          console.error('[Reader Buddy] Resume failed:', error);
          showError('Failed to resume audio. Please select the text and try again.');
          audioState = AudioState.STOPPED;
          updatePlayPauseButton();
        });
    } else {
      console.error('[Reader Buddy] No audio to resume');
      setAudioState(AudioState.STOPPED);
    }
  } catch (error) {
    console.error('[Reader Buddy] Error resuming audio:', error);
    showError('Failed to resume audio. Please select the text and try again.');
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

function skipAudio(seconds) {
  if (currentAudio) {
    currentAudio.currentTime = Math.max(0, Math.min(audioDuration, currentAudio.currentTime + seconds));
    updateProgress();
    return;
  }
  if (streamingPlayer && streamingPlayer.isPlaying) {
    seekStreaming(streamingPlayer.getAudioPosition() + seconds);
  }
}

// Seek within the streamed audio generated so far.
function seekStreaming(position) {
  if (!streamingPlayer || !streamingPlayer.isPlaying) return;
  const pos = streamingPlayer.seekTo(position);
  if (pos === null) return;
  if (readTimeline) {
    refreshTimelineDisplay();
  } else {
    const duration = streamingPlayer.getDuration();
    updateProgressDisplay(duration > 0 ? (pos / duration) * 100 : 0, pos, duration);
  }
  if (position > pos + 0.5) {
    showStatus('Can only skip as far as the audio generated so far');
    setTimeout(hideStatus, 2000);
  }
}

// Tell the background worker to cancel this tab's server-side synthesis.
function notifyBackendStop() {
  try {
    chrome.runtime.sendMessage({ action: 'stopReading' }, () => {
      void chrome.runtime.lastError; // ignore "no receiver" / invalidated context
    });
  } catch {
    // Extension context invalidated (extension reloaded) — nothing to cancel
  }
}

function stopAudioOnly() {
  notifyBackendStop();
  try {
    // Always stop the streaming player — isStreamingMode may already be false
    // after handleStreamEnd, but the Web Audio nodes are still playing.
    if (streamingPlayer) streamingPlayer.stop();
    isStreamingMode = false;
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    currentStreamCache = null;
    audioState = AudioState.STOPPED;
    currentTime = 0;
    clearInterval(progressInterval);
    updatePlayPauseButton();
    updateProgress();
    if (simpleTextSync) simpleTextSync.pause();
  } catch (error) {
    console.error('[Reader Buddy] Error in stopAudioOnly:', error);
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  }
}

function stopAudio() {
  readTimeline = null;
  if (pendingSpeedRestart) {
    clearTimeout(pendingSpeedRestart.timer);
    pendingSpeedRestart = null;
  }
  chunkQueue = [];
  chunkQueueIndex = 0;
  stopAudioOnly();
  if (visualFeedbackManager) visualFeedbackManager.hideProgressBar();
  cleanupHighlighting();
}

// ---- Non-streaming audio playback (fallback) ----

function playAudio(audioUrl) {
  stopAudioOnly();
  showStatus('Loading audio...');
  setAudioState(AudioState.LOADING);

  currentAudio = new Audio(audioUrl);
  currentAudio.playbackRate = currentSpeed;
  currentAudio.volume = currentVolume;

  currentAudio.addEventListener('error', () => {
    showError('Failed to play audio. Check that the TTS server is running at http://localhost:8000.');
    hideStatus();
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  });

  currentAudio.addEventListener('loadedmetadata', () => {
    audioDuration = currentAudio.duration;
    updateProgress();
    if (simpleTextSync && isHighlightingEnabled && !simpleTextSync.getState().isActive) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      if (currentPlayingContainer) currentPlayingContainer.classList.add('rb-playing');
    }
  });

  currentAudio.addEventListener('play', () => {
    showStatus('Playing...');
    audioState = AudioState.PLAYING;
    updatePlayPauseButton();
    startProgressTracking();
    if (simpleTextSync && isHighlightingEnabled) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      if (currentPlayingContainer) currentPlayingContainer.classList.add('rb-playing');
      if (visualFeedbackManager) {
        visualFeedbackManager.showProgressBar();
        visualFeedbackManager.addTextInteractionFeedback(currentPlayingContainer);
      }
    }
    setTimeout(hideStatus, 1000);
  });

  currentAudio.play().catch(error => {
    console.error('[Reader Buddy] Playback failed:', error);
    showError(`Failed to play audio: ${error.message}`);
    hideStatus();
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
  });

  currentAudio.addEventListener('ended', () => {
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
    clearInterval(progressInterval);
    currentTime = 0;
    updateProgress();
    if (visualFeedbackManager) visualFeedbackManager.hideProgressBar();
    cleanupHighlighting();
  });
}

// ---- Cached audio playback ----

async function playCachedAudio(cachedData) {
  setAudioState(AudioState.LOADING);
  showStatus('Loading cached audio...');

  initializeHighlightingSystem();

  const streamingData = cachedData.toStreamingFormat();
  streamingPlayer.startStreaming(streamingData.sampleRate || 24000, userPreferences.initialPlaybackDelay);

  // Audio cached by newer versions carries word timings; older entries don't
  const cachedWords = cachedData.metadata && cachedData.metadata.chunkWords;
  const wordSyncCached = usingWordSync() && Array.isArray(cachedWords);
  if (wordSyncCached) wordSync.beginStream(streamingPlayer);

  for (let i = 0; i < streamingData.chunks.length; i++) {
    const uint8Array = new Uint8Array(streamingData.chunks[i].buffer);
    if (wordSyncCached) wordSync.addChunk(cachedWords[i], uint8Array.byteLength / 2);
    const base64 = btoa(uint8Array.reduce((acc, byte) => acc + String.fromCharCode(byte), ''));
    await streamingPlayer.addChunk(base64, i, i === streamingData.chunks.length - 1);
  }

  streamingPlayer.endStreaming();
  if (readTimeline) readTimeline.completePart();
  isStreamingMode = true;
  setAudioState(AudioState.PLAYING);

  if (!wordSyncCached && isHighlightingEnabled && currentChunkText && simpleTextSync) {
    if (wordSync) wordSync.clear();
    const success = initializeSimpleTextSync(currentChunkText);
    if (success) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
      if (currentPlayingContainer) currentPlayingContainer.classList.add('rb-playing');
    }
  }

  hideStatus();
  console.log('[Reader Buddy] Cached audio playback started');
}

// ---- Text chunking ----

// Split text at sentence boundaries so each chunk stays under maxWords.
function splitIntoChunks(text, maxWords = 5000) {
  // Each piece: text up to and including its end punctuation (plus closing
  // quotes/brackets), or whatever is left at the end with no punctuation.
  const sentences = text.match(/[^.!?]+[.!?]*["'”’)\]]*\s*/g) || [text];
  const chunks = [];
  let current = [];
  let count = 0;
  for (const sentence of sentences) {
    const wc = sentence.split(/\s+/).length;
    if (count + wc > maxWords && current.length > 0) {
      chunks.push(current.join(''));
      current = [sentence];
      count = wc;
    } else {
      current.push(sentence);
      count += wc;
    }
  }
  if (current.length > 0) chunks.push(current.join(''));
  return chunks;
}

// Called by the streaming player's onEnded callback (defined in content.js).
// Advances to the next chunk or cleans up when all chunks are done.
function onChunkEnded() {
  if (readTimeline && streamingPlayer) readTimeline.endPart(streamingPlayer.getDuration());
  if (chunkQueueIndex < chunkQueue.length - 1) {
    chunkQueueIndex++;
    currentChunkText = chunkQueue[chunkQueueIndex];
    setTimeout(() => _playText(chunkQueue[chunkQueueIndex]), 300);
  } else {
    chunkQueue = [];
    chunkQueueIndex = 0;
    audioState = AudioState.STOPPED;
    updatePlayPauseButton();
    cleanupHighlighting();
    if (visualFeedbackManager) visualFeedbackManager.hideProgressBar();
  }
}

// Internal: send a single text blob to the backend (checks cache first).
function _abortPlayback(message) {
  showError(message);
  hideStatus();
  setAudioState(AudioState.STOPPED);
  cleanupHighlighting();
  chunkQueue = [];
  chunkQueueIndex = 0;
}

async function _playText(text) {
  if (readTimeline) readTimeline.startPart(chunkQueueIndex);
  if (audioCache) {
    try {
      const cachedData = await audioCache.get(text, currentVoice, currentSpeed);
      const cacheHasWords = cachedData && Array.isArray(cachedData.metadata?.chunkWords);
      if (cachedData && usingWordSync() && !cacheHasWords) {
        console.log('[Reader Buddy] Cached audio has no word timings — regenerating');
      } else if (cachedData) {
        console.log('[Reader Buddy] Playing from cache');
        await playCachedAudio(cachedData);
        return;
      }
    } catch (error) {
      console.error('[Reader Buddy] Cache lookup failed:', error);
    }
  }

  setAudioState(AudioState.LOADING);
  const status = chunkQueue.length > 1
    ? `Chunk ${chunkQueueIndex + 1} of ${chunkQueue.length}...`
    : 'Generating speech...';
  showStatus(status);
  if (!usingWordSync()) initializeSimpleTextSync(text);

  try {
    chrome.runtime.sendMessage({
      action: 'readText',
      text,
      voice: currentVoice,
      speed: currentSpeed,
      lang: pageLanguage(),
      streaming: true
    }, () => {
      if (chrome.runtime.lastError && audioState !== AudioState.PLAYING) {
        const msg = chrome.runtime.lastError.message || '';
        if (msg.includes('Extension context invalidated') || msg.includes('Could not establish connection')) {
          _abortPlayback('Extension was updated — please reload this page to continue.');
        }
      }
    });
  } catch {
    _abortPlayback('Extension was updated — please reload this page to continue.');
  }
}

// ---- Page language (used by multilingual voices; Kokoro ignores it) ----

function pageLanguage() {
  const lang = document.documentElement.getAttribute('lang') || '';
  return lang.trim() || undefined;
}

// ---- Speed / voice / model changes ----

// Speed and voice are baked into the generated audio, so changing either means
// new audio. Stop now, then (after the control settles) re-read from the start
// of the sentence that was being spoken, instead of from the top of the selection.
let pendingSpeedRestart = null;

function restartAtNewSpeed() {
  restartWithNewSettings(`Adjusting speed to ${currentSpeed}x...`);
}

function restartWithNewSettings(statusText, resumeAt = null) {
  const playingNow = streamingPlayer && streamingPlayer.isPlaying &&
    (audioState === AudioState.PLAYING || audioState === AudioState.PAUSED);

  if (playingNow && !pendingSpeedRestart) {
    const resume = resumeAt || (usingWordSync() ? wordSync.remainingFromCurrentSentence() : null);
    // Keep the time counting on from where it was
    const snap = timelineSnapshot();
    if (resume && snap) resume.carried = snap.position;
    pendingSpeedRestart = { resume, timer: null };
    chunkQueue = [];
    stopAudioOnly();
    setAudioState(AudioState.LOADING);
  }
  if (!pendingSpeedRestart) return;

  showStatus(statusText);
  clearTimeout(pendingSpeedRestart.timer);
  pendingSpeedRestart.timer = setTimeout(() => {
    const { resume } = pendingSpeedRestart;
    pendingSpeedRestart = null;
    playSelectedText(resume);
  }, 200);
}

// ---- Word sync helpers ----

let warnedOldServer = false;

function usingWordSync() {
  return !!(wordSync && wordSync.ready);
}

// Find the page range being read and index its words for highlighting.
function prepareWordSync(skip = null) {
  if (!wordSync) return false;
  let range = pendingReadRange;
  pendingReadRange = null;
  if (!range) {
    const sel = window.getSelection();
    range = (sel.rangeCount > 0 && !sel.isCollapsed)
      ? sel.getRangeAt(0).cloneRange()
      : lastSelectionRange;
  }
  const ok = wordSync.prepare(range, skip);
  if (!ok) console.log('[Reader Buddy] Word sync unavailable — using estimated sentence highlighting');
  return ok;
}

// ---- Main entry point for playback ----

// `resume` ({ text, range }) reads only part of the selection — used to carry
// on from the current sentence after a speed change.
async function playSelectedText(resume = null) {
  // textToRead null = take the text from the page range (article reads), so
  // what's spoken matches what's highlighted, minus skipped parts
  let textToRead = null;
  let skip = null;
  if (resume) {
    textToRead = resume.text;
    pendingReadRange = resume.range;
    skip = selectionSkip;
  } else if (pendingArticleRead) {
    pendingReadRange = pendingArticleRead.range;
    skip = pendingArticleRead.skip;
    pendingArticleRead = null;
  } else {
    textToRead = selectedTextCache || window.getSelection().toString().trim();
    const more = !textToRead ? null
      : userPreferences.continueAfterSelection ? continueRangeFromSelection()
      : readerSelectionRange();
    if (more) {
      // Setting "Keep reading after the selection": read on to the end of the article
      pendingReadRange = more.range;
      skip = more.skip;
      textToRead = null;
    }
  }
  if (textToRead !== null && !textToRead.trim()) {
    showError('No text selected');
    return;
  }
  const synced = prepareWordSync(skip);
  if (textToRead === null) {
    textToRead = synced ? wordSync.textFrom(0) : '';
    if (!textToRead.trim()) {
      showError('Couldn\'t find text to read here');
      return;
    }
    if (!resume) selectedTextCache = textToRead;
  }
  const chunks = splitIntoChunks(textToRead);
  chunkQueue = chunks;
  chunkQueueIndex = 0;
  currentChunkText = chunks[0];
  const readWords = usingWordSync() ? wordSync.pageWords.length : ReadTimeline.countWords(textToRead);
  if (!resume) {
    // A fresh read: this is the whole selection
    selectionRange = usingWordSync() && wordSync.fullRange ? wordSync.fullRange.cloneRange() : null;
    selectionSkip = skip;
    selectionTotalWords = readWords;
  }
  readTimeline = new ReadTimeline({
    totalWords: selectionTotalWords,
    wordsBefore: resume ? Math.max(0, selectionTotalWords - readWords) : 0,
    carriedSeconds: resume && resume.carried ? resume.carried : 0,
    parts: chunks.length
  });
  await _playText(chunks[0]);
}

// ---- Streaming message handlers ----

function handleStreamStart(data) {
  console.log('[Reader Buddy] Stream started:', data);
  isStreamingMode = true;
  audioState = AudioState.PLAYING;

  if (streamingPlayer) {
    streamingPlayer.startStreaming(data.sampleRate || 24000, userPreferences.initialPlaybackDelay);
    streamingPlayer.setVolume(currentVolume);
  }

  if (usingWordSync() && !data.wordTimings) {
    console.warn('[WordSync] The TTS server running is an older version without word timings. Stop it and start it again with ./start_streaming.sh');
    if (!warnedOldServer) {
      warnedOldServer = true;
      showError('Word highlighting needs the updated server — restart it (./start_streaming.sh).');
    }
  }

  if (usingWordSync()) {
    wordSync.beginStream(streamingPlayer);
  } else if (isHighlightingEnabled && currentChunkText && simpleTextSync) {
    if (!simpleTextSync.getState().isActive) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
    }
  }

  if (data.effectiveSpeed && data.speed && data.effectiveSpeed < data.speed) {
    showStatus(`${data.engineName || 'This voice'} goes up to ${data.effectiveSpeed}× — playing at that speed`);
    setTimeout(hideStatus, 3500);
  } else {
    showStatus('Starting...');
    setTimeout(hideStatus, 1000);
  }
  updatePlayPauseButton();
}

function handleAudioChunk(data) {
  if (!streamingPlayer || !isStreamingMode) {
    console.warn('[Reader Buddy] Received audio chunk but not in streaming mode');
    return;
  }

  if (data.chunkIndex === 0) {
    currentStreamCache = {
      chunks: [],
      metadata: { sampleRate: 24000, chunkDurations: [], totalSamples: 0, chunkWords: [] }
    };
  }

  if (currentStreamCache && data.chunk) {
    try {
      const binaryString = atob(data.chunk);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
      currentStreamCache.chunks.push(bytes.buffer);
      const samples = data.samples || (bytes.length / 2);
      currentStreamCache.metadata.chunkDurations.push(samples / 24000);
      currentStreamCache.metadata.totalSamples += samples;
      currentStreamCache.metadata.chunkWords.push(data.words || []);
    } catch (error) {
      console.error('[Reader Buddy] Error accumulating chunk for cache:', error);
    }
  }

  if (usingWordSync()) {
    const samples = data.samples || Math.floor(data.chunk.length * 3 / 8);
    wordSync.addChunk(data.words, samples);
  }
  streamingPlayer.addChunk(data.chunk, data.chunkIndex, data.batchComplete);
  if (data.chunkIndex === 0) hideStatus();
  if (data.batchComplete) {
    console.log(`[Reader Buddy] Batch complete: sentences ${data.batchStart}–${data.batchEnd}`);
  }
}

function handleStreamEnd(data) {
  console.log('[Reader Buddy] Stream ended:', data);
  isStreamingMode = false;
  if (streamingPlayer) streamingPlayer.endStreaming();
  if (readTimeline) readTimeline.completePart();

  if (currentStreamCache && audioCache && currentChunkText) {
    try {
      currentStreamCache.metadata.duration = data.duration ||
        currentStreamCache.metadata.chunkDurations.reduce((a, b) => a + b, 0);
      const audioData = new CachedAudioData(currentStreamCache.chunks, currentStreamCache.metadata);
      audioCache.store(currentChunkText, currentVoice, currentSpeed, audioData)
        .then(() => {
          console.log('[Reader Buddy] Audio cached successfully');
          updateCacheSize();
        })
        .catch(err => console.error('[Reader Buddy] Failed to cache audio:', err));
    } catch (error) {
      console.error('[Reader Buddy] Error preparing audio for cache:', error);
    }
    currentStreamCache = null;
  }

  console.log(`[Reader Buddy] Audio duration: ${data.duration?.toFixed(1)}s`);
}
