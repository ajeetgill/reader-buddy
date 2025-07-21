// Paragraph Detector Module for Reader Buddy
// Automatically detects long paragraphs and adds play buttons

class ParagraphDetector {
  constructor() {
    this.processedElements = new Set();
    this.paragraphButtons = new Map();
    this.observer = null;
    this.isEnabled = false;
    this.minWordCount = 50;
    this.onPlayCallback = null;
  }

  // Initialize paragraph detection
  initialize(onPlayCallback) {
    this.onPlayCallback = onPlayCallback;
    this.isEnabled = true;
    
    // Process existing content
    this.scanForParagraphs();
    
    // Set up mutation observer for dynamic content
    this.setupMutationObserver();
    
    console.log('Paragraph detector initialized');
  }

  // Scan the entire page for long paragraphs
  scanForParagraphs() {
    // Look for common paragraph containers
    const selectors = [
      'p',
      'div[class*="content"]',
      'div[class*="text"]',
      'div[class*="article"]',
      'div[class*="post"]',
      'article p',
      'main p',
      'section p',
      '.content p',
      '.text p',
      '.article p',
      '.post p'
    ];
    
    const elements = document.querySelectorAll(selectors.join(', '));
    
    // Performance optimization: process in batches to avoid blocking
    const batchSize = 20;
    let index = 0;
    
    const processBatch = () => {
      const endIndex = Math.min(index + batchSize, elements.length);
      
      for (let i = index; i < endIndex; i++) {
        this.processParagraph(elements[i]);
      }
      
      index = endIndex;
      
      // Continue processing remaining elements
      if (index < elements.length) {
        requestAnimationFrame(processBatch);
      }
    };
    
    // Start processing
    if (elements.length > batchSize) {
      processBatch();
    } else {
      elements.forEach(element => {
        this.processParagraph(element);
      });
    }
  }

  // Process a single paragraph element
  processParagraph(element) {
    // Skip if already processed
    if (this.processedElements.has(element)) {
      return;
    }
    
    // Skip if element is not visible or has no text
    if (!this.isElementVisible(element) || !element.textContent.trim()) {
      return;
    }
    
    // Skip if element is too small or already has reader buddy elements
    if (element.querySelector('.rb-paragraph-button') || 
        element.querySelector('.reader-buddy-widget')) {
      return;
    }
    
    const text = element.textContent.trim();
    const wordCount = this.countWords(text);
    
    // Only process paragraphs with enough words
    if (wordCount >= this.minWordCount) {
      this.addPlayButton(element, text);
      this.processedElements.add(element);
      console.log(`Added play button to paragraph with ${wordCount} words`);
    }
  }

  // Add a play button to a paragraph
  addPlayButton(element, text) {
    // Wrap the element to add hover functionality
    element.classList.add('rb-paragraph');
    
    // Create the play button
    const button = document.createElement('button');
    button.className = 'rb-paragraph-button';
    button.innerHTML = '▶';
    button.setAttribute('aria-label', 'Play this paragraph');
    button.setAttribute('title', 'Click to read this paragraph aloud');
    
    // Position the button
    const rect = element.getBoundingClientRect();
    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;
    
    // Insert button at the beginning of the paragraph
    element.style.position = 'relative';
    button.style.position = 'absolute';
    button.style.left = '-32px';
    button.style.top = '0px';
    button.style.zIndex = '1000';
    
    // Handle different positioning contexts
    const computedStyle = window.getComputedStyle(element);
    if (computedStyle.position === 'static') {
      element.style.position = 'relative';
    }
    
    // Add click handler
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.handleButtonClick(element, text, button);
    });
    
    // Insert the button
    element.appendChild(button);
    
    // Store reference
    this.paragraphButtons.set(element, {
      button: button,
      text: text,
      processed: true
    });
  }

  // Handle play button click
  handleButtonClick(element, text, button) {
    console.log('Paragraph play button clicked:', text.substring(0, 100) + '...');
    
    // Add visual feedback
    button.classList.add('rb-button-clicked');
    setTimeout(() => {
      button.classList.remove('rb-button-clicked');
    }, 200);
    
    // Call the play callback if provided
    if (this.onPlayCallback) {
      this.onPlayCallback(text, element);
    }
    
    // Scroll element into view
    element.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest'
    });
  }

  // Count words in text
  countWords(text) {
    if (!text || typeof text !== 'string') return 0;
    
    // Remove extra whitespace and split by word boundaries
    const words = text.trim().split(/\s+/).filter(word => 
      word.length > 0 && /\w/.test(word)
    );
    
    return words.length;
  }

  // Check if element is visible
  isElementVisible(element) {
    if (!element || !element.offsetParent) return false;
    
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    
    return rect.width > 0 && 
           rect.height > 0 && 
           style.visibility !== 'hidden' && 
           style.display !== 'none' &&
           style.opacity !== '0';
  }

  // Set up mutation observer for dynamic content
  setupMutationObserver() {
    if (this.observer) {
      this.observer.disconnect();
    }
    
    this.observer = new MutationObserver((mutations) => {
      let shouldScan = false;
      
      mutations.forEach((mutation) => {
        // Check for added nodes
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check if the added node or its children might contain paragraphs
            if (this.couldContainParagraphs(node)) {
              shouldScan = true;
            }
          }
        });
        
        // Check for text changes
        if (mutation.type === 'characterData' && mutation.target.parentElement) {
          const parent = mutation.target.parentElement;
          if (this.couldBeParagraph(parent) && !this.processedElements.has(parent)) {
            shouldScan = true;
          }
        }
      });
      
      // Debounce scanning to avoid excessive processing
      if (shouldScan) {
        clearTimeout(this.scanTimeout);
        this.scanTimeout = setTimeout(() => {
          this.scanForParagraphs();
        }, 500);
      }
    });
    
    // Start observing
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  // Check if a node could contain paragraphs
  couldContainParagraphs(node) {
    if (!node.tagName) return false;
    
    const tagName = node.tagName.toLowerCase();
    const containerTags = ['div', 'article', 'section', 'main', 'aside', 'p'];
    
    return containerTags.includes(tagName) || 
           node.querySelector && node.querySelector('p');
  }

  // Check if a node could be a paragraph
  couldBeParagraph(node) {
    if (!node.tagName) return false;
    
    const tagName = node.tagName.toLowerCase();
    const paragraphTags = ['p', 'div'];
    
    return paragraphTags.includes(tagName);
  }

  // Update minimum word count threshold
  setMinWordCount(count) {
    this.minWordCount = Math.max(1, parseInt(count) || 50);
    console.log(`Paragraph detection threshold updated to ${this.minWordCount} words`);
  }

  // Enable/disable paragraph detection
  setEnabled(enabled) {
    this.isEnabled = enabled;
    
    if (!enabled) {
      this.removeAllButtons();
    } else {
      this.scanForParagraphs();
    }
  }

  // Remove all paragraph buttons
  removeAllButtons() {
    this.paragraphButtons.forEach((data, element) => {
      if (data.button && data.button.parentNode) {
        data.button.remove();
      }
      element.classList.remove('rb-paragraph');
    });
    
    this.paragraphButtons.clear();
    this.processedElements.clear();
  }

  // Clean up resources
  cleanup() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    
    this.removeAllButtons();
    this.isEnabled = false;
    
    console.log('Paragraph detector cleaned up');
  }

  // Get statistics
  getStats() {
    return {
      processedElements: this.processedElements.size,
      buttonsCreated: this.paragraphButtons.size,
      minWordCount: this.minWordCount,
      isEnabled: this.isEnabled
    };
  }
}

// Export for use in content script
window.ParagraphDetector = ParagraphDetector;