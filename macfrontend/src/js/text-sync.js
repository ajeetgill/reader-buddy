// Text Highlighting Synchronization for Reader Buddy Desktop
// Manages word-level highlighting and click-to-jump navigation

export class TextSync {
  constructor() {
    // Text elements and state
    this.container = null;
    this.words = [];
    this.sentences = [];
    this.currentWordIndex = 0;
    this.currentSentenceIndex = 0;
    this.isActive = false;
    
    // Timing information
    this.startTime = 0;
    this.pausedTime = 0;
    this.totalPauseDuration = 0;
    this.wordsPerMinute = 150; // Base reading speed
    this.speedMultiplier = 1.0;
    
    // Progress tracking
    this.syncInterval = null;
    this.sentenceTimings = [];
    this.wordTimings = [];
    
    // Callbacks
    this.onProgressCallback = null;
    this.onWordClickCallback = null;
    
    // Original content backup
    this.originalContent = null;
    
    // Batch progress for streaming
    this.currentBatch = { start: 0, end: 0 };
  }
  
  // Initialize with text and container
  initialize(text, container) {
    this.cleanup();
    
    if (!text || !container) {
      console.warn('[TextSync] Missing text or container');
      return false;
    }
    
    this.container = container;
    this.originalContent = container.innerHTML;
    
    // Process text into words and sentences
    this.processText(text);
    
    // Create clickable word spans
    this.createWordElements();
    
    // Calculate timings
    this.calculateTimings();
    
    console.log(`[TextSync] Initialized with ${this.words.length} words, ${this.sentences.length} sentences`);
    return true;
  }
  
  // Process text into words and sentences
  processText(text) {
    // Split into sentences (simple approach - can be improved)
    this.sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    
    // Process each sentence into words
    this.words = [];
    let wordIndex = 0;
    
    this.sentences.forEach((sentence, sentenceIndex) => {
      const sentenceWords = sentence.trim().split(/\s+/);
      
      sentenceWords.forEach((word, indexInSentence) => {
        this.words.push({
          text: word,
          index: wordIndex++,
          sentenceIndex: sentenceIndex,
          indexInSentence: indexInSentence,
          element: null
        });
      });
    });
  }
  
  // Create clickable word elements
  createWordElements() {
    if (!this.container) return;
    
    const fragment = document.createDocumentFragment();
    let currentSentenceIndex = -1;
    let sentenceContainer = null;
    
    this.words.forEach((word) => {
      // Create new sentence container if needed
      if (word.sentenceIndex !== currentSentenceIndex) {
        if (sentenceContainer) {
          fragment.appendChild(sentenceContainer);
        }
        
        sentenceContainer = document.createElement('span');
        sentenceContainer.className = 'rb-sentence';
        sentenceContainer.setAttribute('data-sentence', word.sentenceIndex);
        currentSentenceIndex = word.sentenceIndex;
      }
      
      // Create word span
      const wordSpan = document.createElement('span');
      wordSpan.className = 'rb-word';
      wordSpan.setAttribute('data-word-index', word.index);
      wordSpan.setAttribute('data-sentence', word.sentenceIndex);
      wordSpan.textContent = word.text;
      
      // Add click handler
      wordSpan.addEventListener('click', (e) => {
        e.preventDefault();
        this.handleWordClick(word.index);
      });
      
      // Store reference
      word.element = wordSpan;
      
      // Add to sentence container
      sentenceContainer.appendChild(wordSpan);
      
      // Add space after word (except last word in sentence)
      if (word.indexInSentence < this.sentences[word.sentenceIndex].trim().split(/\s+/).length - 1) {
        sentenceContainer.appendChild(document.createTextNode(' '));
      }
    });
    
    // Add last sentence container
    if (sentenceContainer) {
      fragment.appendChild(sentenceContainer);
    }
    
    // Add sentence breaks
    const sentences = fragment.querySelectorAll('.rb-sentence');
    sentences.forEach((sentence, index) => {
      if (index < sentences.length - 1) {
        sentence.appendChild(document.createTextNode(' '));
      }
    });
    
    // Update container
    this.container.innerHTML = '';
    this.container.appendChild(fragment);
    this.container.classList.add('rb-text-synced');
  }
  
  // Calculate word and sentence timings
  calculateTimings() {
    // Calculate sentence timings
    this.sentenceTimings = [];
    let cumulativeTime = 0;
    
    this.sentences.forEach((sentence, index) => {
      const wordCount = sentence.trim().split(/\s+/).length;
      const baseDuration = (wordCount / this.wordsPerMinute) * 60000; // ms
      
      // Add pauses for punctuation
      let pauseDuration = 0;
      if (sentence.match(/[.!?]$/)) {
        pauseDuration = 300; // End of sentence pause
      } else if (sentence.match(/[,;:]$/)) {
        pauseDuration = 150; // Mid-sentence pause
      }
      
      const totalDuration = (baseDuration + pauseDuration) / this.speedMultiplier;
      
      this.sentenceTimings.push({
        start: cumulativeTime,
        duration: totalDuration,
        end: cumulativeTime + totalDuration,
        wordCount: wordCount
      });
      
      cumulativeTime += totalDuration;
    });
    
    // Calculate word timings
    this.wordTimings = [];
    
    this.words.forEach((word) => {
      const sentenceTiming = this.sentenceTimings[word.sentenceIndex];
      const wordsInSentence = this.sentences[word.sentenceIndex].trim().split(/\s+/).length;
      const wordDuration = sentenceTiming.duration / wordsInSentence;
      const wordStart = sentenceTiming.start + (word.indexInSentence * wordDuration);
      
      this.wordTimings.push({
        start: wordStart,
        duration: wordDuration,
        end: wordStart + wordDuration
      });
    });
  }
  
  // Start synchronization
  start(speedMultiplier = 1.0) {
    if (this.isActive) return;
    
    this.speedMultiplier = speedMultiplier;
    this.isActive = true;
    this.startTime = Date.now();
    this.currentWordIndex = 0;
    this.currentSentenceIndex = 0;
    this.totalPauseDuration = 0;
    
    // Recalculate timings with new speed
    this.calculateTimings();
    
    // Start sync interval
    this.syncInterval = setInterval(() => this.updateSync(), 50);
    
    // Highlight first word
    this.highlightWord(0);
    
    console.log('[TextSync] Started synchronization');
  }
  
  // Update synchronization
  updateSync() {
    if (!this.isActive) return;
    
    const elapsed = Date.now() - this.startTime - this.totalPauseDuration;
    
    // Find current word based on elapsed time
    let currentIndex = -1;
    for (let i = 0; i < this.wordTimings.length; i++) {
      if (elapsed >= this.wordTimings[i].start && elapsed < this.wordTimings[i].end) {
        currentIndex = i;
        break;
      }
    }
    
    // Update highlighting if word changed
    if (currentIndex !== -1 && currentIndex !== this.currentWordIndex) {
      this.currentWordIndex = currentIndex;
      this.highlightWord(currentIndex);
      
      // Update sentence index
      const word = this.words[currentIndex];
      if (word && word.sentenceIndex !== this.currentSentenceIndex) {
        this.currentSentenceIndex = word.sentenceIndex;
        this.highlightSentence(word.sentenceIndex);
      }
    }
    
    // Check if finished
    if (elapsed >= this.wordTimings[this.wordTimings.length - 1].end) {
      this.stop();
    }
    
    // Update progress
    if (this.onProgressCallback) {
      const totalDuration = this.wordTimings[this.wordTimings.length - 1].end;
      const progress = Math.min(100, (elapsed / totalDuration) * 100);
      
      this.onProgressCallback({
        currentWord: this.currentWordIndex,
        totalWords: this.words.length,
        currentSentence: this.currentSentenceIndex,
        totalSentences: this.sentences.length,
        progress: progress,
        elapsed: elapsed / 1000,
        totalDuration: totalDuration / 1000
      });
    }
  }
  
  // Update batch progress for streaming
  updateBatchProgress(batchStart, batchEnd) {
    this.currentBatch = { start: batchStart, end: batchEnd };
    
    // Highlight sentences in current batch
    for (let i = batchStart; i <= batchEnd && i < this.sentences.length; i++) {
      const sentenceElement = this.container.querySelector(`[data-sentence="${i}"]`);
      if (sentenceElement) {
        sentenceElement.classList.add('rb-sentence-streaming');
      }
    }
  }
  
  // Highlight specific word
  highlightWord(index) {
    if (!this.container || index < 0 || index >= this.words.length) return;
    
    // Remove previous highlighting
    const previousHighlighted = this.container.querySelectorAll('.rb-word-current');
    previousHighlighted.forEach(el => {
      el.classList.remove('rb-word-current');
      if (parseInt(el.getAttribute('data-word-index')) < index) {
        el.classList.add('rb-word-played');
      }
    });
    
    // Highlight current word
    const word = this.words[index];
    if (word.element) {
      word.element.classList.add('rb-word-current');
      word.element.classList.remove('rb-word-played');
      
      // Scroll into view
      this.scrollIntoViewIfNeeded(word.element);
    }
  }
  
  // Highlight specific sentence
  highlightSentence(index) {
    if (!this.container || index < 0 || index >= this.sentences.length) return;
    
    // Remove previous sentence highlighting
    const previousHighlighted = this.container.querySelectorAll('.rb-sentence-current');
    previousHighlighted.forEach(el => el.classList.remove('rb-sentence-current'));
    
    // Highlight current sentence
    const sentenceElement = this.container.querySelector(`[data-sentence="${index}"]`);
    if (sentenceElement) {
      sentenceElement.classList.add('rb-sentence-current');
    }
  }
  
  // Scroll element into view if needed
  scrollIntoViewIfNeeded(element) {
    const rect = element.getBoundingClientRect();
    const viewHeight = window.innerHeight;
    const topOffset = 150; // Leave space for UI elements
    const bottomOffset = 100;
    
    if (rect.top < topOffset || rect.bottom > viewHeight - bottomOffset) {
      element.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }
  }
  
  // Handle word click
  handleWordClick(wordIndex) {
    if (wordIndex < 0 || wordIndex >= this.words.length) return;
    
    // Calculate time for this word
    const wordTiming = this.wordTimings[wordIndex];
    const time = wordTiming.start / 1000; // Convert to seconds
    
    // Jump to word
    this.jumpToWord(wordIndex);
    
    // Notify callback
    if (this.onWordClickCallback) {
      this.onWordClickCallback(wordIndex, time);
    }
    
    console.log(`[TextSync] Clicked word ${wordIndex}, time: ${time.toFixed(2)}s`);
  }
  
  // Jump to specific word
  jumpToWord(wordIndex) {
    if (wordIndex < 0 || wordIndex >= this.words.length) return;
    
    // Calculate time offset for target word
    const targetTiming = this.wordTimings[wordIndex];
    const timeOffset = targetTiming.start;
    
    // Adjust start time to simulate jumping
    const currentTime = Date.now();
    this.startTime = currentTime - timeOffset - this.totalPauseDuration;
    this.currentWordIndex = wordIndex;
    
    // Update highlighting
    this.highlightWord(wordIndex);
    
    // Update sentence
    const word = this.words[wordIndex];
    if (word) {
      this.currentSentenceIndex = word.sentenceIndex;
      this.highlightSentence(word.sentenceIndex);
    }
  }
  
  // Pause synchronization
  pause() {
    if (!this.isActive) return;
    
    this.pausedTime = Date.now();
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    
    console.log('[TextSync] Paused');
  }
  
  // Resume synchronization
  resume() {
    if (!this.isActive || this.syncInterval) return;
    
    this.totalPauseDuration += Date.now() - this.pausedTime;
    this.syncInterval = setInterval(() => this.updateSync(), 50);
    
    console.log('[TextSync] Resumed');
  }
  
  // Stop synchronization
  stop() {
    this.isActive = false;
    
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    
    console.log('[TextSync] Stopped');
  }
  
  // Seek to specific time (in seconds)
  seekTo(time) {
    if (!this.isActive) return;
    
    const timeMs = time * 1000;
    
    // Find word at this time
    let targetWordIndex = 0;
    for (let i = 0; i < this.wordTimings.length; i++) {
      if (timeMs >= this.wordTimings[i].start && timeMs < this.wordTimings[i].end) {
        targetWordIndex = i;
        break;
      } else if (timeMs < this.wordTimings[i].start) {
        targetWordIndex = Math.max(0, i - 1);
        break;
      }
    }
    
    // Jump to word
    this.jumpToWord(targetWordIndex);
  }
  
  // Update speed multiplier
  updateSpeed(speedMultiplier) {
    const wasActive = this.isActive;
    const currentProgress = this.getCurrentProgress();
    
    if (wasActive) {
      this.pause();
    }
    
    this.speedMultiplier = speedMultiplier;
    this.calculateTimings();
    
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
    const elapsed = this.isActive ? 
      Date.now() - this.startTime - this.totalPauseDuration : 0;
    const totalDuration = this.wordTimings.length > 0 ?
      this.wordTimings[this.wordTimings.length - 1].end : 0;
    
    return {
      currentWord: this.currentWordIndex,
      totalWords: this.words.length,
      currentSentence: this.currentSentenceIndex,
      totalSentences: this.sentences.length,
      elapsed: elapsed / 1000,
      totalDuration: totalDuration / 1000,
      progress: totalDuration > 0 ? (elapsed / totalDuration) * 100 : 0
    };
  }
  
  // Set callbacks
  onProgress(callback) {
    this.onProgressCallback = callback;
  }
  
  onWordClick(callback) {
    this.onWordClickCallback = callback;
  }
  
  // Cleanup
  cleanup() {
    this.stop();
    
    if (this.container && this.originalContent !== null) {
      this.container.innerHTML = this.originalContent;
      this.container.classList.remove('rb-text-synced');
    }
    
    this.words = [];
    this.sentences = [];
    this.sentenceTimings = [];
    this.wordTimings = [];
    this.currentWordIndex = 0;
    this.currentSentenceIndex = 0;
    this.startTime = 0;
    this.pausedTime = 0;
    this.totalPauseDuration = 0;
    this.container = null;
    this.originalContent = null;
    this.currentBatch = { start: 0, end: 0 };
  }
  
  // Get state
  getState() {
    return {
      isActive: this.isActive,
      words: this.words.length,
      sentences: this.sentences.length,
      currentWord: this.currentWordIndex,
      currentSentence: this.currentSentenceIndex,
      speedMultiplier: this.speedMultiplier,
      progress: this.getCurrentProgress(),
      currentBatch: this.currentBatch
    };
  }
}