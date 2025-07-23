// Sentence-Level Text Highlighting Module for Reader Buddy
// Provides sentence-based highlighting synchronized with audio playback

class SentenceHighlighter {
  constructor() {
    this.sentences = [];
    this.currentSentenceIndex = -1;
    this.originalText = '';
    this.container = null;
    this.isHighlightingActive = false;
    this.onSentenceClickCallback = null;
  }

  // Split text into sentences with proper handling of abbreviations
  splitIntoSentences(text) {
    // Handle common abbreviations
    let processedText = text
      .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr)\.\s*/g, '$1<PERIOD>')
      .replace(/\b(Inc|Ltd|Co|Corp)\.\s*/g, '$1<PERIOD>')
      .replace(/\b(vs|etc|i\.e|e\.g)\.\s*/g, '$1<PERIOD>');
    
    // Split on sentence boundaries
    const sentenceRegex = /[.!?]+\s+(?=[A-Z])|[.!?]+$/g;
    let sentences = [];
    let lastIndex = 0;
    let match;
    
    while ((match = sentenceRegex.exec(processedText)) !== null) {
      const sentence = processedText.substring(lastIndex, match.index + match[0].length).trim();
      if (sentence) {
        sentences.push(sentence.replace(/<PERIOD>/g, '.'));
      }
      lastIndex = match.index + match[0].length;
    }
    
    // Add any remaining text
    if (lastIndex < processedText.length) {
      const remaining = processedText.substring(lastIndex).trim();
      if (remaining) {
        sentences.push(remaining.replace(/<PERIOD>/g, '.'));
      }
    }
    
    return sentences.filter(s => s.length > 0);
  }

  // Initialize highlighting on selected text
  initializeHighlighting(selectedText, container = null) {
    this.cleanup();
    
    this.originalText = selectedText;
    this.sentences = this.splitIntoSentences(selectedText);
    this.isHighlightingActive = true;
    
    if (!container) {
      // Try to find the container based on selection
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        container = range.commonAncestorContainer;
        if (container.nodeType === Node.TEXT_NODE) {
          container = container.parentElement;
        }
      }
    }
    
    this.container = container;
    
    if (this.container) {
      this.wrapSentences();
    }
    
    return this.sentences.length;
  }

  // Wrap sentences in interactive spans
  wrapSentences() {
    if (!this.container || this.sentences.length === 0) return;
    
    // Store original HTML
    const originalHTML = this.container.innerHTML;
    this.container.setAttribute('data-rb-original', originalHTML);
    
    // Create wrapped content
    let wrappedHTML = originalHTML;
    
    this.sentences.forEach((sentence, index) => {
      const escapedSentence = sentence.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escapedSentence, 'g');
      
      wrappedHTML = wrappedHTML.replace(regex, (match) => {
        return `<span class="rb-sentence" data-sentence-index="${index}">${match}</span>`;
      });
    });
    
    this.container.innerHTML = wrappedHTML;
    this.container.classList.add('rb-text-interactive');
    
    // Add click handlers
    this.attachClickHandlers();
  }

  // Attach click handlers to sentence spans
  attachClickHandlers() {
    const sentenceElements = this.container.querySelectorAll('.rb-sentence');
    
    sentenceElements.forEach((element) => {
      element.addEventListener('click', (e) => {
        e.stopPropagation();
        const index = parseInt(element.getAttribute('data-sentence-index'));
        
        if (this.onSentenceClickCallback) {
          this.onSentenceClickCallback(index);
        }
      });
      
      // Add hover effect
      element.addEventListener('mouseenter', () => {
        if (!element.classList.contains('rb-sentence-current')) {
          element.classList.add('rb-sentence-hover');
        }
      });
      
      element.addEventListener('mouseleave', () => {
        element.classList.remove('rb-sentence-hover');
      });
    });
  }

  // Highlight a specific sentence
  highlightSentence(sentenceIndex) {
    if (!this.isHighlightingActive || !this.container) return;
    
    const sentenceElements = this.container.querySelectorAll('.rb-sentence');
    
    // Remove previous highlighting
    sentenceElements.forEach((element, index) => {
      element.classList.remove('rb-sentence-current', 'rb-sentence-previous', 'rb-sentence-upcoming');
      
      if (index < sentenceIndex) {
        element.classList.add('rb-sentence-previous');
      } else if (index === sentenceIndex) {
        element.classList.add('rb-sentence-current');
        // Scroll into view if needed
        this.scrollToElement(element);
      } else {
        element.classList.add('rb-sentence-upcoming');
      }
    });
    
    this.currentSentenceIndex = sentenceIndex;
  }

  // Get progress percentage
  getProgress() {
    if (this.sentences.length === 0) return 0;
    return ((this.currentSentenceIndex + 1) / this.sentences.length) * 100;
  }

  // Scroll element into view if needed
  scrollToElement(element) {
    const rect = element.getBoundingClientRect();
    const viewHeight = window.innerHeight;
    const topOffset = 100; // Leave some space at the top
    
    if (rect.top < topOffset || rect.bottom > viewHeight - topOffset) {
      element.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }
  }

  // Set callback for sentence clicks
  onSentenceClick(callback) {
    this.onSentenceClickCallback = callback;
  }

  // Get sentence text by index
  getSentenceText(index) {
    if (index >= 0 && index < this.sentences.length) {
      return this.sentences[index];
    }
    return null;
  }

  // Find sentence index for a given position in the original text
  findSentenceForPosition(charPosition) {
    let currentPos = 0;
    
    for (let i = 0; i < this.sentences.length; i++) {
      const sentenceLength = this.sentences[i].length;
      if (charPosition >= currentPos && charPosition < currentPos + sentenceLength) {
        return i;
      }
      currentPos += sentenceLength + 1; // +1 for space between sentences
    }
    
    return this.sentences.length - 1;
  }

  // Cleanup highlighting
  cleanup() {
    if (this.container) {
      // Restore original HTML if available
      const originalHTML = this.container.getAttribute('data-rb-original');
      if (originalHTML) {
        this.container.innerHTML = originalHTML;
        this.container.removeAttribute('data-rb-original');
      }
      
      this.container.classList.remove('rb-text-interactive');
    }
    
    this.sentences = [];
    this.currentSentenceIndex = -1;
    this.originalText = '';
    this.container = null;
    this.isHighlightingActive = false;
  }

  // Get current state
  getState() {
    return {
      totalSentences: this.sentences.length,
      currentSentence: this.currentSentenceIndex,
      progress: this.getProgress(),
      isActive: this.isHighlightingActive
    };
  }
}

// Export for use in content script
window.SentenceHighlighter = SentenceHighlighter;