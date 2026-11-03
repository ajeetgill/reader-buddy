// Simple Text Synchronization Module for Reader Buddy
// Provides time-based sentence highlighting without requiring precise audio timing

class SimpleTextSync {
  constructor() {
    this.sentences = [];
    this.currentSentenceIndex = 0;
    this.isActive = false;
    this.startTime = 0;
    this.pausedTime = 0;
    this.totalPauseDuration = 0;
    this.readingSpeed = 150; // words per minute (adjustable)
    this.speedMultiplier = 1.0;
    this.syncInterval = null;
    this.container = null;
    this.onProgressCallback = null;
    this.originalContent = null;
    this.initialDelay = 0; // Initial delay in milliseconds
  }

  // Initialize with text and container
  initialize(text, container) {
    this.cleanup();
    
    if (!text || !container) {
      console.warn('[SimpleTextSync] Missing text or container');
      return false;
    }

    this.container = container;
    this.originalContent = container.innerHTML;
    
    // Split text into sentences
    this.sentences = this.splitIntoSentences(text);
    if (this.sentences.length === 0) {
      console.warn('[SimpleTextSync] No sentences found');
      return false;
    }

    // Wrap sentences in spans
    this.wrapSentences();
    
    console.log(`[SimpleTextSync] Initialized with ${this.sentences.length} sentences`);
    return true;
  }

  // Split text into sentences
  splitIntoSentences(text) {
    // Simple sentence splitting - can be enhanced later
    const sentences = text.match(/[^.!?]+[.!?]*["'”’)\]]*/g) || [text];
    return sentences.map(s => s.trim()).filter(s => s.length > 0);
  }

  // Wrap sentences in the container
  wrapSentences() {
    if (!this.container || this.sentences.length === 0) return;

    // Skip DOM modification if the container holds significantly more text than the
    // selection — replacing its innerHTML would destroy surrounding page content.
    const selectedLen = this.sentences.join(' ').length;
    if (this.container.textContent.trim().length > selectedLen * 1.2) {
      this.container = null;
      this.originalContent = null;
      return;
    }

    // Clear container and rebuild with wrapped sentences
    const fragment = document.createDocumentFragment();

    this.sentences.forEach((sentence, index) => {
      const span = document.createElement('span');
      span.className = 'rb-simple-sentence';
      span.setAttribute('data-sentence-index', index);
      span.textContent = sentence + ' ';
      fragment.appendChild(span);
    });

    this.container.innerHTML = '';
    this.container.appendChild(fragment);
    this.container.classList.add('rb-text-synced');
  }

  // Start synchronization
  start(speedMultiplier = 1.0, initialDelay = 0) {
    if (this.isActive) return;

    this.speedMultiplier = speedMultiplier;
    this.initialDelay = initialDelay;
    this.isActive = true;
    this.startTime = Date.now() + initialDelay; // Add initial delay to start time
    this.currentSentenceIndex = 0;
    this.totalPauseDuration = 0;

    // Calculate estimated duration for each sentence
    this.calculateSentenceDurations();

    // Start sync interval (optimized to 250ms for better performance)
    this.syncInterval = setInterval(() => this.updateSync(), 250);
    
    // Don't highlight first sentence immediately if there's a delay
    if (initialDelay === 0) {
      this.highlightSentence(0);
    }

    console.log(`[SimpleTextSync] Started synchronization with ${initialDelay}ms initial delay`);
  }

  // Calculate estimated reading time for each sentence
  calculateSentenceDurations() {
    this.sentenceDurations = this.sentences.map(sentence => {
      const wordCount = sentence.split(/\s+/).length;
      // Base duration in milliseconds
      let duration = (wordCount / this.readingSpeed) * 60000;
      
      // Adjust for punctuation pauses
      if (sentence.match(/[.!?]$/)) {
        duration += 300; // Add pause for sentence endings
      }
      if (sentence.match(/[,;:]$/)) {
        duration += 150; // Add smaller pause for commas
      }
      
      // Apply speed multiplier (inverse - faster speed = shorter duration)
      duration = duration / this.speedMultiplier;
      
      return duration;
    });
  }

  // Update synchronization
  updateSync() {
    if (!this.isActive) return;

    const currentTime = Date.now();
    const elapsed = currentTime - this.startTime - this.totalPauseDuration;
    
    // If we're still in the initial delay period, don't highlight anything
    if (elapsed < 0) {
      return;
    }
    
    let accumulatedTime = 0;

    // Find which sentence should be highlighted
    for (let i = 0; i < this.sentences.length; i++) {
      accumulatedTime += this.sentenceDurations[i];
      
      if (elapsed < accumulatedTime) {
        if (i !== this.currentSentenceIndex) {
          this.currentSentenceIndex = i;
          this.highlightSentence(i);
        }
        break;
      }
    }

    // Check if we've finished
    if (this.currentSentenceIndex >= this.sentences.length - 1 && 
        elapsed >= accumulatedTime) {
      this.stop();
    }

    // Update progress
    if (this.onProgressCallback) {
      const totalDuration = this.sentenceDurations.reduce((a, b) => a + b, 0);
      const progress = Math.min(100, Math.max(0, (elapsed / totalDuration) * 100));
      
      this.onProgressCallback({
        currentSentence: this.currentSentenceIndex,
        totalSentences: this.sentences.length,
        progress: progress,
        elapsed: elapsed / 1000,
        totalDuration: totalDuration / 1000
      });
    }
  }

  // Highlight a specific sentence
  highlightSentence(index) {
    if (!this.container) return;

    const sentences = this.container.querySelectorAll('.rb-simple-sentence');
    
    sentences.forEach((element, i) => {
      element.classList.remove('rb-sentence-current', 'rb-sentence-previous', 'rb-sentence-upcoming');
      
      if (i < index) {
        element.classList.add('rb-sentence-previous');
      } else if (i === index) {
        element.classList.add('rb-sentence-current');
        // Smooth scroll into view
        this.scrollIntoViewIfNeeded(element);
      } else {
        element.classList.add('rb-sentence-upcoming');
      }
    });

    console.log(`[SimpleTextSync] Highlighting sentence ${index + 1}/${this.sentences.length}`);
  }

  // Scroll element into view if needed
  scrollIntoViewIfNeeded(element) {
    const rect = element.getBoundingClientRect();
    const viewHeight = window.innerHeight;
    const topOffset = 150; // Leave space for UI elements
    
    if (rect.top < topOffset || rect.bottom > viewHeight - topOffset) {
      element.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }
  }

  // Pause synchronization
  pause() {
    if (!this.isActive) return;

    this.pausedTime = Date.now();
    clearInterval(this.syncInterval);
    this.syncInterval = null;

    console.log('[SimpleTextSync] Paused');
  }

  // Resume synchronization
  resume() {
    if (!this.isActive || this.syncInterval) return;

    this.totalPauseDuration += Date.now() - this.pausedTime;
    this.syncInterval = setInterval(() => this.updateSync(), 250);

    console.log('[SimpleTextSync] Resumed');
  }

  // Stop synchronization
  stop() {
    this.isActive = false;
    
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }

    console.log('[SimpleTextSync] Stopped');
  }

  // Jump to sentence
  jumpToSentence(index) {
    if (index < 0 || index >= this.sentences.length) return;

    // Calculate time offset for the target sentence
    let timeOffset = 0;
    for (let i = 0; i < index; i++) {
      timeOffset += this.sentenceDurations[i];
    }

    // Adjust start time to simulate jumping
    const currentTime = Date.now();
    this.startTime = currentTime - timeOffset - this.totalPauseDuration;
    this.currentSentenceIndex = index;
    this.highlightSentence(index);

    console.log(`[SimpleTextSync] Jumped to sentence ${index}`);
  }

  // Update speed multiplier
  updateSpeed(speedMultiplier) {
    const wasActive = this.isActive;
    const currentProgress = this.getCurrentProgress();

    if (wasActive) {
      this.pause();
    }

    this.speedMultiplier = speedMultiplier;
    this.calculateSentenceDurations();

    if (wasActive) {
      // Adjust timing to maintain position
      const elapsed = currentProgress.elapsed * 1000;
      this.startTime = Date.now() - elapsed;
      this.totalPauseDuration = 0;
      this.resume();
    }
  }

  // Get current progress
  getCurrentProgress() {
    const currentTime = Date.now();
    const elapsed = this.isActive ? 
      Math.max(0, currentTime - this.startTime - this.totalPauseDuration) : 0;
    const totalDuration = this.sentenceDurations ? 
      this.sentenceDurations.reduce((a, b) => a + b, 0) : 0;

    return {
      currentSentence: this.currentSentenceIndex,
      totalSentences: this.sentences.length,
      elapsed: elapsed / 1000,
      totalDuration: totalDuration / 1000,
      progress: totalDuration > 0 ? Math.min(100, Math.max(0, (elapsed / totalDuration) * 100)) : 0
    };
  }

  // Set progress callback
  onProgress(callback) {
    this.onProgressCallback = callback;
  }

  // Cleanup
  cleanup() {
    this.stop();
    
    if (this.container && this.originalContent !== null) {
      this.container.innerHTML = this.originalContent;
      this.container.classList.remove('rb-text-synced');
    }

    this.sentences = [];
    this.sentenceDurations = [];
    this.currentSentenceIndex = 0;
    this.startTime = 0;
    this.pausedTime = 0;
    this.totalPauseDuration = 0;
    this.container = null;
    this.originalContent = null;
  }

  // Get state
  getState() {
    return {
      isActive: this.isActive,
      sentences: this.sentences.length,
      currentSentence: this.currentSentenceIndex,
      speedMultiplier: this.speedMultiplier,
      progress: this.getCurrentProgress()
    };
  }
}

// Export for use in content script
window.SimpleTextSync = SimpleTextSync;