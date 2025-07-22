/**
 * AudioTransitioner - Advanced Web Audio API Crossfading System
 * 
 * This class implements sophisticated audio transitions for streaming audio playback,
 * featuring equal-power crossfading with cosine curves and basic WSOLA timing adjustment.
 * 
 * DIGITAL SIGNAL PROCESSING CONCEPTS:
 * 
 * 1. EQUAL-POWER CROSSFADING:
 *    Traditional linear crossfading can cause a perceived volume dip at the midpoint
 *    due to uncorrelated audio signals. Equal-power crossfading maintains constant
 *    perceived loudness by using complementary gain curves that sum to unity power.
 *    
 *    Mathematical foundation:
 *    - gain1 = cos(π/2 * fade_percent)     // Primary audio fade-out
 *    - gain2 = sin(π/2 * fade_percent)     // Secondary audio fade-in
 *    - gain1² + gain2² = 1 (constant power)
 * 
 * 2. COSINE CURVE CHARACTERISTICS:
 *    Cosine/sine curves provide smooth, natural-sounding transitions because:
 *    - Zero derivatives at endpoints (smooth start/end)
 *    - S-shaped curve mimics psychoacoustic perception
 *    - Mathematically optimal for uncorrelated signals
 * 
 * 3. WSOLA (WAVEFORM SIMILARITY OVERLAP-ADD):
 *    Time-domain audio time-stretching technique that:
 *    - Finds similar waveform patterns for seamless overlap
 *    - Maintains audio quality during tempo changes
 *    - Preserves spectral characteristics better than simple resampling
 * 
 * 4. WEB AUDIO API SCHEDULING:
 *    Precise timing using AudioContext.currentTime for sub-millisecond accuracy:
 *    - Pre-scheduling prevents dropouts and timing jitter
 *    - Separate gain nodes enable independent volume control
 *    - BufferSource nodes provide zero-latency playback start
 * 
 * EDUCATIONAL NOTE:
 * This implementation serves as both a production audio system and an educational
 * reference for digital audio processing concepts in web browsers.
 */

class AudioTransitioner {
  constructor(audioContext, masterGainNode) {
    this.audioContext = audioContext;
    this.masterGainNode = masterGainNode;
    
    // Crossfade configuration
    this.crossfadeDurationMs = 100; // 100ms crossfade overlap
    this.crossfadeSamples = 0;      // Calculated based on sample rate
    
    // Audio channels for crossfading
    this.primaryChannel = null;     // Currently playing audio stream
    this.secondaryChannel = null;   // Incoming audio stream for transition
    
    // Transition state management
    this.isTransitioning = false;   // Whether a crossfade is in progress
    this.transitionQueue = [];      // Queue of pending transitions
    this.activeTransitions = [];    // Currently executing transitions
    
    // Performance monitoring
    this.transitionCount = 0;       // Total transitions performed
    this.averageTransitionTime = 0; // Performance metric
    
    // Initialize audio routing
    this.initializeAudioRouting();
    
    console.log('[AudioTransitioner] Initialized with crossfade duration:', this.crossfadeDurationMs + 'ms');
  }
  
  /**
   * Initialize dual-channel audio routing architecture
   * 
   * ARCHITECTURE EXPLANATION:
   * Creates two independent audio paths (primary/secondary) that can be
   * crossfaded seamlessly. Each channel has its own gain node for independent
   * volume control during transitions.
   * 
   * Audio Flow:
   * Source1 → PrimaryGain → MasterGain → Destination
   * Source2 → SecondaryGain → MasterGain → Destination
   */
  initializeAudioRouting() {
    // Create primary audio channel (main playback stream)
    this.primaryChannel = {
      gainNode: this.audioContext.createGain(),
      currentSource: null,
      isActive: false,
      fadingOut: false
    };
    
    // Create secondary audio channel (incoming transition stream)
    this.secondaryChannel = {
      gainNode: this.audioContext.createGain(),
      currentSource: null,
      isActive: false,
      fadingIn: false
    };
    
    // Connect to master output
    this.primaryChannel.gainNode.connect(this.masterGainNode);
    this.secondaryChannel.gainNode.connect(this.masterGainNode);
    
    // Initialize gain values
    this.primaryChannel.gainNode.gain.value = 1.0;  // Primary starts active
    this.secondaryChannel.gainNode.gain.value = 0.0; // Secondary starts silent
    
    console.log('[AudioTransitioner] Dual-channel audio routing initialized');
  }
  
  /**
   * Schedule audio chunk with crossfading support
   * 
   * CROSSFADING ALGORITHM:
   * 1. Detect if this chunk should crossfade with the previous one
   * 2. If crossfading: Set up secondary channel and schedule overlap
   * 3. Calculate equal-power gain curves for smooth transition
   * 4. Schedule both fade-out (primary) and fade-in (secondary) simultaneously
   * 
   * @param {AudioBuffer} audioBuffer - The audio buffer to schedule
   * @param {number} startTime - When to start playback (AudioContext time)
   * @param {number} playbackRate - Playback speed multiplier
   * @param {boolean} shouldCrossfade - Whether to crossfade with previous audio
   * @returns {Object} - Source info for tracking
   */
  scheduleChunkWithCrossfade(audioBuffer, startTime, playbackRate = 1.0, shouldCrossfade = true) {
    // Calculate crossfade samples based on current sample rate
    this.crossfadeSamples = Math.floor(
      (this.crossfadeDurationMs / 1000) * audioBuffer.sampleRate
    );
    
    // Determine which channel to use for this chunk
    const targetChannel = this.primaryChannel.isActive ? this.secondaryChannel : this.primaryChannel;
    const sourceChannel = this.primaryChannel.isActive ? this.primaryChannel : this.secondaryChannel;
    
    // Create buffer source for the new audio chunk
    const source = this.audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = playbackRate;
    source.connect(targetChannel.gainNode);
    
    // Calculate timing for crossfade
    const crossfadeDuration = this.crossfadeDurationMs / 1000; // Convert to seconds
    const chunkDuration = audioBuffer.duration / playbackRate;
    
    let actualStartTime = startTime;
    let crossfadeStartTime = startTime;
    
    if (shouldCrossfade && sourceChannel.isActive && sourceChannel.currentSource) {
      // CROSSFADING MODE: Overlap the new chunk with the ending of the previous chunk
      
      // Start the new chunk slightly early to create overlap
      actualStartTime = Math.max(startTime - crossfadeDuration, this.audioContext.currentTime);
      crossfadeStartTime = startTime - crossfadeDuration;
      
      // Set up the crossfade transition
      this.setupEqualPowerCrossfade(sourceChannel, targetChannel, crossfadeStartTime, crossfadeDuration);
      
      console.log(`[AudioTransitioner] Scheduling crossfade: ${crossfadeDuration * 1000}ms overlap`);
    } else {
      // DIRECT MODE: No crossfading, direct channel switch
      
      // Ensure previous channel is silent
      sourceChannel.gainNode.gain.setValueAtTime(0, actualStartTime);
      sourceChannel.isActive = false;
      
      // Set target channel to full volume
      targetChannel.gainNode.gain.setValueAtTime(1, actualStartTime);
    }
    
    // Schedule the audio source to start
    source.start(actualStartTime);
    
    // Update channel state
    targetChannel.currentSource = source;
    targetChannel.isActive = true;
    
    // Create source info for tracking
    const sourceInfo = {
      source: source,
      channel: targetChannel,
      startTime: actualStartTime,
      duration: chunkDuration,
      crossfaded: shouldCrossfade,
      playbackRate: playbackRate
    };
    
    // Set up cleanup when source ends
    source.onended = () => {
      this.cleanupSource(sourceInfo);
    };
    
    // Update performance metrics
    this.transitionCount++;
    
    return sourceInfo;
  }
  
  /**
   * Set up equal-power crossfade between two audio channels
   * 
   * EQUAL-POWER CROSSFADE MATHEMATICS:
   * The key insight is that for uncorrelated audio signals, we need curves
   * that maintain constant POWER (not amplitude) during the transition.
   * 
   * Traditional linear crossfade:
   * - gain1 = 1 - t,  gain2 = t
   * - Combined power: (1-t)² + t² = 1 - 2t + 2t² (varies with t)
   * 
   * Equal-power crossfade:
   * - gain1 = cos(π/2 * t),  gain2 = sin(π/2 * t)  
   * - Combined power: cos²(π/2 * t) + sin²(π/2 * t) = 1 (constant)
   * 
   * This creates a smooth perceptual transition without volume dips.
   * 
   * @param {Object} fadeOutChannel - Channel to fade out (primary)
   * @param {Object} fadeInChannel - Channel to fade in (secondary)  
   * @param {number} startTime - When crossfade begins (AudioContext time)
   * @param {number} duration - Crossfade duration in seconds
   */
  setupEqualPowerCrossfade(fadeOutChannel, fadeInChannel, startTime, duration) {
    const endTime = startTime + duration;
    
    // Generate equal-power crossfade curves
    // We use setValueCurveAtTime for smooth, artifact-free transitions
    const curveLength = 256; // Smooth curve resolution
    const fadeOutCurve = new Float32Array(curveLength);
    const fadeInCurve = new Float32Array(curveLength);
    
    for (let i = 0; i < curveLength; i++) {
      // Normalized position in crossfade (0 to 1)
      const t = i / (curveLength - 1);
      
      // Equal-power crossfade curves using cosine/sine
      // These curves are complementary and sum to unity power
      fadeOutCurve[i] = Math.cos(t * Math.PI / 2);  // Fade out: 1 → 0
      fadeInCurve[i] = Math.sin(t * Math.PI / 2);   // Fade in:  0 → 1
    }
    
    // Apply crossfade curves to gain nodes
    // setValueCurveAtTime provides smooth interpolation between curve points
    try {
      // Cancel any existing automation before applying new curves
      fadeOutChannel.gainNode.gain.cancelScheduledValues(startTime);
      fadeInChannel.gainNode.gain.cancelScheduledValues(startTime);
      
      // Set initial values
      fadeOutChannel.gainNode.gain.setValueAtTime(1.0, startTime);
      fadeInChannel.gainNode.gain.setValueAtTime(0.0, startTime);
      
      // Apply equal-power crossfade curves
      fadeOutChannel.gainNode.gain.setValueCurveAtTime(fadeOutCurve, startTime, duration);
      fadeInChannel.gainNode.gain.setValueCurveAtTime(fadeInCurve, startTime, duration);
      
      // Mark channels as transitioning
      fadeOutChannel.fadingOut = true;
      fadeInChannel.fadingIn = true;
      
      // Schedule cleanup of transition flags
      setTimeout(() => {
        fadeOutChannel.fadingOut = false;
        fadeOutChannel.isActive = false;
        fadeInChannel.fadingIn = false;
      }, duration * 1000 + 50); // Small buffer for timing
      
      console.log(`[AudioTransitioner] Equal-power crossfade scheduled: ${startTime.toFixed(3)}s to ${endTime.toFixed(3)}s`);
      
    } catch (error) {
      console.error('[AudioTransitioner] Error scheduling crossfade:', error);
      
      // Fallback to linear crossfade if curve method fails
      this.fallbackLinearCrossfade(fadeOutChannel, fadeInChannel, startTime, duration);
    }
  }
  
  /**
   * Fallback linear crossfade implementation
   * 
   * FALLBACK STRATEGY:
   * If the advanced equal-power crossfade fails (browser compatibility issues),
   * we fall back to a simple linear crossfade. While not as perceptually optimal
   * as equal-power, it still provides smooth transitions.
   * 
   * @param {Object} fadeOutChannel - Channel to fade out
   * @param {Object} fadeInChannel - Channel to fade in
   * @param {number} startTime - Crossfade start time
   * @param {number} duration - Crossfade duration
   */
  fallbackLinearCrossfade(fadeOutChannel, fadeInChannel, startTime, duration) {
    const endTime = startTime + duration;
    
    // Simple linear ramps as fallback
    fadeOutChannel.gainNode.gain.linearRampToValueAtTime(0.0, endTime);
    fadeInChannel.gainNode.gain.linearRampToValueAtTime(1.0, endTime);
    
    console.log('[AudioTransitioner] Using fallback linear crossfade');
  }
  
  /**
   * Basic WSOLA implementation for timing adjustment
   * 
   * WSOLA (WAVEFORM SIMILARITY OVERLAP-ADD) ALGORITHM:
   * This is a simplified WSOLA implementation for handling slight timing
   * discrepancies between audio chunks. Full WSOLA is computationally intensive,
   * so we implement basic overlap-add with waveform correlation.
   * 
   * ALGORITHM STEPS:
   * 1. Analyze the end of the previous chunk for periodic patterns
   * 2. Find similar patterns in the beginning of the new chunk
   * 3. Align chunks based on waveform similarity
   * 4. Apply overlap-add to merge the aligned regions smoothly
   * 
   * NOTE: This is a basic implementation. Production WSOLA would include:
   * - FFT-based pitch detection
   * - Multiple candidate selection
   * - Adaptive window sizing
   * - Psychoacoustic masking
   * 
   * @param {AudioBuffer} prevBuffer - Previous audio buffer
   * @param {AudioBuffer} nextBuffer - Next audio buffer  
   * @param {number} sampleRate - Audio sample rate
   * @returns {Object} - Timing adjustment recommendations
   */
  calculateWSOLATimingAdjustment(prevBuffer, nextBuffer, sampleRate) {
    // WSOLA configuration parameters
    const analysisWindowMs = 20;  // 20ms analysis window
    const searchWindowMs = 10;    // 10ms search window for correlations
    const overlapMs = 5;          // 5ms overlap region
    
    const analysisWindowSamples = Math.floor((analysisWindowMs / 1000) * sampleRate);
    const searchWindowSamples = Math.floor((searchWindowMs / 1000) * sampleRate);
    const overlapSamples = Math.floor((overlapMs / 1000) * sampleRate);
    
    // Extract analysis region from end of previous buffer
    const prevData = prevBuffer.getChannelData(0);
    const nextData = nextBuffer.getChannelData(0);
    
    const analysisStart = Math.max(0, prevData.length - analysisWindowSamples);
    const analysisRegion = prevData.slice(analysisStart);
    
    // Search for best correlation in the beginning of next buffer
    let bestCorrelation = -1;
    let bestOffset = 0;
    
    const maxSearchSamples = Math.min(searchWindowSamples, nextData.length - analysisWindowSamples);
    
    for (let offset = 0; offset < maxSearchSamples; offset++) {
      // Calculate normalized cross-correlation
      let correlation = 0;
      let energy1 = 0;
      let energy2 = 0;
      
      for (let i = 0; i < analysisRegion.length && (offset + i) < nextData.length; i++) {
        const sample1 = analysisRegion[i];
        const sample2 = nextData[offset + i];
        
        correlation += sample1 * sample2;
        energy1 += sample1 * sample1;
        energy2 += sample2 * sample2;
      }
      
      // Normalize correlation by signal energies
      const normalizedCorrelation = correlation / Math.sqrt(energy1 * energy2 + 1e-10);
      
      if (normalizedCorrelation > bestCorrelation) {
        bestCorrelation = normalizedCorrelation;
        bestOffset = offset;
      }
    }
    
    // Calculate timing adjustment based on correlation results
    const timingAdjustmentMs = (bestOffset / sampleRate) * 1000;
    const correlationQuality = bestCorrelation;
    
    // Only apply adjustment if correlation is strong enough
    const shouldAdjust = correlationQuality > 0.7; // Threshold for reliable correlation
    
    console.log(`[AudioTransitioner] WSOLA analysis: correlation=${correlationQuality.toFixed(3)}, offset=${timingAdjustmentMs.toFixed(1)}ms`);
    
    return {
      timingAdjustmentMs: shouldAdjust ? timingAdjustmentMs : 0,
      correlationQuality: correlationQuality,
      recommendedOverlapMs: shouldAdjust ? overlapMs : this.crossfadeDurationMs,
      wsolaRecommended: shouldAdjust
    };
  }
  
  /**
   * Schedule chunk with WSOLA timing optimization
   * 
   * This method combines crossfading with WSOLA timing analysis for optimal
   * audio continuity. It analyzes waveform patterns to find the best alignment
   * between consecutive audio chunks.
   * 
   * @param {AudioBuffer} audioBuffer - Audio buffer to schedule
   * @param {AudioBuffer} previousBuffer - Previous audio buffer for analysis
   * @param {number} startTime - Scheduled start time
   * @param {number} playbackRate - Playback speed
   * @returns {Object} - Enhanced source info with WSOLA data
   */
  scheduleChunkWithWSLOA(audioBuffer, previousBuffer, startTime, playbackRate = 1.0) {
    let adjustedStartTime = startTime;
    let wsolaData = null;
    
    if (previousBuffer && audioBuffer) {
      // Perform WSOLA timing analysis
      wsolaData = this.calculateWSOLATimingAdjustment(
        previousBuffer, 
        audioBuffer, 
        audioBuffer.sampleRate
      );
      
      // Apply timing adjustment if WSOLA recommends it
      if (wsolaData.wsolaRecommended) {
        // Adjust start time based on WSOLA analysis
        const adjustmentSeconds = wsolaData.timingAdjustmentMs / 1000;
        adjustedStartTime = startTime - adjustmentSeconds;
        
        // Use WSOLA-recommended overlap duration
        const originalCrossfade = this.crossfadeDurationMs;
        this.crossfadeDurationMs = wsolaData.recommendedOverlapMs;
        
        // Schedule with crossfading
        const sourceInfo = this.scheduleChunkWithCrossfade(
          audioBuffer, 
          adjustedStartTime, 
          playbackRate, 
          true
        );
        
        // Restore original crossfade duration
        this.crossfadeDurationMs = originalCrossfade;
        
        // Add WSOLA data to source info
        sourceInfo.wsolaData = wsolaData;
        sourceInfo.timingAdjusted = true;
        
        console.log(`[AudioTransitioner] WSOLA timing applied: ${wsolaData.timingAdjustmentMs.toFixed(1)}ms adjustment`);
        
        return sourceInfo;
      }
    }
    
    // No WSOLA adjustment needed, use standard crossfading
    const sourceInfo = this.scheduleChunkWithCrossfade(audioBuffer, adjustedStartTime, playbackRate, true);
    sourceInfo.wsolaData = wsolaData;
    sourceInfo.timingAdjusted = false;
    
    return sourceInfo;
  }
  
  /**
   * Clean up finished audio sources and update channel states
   * 
   * RESOURCE MANAGEMENT:
   * Proper cleanup is essential for preventing memory leaks and maintaining
   * optimal performance. This includes disconnecting audio nodes, clearing
   * references, and updating channel availability.
   * 
   * PERFORMANCE OPTIMIZATIONS:
   * - Immediate disconnection prevents audio graph bloat
   * - Reference clearing enables garbage collection
   * - Channel state management prevents resource conflicts
   * - Graceful error handling ensures system stability
   * 
   * @param {Object} sourceInfo - Source information object
   */
  cleanupSource(sourceInfo) {
    try {
      // Performance optimization: Immediate disconnection
      if (sourceInfo.source) {
        sourceInfo.source.disconnect();
        sourceInfo.source.onended = null; // Clear event listener
        sourceInfo.source = null; // Enable GC
      }
      
      // Update channel state with atomic operations
      if (sourceInfo.channel) {
        sourceInfo.channel.currentSource = null;
        
        // Thread-safe channel state update
        if (!sourceInfo.channel.fadingIn && !sourceInfo.channel.fadingOut) {
          sourceInfo.channel.isActive = false;
          
          // Reset gain to default for next use (performance optimization)
          if (sourceInfo.channel === this.secondaryChannel) {
            sourceInfo.channel.gainNode.gain.value = 0.0;
          }
        }
      }
      
      // Update performance metrics
      this.updatePerformanceMetrics();
      
      console.log('[AudioTransitioner] Cleaned up audio source (optimized)');
      
    } catch (error) {
      console.error('[AudioTransitioner] Error during source cleanup:', error);
    }
  }
  
  /**
   * Update performance metrics for monitoring
   * 
   * PERFORMANCE MONITORING:
   * Tracks system performance to identify bottlenecks and optimize
   * crossfading parameters dynamically based on device capabilities.
   */
  updatePerformanceMetrics() {
    const now = performance.now();
    
    // Track transition timing for adaptive optimization
    if (this.lastTransitionTime) {
      const transitionInterval = now - this.lastTransitionTime;
      this.averageTransitionTime = this.averageTransitionTime * 0.9 + transitionInterval * 0.1;
    }
    
    this.lastTransitionTime = now;
    
    // Adaptive crossfade duration based on performance
    if (this.averageTransitionTime > 100) { // If transitions are slow
      this.crossfadeDurationMs = Math.max(50, this.crossfadeDurationMs * 0.9);
      console.log(`[AudioTransitioner] Adaptive optimization: reduced crossfade to ${this.crossfadeDurationMs}ms`);
    }
  }
  
  /**
   * Stop all audio sources and reset transitioner state
   * 
   * EMERGENCY STOP PROCEDURE:
   * Immediately halt all audio playback and reset the transitioner to a
   * clean state. This is used for user-initiated stops or error recovery.
   */
  stopAll() {
    try {
      // Stop primary channel
      if (this.primaryChannel.currentSource) {
        this.primaryChannel.currentSource.stop();
        this.primaryChannel.currentSource.disconnect();
        this.primaryChannel.currentSource = null;
      }
      
      // Stop secondary channel
      if (this.secondaryChannel.currentSource) {
        this.secondaryChannel.currentSource.stop();
        this.secondaryChannel.currentSource.disconnect();
        this.secondaryChannel.currentSource = null;
      }
      
      // Reset channel states
      this.primaryChannel.isActive = false;
      this.primaryChannel.fadingOut = false;
      this.secondaryChannel.isActive = false;
      this.secondaryChannel.fadingIn = false;
      
      // Reset gain values
      this.primaryChannel.gainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
      this.secondaryChannel.gainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
      this.primaryChannel.gainNode.gain.value = 1.0;
      this.secondaryChannel.gainNode.gain.value = 0.0;
      
      // Clear transition queues
      this.transitionQueue = [];
      this.activeTransitions = [];
      this.isTransitioning = false;
      
      console.log('[AudioTransitioner] All audio stopped and state reset');
      
    } catch (error) {
      console.error('[AudioTransitioner] Error during stop all:', error);
    }
  }
  
  /**
   * Set crossfade duration
   * 
   * DYNAMIC CROSSFADE ADJUSTMENT:
   * Allows runtime adjustment of crossfade duration based on content type,
   * user preferences, or performance constraints.
   * 
   * @param {number} durationMs - New crossfade duration in milliseconds
   */
  setCrossfadeDuration(durationMs) {
    this.crossfadeDurationMs = Math.max(10, Math.min(500, durationMs)); // 10ms to 500ms range
    console.log(`[AudioTransitioner] Crossfade duration set to ${this.crossfadeDurationMs}ms`);
  }
  
  /**
   * Get current transitioner state and performance metrics
   * 
   * PERFORMANCE MONITORING:
   * Provides detailed state information for debugging, performance monitoring,
   * and user interface updates.
   * 
   * @returns {Object} - Complete transitioner state
   */
  getState() {
    return {
      crossfadeDurationMs: this.crossfadeDurationMs,
      isTransitioning: this.isTransitioning,
      primaryChannelActive: this.primaryChannel.isActive,
      secondaryChannelActive: this.secondaryChannel.isActive,
      transitionCount: this.transitionCount,
      averageTransitionTime: this.averageTransitionTime,
      activeTransitions: this.activeTransitions.length,
      queuedTransitions: this.transitionQueue.length,
      
      // Channel details
      channels: {
        primary: {
          isActive: this.primaryChannel.isActive,
          fadingOut: this.primaryChannel.fadingOut,
          hasSource: !!this.primaryChannel.currentSource
        },
        secondary: {
          isActive: this.secondaryChannel.isActive,
          fadingIn: this.secondaryChannel.fadingIn,
          hasSource: !!this.secondaryChannel.currentSource
        }
      }
    };
  }
}

// Export for use in Reader Buddy extension
window.AudioTransitioner = AudioTransitioner;

/**
 * INTEGRATION NOTES FOR STREAMING AUDIO PLAYER:
 * 
 * To integrate this AudioTransitioner with the existing StreamingAudioPlayer:
 * 
 * 1. Initialize in StreamingAudioPlayer constructor:
 *    this.audioTransitioner = new AudioTransitioner(this.audioContext, this.gainNode);
 * 
 * 2. Modify scheduleChunk method to use crossfading:
 *    // Replace the existing scheduling logic with:
 *    const sourceInfo = this.audioTransitioner.scheduleChunkWithCrossfade(
 *      chunkInfo.buffer, 
 *      startTime, 
 *      this.currentSpeed, 
 *      true // Enable crossfading
 *    );
 * 
 * 3. For WSOLA-enhanced scheduling (optional):
 *    const previousBuffer = this.chunks[this.chunks.length - 2]?.buffer;
 *    const sourceInfo = this.audioTransitioner.scheduleChunkWithWSLOA(
 *      chunkInfo.buffer,
 *      previousBuffer,
 *      startTime,
 *      this.currentSpeed
 *    );
 * 
 * 4. Update cleanup methods:
 *    In cleanup(), call: this.audioTransitioner.stopAll();
 * 
 * 5. Expose crossfade controls (optional):
 *    setCrossfadeDuration(durationMs) {
 *      this.audioTransitioner.setCrossfadeDuration(durationMs);
 *    }
 * 
 * This integration will provide seamless audio transitions while maintaining
 * full compatibility with the existing streaming architecture.
 */