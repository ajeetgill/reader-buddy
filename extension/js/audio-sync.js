// Audio-Text Synchronization Module for Reader Buddy
// Handles timing coordination between audio playback and word highlighting

class AudioSyncManager {
  constructor() {
    this.textHighlighter = null;
    this.currentAudio = null;
    this.wordTimings = [];
    this.currentWordIndex = 0;
    this.syncInterval = null;
    this.isPlaying = false;
    this.audioDuration = 0;
    this.startTime = 0;
    this.pausedAt = 0;
    this.onWordChangeCallback = null;
    this.onProgressCallback = null;
  }

  // Initialize with text highlighter instance
  initialize(textHighlighter) {
    this.textHighlighter = textHighlighter;
    this.cleanup();
  }

  // Generate word timings based on audio duration and word count
  generateWordTimings(text, audioDuration) {
    const words = this.parseWordsFromText(text);
    const timings = [];
    
    if (words.length === 0) return timings;
    
    // Simple timing estimation based on word count
    // More sophisticated timing could account for word length, punctuation, etc.
    const averageTimePerWord = audioDuration / words.length;
    
    let currentTime = 0;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      
      // Estimate duration based on word characteristics
      let wordDuration = averageTimePerWord;
      
      // Adjust for word length (longer words take more time)
      const lengthMultiplier = Math.max(0.5, Math.min(2.0, word.length / 5));
      wordDuration *= lengthMultiplier;
      
      // Adjust for punctuation (pauses after sentences)
      if (word.match(/[.!?]$/)) {
        wordDuration *= 1.5; // 50% longer for sentence endings
      } else if (word.match(/[,;:]$/)) {
        wordDuration *= 1.2; // 20% longer for pauses
      }
      
      timings.push({
        word: word,
        startTime: currentTime,
        endTime: currentTime + wordDuration,
        index: i
      });
      
      currentTime += wordDuration;
    }
    
    // Normalize timings to fit actual audio duration
    if (currentTime !== audioDuration) {
      const ratio = audioDuration / currentTime;
      timings.forEach(timing => {
        timing.startTime *= ratio;
        timing.endTime *= ratio;
      });
    }
    
    return timings;
  }

  // Parse words from text (similar to TextHighlighter tokenization)
  parseWordsFromText(text) {
    const words = [];
    const tokens = text.split(/(\s+)/);
    
    for (const token of tokens) {
      if (token.trim() && /\w/.test(token)) {
        words.push(token.trim());
      }
    }
    
    return words;
  }

  // Set word timings from backend response or generate them
  setWordTimings(timings, text, audioDuration) {
    if (timings && timings.length > 0) {
      // Use provided timings from backend
      this.wordTimings = timings;
    } else {
      // Generate estimated timings
      this.wordTimings = this.generateWordTimings(text, audioDuration);
    }
    
    // Update text highlighter with timing information
    if (this.textHighlighter) {
      const timestamps = this.wordTimings.map(timing => timing.startTime);
      this.textHighlighter.setWordTimestamps(timestamps);
    }
    
    console.log(`Audio sync initialized with ${this.wordTimings.length} word timings`);
  }

  // Start synchronization with audio playback
  startSync(audio) {
    // Don't cleanup here - just reset the state
    this.stop();
    
    this.currentAudio = audio;
    this.isPlaying = true;
    this.startTime = Date.now();
    this.currentWordIndex = 0;
    
    // Check if we're using streaming audio player
    const isStreamingPlayer = audio && typeof audio.getCurrentTime === 'function';
    
    // Adjust update frequency based on word count for performance
    let updateInterval = 50; // Default 50ms for smooth highlighting
    
    if (this.wordTimings.length > 1000) {
      updateInterval = 100; // Slower updates for very long texts
    } else if (this.wordTimings.length > 2000) {
      updateInterval = 150; // Even slower for extremely long texts
    }
    
    // Start synchronization interval
    this.syncInterval = setInterval(() => {
      this.updateSync(isStreamingPlayer);
    }, updateInterval);
    
    console.log(`Audio sync started with ${updateInterval}ms interval for ${this.wordTimings.length} words (streaming: ${isStreamingPlayer})`);
  }

  // Update synchronization state
  updateSync(isStreamingPlayer = false) {
    if (!this.currentAudio || !this.isPlaying) return;
    
    // Get current time based on audio type
    let currentTime;
    if (isStreamingPlayer) {
      // For streaming player, use its getCurrentTime method
      currentTime = this.currentAudio.getCurrentTime();
    } else {
      // For regular HTML audio element
      currentTime = this.currentAudio.currentTime;
    }
    
    const newWordIndex = this.getWordIndexFromTime(currentTime);
    
    if (newWordIndex !== this.currentWordIndex) {
      this.currentWordIndex = newWordIndex;
      
      // Update highlighting
      if (this.textHighlighter && this.textHighlighter.isHighlightingActive()) {
        try {
          this.textHighlighter.highlightWord(this.currentWordIndex);
          
          // Log progress periodically
          if (this.currentWordIndex % 10 === 0) {
            console.log(`[AudioSync] Progress: word ${this.currentWordIndex}/${this.wordTimings.length} at ${currentTime.toFixed(2)}s`);
          }
        } catch (error) {
          console.error('[AudioSync] Error highlighting word:', error);
        }
      }
      
      // Call word change callback
      if (this.onWordChangeCallback) {
        const wordTiming = this.wordTimings[this.currentWordIndex];
        this.onWordChangeCallback(this.currentWordIndex, wordTiming);
      }
    }
    
    // Update progress
    if (this.onProgressCallback) {
      const progress = this.currentAudio.duration > 0 ? 
        (currentTime / this.currentAudio.duration) * 100 : 0;
      this.onProgressCallback(progress, currentTime);
    }
  }

  // Get word index from audio time
  getWordIndexFromTime(audioTime) {
    if (this.wordTimings.length === 0) return 0;
    
    // Find the word that should be playing at this time
    for (let i = 0; i < this.wordTimings.length; i++) {
      const timing = this.wordTimings[i];
      if (audioTime >= timing.startTime && audioTime < timing.endTime) {
        return i;
      }
    }
    
    // If past the end, return the last word
    if (audioTime >= this.wordTimings[this.wordTimings.length - 1].endTime) {
      return this.wordTimings.length - 1;
    }
    
    // If before the start, return the first word
    return 0;
  }

  // Get audio time from word index
  getTimeFromWordIndex(wordIndex) {
    if (wordIndex < 0 || wordIndex >= this.wordTimings.length) {
      return 0;
    }
    
    return this.wordTimings[wordIndex].startTime;
  }

  // Jump to specific word position
  jumpToWord(wordIndex) {
    if (!this.currentAudio || wordIndex < 0 || wordIndex >= this.wordTimings.length) {
      return false;
    }
    
    const targetTime = this.getTimeFromWordIndex(wordIndex);
    this.currentAudio.currentTime = targetTime;
    this.currentWordIndex = wordIndex;
    
    // Update highlighting immediately
    if (this.textHighlighter) {
      this.textHighlighter.highlightWord(wordIndex);
    }
    
    console.log(`Jumped to word ${wordIndex} at time ${targetTime}s`);
    return true;
  }

  // Pause synchronization
  pause() {
    this.isPlaying = false;
    this.pausedAt = Date.now();
    
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    
    console.log('Audio sync paused');
  }

  // Resume synchronization
  resume() {
    if (!this.currentAudio) return;
    
    this.isPlaying = true;
    this.startTime += (Date.now() - this.pausedAt);
    
    // Restart sync interval
    this.syncInterval = setInterval(() => {
      this.updateSync();
    }, 50);
    
    console.log('Audio sync resumed');
  }

  // Stop synchronization
  stop() {
    this.isPlaying = false;
    this.currentWordIndex = 0;
    
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    
    // Clear highlighting
    if (this.textHighlighter) {
      this.textHighlighter.cleanup();
    }
    
    console.log('Audio sync stopped');
  }

  // Clean up resources
  cleanup() {
    this.stop();
    this.currentAudio = null;
    this.wordTimings = [];
    this.startTime = 0;
    this.pausedAt = 0;
  }

  // Set callbacks for events
  setCallbacks(onWordChange, onProgress) {
    this.onWordChangeCallback = onWordChange;
    this.onProgressCallback = onProgress;
  }

  // Get current synchronization state
  getState() {
    return {
      isPlaying: this.isPlaying,
      currentWordIndex: this.currentWordIndex,
      totalWords: this.wordTimings.length,
      currentTime: this.currentAudio ? this.currentAudio.currentTime : 0,
      duration: this.audioDuration
    };
  }

  // Get word timing by index
  getWordTiming(index) {
    if (index >= 0 && index < this.wordTimings.length) {
      return this.wordTimings[index];
    }
    return null;
  }

  // Check if synchronization is active
  isActive() {
    return this.isPlaying && this.currentAudio && this.wordTimings.length > 0;
  }
}

// Export for use in content script
window.AudioSyncManager = AudioSyncManager;