// Main Application Entry Point for Reader Buddy Desktop
// Coordinates all modules and handles Tauri-specific features

import { WebSocketManager } from './websocket.js';
import { AudioPlayer } from './audio-player.js';
import { FileHandler } from './file-handler.js';
import { TextSync } from './text-sync.js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { register } from '@tauri-apps/plugin-global-shortcut';

class ReaderBuddyApp {
  constructor() {
    // Core modules
    this.websocket = null;
    this.audioPlayer = null;
    this.fileHandler = null;
    this.textSync = null;
    
    // State management
    this.state = {
      isConnected: false,
      isReading: false,
      currentFile: null,
      fileQueue: [],
      settings: {
        voice: 'af_bella',
        speed: 1.0,
        volume: 1.0,
        crossfading: true,
        autoPlay: true,
        theme: 'auto'
      }
    };
    
    // UI elements
    this.elements = {};
    
    // Request tracking
    this.currentRequestId = null;
    
    // Initialize on DOM ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this.initialize());
    } else {
      this.initialize();
    }
  }
  
  async initialize() {
    console.log('[ReaderBuddyApp] Initializing...');
    
    try {
      // Load saved settings
      await this.loadSettings();
      
      // Initialize modules
      this.initializeModules();
      
      // Setup UI
      this.setupUI();
      
      // Setup event listeners
      this.setupEventListeners();
      
      // Setup Tauri-specific features
      await this.setupTauriFeatures();
      
      // Start WebSocket connection
      this.websocket.connect();
      
      console.log('[ReaderBuddyApp] Initialization complete');
    } catch (error) {
      console.error('[ReaderBuddyApp] Initialization failed:', error);
      this.showError('Failed to initialize application');
    }
  }
  
  initializeModules() {
    // WebSocket manager
    this.websocket = new WebSocketManager();
    this.websocket.onConnectionChange = (connected) => this.handleConnectionChange(connected);
    this.websocket.onStreamStart = (data) => this.handleStreamStart(data);
    this.websocket.onAudioChunk = (data) => this.handleAudioChunk(data);
    this.websocket.onStreamEnd = (data) => this.handleStreamEnd(data);
    this.websocket.onError = (error) => this.handleError(error);
    
    // Audio player
    this.audioPlayer = new AudioPlayer();
    this.audioPlayer.setCallbacks(
      () => this.handlePlaybackStart(),
      () => this.handlePlaybackEnd(),
      (error) => this.handleAudioError(error),
      (progress) => this.updateProgress(progress)
    );
    
    // File handler
    this.fileHandler = new FileHandler();
    this.fileHandler.onFilesAdded = (files) => this.handleFilesAdded(files);
    this.fileHandler.onFileSelected = (file) => this.handleFileSelected(file);
    this.fileHandler.onError = (error) => this.handleFileError(error);
    
    // Text synchronization
    this.textSync = new TextSync();
    this.textSync.onProgress = (progress) => this.updateTextProgress(progress);
    this.textSync.onWordClick = (wordIndex, time) => this.handleWordClick(wordIndex, time);
  }
  
  setupUI() {
    // Cache UI elements
    this.elements = {
      // Main containers
      fileList: document.getElementById('file-list'),
      textContent: document.getElementById('text-content'),
      dropZone: document.getElementById('drop-zone'),
      
      // Controls
      playButton: document.getElementById('play-button'),
      pauseButton: document.getElementById('pause-button'),
      stopButton: document.getElementById('stop-button'),
      skipBackButton: document.getElementById('skip-back-button'),
      skipForwardButton: document.getElementById('skip-forward-button'),
      
      // Settings
      voiceSelect: document.getElementById('voice-select'),
      speedSlider: document.getElementById('speed-slider'),
      speedValue: document.getElementById('speed-value'),
      volumeSlider: document.getElementById('volume-slider'),
      volumeValue: document.getElementById('volume-value'),
      crossfadeToggle: document.getElementById('crossfade-toggle'),
      
      // Progress
      progressBar: document.getElementById('progress-bar'),
      progressFill: document.getElementById('progress-fill'),
      timeDisplay: document.getElementById('time-display'),
      
      // Status
      connectionStatus: document.getElementById('connection-status'),
      statusMessage: document.getElementById('status-message'),
      errorMessage: document.getElementById('error-message')
    };
    
    // Apply initial settings
    this.applySettings();
  }
  
  setupEventListeners() {
    // Playback controls
    this.elements.playButton?.addEventListener('click', () => this.play());
    this.elements.pauseButton?.addEventListener('click', () => this.pause());
    this.elements.stopButton?.addEventListener('click', () => this.stop());
    this.elements.skipBackButton?.addEventListener('click', () => this.skipBack());
    this.elements.skipForwardButton?.addEventListener('click', () => this.skipForward());
    
    // Settings controls
    this.elements.voiceSelect?.addEventListener('change', (e) => {
      this.state.settings.voice = e.target.value;
      this.saveSettings();
    });
    
    this.elements.speedSlider?.addEventListener('input', (e) => {
      const speed = parseFloat(e.target.value);
      this.state.settings.speed = speed;
      this.elements.speedValue.textContent = `${speed}x`;
      this.audioPlayer.setPlaybackRate(speed);
      this.textSync.updateSpeed(speed);
      this.saveSettings();
    });
    
    this.elements.volumeSlider?.addEventListener('input', (e) => {
      const volume = parseFloat(e.target.value);
      this.state.settings.volume = volume;
      this.elements.volumeValue.textContent = `${Math.round(volume * 100)}%`;
      this.audioPlayer.setVolume(volume);
      this.saveSettings();
    });
    
    this.elements.crossfadeToggle?.addEventListener('change', (e) => {
      this.state.settings.crossfading = e.target.checked;
      this.audioPlayer.setCrossfadingEnabled(e.target.checked);
      this.saveSettings();
    });
    
    // Progress bar interaction
    this.elements.progressBar?.addEventListener('click', (e) => {
      const rect = this.elements.progressBar.getBoundingClientRect();
      const percent = (e.clientX - rect.left) / rect.width;
      const time = percent * this.audioPlayer.getDuration();
      this.audioPlayer.seekTo(time);
      this.textSync.seekTo(time);
    });
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      // Skip if typing in input
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      
      switch (e.key) {
        case ' ':
          e.preventDefault();
          this.togglePlayPause();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          this.skipBack();
          break;
        case 'ArrowRight':
          e.preventDefault();
          this.skipForward();
          break;
        case 'Escape':
          e.preventDefault();
          this.stop();
          break;
      }
    });
  }
  
  async setupTauriFeatures() {
    // Listen for file drop events
    await listen('tauri://file-drop', (event) => {
      console.log('[ReaderBuddyApp] Files dropped:', event.payload);
      this.fileHandler.handleDroppedFiles(event.payload);
    });
    
    // Listen for file drop hover
    await listen('tauri://file-drop-hover', (event) => {
      this.elements.dropZone?.classList.add('drag-over');
    });
    
    // Listen for file drop cancelled
    await listen('tauri://file-drop-cancelled', (event) => {
      this.elements.dropZone?.classList.remove('drag-over');
    });
    
    // Register global shortcuts
    try {
      await register('CmdOrCtrl+Shift+Space', () => {
        this.togglePlayPause();
      });
      
      await register('CmdOrCtrl+O', () => {
        this.fileHandler.openFileDialog();
      });
      
      console.log('[ReaderBuddyApp] Global shortcuts registered');
    } catch (error) {
      console.error('[ReaderBuddyApp] Failed to register shortcuts:', error);
    }
  }
  
  // WebSocket event handlers
  handleConnectionChange(connected) {
    this.state.isConnected = connected;
    this.updateConnectionStatus(connected);
    
    if (connected) {
      this.showStatus('Connected to TTS server');
    } else {
      this.showStatus('Disconnected from TTS server', 'warning');
    }
  }
  
  handleStreamStart(data) {
    const { requestId, sampleRate, format, totalSentences } = data;
    
    if (requestId !== this.currentRequestId) {
      console.warn('[ReaderBuddyApp] Unexpected stream start:', requestId);
      return;
    }
    
    this.audioPlayer.startStreaming(sampleRate);
    this.showStatus(`Streaming ${totalSentences} sentences...`);
  }
  
  handleAudioChunk(data) {
    const { requestId, chunk, chunkIndex, batchStart, batchEnd, samples, batchComplete } = data;
    
    if (requestId !== this.currentRequestId) {
      console.warn('[ReaderBuddyApp] Unexpected audio chunk:', requestId);
      return;
    }
    
    this.audioPlayer.addChunk(chunk, chunkIndex, batchComplete);
    
    // Update text sync with batch info
    if (this.textSync.isActive) {
      this.textSync.updateBatchProgress(batchStart, batchEnd);
    }
  }
  
  handleStreamEnd(data) {
    const { requestId, totalChunks, totalSamples, duration } = data;
    
    if (requestId !== this.currentRequestId) {
      console.warn('[ReaderBuddyApp] Unexpected stream end:', requestId);
      return;
    }
    
    this.audioPlayer.endStreaming();
    this.showStatus(`Streaming complete: ${totalChunks} chunks, ${duration.toFixed(1)}s`);
  }
  
  handleError(error) {
    console.error('[ReaderBuddyApp] WebSocket error:', error);
    this.showError(error.message || 'Connection error');
  }
  
  // Audio player event handlers
  handlePlaybackStart() {
    this.state.isReading = true;
    this.updatePlaybackControls();
  }
  
  handlePlaybackEnd() {
    this.state.isReading = false;
    this.updatePlaybackControls();
    
    // Auto-play next file if enabled
    if (this.state.settings.autoPlay && this.state.fileQueue.length > 0) {
      const currentIndex = this.state.fileQueue.findIndex(f => f.id === this.state.currentFile?.id);
      if (currentIndex < this.state.fileQueue.length - 1) {
        this.fileHandler.selectFile(this.state.fileQueue[currentIndex + 1]);
      }
    }
  }
  
  handleAudioError(error) {
    console.error('[ReaderBuddyApp] Audio error:', error);
    this.showError('Audio playback error');
    this.stop();
  }
  
  updateProgress(progress) {
    const { currentTime, duration, progress: percent } = progress;
    
    // Update progress bar
    if (this.elements.progressFill) {
      this.elements.progressFill.style.width = `${percent}%`;
    }
    
    // Update time display
    if (this.elements.timeDisplay) {
      const current = this.formatTime(currentTime);
      const total = this.formatTime(duration);
      this.elements.timeDisplay.textContent = `${current} / ${total}`;
    }
  }
  
  // File handler event handlers
  handleFilesAdded(files) {
    this.state.fileQueue = files;
    this.updateFileList();
    
    // Auto-select first file if none selected
    if (!this.state.currentFile && files.length > 0) {
      this.fileHandler.selectFile(files[0]);
    }
  }
  
  async handleFileSelected(file) {
    this.state.currentFile = file;
    this.updateFileList();
    
    try {
      // Read file content
      const content = await this.fileHandler.readFileContent(file);
      
      // Display content
      if (this.elements.textContent) {
        this.elements.textContent.textContent = content;
        
        // Initialize text sync
        this.textSync.initialize(content, this.elements.textContent);
      }
      
      // Update UI
      this.showStatus(`Loaded: ${file.name}`);
      
      // Auto-play if enabled
      if (this.state.settings.autoPlay && this.state.isConnected) {
        this.play();
      }
    } catch (error) {
      console.error('[ReaderBuddyApp] Failed to load file:', error);
      this.showError(`Failed to load file: ${file.name}`);
    }
  }
  
  handleFileError(error) {
    console.error('[ReaderBuddyApp] File error:', error);
    this.showError(error.message || 'File operation failed');
  }
  
  // Text sync event handlers
  updateTextProgress(progress) {
    // Additional UI updates for text progress if needed
  }
  
  handleWordClick(wordIndex, time) {
    // Seek audio to word position
    this.audioPlayer.seekTo(time);
  }
  
  // Playback controls
  async play() {
    if (!this.state.isConnected) {
      this.showError('Not connected to TTS server');
      return;
    }
    
    if (!this.state.currentFile) {
      this.showError('No file selected');
      return;
    }
    
    if (this.audioPlayer.isPaused) {
      // Resume if paused
      this.audioPlayer.resume();
      this.textSync.resume();
    } else {
      // Start new playback
      try {
        const content = await this.fileHandler.readFileContent(this.state.currentFile);
        
        // Generate request ID
        this.currentRequestId = `desktop_${Date.now()}`;
        
        // Start text sync
        this.textSync.start(this.state.settings.speed);
        
        // Send TTS request
        this.websocket.sendTTSRequest({
          text: content,
          voice: this.state.settings.voice,
          speed: this.state.settings.speed,
          requestId: this.currentRequestId,
          streaming: true
        });
        
        this.showStatus('Generating speech...');
      } catch (error) {
        console.error('[ReaderBuddyApp] Failed to start playback:', error);
        this.showError('Failed to start playback');
      }
    }
    
    this.updatePlaybackControls();
  }
  
  pause() {
    if (this.state.isReading) {
      this.audioPlayer.pause();
      this.textSync.pause();
      this.updatePlaybackControls();
    }
  }
  
  stop() {
    this.audioPlayer.stop();
    this.textSync.stop();
    this.currentRequestId = null;
    this.state.isReading = false;
    this.updatePlaybackControls();
    this.showStatus('Stopped');
  }
  
  togglePlayPause() {
    if (this.state.isReading && !this.audioPlayer.isPaused) {
      this.pause();
    } else {
      this.play();
    }
  }
  
  skipBack() {
    const currentTime = this.audioPlayer.getCurrentTime();
    const newTime = Math.max(0, currentTime - 10); // Skip back 10 seconds
    this.audioPlayer.seekTo(newTime);
    this.textSync.seekTo(newTime);
  }
  
  skipForward() {
    const currentTime = this.audioPlayer.getCurrentTime();
    const duration = this.audioPlayer.getDuration();
    const newTime = Math.min(duration, currentTime + 10); // Skip forward 10 seconds
    this.audioPlayer.seekTo(newTime);
    this.textSync.seekTo(newTime);
  }
  
  // UI update methods
  updateConnectionStatus(connected) {
    if (this.elements.connectionStatus) {
      this.elements.connectionStatus.classList.toggle('connected', connected);
      this.elements.connectionStatus.classList.toggle('disconnected', !connected);
      this.elements.connectionStatus.textContent = connected ? 'Connected' : 'Disconnected';
    }
  }
  
  updatePlaybackControls() {
    const isPlaying = this.state.isReading && !this.audioPlayer.isPaused;
    
    if (this.elements.playButton) {
      this.elements.playButton.style.display = isPlaying ? 'none' : 'block';
    }
    
    if (this.elements.pauseButton) {
      this.elements.pauseButton.style.display = isPlaying ? 'block' : 'none';
    }
    
    // Enable/disable controls based on state
    const hasContent = !!this.state.currentFile;
    this.elements.stopButton?.toggleAttribute('disabled', !this.state.isReading);
    this.elements.skipBackButton?.toggleAttribute('disabled', !hasContent);
    this.elements.skipForwardButton?.toggleAttribute('disabled', !hasContent);
  }
  
  updateFileList() {
    if (!this.elements.fileList) return;
    
    this.elements.fileList.innerHTML = '';
    
    this.state.fileQueue.forEach(file => {
      const item = document.createElement('div');
      item.className = 'file-item';
      item.classList.toggle('active', file.id === this.state.currentFile?.id);
      
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = file.name;
      
      const size = document.createElement('span');
      size.className = 'file-size';
      size.textContent = this.formatFileSize(file.size);
      
      item.appendChild(name);
      item.appendChild(size);
      
      item.addEventListener('click', () => {
        this.fileHandler.selectFile(file);
      });
      
      this.elements.fileList.appendChild(item);
    });
  }
  
  applySettings() {
    // Apply saved settings to UI
    if (this.elements.voiceSelect) {
      this.elements.voiceSelect.value = this.state.settings.voice;
    }
    
    if (this.elements.speedSlider) {
      this.elements.speedSlider.value = this.state.settings.speed;
      this.elements.speedValue.textContent = `${this.state.settings.speed}x`;
    }
    
    if (this.elements.volumeSlider) {
      this.elements.volumeSlider.value = this.state.settings.volume;
      this.elements.volumeValue.textContent = `${Math.round(this.state.settings.volume * 100)}%`;
    }
    
    if (this.elements.crossfadeToggle) {
      this.elements.crossfadeToggle.checked = this.state.settings.crossfading;
    }
    
    // Apply to modules
    this.audioPlayer.setVolume(this.state.settings.volume);
    this.audioPlayer.setCrossfadingEnabled(this.state.settings.crossfading);
  }
  
  // Status and error display
  showStatus(message, type = 'info') {
    if (this.elements.statusMessage) {
      this.elements.statusMessage.textContent = message;
      this.elements.statusMessage.className = `status-message ${type}`;
      this.elements.statusMessage.style.display = 'block';
      
      // Auto-hide after 3 seconds
      setTimeout(() => {
        if (this.elements.statusMessage.textContent === message) {
          this.elements.statusMessage.style.display = 'none';
        }
      }, 3000);
    }
  }
  
  showError(message) {
    if (this.elements.errorMessage) {
      this.elements.errorMessage.textContent = message;
      this.elements.errorMessage.style.display = 'block';
      
      // Auto-hide after 5 seconds
      setTimeout(() => {
        if (this.elements.errorMessage.textContent === message) {
          this.elements.errorMessage.style.display = 'none';
        }
      }, 5000);
    }
  }
  
  // Settings persistence
  async loadSettings() {
    try {
      const settings = await invoke('get_settings');
      if (settings) {
        this.state.settings = { ...this.state.settings, ...settings };
      }
    } catch (error) {
      console.error('[ReaderBuddyApp] Failed to load settings:', error);
    }
  }
  
  async saveSettings() {
    try {
      await invoke('save_settings', { settings: this.state.settings });
    } catch (error) {
      console.error('[ReaderBuddyApp] Failed to save settings:', error);
    }
  }
  
  // Utility methods
  formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }
  
  formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  
  // Cleanup
  async cleanup() {
    // Unregister shortcuts
    // Note: In Tauri v2, unregisterAll is not available in the plugin
    // Shortcuts will be cleaned up when the app closes
    
    // Cleanup modules
    this.websocket?.disconnect();
    this.audioPlayer?.cleanup();
    this.textSync?.cleanup();
    
    console.log('[ReaderBuddyApp] Cleanup complete');
  }
}

// Initialize app
const app = new ReaderBuddyApp();

// Export for debugging
window.readerBuddyApp = app;

// Handle window unload
window.addEventListener('beforeunload', () => {
  app.cleanup();
});