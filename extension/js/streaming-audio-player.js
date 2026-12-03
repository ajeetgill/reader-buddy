// Streaming Audio Player for Reader Buddy
// Uses Web Audio API for progressive audio playback

class StreamingAudioPlayer {
  constructor() {
    this.audioContext = null;
    this.sampleRate = 24000;
    this.isPlaying = false;
    this.isPaused = false;
    this.isStreaming = false;
    this.chunks = [];
    this.scheduledSources = [];
    this.nextChunkTime = 0;
    this.startTime = 0;
    this.pauseTime = 0;
    this.totalScheduledDuration = 0;
    this.currentVolume = 1.0;
    this.currentSpeed = 1.0;
    this.initialDelay = 0; // Optional extra delay before the first chunk (settings)
    
    // Callbacks
    this.onPlayCallback = null;
    this.onEndedCallback = null;
    this.onErrorCallback = null;
    this.onProgressCallback = null;
    
    // Gain node for volume control
    this.gainNode = null;
    
    // Audio crossfading system
    this.audioTransitioner = null;
    this.crossfadingEnabled = true;
    
    // Progress tracking
    this.progressInterval = null;
    this.totalSamples = 0;
    this.bufferedDuration = 0;

    // Playback timeline: one entry per scheduled source, mapping AudioContext
    // time to position in the audio itself (seconds of generated audio).
    // This is what word highlighting follows, so it stays correct through
    // buffering gaps, crossfades, pause/resume and speed.
    this.timeline = [];
    this.pausedAudioPosition = 0;
    
    this.initAudioContext();
  }

  initAudioContext() {
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: this.sampleRate
      });
      
      // Create gain node for volume control
      this.gainNode = this.audioContext.createGain();
      this.gainNode.connect(this.audioContext.destination);
      this.gainNode.gain.value = this.currentVolume;
      
      // Initialize audio crossfading system
      this.audioTransitioner = new AudioTransitioner(this.audioContext, this.gainNode);
      
      console.log('[StreamingAudioPlayer] Audio context and crossfading system initialized');
    } catch (error) {
      console.error('[StreamingAudioPlayer] Failed to initialize audio context:', error);
      if (this.onErrorCallback) {
        this.onErrorCallback(error);
      }
    }
  }

  // Start streaming session
  startStreaming(sampleRate = 24000, initialDelay = null) {
    this.cleanup();
    this.sampleRate = sampleRate;
    this.isStreaming = true;
    this.chunks = [];
    this.nextChunkTime = 0;
    this.totalSamples = 0;
    this.bufferedDuration = 0;
    
    // Set initial delay if provided
    if (initialDelay !== null) {
      this.initialDelay = initialDelay / 1000; // Convert ms to seconds
    }
    
    // Resume audio context if suspended
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }
    
    console.log('[StreamingAudioPlayer] Streaming session started');
  }

  // Add audio chunk to the streaming buffer
  async addChunk(base64Audio, chunkIndex, batchComplete = false) {
    if (!this.isStreaming) {
      console.warn('[StreamingAudioPlayer] Not in streaming mode');
      return;
    }

    try {
      // Decode base64 to ArrayBuffer
      const binaryString = atob(base64Audio);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      // Convert PCM16 to Float32
      const pcm16 = new Int16Array(bytes.buffer);
      const float32 = new Float32Array(pcm16.length);
      for (let i = 0; i < pcm16.length; i++) {
        float32[i] = pcm16[i] / 32768.0;
      }
      
      // Create audio buffer
      const audioBuffer = this.audioContext.createBuffer(
        1, // mono
        float32.length,
        this.sampleRate
      );
      audioBuffer.getChannelData(0).set(float32);
      
      // Store chunk info with batch information
      const chunkInfo = {
        buffer: audioBuffer,
        index: chunkIndex,
        duration: audioBuffer.duration,
        audioOffset: this.bufferedDuration, // where this chunk starts in the audio
        batchComplete: batchComplete
      };
      
      this.chunks.push(chunkInfo);
      this.totalSamples += float32.length;
      this.bufferedDuration += audioBuffer.duration;
      
      // Schedule playback
      this.scheduleChunk(chunkInfo);
      
      // Start playback on first chunk
      if (chunkIndex === 0 && !this.isPlaying) {
        this.play();
      }
      
      console.log(`[StreamingAudioPlayer] Added chunk ${chunkIndex}, duration: ${audioBuffer.duration.toFixed(2)}s`);
      
    } catch (error) {
      console.error('[StreamingAudioPlayer] Error adding chunk:', error);
      if (this.onErrorCallback) {
        this.onErrorCallback(error);
      }
    }
  }

  // Schedule a chunk for playback with crossfading support
  scheduleChunk(chunkInfo) {
    if (!this.audioContext || this.isPaused) return;
    
    // Calculate when to start this chunk
    const currentTime = this.audioContext.currentTime;
    let startTime = Math.max(currentTime + 0.1, this.nextChunkTime); // Small buffer
    
    // Apply initial delay for the first chunk
    if (chunkInfo.index === 0 && this.initialDelay > 0) {
      startTime = Math.max(startTime, currentTime + this.initialDelay);
      this.nextChunkTime = startTime; // Update nextChunkTime to include initial delay
      console.log(`[StreamingAudioPlayer] Applying initial delay of ${this.initialDelay}s to first chunk`);
    }
    
    let sourceInfo;
    
    if (this.crossfadingEnabled && this.audioTransitioner) {
      // Use advanced crossfading with WSOLA timing adjustment
      const previousBuffer = this.chunks.length > 1 ? this.chunks[this.chunks.length - 2].buffer : null;
      
      sourceInfo = this.audioTransitioner.scheduleChunkWithWSLOA(
        chunkInfo.buffer,
        previousBuffer,
        startTime,
        this.currentSpeed
      );
      
      // Update next chunk time based on crossfade timing
      const adjustedDuration = chunkInfo.duration / this.currentSpeed;
      this.nextChunkTime = sourceInfo.startTime + adjustedDuration;
      
      // Add StreamingAudioPlayer-specific properties
      sourceInfo.chunkIndex = chunkInfo.index;
      sourceInfo.originalDuration = adjustedDuration;
      
    } else {
      // Fallback to original scheduling method
      const source = this.audioContext.createBufferSource();
      source.buffer = chunkInfo.buffer;
      source.playbackRate.value = this.currentSpeed;
      source.connect(this.gainNode);
      
      // Schedule playback
      source.start(startTime);
      
      // Update next chunk time
      const adjustedDuration = chunkInfo.duration / this.currentSpeed;
      this.nextChunkTime = startTime + adjustedDuration;
      
      // Store reference
      sourceInfo = {
        source: source,
        startTime: startTime,
        duration: adjustedDuration,
        chunkIndex: chunkInfo.index,
        crossfaded: false
      };
    }
    
    this.totalScheduledDuration += sourceInfo.duration;
    this.scheduledSources.push(sourceInfo);
    this.addTimelineEntry(sourceInfo.startTime, chunkInfo.audioOffset, chunkInfo.audioOffset + chunkInfo.duration);
    this.attachEndedHandler(sourceInfo.source);
  }

  // Record when a source starts (context time) and which stretch of audio it plays
  addTimelineEntry(ctxStart, audioStart, audioEnd) {
    this.timeline.push({ ctxStart, audioStart, audioEnd, rate: this.currentSpeed });
  }

  // Remove finished sources; fire end-of-stream only when a source we were
  // still tracking finishes naturally. Sources stopped by pause/stop were
  // already untracked, so they no longer end playback by accident.
  attachEndedHandler(source) {
    source.onended = () => {
      const index = this.scheduledSources.findIndex(s => s.source === source);
      if (index === -1) return;
      this.scheduledSources.splice(index, 1);
      if (this.scheduledSources.length === 0 && !this.isStreaming && !this.isPaused) {
        this.onStreamEnd();
      }
    };
  }

  // Position in the generated audio (seconds), based on what is actually
  // playing. Returns -1 before the first chunk has started sounding.
  getAudioPosition() {
    if (!this.audioContext) return -1;
    if (this.isPaused) return this.pausedAudioPosition;
    if (!this.isPlaying) return -1;
    const now = this.audioContext.currentTime;
    let pos = -1;
    for (const seg of this.timeline) {
      if (seg.ctxStart <= now) {
        const p = seg.audioStart + (now - seg.ctxStart) * seg.rate;
        pos = Math.max(pos, Math.min(p, seg.audioEnd));
      }
    }
    return pos;
  }

  // End streaming session
  endStreaming() {
    this.isStreaming = false;
    console.log(`[StreamingAudioPlayer] Streaming ended. Total chunks: ${this.chunks.length}, Duration: ${this.bufferedDuration.toFixed(2)}s`);
  }

  // Play audio (for initial start only)
  play() {
    if (this.isPlaying) return;
    
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }
    
    // Start fresh playback
    this.isPlaying = true;
    this.isPaused = false;
    // Adjust start time to account for initial delay
    this.startTime = this.audioContext.currentTime + (this.chunks.length > 0 && this.chunks[0].index === 0 ? this.initialDelay : 0);
    this.startProgressTracking();
    this.startKeepAlive();
    
    if (this.onPlayCallback) {
      this.onPlayCallback();
    }
    
    console.log('[StreamingAudioPlayer] Playback started');
  }

  // While reading, play a faint noise far below hearing (about -74 dBFS)
  // under the voice. Bluetooth headphones such as AirPods let the link idle
  // in the silence between sentences and need a moment to wake, which cut
  // off the first sounds of each sentence. The noise keeps the link awake.
  startKeepAlive() {
    if (this.keepAliveSource || !this.audioContext) return;
    try {
      const rate = this.audioContext.sampleRate || this.sampleRate;
      const buffer = this.audioContext.createBuffer(1, rate, rate);
      const data = buffer.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 2147483647 - 0.5) * 0.0004;
      }
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(this.audioContext.destination);
      source.start();
      this.keepAliveSource = source;
    } catch (e) {
      console.warn('[StreamingAudioPlayer] Keep-alive signal unavailable:', e);
    }
  }

  stopKeepAlive() {
    const source = this.keepAliveSource;
    this.keepAliveSource = null;
    if (!source) return;
    try { source.stop(); } catch (e) { /* already stopped */ }
    try { source.disconnect(); } catch (e) { /* already disconnected */ }
  }

  // Pause audio
  pause() {
    if (!this.isPlaying || this.isPaused) return;
    
    this.pausedAudioPosition = Math.max(0, this.getAudioPosition());
    this.isPaused = true;
    this.pauseTime = this.audioContext.currentTime;
    
    // Stop all scheduled sources
    this.scheduledSources.forEach(sourceInfo => {
      try {
        sourceInfo.source.stop();
      } catch (e) {
        // Source might have already ended
      }
    });
    
    this.scheduledSources = [];
    this.stopProgressTracking();
    this.stopKeepAlive();
    
    console.log('[StreamingAudioPlayer] Playback paused');
  }

  // Resume from pause
  resume() {
    if (!this.isPaused) return;
    
    this.isPaused = false;
    const pauseDuration = this.audioContext.currentTime - this.pauseTime;
    this.startTime += pauseDuration;
    this.rescheduleFrom(this.pausedAudioPosition);

    // Paused right at the very end with nothing left to play: finish now
    if (this.scheduledSources.length === 0 && !this.isStreaming) {
      this.onStreamEnd();
      return;
    }
    
    this.startProgressTracking();
    this.startKeepAlive();
    console.log('[StreamingAudioPlayer] Playback resumed');
  }

  // Schedule everything buffered from audio position `position` (seconds) onward
  rescheduleFrom(position) {
    this.timeline = [];
    this.nextChunkTime = this.audioContext.currentTime + 0.05;
    for (const chunkInfo of this.chunks) {
      const chunkEnd = chunkInfo.audioOffset + chunkInfo.duration;
      if (chunkEnd <= position) continue;
      const offsetInChunk = Math.max(0, position - chunkInfo.audioOffset);
      this.schedulePartialChunk(chunkInfo, Math.floor(offsetInChunk * this.sampleRate));
    }
  }

  // Schedule a partial chunk (for resuming)
  schedulePartialChunk(chunkInfo, startSample) {
    const source = this.audioContext.createBufferSource();
    source.buffer = chunkInfo.buffer;
    source.playbackRate.value = this.currentSpeed;
    source.connect(this.gainNode);
    
    const startTime = this.nextChunkTime;
    const startOffset = startSample / this.sampleRate;
    const duration = (chunkInfo.buffer.duration - startOffset) / this.currentSpeed;
    
    source.start(startTime, startOffset);
    
    this.nextChunkTime = startTime + duration;
    
    const sourceInfo = {
      source: source,
      startTime: startTime,
      duration: duration,
      chunkIndex: chunkInfo.index
    };
    
    this.scheduledSources.push(sourceInfo);
    this.addTimelineEntry(startTime, chunkInfo.audioOffset + startOffset, chunkInfo.audioOffset + chunkInfo.buffer.duration);
    this.attachEndedHandler(source);
  }

  // Stop audio
  stop() {
    if (!this.isPlaying) return;
    
    // Stop all scheduled sources
    this.scheduledSources.forEach(sourceInfo => {
      try {
        sourceInfo.source.stop();
      } catch (e) {
        // Source might have already ended
      }
    });
    
    this.scheduledSources = [];
    this.isPlaying = false;
    this.isPaused = false;
    this.stopProgressTracking();
    this.stopKeepAlive();
    
    console.log('[StreamingAudioPlayer] Playback stopped');
  }

  // Set volume (0.0 to 1.0)
  setVolume(volume) {
    this.currentVolume = Math.max(0, Math.min(1, volume));
    if (this.gainNode) {
      this.gainNode.gain.value = this.currentVolume;
    }
  }

  // Set playback speed
  setPlaybackRate(rate) {
    const oldRate = this.currentSpeed;
    const newRate = Math.max(0.5, Math.min(4, rate));
    
    if (oldRate === newRate) return; // No change needed
    
    this.currentSpeed = newRate;
    
    // Update currently playing sources
    if (this.isPlaying && !this.isPaused && this.scheduledSources.length > 0) {
      // Get current position (with the old rate) before rescheduling
      this.currentSpeed = oldRate;
      const currentProgress = Math.max(0, this.getAudioPosition());
      this.currentSpeed = newRate;
      
      // Stop all currently scheduled sources
      const sourcesToStop = [...this.scheduledSources];
      this.scheduledSources = [];
      
      sourcesToStop.forEach(sourceInfo => {
        try {
          sourceInfo.source.stop();
          sourceInfo.source.disconnect();
        } catch (e) {
          // Source might have already ended
        }
      });
      
      // Reschedule from current position with new rate
      this.rescheduleFrom(currentProgress);
      
      console.log(`[StreamingAudioPlayer] Playback rate changed to ${this.currentSpeed}x`);
    }
  }

  // Get current playback time (seconds into the generated audio)
  getCurrentTime() {
    return Math.max(0, this.getAudioPosition());
  }

  // Get total duration
  getDuration() {
    return this.bufferedDuration;
  }

  // Progress tracking
  startProgressTracking() {
    this.stopProgressTracking();
    
    this.progressInterval = setInterval(() => {
      if (this.onProgressCallback && this.isPlaying && !this.isPaused) {
        const currentTime = this.getCurrentTime();
        const duration = this.getDuration();
        const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
        
        this.onProgressCallback({
          currentTime: currentTime,
          duration: duration,
          progress: progress,
          buffered: this.bufferedDuration,
          isStreaming: this.isStreaming
        });
      }
    }, 100);
  }

  stopProgressTracking() {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  // Handle stream end
  onStreamEnd() {
    this.isPlaying = false;
    this.stopProgressTracking();
    this.stopKeepAlive();
    
    if (this.onEndedCallback) {
      this.onEndedCallback();
    }
    
    console.log('[StreamingAudioPlayer] Stream playback ended');
  }

  // Jump to `position` seconds in the audio generated so far (clamped to it).
  // Returns the position actually used, or null if there's nothing to seek in.
  seekTo(position) {
    if (!this.isPlaying || this.chunks.length === 0) return null;
    const pos = Math.max(0, Math.min(position, this.bufferedDuration - 0.05));
    if (this.isPaused) {
      this.pausedAudioPosition = pos; // takes effect on resume
      return pos;
    }
    const old = this.scheduledSources;
    this.scheduledSources = [];       // untrack first so stopping doesn't end playback
    old.forEach(s => { try { s.source.stop(); } catch (e) { /* already ended */ } });
    this.rescheduleFrom(pos);
    return pos;
  }

  // Set callbacks
  setCallbacks(onPlay, onEnded, onError, onProgress) {
    this.onPlayCallback = onPlay;
    this.onEndedCallback = onEnded;
    this.onErrorCallback = onError;
    this.onProgressCallback = onProgress;
  }
  
  // Set initial playback delay
  setInitialDelay(delayMs) {
    this.initialDelay = delayMs / 1000; // Convert to seconds
    console.log(`[StreamingAudioPlayer] Initial delay set to ${delayMs}ms`);
  }

  // Clean up resources
  cleanup() {
    this.stop();
    
    // Stop all crossfading transitions
    if (this.audioTransitioner) {
      this.audioTransitioner.stopAll();
    }
    
    this.chunks = [];
    this.scheduledSources = [];
    this.nextChunkTime = 0;
    this.totalSamples = 0;
    this.bufferedDuration = 0;
    this.isStreaming = false;
    this.totalScheduledDuration = 0;
    this.timeline = [];
    this.pausedAudioPosition = 0;
  }

  // Set crossfade duration (10ms to 500ms)
  setCrossfadeDuration(durationMs) {
    if (this.audioTransitioner) {
      this.audioTransitioner.setCrossfadeDuration(durationMs);
    }
  }
  
  // Enable or disable crossfading
  setCrossfadingEnabled(enabled) {
    this.crossfadingEnabled = enabled;
    console.log(`[StreamingAudioPlayer] Crossfading ${enabled ? 'enabled' : 'disabled'}`);
  }
  
  // Get crossfading state
  getCrossfadingState() {
    if (this.audioTransitioner) {
      return this.audioTransitioner.getState();
    }
    return null;
  }

  // Get player state
  getState() {
    const baseState = {
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      isStreaming: this.isStreaming,
      currentTime: this.getCurrentTime(),
      duration: this.getDuration(),
      volume: this.currentVolume,
      playbackRate: this.currentSpeed,
      bufferedChunks: this.chunks.length,
      bufferedDuration: this.bufferedDuration,
      crossfadingEnabled: this.crossfadingEnabled
    };
    
    // Add crossfading state if available
    if (this.audioTransitioner) {
      baseState.crossfading = this.audioTransitioner.getState();
    }
    
    return baseState;
  }
}

// Export for use in extension
window.StreamingAudioPlayer = StreamingAudioPlayer;