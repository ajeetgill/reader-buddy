// audio-playback.js — Audio state machine, playback control, and streaming for Reader Buddy

// ---- Chunk queue state ----

let chunkQueue = [];
let chunkQueueIndex = 0;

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
  if (durationEl && duration !== undefined) durationEl.textContent = formatTime(duration);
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
  updateProgressDisplay(progress.progress, progress.currentTime, progress.duration);
}

function updateProgressFromSync(progress, currentTime) {
  updateProgressDisplay(progress, currentTime);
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
  if (paragraphDetector)     paragraphDetector.cleanup();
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
  }
}

function stopAudioOnly() {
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

  for (let i = 0; i < streamingData.chunks.length; i++) {
    const uint8Array = new Uint8Array(streamingData.chunks[i].buffer);
    const base64 = btoa(uint8Array.reduce((acc, byte) => acc + String.fromCharCode(byte), ''));
    await streamingPlayer.addChunk(base64, i, i === streamingData.chunks.length - 1);
  }

  streamingPlayer.endStreaming();
  isStreamingMode = true;
  setAudioState(AudioState.PLAYING);

  if (isHighlightingEnabled && selectedTextCache && simpleTextSync) {
    const success = initializeSimpleTextSync(selectedTextCache);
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
  const sentences = text.match(/[^.!?]+[.!?]+\s*/g) || [text];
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
  if (chunkQueueIndex < chunkQueue.length - 1) {
    chunkQueueIndex++;
    selectedTextCache = chunkQueue[chunkQueueIndex];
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
async function _playText(text) {
  if (audioCache) {
    try {
      const cachedData = await audioCache.get(text, currentVoice, currentSpeed);
      if (cachedData) {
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
  initializeSimpleTextSync(text);

  try {
    chrome.runtime.sendMessage({
      action: 'readText',
      text,
      voice: currentVoice,
      speed: currentSpeed,
      streaming: true
    }, () => {
      if (chrome.runtime.lastError && audioState !== AudioState.PLAYING) {
        const msg = chrome.runtime.lastError.message || '';
        const needsReload = msg.includes('Extension context invalidated') ||
                            msg.includes('Could not establish connection');
        if (needsReload) {
          showError('Extension was updated — please reload this page to continue.');
          hideStatus();
          setAudioState(AudioState.STOPPED);
          cleanupHighlighting();
          chunkQueue = [];
          chunkQueueIndex = 0;
        }
      }
    });
  } catch (err) {
    // Thrown synchronously when the extension context is invalidated after a reload
    showError('Extension was updated — please reload this page to continue.');
    hideStatus();
    setAudioState(AudioState.STOPPED);
    cleanupHighlighting();
    chunkQueue = [];
    chunkQueueIndex = 0;
  }
}

// ---- Main entry point for playback ----

async function playSelectedText() {
  const textToRead = selectedTextCache || window.getSelection().toString().trim();
  if (!textToRead) {
    showError('No text selected');
    return;
  }
  const chunks = splitIntoChunks(textToRead);
  chunkQueue = chunks;
  chunkQueueIndex = 0;
  selectedTextCache = chunks[0];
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

  if (isHighlightingEnabled && selectedTextCache && simpleTextSync) {
    if (!simpleTextSync.getState().isActive) {
      simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
    }
  }

  showStatus('Starting...');
  setTimeout(hideStatus, 1000);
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
      metadata: { sampleRate: 24000, chunkDurations: [], totalSamples: 0 }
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
    } catch (error) {
      console.error('[Reader Buddy] Error accumulating chunk for cache:', error);
    }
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

  if (currentStreamCache && audioCache && selectedTextCache) {
    try {
      currentStreamCache.metadata.duration = data.duration ||
        currentStreamCache.metadata.chunkDurations.reduce((a, b) => a + b, 0);
      const audioData = new CachedAudioData(currentStreamCache.chunks, currentStreamCache.metadata);
      audioCache.store(selectedTextCache, currentVoice, currentSpeed, audioData)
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
