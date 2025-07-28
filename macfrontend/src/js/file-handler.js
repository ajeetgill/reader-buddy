// File Management System for Reader Buddy Desktop
// Handles file operations using Tauri APIs

import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile, readBinaryFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';

export class FileHandler {
  constructor() {
    // File queue management
    this.fileQueue = [];
    this.currentFile = null;
    this.fileIdCounter = 0;
    
    // Supported file types
    this.supportedTypes = {
      text: ['.txt', '.md', '.markdown'],
      document: ['.rtf', '.pdf', '.epub'],
      all: ['.txt', '.md', '.markdown', '.rtf', '.pdf', '.epub']
    };
    
    // Event callbacks
    this.onFilesAdded = null;
    this.onFileSelected = null;
    this.onError = null;
    
    // File reading cache
    this.fileCache = new Map();
    this.maxCacheSize = 10; // Cache up to 10 files
  }
  
  // Open file dialog
  async openFileDialog() {
    try {
      const selected = await open({
        multiple: true,
        filters: [{
          name: 'Text Documents',
          extensions: ['txt', 'md', 'markdown', 'rtf', 'pdf', 'epub']
        }],
        title: 'Select files to read'
      });
      
      if (selected) {
        // Handle both single file and array of files
        const files = Array.isArray(selected) ? selected : [selected];
        await this.addFiles(files);
      }
    } catch (error) {
      console.error('[FileHandler] Error opening file dialog:', error);
      this.notifyError('Failed to open file dialog');
    }
  }
  
  // Handle dropped files
  async handleDroppedFiles(filePaths) {
    if (!filePaths || filePaths.length === 0) return;
    
    // Filter supported files
    const supportedFiles = filePaths.filter(path => 
      this.isSupportedFile(path)
    );
    
    if (supportedFiles.length === 0) {
      this.notifyError('No supported files found. Supported formats: ' + 
        this.supportedTypes.all.join(', '));
      return;
    }
    
    await this.addFiles(supportedFiles);
  }
  
  // Add files to queue
  async addFiles(filePaths) {
    try {
      const newFiles = [];
      
      for (const filePath of filePaths) {
        // Check if file already in queue
        if (this.fileQueue.some(f => f.path === filePath)) {
          console.log('[FileHandler] File already in queue:', filePath);
          continue;
        }
        
        // Get file info
        const fileInfo = await this.getFileInfo(filePath);
        if (fileInfo) {
          newFiles.push(fileInfo);
          this.fileQueue.push(fileInfo);
        }
      }
      
      if (newFiles.length > 0) {
        console.log(`[FileHandler] Added ${newFiles.length} files to queue`);
        
        if (this.onFilesAdded) {
          this.onFilesAdded(this.fileQueue);
        }
      }
    } catch (error) {
      console.error('[FileHandler] Error adding files:', error);
      this.notifyError('Failed to add files');
    }
  }
  
  // Get file information
  async getFileInfo(filePath) {
    try {
      const fileName = this.getFileName(filePath);
      const extension = this.getFileExtension(filePath);
      
      // Use Tauri command to get file metadata
      const metadata = await invoke('get_file_metadata', { path: filePath });
      
      return {
        id: `file_${++this.fileIdCounter}`,
        path: filePath,
        name: fileName,
        extension: extension,
        size: metadata.size || 0,
        modified: metadata.modified || Date.now(),
        type: this.getFileType(extension)
      };
    } catch (error) {
      console.error('[FileHandler] Error getting file info:', error);
      return null;
    }
  }
  
  // Select a file from the queue
  selectFile(file) {
    if (!file || !this.fileQueue.includes(file)) {
      console.warn('[FileHandler] Invalid file selection');
      return;
    }
    
    this.currentFile = file;
    console.log('[FileHandler] Selected file:', file.name);
    
    if (this.onFileSelected) {
      this.onFileSelected(file);
    }
  }
  
  // Read file content
  async readFileContent(file) {
    if (!file) {
      throw new Error('No file provided');
    }
    
    // Check cache first
    if (this.fileCache.has(file.path)) {
      console.log('[FileHandler] Using cached content for:', file.name);
      return this.fileCache.get(file.path);
    }
    
    try {
      let content = '';
      
      switch (file.type) {
        case 'text':
          // Read text files directly
          content = await readTextFile(file.path);
          break;
          
        case 'pdf':
          // Use Tauri command to extract PDF text
          content = await invoke('extract_pdf_text', { path: file.path });
          break;
          
        case 'epub':
          // Use Tauri command to extract EPUB text
          content = await invoke('extract_epub_text', { path: file.path });
          break;
          
        case 'rtf':
          // Use Tauri command to extract RTF text
          content = await invoke('extract_rtf_text', { path: file.path });
          break;
          
        default:
          // Try reading as text
          content = await readTextFile(file.path);
      }
      
      // Cache the content
      this.cacheFileContent(file.path, content);
      
      return content;
    } catch (error) {
      console.error('[FileHandler] Error reading file:', error);
      throw new Error(`Failed to read file: ${file.name}`);
    }
  }
  
  // Cache file content
  cacheFileContent(filePath, content) {
    // Implement LRU cache
    if (this.fileCache.size >= this.maxCacheSize) {
      // Remove oldest entry
      const firstKey = this.fileCache.keys().next().value;
      this.fileCache.delete(firstKey);
    }
    
    this.fileCache.set(filePath, content);
  }
  
  // Remove file from queue
  removeFile(file) {
    const index = this.fileQueue.findIndex(f => f.id === file.id);
    if (index !== -1) {
      this.fileQueue.splice(index, 1);
      
      // Clear from cache
      this.fileCache.delete(file.path);
      
      // If current file was removed, select next
      if (this.currentFile?.id === file.id) {
        this.currentFile = null;
        if (this.fileQueue.length > 0) {
          this.selectFile(this.fileQueue[Math.min(index, this.fileQueue.length - 1)]);
        }
      }
      
      if (this.onFilesAdded) {
        this.onFilesAdded(this.fileQueue);
      }
    }
  }
  
  // Clear all files
  clearFiles() {
    this.fileQueue = [];
    this.currentFile = null;
    this.fileCache.clear();
    
    if (this.onFilesAdded) {
      this.onFilesAdded(this.fileQueue);
    }
  }
  
  // Move file up in queue
  moveFileUp(file) {
    const index = this.fileQueue.findIndex(f => f.id === file.id);
    if (index > 0) {
      [this.fileQueue[index - 1], this.fileQueue[index]] = 
      [this.fileQueue[index], this.fileQueue[index - 1]];
      
      if (this.onFilesAdded) {
        this.onFilesAdded(this.fileQueue);
      }
    }
  }
  
  // Move file down in queue
  moveFileDown(file) {
    const index = this.fileQueue.findIndex(f => f.id === file.id);
    if (index < this.fileQueue.length - 1 && index !== -1) {
      [this.fileQueue[index], this.fileQueue[index + 1]] = 
      [this.fileQueue[index + 1], this.fileQueue[index]];
      
      if (this.onFilesAdded) {
        this.onFilesAdded(this.fileQueue);
      }
    }
  }
  
  // Get next file in queue
  getNextFile() {
    if (!this.currentFile) return null;
    
    const currentIndex = this.fileQueue.findIndex(f => f.id === this.currentFile.id);
    if (currentIndex < this.fileQueue.length - 1) {
      return this.fileQueue[currentIndex + 1];
    }
    
    return null;
  }
  
  // Get previous file in queue
  getPreviousFile() {
    if (!this.currentFile) return null;
    
    const currentIndex = this.fileQueue.findIndex(f => f.id === this.currentFile.id);
    if (currentIndex > 0) {
      return this.fileQueue[currentIndex - 1];
    }
    
    return null;
  }
  
  // Utility methods
  isSupportedFile(filePath) {
    const extension = this.getFileExtension(filePath);
    return this.supportedTypes.all.includes(extension);
  }
  
  getFileName(filePath) {
    const parts = filePath.split(/[\\/]/);
    return parts[parts.length - 1];
  }
  
  getFileExtension(filePath) {
    const parts = filePath.split('.');
    if (parts.length > 1) {
      return '.' + parts[parts.length - 1].toLowerCase();
    }
    return '';
  }
  
  getFileType(extension) {
    if (['.txt', '.md', '.markdown'].includes(extension)) {
      return 'text';
    } else if (extension === '.pdf') {
      return 'pdf';
    } else if (extension === '.epub') {
      return 'epub';
    } else if (extension === '.rtf') {
      return 'rtf';
    }
    return 'unknown';
  }
  
  // Error notification
  notifyError(message) {
    if (this.onError) {
      this.onError({ message });
    }
  }
  
  // Get current state
  getState() {
    return {
      fileQueue: this.fileQueue,
      currentFile: this.currentFile,
      queueLength: this.fileQueue.length,
      cacheSize: this.fileCache.size
    };
  }
  
  // Export queue as playlist
  async exportPlaylist() {
    try {
      const playlistData = {
        version: '1.0',
        created: new Date().toISOString(),
        files: this.fileQueue.map(f => ({
          path: f.path,
          name: f.name,
          type: f.type
        }))
      };
      
      const savePath = await invoke('save_playlist', { 
        data: JSON.stringify(playlistData, null, 2) 
      });
      
      console.log('[FileHandler] Playlist exported to:', savePath);
      return savePath;
    } catch (error) {
      console.error('[FileHandler] Error exporting playlist:', error);
      throw error;
    }
  }
  
  // Import playlist
  async importPlaylist() {
    try {
      const playlistPath = await open({
        filters: [{
          name: 'Playlist',
          extensions: ['json']
        }],
        title: 'Select playlist file'
      });
      
      if (!playlistPath) return;
      
      const playlistContent = await readTextFile(playlistPath);
      const playlistData = JSON.parse(playlistContent);
      
      // Validate and add files
      if (playlistData.files && Array.isArray(playlistData.files)) {
        const filePaths = playlistData.files.map(f => f.path);
        await this.addFiles(filePaths);
      }
      
      console.log('[FileHandler] Playlist imported from:', playlistPath);
    } catch (error) {
      console.error('[FileHandler] Error importing playlist:', error);
      this.notifyError('Failed to import playlist');
    }
  }
}