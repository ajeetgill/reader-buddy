// Text Highlighter Module for Reader Buddy
// Handles word-level text wrapping, highlighting, and interactive navigation

// Configuration for text processing limits
const TEXT_LIMITS = {
  maxCharacters: 50000,      // Maximum characters to process
  maxWords: 8000,           // Maximum words to process
  warningThreshold: 25000,  // Show warning above this character count
  chunkSize: 10000          // Process text in chunks of this size
};

class TextHighlighter {
  constructor() {
    this.highlightedElements = new Map(); // Maps word IDs to DOM elements
    this.wordTimestamps = new Map(); // Maps word IDs to audio timestamps
    this.currentHighlightId = null;
    this.textContainer = null;
    this.isActive = false;
    this.originalNodes = []; // Store original DOM nodes for restoration
    this.wordCount = 0;
    this.clickHandlers = new Set();
    this.selectedRange = null;
    this.debug = true; // Enable debug logging
    this.isLargeText = false; // Flag for handling large texts
  }

  // Initialize highlighting for selected text
  initializeHighlighting(selectedText, container = null) {
    this.cleanup();
    
    if (!selectedText || selectedText.trim().length === 0) {
      this.log('No text selected for highlighting');
      return false;
    }

    this.log(`Initializing highlighting for text: "${selectedText.substring(0, 50)}..."`);

    // Check text length for performance optimization
    const textLength = selectedText.length;
    const wordCount = selectedText.split(/\s+/).length;
    
    // Check if text exceeds limits
    if (textLength > TEXT_LIMITS.maxCharacters || wordCount > TEXT_LIMITS.maxWords) {
      console.error(`Text too large for processing: ${wordCount} words, ${textLength} characters`);
      console.error(`Maximum allowed: ${TEXT_LIMITS.maxWords} words or ${TEXT_LIMITS.maxCharacters} characters`);
      
      // Notify user about the limitation
      if (typeof chrome !== 'undefined' && chrome.runtime) {
        chrome.runtime.sendMessage({
          action: 'showError',
          message: `Selected text is too large (${wordCount} words). Please select a smaller portion (max ${TEXT_LIMITS.maxWords} words).`
        });
      }
      
      return false;
    }
    
    // Warn for large texts approaching limits
    if (textLength > TEXT_LIMITS.warningThreshold) {
      console.warn(`Large text detected (${wordCount} words, ${textLength} chars). Performance may be affected.`);
      this.isLargeText = true;
    }

    // Get the current selection range
    const selection = window.getSelection();
    if (selection.rangeCount === 0) {
      this.log('No selection range found');
      return false;
    }

    // Clone the range to preserve it
    this.selectedRange = selection.getRangeAt(0).cloneRange();
    
    // Find or determine the container for the selected text
    if (!container) {
      container = this.findBestContainer();
    }
    
    if (!container) {
      this.log('Could not find suitable container for text highlighting');
      return false;
    }

    this.textContainer = container;
    this.log(`Using container: ${container.tagName}.${container.className}`);
    
    // Process the selection with the new approach
    const success = this.processSelection();
    
    if (success) {
      this.setupWordInteractions();
      this.isActive = true;
      this.log(`Highlighting initialized successfully with ${this.wordCount} words`);
      return true;
    }
    
    this.log('Failed to process selection for highlighting');
    return false;
  }

  // Find the best container for the selection
  findBestContainer() {
    if (!this.selectedRange) return null;

    const range = this.selectedRange;
    let container = range.commonAncestorContainer;
    
    // If it's a text node, get its parent element
    if (container.nodeType === Node.TEXT_NODE) {
      container = container.parentElement;
    }
    
    // For single element selections, use that element
    if (range.startContainer === range.endContainer && 
        range.startContainer.nodeType === Node.ELEMENT_NODE) {
      return range.startContainer;
    }
    
    // Find the smallest suitable container that fully contains the selection
    while (container && container !== document.body) {
      if (this.isGoodContainer(container) && this.fullyContainsSelection(container, range)) {
        return container;
      }
      container = container.parentElement;
    }
    
    // Fallback to finding the closest common block parent
    container = range.commonAncestorContainer;
    if (container.nodeType === Node.TEXT_NODE) {
      container = container.parentElement;
    }
    
    while (container && !this.isGoodContainer(container)) {
      container = container.parentElement;
      if (container === document.body) break;
    }
    
    return container;
  }

  // Check if container fully contains the selection
  fullyContainsSelection(container, range) {
    try {
      const containerRange = document.createRange();
      containerRange.selectNodeContents(container);
      
      return containerRange.compareBoundaryPoints(Range.START_TO_START, range) <= 0 &&
             containerRange.compareBoundaryPoints(Range.END_TO_END, range) >= 0;
    } catch (e) {
      return false;
    }
  }

  // Check if an element is a good container for highlighting
  isGoodContainer(element) {
    const blockElements = ['P', 'DIV', 'ARTICLE', 'SECTION', 'MAIN', 'ASIDE', 
                          'BLOCKQUOTE', 'LI', 'TD', 'TH', 'FIGCAPTION', 'CAPTION'];
    const computedStyle = window.getComputedStyle(element);
    
    return blockElements.includes(element.tagName) || 
           computedStyle.display === 'block' || 
           computedStyle.display === 'flex' ||
           computedStyle.display === 'grid' ||
           computedStyle.display === 'list-item';
  }

  // Process the selection using Range API
  processSelection() {
    if (!this.selectedRange || !this.textContainer) return false;

    try {
      // Store original nodes for restoration
      this.storeOriginalNodes();
      
      // Create a tree walker to iterate through text nodes
      const walker = document.createTreeWalker(
        this.textContainer,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode: (node) => {
            // Only process text nodes that are part of the selection
            if (this.isNodeInSelection(node)) {
              return NodeFilter.FILTER_ACCEPT;
            }
            return NodeFilter.FILTER_REJECT;
          }
        }
      );

      const textNodesToProcess = [];
      let node;
      
      while (node = walker.nextNode()) {
        textNodesToProcess.push(node);
      }

      this.log(`Found ${textNodesToProcess.length} text nodes to process`);

      // Process each text node
      textNodesToProcess.forEach(textNode => {
        this.processTextNode(textNode);
      });

      return this.wordCount > 0;
    } catch (error) {
      console.error('Error processing selection:', error);
      return false;
    }
  }

  // Check if a node is within the selection
  isNodeInSelection(node) {
    if (!this.selectedRange) return false;
    
    try {
      const nodeRange = document.createRange();
      nodeRange.selectNodeContents(node);
      
      // Check if ranges intersect
      return !(this.selectedRange.compareBoundaryPoints(Range.END_TO_START, nodeRange) > 0 ||
               this.selectedRange.compareBoundaryPoints(Range.START_TO_END, nodeRange) < 0);
    } catch (e) {
      return false;
    }
  }

  // Process a single text node
  processTextNode(textNode) {
    const text = textNode.textContent;
    if (!text || text.trim().length === 0) return;

    // Determine which part of the text node is selected
    const nodeRange = document.createRange();
    nodeRange.selectNodeContents(textNode);
    
    let startOffset = 0;
    let endOffset = text.length;
    
    // Adjust offsets based on selection boundaries
    if (this.selectedRange.startContainer === textNode) {
      startOffset = this.selectedRange.startOffset;
    } else if (this.selectedRange.compareBoundaryPoints(Range.START_TO_START, nodeRange) > 0) {
      startOffset = 0;
    }
    
    if (this.selectedRange.endContainer === textNode) {
      endOffset = this.selectedRange.endOffset;
    } else if (this.selectedRange.compareBoundaryPoints(Range.END_TO_END, nodeRange) < 0) {
      endOffset = text.length;
    }
    
    // Extract the selected portion
    const beforeText = text.substring(0, startOffset);
    const selectedText = text.substring(startOffset, endOffset);
    const afterText = text.substring(endOffset);
    
    // Create a document fragment with wrapped words
    const fragment = document.createDocumentFragment();
    
    // Add text before selection (if any)
    if (beforeText) {
      fragment.appendChild(document.createTextNode(beforeText));
    }
    
    // Process and wrap the selected text
    if (selectedText) {
      const wrappedNodes = this.wrapTextIntoWords(selectedText);
      wrappedNodes.forEach(node => fragment.appendChild(node));
    }
    
    // Add text after selection (if any)
    if (afterText) {
      fragment.appendChild(document.createTextNode(afterText));
    }
    
    // Replace the original text node with the fragment
    textNode.parentNode.replaceChild(fragment, textNode);
  }

  // Wrap text into word spans
  wrapTextIntoWords(text) {
    const nodes = [];
    const tokens = this.tokenizeText(text);
    
    for (const token of tokens) {
      if (this.isWord(token)) {
        const wordId = `rb-word-${this.wordCount}`;
        const span = document.createElement('span');
        span.className = 'rb-word';
        span.setAttribute('data-word-id', wordId);
        span.setAttribute('data-word-index', this.wordCount.toString());
        span.textContent = token;
        
        nodes.push(span);
        
        // Store reference for highlighting
        this.highlightedElements.set(wordId, {
          index: this.wordCount,
          text: token,
          element: span
        });
        
        this.wordCount++;
      } else {
        // Preserve whitespace and punctuation as text nodes
        nodes.push(document.createTextNode(token));
      }
    }
    
    return nodes;
  }

  // Store original nodes for restoration
  storeOriginalNodes() {
    if (!this.textContainer) return;
    
    // Clone all child nodes
    this.originalNodes = Array.from(this.textContainer.childNodes).map(node => node.cloneNode(true));
  }

  // Tokenize text into words and non-words (whitespace, punctuation)
  tokenizeText(text) {
    const tokens = [];
    let currentToken = '';
    let inWord = false;
    
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const isWordChar = this.isWordCharacter(char);
      
      if (inWord && !isWordChar) {
        // End of word
        if (currentToken) tokens.push(currentToken);
        currentToken = char;
        inWord = false;
      } else if (!inWord && isWordChar) {
        // Start of word
        if (currentToken) tokens.push(currentToken);
        currentToken = char;
        inWord = true;
      } else {
        // Continue current token
        currentToken += char;
      }
    }
    
    // Add final token
    if (currentToken) tokens.push(currentToken);
    
    return tokens;
  }

  // Check if character is part of a word
  isWordCharacter(char) {
    // Include letters, numbers, and common word characters from various languages
    return /[\w\u00C0-\u024F\u1E00-\u1EFF\u0400-\u04FF\u0500-\u052F\u1C80-\u1C8F]/.test(char);
  }

  // Check if token is a word (not just whitespace or punctuation)
  isWord(token) {
    return /[\w\u00C0-\u024F\u1E00-\u1EFF\u0400-\u04FF\u0500-\u052F\u1C80-\u1C8F]/.test(token);
  }

  // Setup click and hover interactions for wrapped words
  setupWordInteractions() {
    if (!this.textContainer) return;
    
    const words = this.textContainer.querySelectorAll('.rb-word');
    this.log(`Setting up interactions for ${words.length} words`);
    
    words.forEach(wordSpan => {
      // Click handler for jumping to word position
      const clickHandler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onWordClick(wordSpan);
      };
      
      // Hover handlers for visual feedback
      const mouseEnterHandler = () => this.onWordHover(wordSpan, true);
      const mouseLeaveHandler = () => this.onWordHover(wordSpan, false);
      
      wordSpan.addEventListener('click', clickHandler);
      wordSpan.addEventListener('mouseenter', mouseEnterHandler);
      wordSpan.addEventListener('mouseleave', mouseLeaveHandler);
      
      // Store handlers for cleanup
      this.clickHandlers.add({ 
        element: wordSpan, 
        handlers: {
          click: clickHandler,
          mouseenter: mouseEnterHandler,
          mouseleave: mouseLeaveHandler
        }
      });
    });
  }

  // Handle word click events
  onWordClick(wordSpan) {
    const wordId = wordSpan.getAttribute('data-word-id');
    const wordIndex = parseInt(wordSpan.getAttribute('data-word-index'));
    
    this.log(`Word clicked: ${wordSpan.textContent} (index: ${wordIndex})`);
    
    // Dispatch custom event for the main content script to handle
    const event = new CustomEvent('readerBuddyWordClick', {
      detail: {
        wordId,
        wordIndex,
        text: wordSpan.textContent,
        element: wordSpan,
        timestamp: this.wordTimestamps.get(wordId) || 0
      }
    });
    
    document.dispatchEvent(event);
  }

  // Handle word hover events
  onWordHover(wordSpan, isEntering) {
    if (isEntering) {
      wordSpan.classList.add('rb-word-hover');
    } else {
      wordSpan.classList.remove('rb-word-hover');
    }
  }

  // Highlight current word during playback
  highlightWord(wordIndex) {
    // Remove previous highlight
    if (this.currentHighlightId !== null) {
      const prevWord = this.textContainer?.querySelector(`[data-word-index="${this.currentHighlightId}"]`);
      if (prevWord) {
        prevWord.classList.remove('rb-word-current');
        prevWord.classList.add('rb-word-previous');
      }
    }
    
    // Add current highlight
    const currentWord = this.textContainer?.querySelector(`[data-word-index="${wordIndex}"]`);
    if (currentWord) {
      // Remove all classes first
      currentWord.classList.remove('rb-word-hover', 'rb-word-previous');
      currentWord.classList.add('rb-word-current');
      this.currentHighlightId = wordIndex;
      
      // Scroll into view if needed
      this.scrollToWordIfNeeded(currentWord);
      
      this.log(`Highlighted word ${wordIndex}: ${currentWord.textContent}`);
    } else {
      this.log(`Could not find word element for index ${wordIndex}`);
    }
  }

  // Scroll to word if it's not visible
  scrollToWordIfNeeded(wordElement) {
    const rect = wordElement.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    
    // Check if word is out of view
    const isOutOfView = rect.top < 100 || 
                       rect.bottom > viewportHeight - 100 ||
                       rect.left < 0 || 
                       rect.right > viewportWidth;
    
    if (isOutOfView) {
      wordElement.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest'
      });
    }
  }

  // Set word timestamps for synchronization
  setWordTimestamps(timestamps) {
    this.wordTimestamps.clear();
    timestamps.forEach((timestamp, index) => {
      const wordId = `rb-word-${index}`;
      this.wordTimestamps.set(wordId, timestamp);
    });
    this.log(`Set timestamps for ${timestamps.length} words`);
  }

  // Get word index from timestamp
  getWordIndexFromTimestamp(timestamp) {
    let closestIndex = 0;
    let closestDiff = Infinity;
    
    this.wordTimestamps.forEach((wordTimestamp, wordId) => {
      const diff = Math.abs(timestamp - wordTimestamp);
      if (diff < closestDiff) {
        closestDiff = diff;
        const index = parseInt(wordId.split('-')[2]);
        closestIndex = index;
      }
    });
    
    return closestIndex;
  }

  // Clean up highlighting and restore original content
  cleanup() {
    if (this.isActive && this.textContainer) {
      // Remove event listeners
      this.clickHandlers.forEach(({ element, handlers }) => {
        element.removeEventListener('click', handlers.click);
        element.removeEventListener('mouseenter', handlers.mouseenter);
        element.removeEventListener('mouseleave', handlers.mouseleave);
      });
      this.clickHandlers.clear();
      
      // Restore original nodes if available
      if (this.originalNodes.length > 0) {
        this.textContainer.innerHTML = '';
        this.originalNodes.forEach(node => {
          this.textContainer.appendChild(node.cloneNode(true));
        });
      }
    }
    
    this.highlightedElements.clear();
    this.wordTimestamps.clear();
    this.currentHighlightId = null;
    this.textContainer = null;
    this.isActive = false;
    this.originalNodes = [];
    this.wordCount = 0;
    this.selectedRange = null;
  }

  // Check if highlighting is currently active
  isHighlightingActive() {
    return this.isActive;
  }

  // Get total word count
  getTotalWords() {
    return this.wordCount;
  }

  // Get word element by index
  getWordElement(index) {
    return this.textContainer?.querySelector(`[data-word-index="${index}"]`);
  }

  // Debug logging
  log(message) {
    if (this.debug) {
      console.log(`[TextHighlighter] ${message}`);
    }
  }

  // Get highlighting statistics
  getStats() {
    return {
      isActive: this.isActive,
      wordCount: this.wordCount,
      currentHighlight: this.currentHighlightId,
      container: this.textContainer ? `${this.textContainer.tagName}.${this.textContainer.className}` : 'none'
    };
  }
}

// Export for use in content script
window.TextHighlighter = TextHighlighter;