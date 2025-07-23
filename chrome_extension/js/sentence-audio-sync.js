// Sentence-based Audio Synchronization Module for Reader Buddy
// Handles coordination between streaming audio and sentence highlighting

class SentenceAudioSync {
  constructor() {
    this.sentenceHighlighter = null;
    this.streamingPlayer = null;
    this.currentSentenceIndex = 0;
    this.sentenceDurations = [];
    this.isActive = false;
    this.onProgressCallback = null;
    this.totalSentences = 0;
  }

  // Initialize with highlighter and player instances
  initialize(sentenceHighlighter, streamingPlayer) {
    this.sentenceHighlighter = sentenceHighlighter;
    this.streamingPlayer = streamingPlayer;
    this.reset();
  }

  // Start synchronization for streaming
  startStreaming(totalSentences) {
    this.totalSentences = totalSentences;
    this.currentSentenceIndex = 0;
    this.isActive = true;
    this.sentenceDurations = new Array(totalSentences).fill(0);
    
    // Highlight first sentence
    if (this.sentenceHighlighter) {
      this.sentenceHighlighter.highlightSentence(0);
    }
    
    console.log(`Starting sentence sync for ${totalSentences} sentences`);
  }

  // Handle sentence boundary in streaming
  onSentenceBoundary(sentenceIndex, duration) {
    if (!this.isActive || !this.sentenceHighlighter) return;
    
    // Store duration for progress calculation
    if (sentenceIndex < this.sentenceDurations.length) {
      this.sentenceDurations[sentenceIndex] = duration;
    }
    
    // Move to next sentence
    const nextIndex = sentenceIndex + 1;
    if (nextIndex < this.totalSentences) {
      this.currentSentenceIndex = nextIndex;
      this.sentenceHighlighter.highlightSentence(nextIndex);
      
      // Update progress
      this.updateProgress();
    }
    
    console.log(`Sentence ${sentenceIndex} completed, moving to ${nextIndex}`);
  }

  // Update progress based on sentences completed
  updateProgress() {
    if (this.totalSentences === 0) return;
    
    const progress = (this.currentSentenceIndex / this.totalSentences) * 100;
    
    if (this.onProgressCallback) {
      this.onProgressCallback({
        currentSentence: this.currentSentenceIndex,
        totalSentences: this.totalSentences,
        percentage: progress
      });
    }
  }

  // Jump to specific sentence
  jumpToSentence(sentenceIndex) {
    if (!this.isActive || sentenceIndex < 0 || sentenceIndex >= this.totalSentences) {
      return;
    }
    
    this.currentSentenceIndex = sentenceIndex;
    
    if (this.sentenceHighlighter) {
      this.sentenceHighlighter.highlightSentence(sentenceIndex);
    }
    
    // Calculate approximate time position
    if (this.streamingPlayer) {
      const totalDuration = this.sentenceDurations.reduce((a, b) => a + b, 0);
      let targetTime = 0;
      
      for (let i = 0; i < sentenceIndex; i++) {
        targetTime += this.sentenceDurations[i];
      }
      
      // Request jump in streaming player (if supported)
      console.log(`Jumping to sentence ${sentenceIndex} at ~${targetTime.toFixed(2)}s`);
    }
    
    this.updateProgress();
  }

  // Handle pause
  pause() {
    this.isActive = false;
  }

  // Handle resume
  resume() {
    this.isActive = true;
    
    // Re-highlight current sentence
    if (this.sentenceHighlighter) {
      this.sentenceHighlighter.highlightSentence(this.currentSentenceIndex);
    }
  }

  // Reset synchronization
  reset() {
    this.currentSentenceIndex = 0;
    this.sentenceDurations = [];
    this.isActive = false;
    this.totalSentences = 0;
  }

  // Set progress callback
  onProgress(callback) {
    this.onProgressCallback = callback;
  }

  // Get current state
  getState() {
    return {
      currentSentence: this.currentSentenceIndex,
      totalSentences: this.totalSentences,
      isActive: this.isActive,
      progress: this.totalSentences > 0 ? (this.currentSentenceIndex / this.totalSentences) * 100 : 0
    };
  }
}

// Export for use in content script
window.SentenceAudioSync = SentenceAudioSync;