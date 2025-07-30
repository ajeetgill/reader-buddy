# Audio Cache Integration Guide

## Quick Integration Example

### 1. Add to manifest.json
```json
{
  "content_scripts": [{
    "js": [
      "js/audio-cache-manager.js",  // Add before content.js
      // ... other scripts
      "js/content.js"
    ]
  }]
}
```

### 2. Initialize in content.js
```javascript
// At the top of content.js
let audioCache = null;

// In initialization
async function initializeAudioCache() {
  try {
    audioCache = new AudioCacheManager();
    console.log('[Reader Buddy] Audio cache initialized');
  } catch (error) {
    console.error('[Reader Buddy] Failed to initialize audio cache:', error);
    // Continue without cache
  }
}

// Call during startup
initializeAudioCache();
```

### 3. Modify playSelectedText() to check cache
```javascript
async function playSelectedText() {
  const textToRead = selectedTextCache || window.getSelection().toString().trim();
  
  if (!textToRead) {
    showError('Please select some text first');
    return;
  }
  
  // Check cache first
  if (audioCache) {
    try {
      const cachedData = await audioCache.get(textToRead, currentVoice, currentSpeed);
      if (cachedData) {
        console.log('[Reader Buddy] Playing from cache');
        await playCachedAudio(cachedData);
        return;
      }
    } catch (error) {
      console.error('[Reader Buddy] Cache lookup failed:', error);
      // Continue with normal flow
    }
  }
  
  // Normal streaming flow if not cached
  console.log('[Reader Buddy] Requesting fresh audio from server');
  // ... existing streaming code
}
```

### 4. Store audio as it streams
```javascript
// Add to content.js
let currentStreamCache = null;

function handleAudioChunk(data) {
  if (!data || !data.chunk) {
    console.error('[Reader Buddy] Invalid audio chunk data');
    return;
  }
  
  // Initialize cache accumulator on first chunk
  if (data.chunkIndex === 0) {
    currentStreamCache = {
      chunks: [],
      metadata: {
        sampleRate: 24000,
        chunkDurations: []
      }
    };
  }
  
  // Decode and store chunk
  const binaryString = atob(data.chunk);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  
  if (currentStreamCache) {
    currentStreamCache.chunks.push(bytes.buffer);
    // Estimate duration from samples
    const duration = data.samples / 24000;
    currentStreamCache.metadata.chunkDurations.push(duration);
  }
  
  // Existing streaming player code...
  streamingPlayer.addChunk(data.chunk, data.chunkIndex, data.batchComplete);
  
  // Store complete audio when streaming ends
  if (data.streamEnd && currentStreamCache && audioCache) {
    currentStreamCache.metadata.duration = currentStreamCache.metadata.chunkDurations.reduce((a, b) => a + b, 0);
    currentStreamCache.metadata.totalSamples = data.totalSamples;
    
    const audioData = new CachedAudioData(currentStreamCache.chunks, currentStreamCache.metadata);
    audioCache.store(selectedTextCache, currentVoice, currentSpeed, audioData)
      .then(() => console.log('[Reader Buddy] Audio cached successfully'))
      .catch(err => console.error('[Reader Buddy] Failed to cache audio:', err));
    
    currentStreamCache = null;
  }
}
```

### 5. Play cached audio
```javascript
async function playCachedAudio(cachedData) {
  // Show loading state
  showStatus('Loading cached audio...');
  setAudioState(AudioState.LOADING);
  
  // Initialize streaming player if needed
  if (!streamingPlayer) {
    initializeStreamingComponents();
  }
  
  // Convert cached data to streaming format
  const streamingData = cachedData.toStreamingFormat();
  
  // Start streaming player
  streamingPlayer.startStreaming(streamingData.sampleRate || 24000, userPreferences.initialPlaybackDelay);
  
  // Feed chunks to player
  for (let i = 0; i < streamingData.chunks.length; i++) {
    const chunk = streamingData.chunks[i];
    // Convert ArrayBuffer back to base64 for compatibility
    const base64 = btoa(String.fromCharCode(...new Uint8Array(chunk.buffer)));
    
    await streamingPlayer.addChunk(base64, i, i === streamingData.chunks.length - 1);
  }
  
  // End streaming
  streamingPlayer.endStreaming();
  
  // Initialize text sync
  if (isHighlightingEnabled && selectedTextCache && simpleTextSync) {
    simpleTextSync.start(currentSpeed, userPreferences.initialPlaybackDelay);
  }
  
  hideStatus();
  console.log('[Reader Buddy] Cached audio playback started');
}
```

### 6. Add cache management UI
```javascript
// Add to settings panel in createFloatingWidget()
`<div class="control-group">
  <button id="clear-cache-btn" class="control-button">
    Clear Audio Cache
  </button>
  <span id="cache-size" class="control-hint">Calculating...</span>
</div>`

// Add event listener
const clearCacheBtn = floatingWidget.querySelector('#clear-cache-btn');
if (clearCacheBtn) {
  clearCacheBtn.addEventListener('click', async () => {
    if (audioCache) {
      await audioCache.clearAll();
      showStatus('Audio cache cleared');
      updateCacheSize();
    }
  });
}

// Update cache size display
async function updateCacheSize() {
  if (!audioCache) return;
  
  const sizeInfo = await audioCache.getCacheSize();
  const totalMB = (sizeInfo.totalUsage / (1024 * 1024)).toFixed(1);
  const cacheSpan = floatingWidget.querySelector('#cache-size');
  if (cacheSpan) {
    cacheSpan.textContent = `Cache: ${totalMB} MB (${sizeInfo.dbEntries} items)`;
  }
}
```

## Performance Benefits

### Before (No Cache)
```
User selects text → Request to server → Wait for TTS → Stream audio → Play
Time: 1-3 seconds depending on text length
```

### After (With Cache)
```
User selects text → Check cache → Play immediately
Time: <100ms for cached content
```

## Storage Estimates

### Typical Usage
- 1 minute of speech ≈ 150 words
- 1 minute of PCM audio ≈ 1MB
- With 500MB cache limit ≈ 8 hours of unique audio

### Cache Hit Scenarios
1. **Re-reading same article**: 100% cache hit
2. **Similar content**: Partial hits for common phrases
3. **Different voices/speeds**: Cache miss (different hash)

## Advanced Features (Future)

### 1. Compression
```javascript
// Store as compressed audio
async function compressAudio(pcmData) {
  // Convert PCM to Opus using WebCodecs API
  // Reduces size by ~10x
}
```

### 2. Partial Caching
```javascript
// Cache individual sentences
async function cacheSentences(text, chunks) {
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  for (let i = 0; i < sentences.length; i++) {
    await audioCache.store(sentences[i], voice, speed, chunks[i]);
  }
}
```

### 3. Predictive Caching
```javascript
// Pre-cache likely next sentences
async function predictiveCache(currentText) {
  const nextParagraph = findNextParagraph(currentText);
  if (nextParagraph && !audioCache.has(nextParagraph)) {
    // Request in background
    requestAudioInBackground(nextParagraph);
  }
}
```

## Testing

### Manual Testing
1. Select and play text
2. Play same text again - should be instant
3. Check cache size in settings
4. Clear cache and verify it works
5. Test with different voices/speeds

### Metrics to Track
```javascript
// Add to cache manager
const metrics = audioCache.getStats();
console.log(`Cache hit rate: ${(metrics.hitRate * 100).toFixed(1)}%`);
console.log(`Memory hits: ${metrics.memoryHits}`);
console.log(`DB hits: ${metrics.dbHits}`);
console.log(`Total cached: ${metrics.stores}`);
```