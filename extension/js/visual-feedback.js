// Visual Feedback Module for Reader Buddy
// Handles progress indicators, animations, and visual cues

class VisualFeedbackManager {
  constructor() {
    this.progressBar = null;
    this.isProgressVisible = false;
    this.currentProgress = 0;
    this.animationFrame = null;
  }

  // Initialize visual feedback systems
  initialize() {
    this.createReadingProgressBar();
    this.setupScrollListeners();
    console.log('Visual feedback manager initialized');
  }

  // Create the reading progress bar at the top of the page
  createReadingProgressBar() {
    // Remove existing progress bar if any
    this.removeProgressBar();
    
    this.progressBar = ownElement(document.createElement('div'));
    this.progressBar.className = 'rb-reading-progress';
    this.progressBar.style.width = '0%';
    this.progressBar.style.opacity = '0';
    this.progressBar.style.transition = 'opacity 0.3s ease, width 0.3s ease';
    
    document.body.appendChild(this.progressBar);
  }

  // Show the reading progress bar
  showProgressBar() {
    if (this.progressBar && !this.isProgressVisible) {
      this.progressBar.style.opacity = '1';
      this.isProgressVisible = true;
    }
  }

  // Hide the reading progress bar
  hideProgressBar() {
    if (this.progressBar && this.isProgressVisible) {
      this.progressBar.style.opacity = '0';
      this.isProgressVisible = false;
      
      setTimeout(() => {
        if (this.progressBar) {
          this.progressBar.style.width = '0%';
        }
      }, 300);
    }
  }

  // Update progress bar based on audio playback
  updateProgress(progress) {
    if (this.progressBar && this.isProgressVisible) {
      this.currentProgress = Math.max(0, Math.min(100, progress));
      
      // Smooth animation
      if (this.animationFrame) {
        cancelAnimationFrame(this.animationFrame);
      }
      
      this.animationFrame = requestAnimationFrame(() => {
        this.progressBar.style.width = `${this.currentProgress}%`;
      });
    }
  }

  // Add visual feedback for text interaction
  addTextInteractionFeedback(element) {
    if (!element) return;
    
    element.classList.add('rb-text-interactive');
    
    // Add subtle animation when text becomes interactive
    element.style.transition = 'box-shadow 0.3s ease, border-color 0.3s ease';
  }

  // Remove text interaction feedback
  removeTextInteractionFeedback(element) {
    if (!element) return;
    
    element.classList.remove('rb-text-interactive', 'rb-playing');
    element.style.transition = '';
  }

  // Animate word highlighting
  animateWordHighlight(wordElement) {
    if (!wordElement) return;
    
    // Add pulse animation class
    wordElement.classList.add('rb-word-pulse');
    
    // Remove animation class after animation completes
    setTimeout(() => {
      wordElement.classList.remove('rb-word-pulse');
    }, 300);
  }

  // Show floating status message
  showFloatingStatus(message, type = 'info', duration = 3000) {
    const statusElement = ownElement(document.createElement('div'));
    statusElement.className = `rb-floating-status rb-status-${type}`;
    statusElement.textContent = message;
    
    // Position in bottom right corner
    statusElement.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: ${this.getStatusColor(type)};
      color: white;
      padding: 12px 24px;
      border-radius: 24px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      z-index: 2147483646;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      opacity: 0;
      transform: translateY(20px);
      transition: opacity 0.3s ease, transform 0.3s ease;
      pointer-events: none;
    `;
    
    document.body.appendChild(statusElement);
    
    // Animate in
    requestAnimationFrame(() => {
      statusElement.style.opacity = '1';
      statusElement.style.transform = 'translateY(0)';
    });
    
    // Auto remove
    setTimeout(() => {
      statusElement.style.opacity = '0';
      statusElement.style.transform = 'translateY(20px)';
      
      setTimeout(() => {
        if (statusElement.parentNode) {
          statusElement.remove();
        }
      }, 300);
    }, duration);
  }

  // Show streaming status indicator
  showStreamingStatus() {
    if (document.querySelector('.rb-streaming-status')) return;
    
    const streamingElement = ownElement(document.createElement('div'));
    streamingElement.className = 'rb-streaming-status';
    streamingElement.innerHTML = `
      <div class="rb-streaming-indicator"></div>
      <span>Streaming audio...</span>
    `;
    
    document.body.appendChild(streamingElement);
  }

  // Hide streaming status indicator
  hideStreamingStatus() {
    const streamingElement = document.querySelector('.rb-streaming-status');
    if (streamingElement) {
      streamingElement.style.opacity = '0';
      setTimeout(() => {
        if (streamingElement.parentNode) {
          streamingElement.remove();
        }
      }, 300);
    }
  }

  // Show buffering indicator on element
  showBuffering(element) {
    if (element) {
      element.classList.add('rb-buffering');
    }
  }

  // Hide buffering indicator on element
  hideBuffering(element) {
    if (element) {
      element.classList.remove('rb-buffering');
    }
  }

  // Get status color based on type
  getStatusColor(type) {
    const colors = {
      'info': '#2196F3',
      'success': '#4CAF50',
      'warning': '#FF9800',
      'error': '#F44336'
    };
    
    return colors[type] || colors.info;
  }

  // Add ripple effect to buttons
  addRippleEffect(element, event) {
    const ripple = document.createElement('div');
    const rect = element.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const x = event.clientX - rect.left - size / 2;
    const y = event.clientY - rect.top - size / 2;
    
    ripple.style.cssText = `
      position: absolute;
      width: ${size}px;
      height: ${size}px;
      left: ${x}px;
      top: ${y}px;
      background: rgba(255, 255, 255, 0.3);
      border-radius: 50%;
      transform: scale(0);
      animation: rb-ripple 0.6s ease-out;
      pointer-events: none;
    `;
    
    // Add ripple animation CSS if not exists
    if (!document.querySelector('#rb-ripple-styles')) {
      const style = document.createElement('style');
      style.id = 'rb-ripple-styles';
      style.textContent = `
        @keyframes rb-ripple {
          to {
            transform: scale(2);
            opacity: 0;
          }
        }
      `;
      document.head.appendChild(style);
    }
    
    element.style.position = 'relative';
    element.style.overflow = 'hidden';
    element.appendChild(ripple);
    
    setTimeout(() => {
      if (ripple.parentNode) {
        ripple.remove();
      }
    }, 600);
  }

  // Highlight element temporarily
  flashHighlight(element, color = '#ffeb3b', duration = 1000) {
    if (!element) return;
    
    const originalBackground = element.style.backgroundColor;
    const originalTransition = element.style.transition;
    
    element.style.transition = 'background-color 0.3s ease';
    element.style.backgroundColor = color;
    
    setTimeout(() => {
      element.style.backgroundColor = originalBackground;
      
      setTimeout(() => {
        element.style.transition = originalTransition;
      }, 300);
    }, duration);
  }

  // Create loading spinner
  createSpinner(container, size = '20px') {
    const spinner = document.createElement('div');
    spinner.className = 'rb-spinner';
    spinner.style.cssText = `
      width: ${size};
      height: ${size};
      border: 2px solid rgba(0,0,0,0.1);
      border-top-color: #4CAF50;
      border-radius: 50%;
      animation: rb-spin 1s linear infinite;
      display: inline-block;
      margin: 0 8px;
    `;
    
    // Add spinner animation CSS if not exists
    if (!document.querySelector('#rb-spinner-styles')) {
      const style = document.createElement('style');
      style.id = 'rb-spinner-styles';
      style.textContent = `
        @keyframes rb-spin {
          to {
            transform: rotate(360deg);
          }
        }
      `;
      document.head.appendChild(style);
    }
    
    if (container) {
      container.appendChild(spinner);
    }
    
    return spinner;
  }

  // Setup scroll listeners for progress indication
  setupScrollListeners() {
    let ticking = false;
    
    const updateScrollProgress = () => {
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      const documentHeight = document.documentElement.scrollHeight - window.innerHeight;
      const scrollProgress = documentHeight > 0 ? (scrollTop / documentHeight) * 100 : 0;
      
      // Only show progress bar if user has scrolled significantly
      if (scrollProgress > 5) {
        this.showProgressBar();
        this.updateProgress(scrollProgress);
      } else {
        this.hideProgressBar();
      }
      
      ticking = false;
    };
    
    const onScroll = () => {
      if (!ticking) {
        requestAnimationFrame(updateScrollProgress);
        ticking = true;
      }
    };
    
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Remove progress bar
  removeProgressBar() {
    if (this.progressBar && this.progressBar.parentNode) {
      this.progressBar.remove();
      this.progressBar = null;
      this.isProgressVisible = false;
    }
  }

  // Clean up resources
  cleanup() {
    this.removeProgressBar();
    
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    
    // Remove any floating status messages
    const statusMessages = document.querySelectorAll('.rb-floating-status');
    statusMessages.forEach(msg => msg.remove());
    
    console.log('Visual feedback manager cleaned up');
  }
}

// Export for use in content script
window.VisualFeedbackManager = VisualFeedbackManager;