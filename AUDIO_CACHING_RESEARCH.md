# Audio Caching Research for Reader Buddy

## Current Architecture Analysis

### Audio Flow
1. **Text Input** → User selects text on webpage
2. **TTS Request** → Extension sends text + voice + speed to backend via WebSocket
3. **Audio Generation** → Backend (Kokoro TTS) generates PCM16 audio chunks
4. **Streaming** → Audio chunks sent as base64-encoded data via WebSocket
5. **Playback** → Extension decodes base64 → ArrayBuffer → Web Audio API

### Key Components
- **Backend**: `server_streaming.py` - Generates audio chunks
- **Background Script**: `background_streaming.js` - WebSocket connection management
- **Content Script**: `content.js` - UI and playback control
- **Audio Player**: `streaming-audio-player.js` - Web Audio API implementation

### Current Data Format
- Audio format: PCM16 (16-bit signed integer)
- Sample rate: 24000 Hz
- Channels: Mono
- Transport: Base64-encoded chunks via WebSocket
- Chunk size: Variable (based on sentence batching)

## Browser Storage Options

### 1. IndexedDB
**Pros:**
- Large storage capacity (typically 50% of free disk space)
- Asynchronous API
- Supports binary data (ArrayBuffer, Blob)
- Persistent storage
- Good browser support

**Cons:**
- More complex API
- Requires database versioning
- Can be cleared by user

**Implementation for Audio:**
```javascript
// Store audio chunks
const audioCache = {
  db: null,
  async init() {
    const request = indexedDB.open('ReaderBuddyAudio', 1);
    // ... setup
  },
  async storeAudio(key, audioData, metadata) {
    // key: hash of text + voice + speed
    // audioData: ArrayBuffer or Blob
    // metadata: { text, voice, speed, duration, timestamp }
  }
};
```

### 2. Cache API
**Pros:**
- Designed for network requests
- Simple Promise-based API
- Works well with Service Workers
- Good for streaming responses

**Cons:**
- Primarily for HTTP responses
- Less flexible for custom data
- Requires creating Response objects

**Implementation:**
```javascript
// Create synthetic Response for audio
const audioResponse = new Response(audioBlob, {
  headers: {
    'Content-Type': 'audio/pcm',
    'X-Voice': voice,
    'X-Speed': speed.toString()
  }
});
await caches.open('reader-buddy-audio').then(cache => 
  cache.put(cacheKey, audioResponse)
);
```

### 3. Chrome Storage API
**Pros:**
- Synchronized across devices (storage.sync)
- Simple API
- Persistent

**Cons:**
- **Size limits**: 
  - sync: 100KB total, 8KB per item
  - local: 10MB total
- Not suitable for audio data

### 4. File System Access API
**Pros:**
- Direct file system access
- No size limits
- True persistence

**Cons:**
- Limited browser support
- Requires user permission
- More complex implementation

## Recommended Approach: Hybrid IndexedDB + Memory Cache

### Architecture Design

```javascript
class AudioCacheManager {
  constructor() {
    // In-memory LRU cache for hot data
    this.memoryCache = new Map();
    this.memoryCacheSize = 50 * 1024 * 1024; // 50MB
    this.currentMemoryUsage = 0;
    
    // IndexedDB for persistent storage
    this.db = null;
    this.dbName = 'ReaderBuddyAudioCache';
    this.storeName = 'audioChunks';
  }
  
  // Generate cache key
  getCacheKey(text, voice, speed) {
    // Create deterministic hash
    const input = `${text}|${voice}|${speed}`;
    return crypto.subtle.digest('SHA-256', 
      new TextEncoder().encode(input)
    ).then(hash => 
      Array.from(new Uint8Array(hash))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')
    );
  }
  
  // Store audio with metadata
  async storeAudio(text, voice, speed, audioChunks, metadata) {
    const key = await this.getCacheKey(text, voice, speed);
    
    const cacheEntry = {
      key,
      text: text.substring(0, 100), // Store preview for debugging
      voice,
      speed,
      chunks: audioChunks, // Array of ArrayBuffers
      metadata: {
        duration: metadata.duration,
        sampleRate: metadata.sampleRate,
        totalSamples: metadata.totalSamples,
        chunkCount: audioChunks.length,
        timestamp: Date.now(),
        size: audioChunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
      }
    };
    
    // Add to memory cache
    this.addToMemoryCache(key, cacheEntry);
    
    // Store in IndexedDB
    await this.storeInDB(key, cacheEntry);
  }
}
```

### Cache Invalidation Strategy

1. **Time-based**: Remove entries older than 30 days
2. **Size-based**: LRU eviction when storage exceeds limits
3. **Version-based**: Clear cache on TTS engine updates
4. **User-controlled**: Provide clear cache option

### Storage Optimization

1. **Compression Options**:
   - Store as compressed audio (Opus/WebM) instead of PCM16
   - Reduces size by ~10x
   - Trade-off: Encoding/decoding overhead

2. **Chunking Strategy**:
   - Store sentence-level chunks for granular seeking
   - Enable partial cache hits for overlapping text

3. **Metadata Storage**:
   - Store timing information for sync
   - Cache sentence boundaries
   - Store audio duration and sample count

## Implementation Plan

### Phase 1: Basic Caching
1. Implement IndexedDB storage layer
2. Add cache key generation (text + voice + speed hash)
3. Store complete audio sessions
4. Add cache lookup before TTS request

### Phase 2: Optimization
1. Implement memory cache layer
2. Add compression (PCM16 → Opus)
3. Implement partial cache hits
4. Add cache size management

### Phase 3: Advanced Features
1. Preemptive caching for common phrases
2. Offline mode support
3. Cache sharing between tabs
4. Background cache warming

## Performance Considerations

### Benefits
1. **Instant playback** for cached content
2. **Reduced server load** - fewer TTS requests
3. **Offline capability** for cached audio
4. **Better UX** - no loading delay for repeated content

### Trade-offs
1. **Storage space** - ~1MB per minute of PCM audio
2. **Initial overhead** - First playback still requires generation
3. **Cache management** - Need eviction strategy
4. **Complexity** - More code to maintain

## Recommended Implementation

```javascript
// Enhanced content.js
async function playSelectedText() {
  const text = window.getSelection().toString().trim();
  const cacheKey = await getCacheKey(text, currentVoice, currentSpeed);
  
  // Check cache first
  const cachedAudio = await audioCache.get(cacheKey);
  if (cachedAudio) {
    console.log('[Reader Buddy] Playing from cache');
    await playCachedAudio(cachedAudio);
    return;
  }
  
  // Fall back to streaming
  console.log('[Reader Buddy] Cache miss, requesting from server');
  await requestStreamingAudio(text, currentVoice, currentSpeed);
}

// Store audio as it streams
function handleAudioChunk(data) {
  // Existing streaming logic...
  
  // Accumulate chunks for caching
  if (!currentStreamCache) {
    currentStreamCache = {
      text: currentText,
      voice: currentVoice,
      speed: currentSpeed,
      chunks: []
    };
  }
  
  currentStreamCache.chunks.push(audioArrayBuffer);
  
  if (data.streamEnd) {
    audioCache.store(currentStreamCache);
  }
}
```

## Storage Estimation

- Average speaking rate: 150 words/minute
- Average audio size: ~1MB/minute (PCM16, 24kHz, mono)
- With compression (Opus): ~100KB/minute

### Cache Size Recommendations
- Memory cache: 50MB (~50 minutes of compressed audio)
- IndexedDB: 500MB (~500 minutes of compressed audio)
- Total: ~8 hours of unique audio content

## Next Steps

1. Implement proof-of-concept with IndexedDB
2. Add compression layer
3. Implement cache key generation
4. Add cache hit/miss metrics
5. Create cache management UI
6. Test performance improvements