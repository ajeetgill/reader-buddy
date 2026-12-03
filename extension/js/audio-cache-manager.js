// Audio Cache Manager for Reader Buddy
// Implements hybrid memory + IndexedDB caching for TTS audio

// Part of every cache key. Bump it whenever the audio a voice produces could
// change (a model, dtype, voice data or post-processing change), so audio made
// by the old one stops replaying (docs/agents/DECISIONS.md D-005).
//   2: the fp32 voice replaced the noisy fp16 one (D-001)
//   3: above 1x the voice speaks at 1x and the audio is sped up (D-012)
const AUDIO_CACHE_VERSION = 3;

class AudioCacheManager {
  constructor() {
    // Configuration
    this.config = {
      dbName: 'ReaderBuddyAudioCache',
      dbVersion: 1,
      storeName: 'audioCache',
      memoryLimit: 50 * 1024 * 1024, // 50MB memory cache
      dbLimit: 500 * 1024 * 1024, // 500MB IndexedDB cache
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      compressionEnabled: true
    };
    
    // Memory cache (LRU)
    this.memoryCache = new Map();
    this.memoryCacheOrder = [];
    this.currentMemoryUsage = 0;
    
    // IndexedDB reference
    this.db = null;
    this.initPromise = this.initDB();
    
    // Statistics
    this.stats = {
      hits: 0,
      misses: 0,
      memoryHits: 0,
      dbHits: 0,
      stores: 0,
      evictions: 0
    };
  }
  
  // Initialize IndexedDB
  async initDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.config.dbName, this.config.dbVersion);
      
      request.onerror = () => {
        console.error('[AudioCache] Failed to open IndexedDB:', request.error);
        reject(request.error);
      };
      
      request.onsuccess = () => {
        this.db = request.result;
        console.log('[AudioCache] IndexedDB initialized');
        this.cleanupOldEntries();
        resolve();
      };
      
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        
        if (!db.objectStoreNames.contains(this.config.storeName)) {
          const store = db.createObjectStore(this.config.storeName, { keyPath: 'key' });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          store.createIndex('size', 'size', { unique: false });
          console.log('[AudioCache] Object store created');
        }
      };
    });
  }
  
  // Generate cache key from parameters
  async generateCacheKey(text, voice, speed) {
    const input = `${text}|${voice}|${speed}|v${AUDIO_CACHE_VERSION}`;
    const encoder = new TextEncoder();
    const data = encoder.encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // Get audio from cache
  async get(text, voice, speed) {
    await this.initPromise;
    const key = await this.generateCacheKey(text, voice, speed);
    
    // Check memory cache first
    const memoryEntry = this.memoryCache.get(key);
    if (memoryEntry) {
      this.stats.hits++;
      this.stats.memoryHits++;
      this.updateMemoryLRU(key);
      console.log('[AudioCache] Memory cache hit:', key.substring(0, 8));
      return CachedAudioData.from(memoryEntry.data);
    }
    
    // Check IndexedDB
    try {
      const dbEntry = await this.getFromDB(key);
      if (dbEntry) {
        this.stats.hits++;
        this.stats.dbHits++;
        
        // IndexedDB returns a plain copy without the class's methods: rebuild it
        dbEntry.data = CachedAudioData.from(dbEntry.data);
        // Promote to memory cache
        this.addToMemoryCache(key, dbEntry);
        
        console.log('[AudioCache] DB cache hit:', key.substring(0, 8));
        return dbEntry.data;
      }
    } catch (error) {
      console.error('[AudioCache] DB read error:', error);
    }
    
    this.stats.misses++;
    console.log('[AudioCache] Cache miss:', key.substring(0, 8));
    return null;
  }
  
  // Store audio in cache
  async store(text, voice, speed, audioData) {
    await this.initPromise;
    const key = await this.generateCacheKey(text, voice, speed);
    
    // Prepare cache entry
    const entry = {
      key,
      text: text.substring(0, 100), // Store preview
      voice,
      speed,
      timestamp: Date.now(),
      size: this.calculateSize(audioData),
      data: audioData
    };
    
    // Add to memory cache
    this.addToMemoryCache(key, entry);
    
    // Store in IndexedDB
    await this.storeInDB(entry);
    
    this.stats.stores++;
    console.log('[AudioCache] Stored:', key.substring(0, 8), 'Size:', this.formatSize(entry.size));
  }
  
  // Add to memory cache with LRU eviction
  addToMemoryCache(key, entry) {
    // Remove if already exists
    if (this.memoryCache.has(key)) {
      const oldEntry = this.memoryCache.get(key);
      this.currentMemoryUsage -= oldEntry.size;
      this.memoryCache.delete(key);
      this.memoryCacheOrder = this.memoryCacheOrder.filter(k => k !== key);
    }
    
    // Evict old entries if needed
    while (this.currentMemoryUsage + entry.size > this.config.memoryLimit && this.memoryCacheOrder.length > 0) {
      const evictKey = this.memoryCacheOrder.shift();
      const evictEntry = this.memoryCache.get(evictKey);
      if (evictEntry) {
        this.currentMemoryUsage -= evictEntry.size;
        this.memoryCache.delete(evictKey);
        this.stats.evictions++;
        console.log('[AudioCache] Evicted from memory:', evictKey.substring(0, 8));
      }
    }
    
    // Add new entry
    this.memoryCache.set(key, entry);
    this.memoryCacheOrder.push(key);
    this.currentMemoryUsage += entry.size;
  }
  
  // Update LRU order for memory cache
  updateMemoryLRU(key) {
    const index = this.memoryCacheOrder.indexOf(key);
    if (index > -1) {
      this.memoryCacheOrder.splice(index, 1);
      this.memoryCacheOrder.push(key);
    }
  }
  
  // Get from IndexedDB
  async getFromDB(key) {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([this.config.storeName], 'readonly');
      const store = transaction.objectStore(this.config.storeName);
      const request = store.get(key);
      
      request.onsuccess = () => {
        const result = request.result;
        if (result && Date.now() - result.timestamp < this.config.maxAge) {
          resolve(result);
        } else {
          resolve(null);
        }
      };
      
      request.onerror = () => reject(request.error);
    });
  }
  
  // Store in IndexedDB
  async storeInDB(entry) {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([this.config.storeName], 'readwrite');
      const store = transaction.objectStore(this.config.storeName);
      const request = store.put(entry);
      
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
  
  // Clean up old entries
  async cleanupOldEntries() {
    const cutoffTime = Date.now() - this.config.maxAge;
    
    const transaction = this.db.transaction([this.config.storeName], 'readwrite');
    const store = transaction.objectStore(this.config.storeName);
    const index = store.index('timestamp');
    const range = IDBKeyRange.upperBound(cutoffTime);
    
    const request = index.openCursor(range);
    let deletedCount = 0;
    
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        store.delete(cursor.primaryKey);
        deletedCount++;
        cursor.continue();
      } else if (deletedCount > 0) {
        console.log(`[AudioCache] Cleaned up ${deletedCount} old entries`);
      }
    };
  }
  
  // Calculate size of audio data
  calculateSize(audioData) {
    if (audioData.chunks) {
      // Multiple chunks
      return audioData.chunks.reduce((sum, chunk) => {
        if (chunk instanceof ArrayBuffer) {
          return sum + chunk.byteLength;
        } else if (chunk.buffer instanceof ArrayBuffer) {
          return sum + chunk.buffer.byteLength;
        }
        return sum;
      }, 0);
    } else if (audioData instanceof ArrayBuffer) {
      return audioData.byteLength;
    } else if (audioData.buffer instanceof ArrayBuffer) {
      return audioData.buffer.byteLength;
    }
    return 0;
  }
  
  // Format size for display
  formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
  
  // Get cache statistics
  getStats() {
    return {
      ...this.stats,
      memoryUsage: this.currentMemoryUsage,
      memoryLimit: this.config.memoryLimit,
      memoryCacheSize: this.memoryCache.size,
      hitRate: this.stats.hits / (this.stats.hits + this.stats.misses) || 0
    };
  }
  
  // Clear all cache
  async clearAll() {
    // Clear memory cache
    this.memoryCache.clear();
    this.memoryCacheOrder = [];
    this.currentMemoryUsage = 0;
    
    // Clear IndexedDB
    await this.initPromise;
    const transaction = this.db.transaction([this.config.storeName], 'readwrite');
    const store = transaction.objectStore(this.config.storeName);
    await store.clear();
    
    // Reset stats
    this.stats = {
      hits: 0,
      misses: 0,
      memoryHits: 0,
      dbHits: 0,
      stores: 0,
      evictions: 0
    };
    
    console.log('[AudioCache] All cache cleared');
  }
  
  // Get cache size info
  async getCacheSize() {
    await this.initPromise;
    
    return new Promise((resolve, reject) => {
      let totalSize = 0;
      let entryCount = 0;
      
      const transaction = this.db.transaction([this.config.storeName], 'readonly');
      const store = transaction.objectStore(this.config.storeName);
      const request = store.openCursor();
      
      request.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          totalSize += cursor.value.size || 0;
          entryCount++;
          cursor.continue();
        } else {
          resolve({
            memoryUsage: this.currentMemoryUsage,
            memoryEntries: this.memoryCache.size,
            dbUsage: totalSize,
            dbEntries: entryCount,
            totalUsage: this.currentMemoryUsage + totalSize
          });
        }
      };
      
      request.onerror = () => reject(request.error);
    });
  }
}

// Audio data wrapper for storing chunks
class CachedAudioData {
  constructor(chunks, metadata) {
    this.chunks = chunks; // Array of ArrayBuffers
    this.metadata = metadata; // { sampleRate, duration, totalSamples, etc. }
  }

  // Entries read back from IndexedDB are plain { chunks, metadata } copies
  // (stored objects lose their class), so turn them back into CachedAudioData
  static from(data) {
    return data instanceof CachedAudioData ? data : new CachedAudioData(data.chunks, data.metadata);
  }
  
  // Convert to format expected by streaming player
  toStreamingFormat() {
    return {
      chunks: this.chunks.map((chunk, index) => ({
        buffer: chunk,
        index: index,
        duration: this.metadata.chunkDurations?.[index] || 0
      })),
      sampleRate: this.metadata.sampleRate,
      totalDuration: this.metadata.duration
    };
  }
}

// Export for use in extension
window.AudioCacheManager = AudioCacheManager;
window.CachedAudioData = CachedAudioData;