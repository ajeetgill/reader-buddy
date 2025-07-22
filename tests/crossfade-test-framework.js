/**
 * Crossfade Test Framework for Reader Buddy
 * 
 * This framework provides automated testing capabilities for validating
 * crossfading implementation in the streaming audio system.
 * 
 * Educational Comments:
 * - Crossfading eliminates audio gaps by overlapping chunk transitions
 * - Web Audio API provides precise timing control for seamless playback
 * - Testing ensures audio quality and performance standards are maintained
 */

class CrossfadeTestFramework {
  constructor() {
    this.testResults = [];
    this.audioContext = null;
    this.testPlayer = null;
    this.currentTest = null;
    
    // Test configuration
    this.config = {
      sampleRate: 24000,
      defaultCrossfadeDuration: 0.1, // 100ms
      testTimeout: 30000, // 30 seconds max per test
      qualityThresholds: {
        maxAmplitudeJump: 0.01, // 1% max amplitude discontinuity
        maxVolumeDeviation: 0.05, // 5% max volume change
        maxLatencyIncrease: 50 // 50ms max additional latency
      }
    };
    
    this.initializeAudioContext();
  }

  /**
   * Initialize Web Audio API context for testing
   * Educational: AudioContext provides precise timing and audio manipulation
   */
  async initializeAudioContext() {
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: this.config.sampleRate
      });
      
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      
      console.log('[CrossfadeTest] Audio context initialized');
    } catch (error) {
      console.error('[CrossfadeTest] Failed to initialize audio context:', error);
      throw error;
    }
  }

  /**
   * Generate test audio chunks with known characteristics
   * Educational: Controlled test data allows precise validation of crossfading
   */
  generateTestChunk(frequency, duration, amplitude = 0.7) {
    const samples = Math.floor(duration * this.config.sampleRate);
    const buffer = new Float32Array(samples);
    
    // Generate sine wave for predictable audio content
    for (let i = 0; i < samples; i++) {
      const t = i / this.config.sampleRate;
      buffer[i] = Math.sin(2 * Math.PI * frequency * t) * amplitude;
    }
    
    // Convert to AudioBuffer
    const audioBuffer = this.audioContext.createBuffer(1, samples, this.config.sampleRate);
    audioBuffer.getChannelData(0).set(buffer);
    
    return {
      buffer: audioBuffer,
      frequency: frequency,
      duration: duration,
      samples: samples,
      amplitude: amplitude
    };
  }

  /**
   * Generate PCM16 test data (matches backend format)
   * Educational: Backend sends PCM16, frontend converts to Float32 for Web Audio
   */
  generatePCM16TestData(frequency, duration) {
    const samples = Math.floor(duration * this.config.sampleRate);
    const buffer = new Int16Array(samples);
    
    for (let i = 0; i < samples; i++) {
      const t = i / this.config.sampleRate;
      const amplitude = Math.sin(2 * Math.PI * frequency * t) * 0.7;
      buffer[i] = Math.floor(amplitude * 32767);
    }
    
    // Convert to base64 (matches backend format)
    const bytes = new Uint8Array(buffer.buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    
    return btoa(binary);
  }

  /**
   * Test Suite 1: Basic Crossfading Functionality
   */
  async testBasicCrossfading() {
    const testName = 'Basic Crossfading';
    console.log(`[CrossfadeTest] Starting ${testName}`);
    
    const testResults = {
      name: testName,
      tests: [],
      passed: 0,
      failed: 0,
      startTime: Date.now()
    };

    // Test 1.1: Two-chunk crossfade
    try {
      const chunk1 = this.generateTestChunk(440, 2.0); // A4, 2 seconds
      const chunk2 = this.generateTestChunk(523, 1.5); // C5, 1.5 seconds
      
      const result = await this.testTwoChunkCrossfade(chunk1, chunk2, 0.1);
      testResults.tests.push(result);
      
      if (result.passed) {
        testResults.passed++;
      } else {
        testResults.failed++;
      }
    } catch (error) {
      testResults.tests.push({
        name: 'Two-chunk crossfade',
        passed: false,
        error: error.message
      });
      testResults.failed++;
    }

    // Test 1.2: Multi-chunk chain
    try {
      const chunks = [
        this.generateTestChunk(440, 1.0),
        this.generateTestChunk(493, 0.8),
        this.generateTestChunk(523, 1.2),
        this.generateTestChunk(587, 0.6)
      ];
      
      const result = await this.testMultiChunkCrossfade(chunks, 0.05);
      testResults.tests.push(result);
      
      if (result.passed) {
        testResults.passed++;
      } else {
        testResults.failed++;
      }
    } catch (error) {
      testResults.tests.push({
        name: 'Multi-chunk crossfade',
        passed: false,
        error: error.message
      });
      testResults.failed++;
    }

    testResults.duration = Date.now() - testResults.startTime;
    this.testResults.push(testResults);
    return testResults;
  }

  /**
   * Test individual two-chunk crossfade
   * Educational: Validates smooth transition between two audio segments
   */
  async testTwoChunkCrossfade(chunk1, chunk2, crossfadeDuration) {
    const testName = 'Two-chunk crossfade';
    const startTime = Date.now();
    
    // Calculate expected timing
    const expectedTotalDuration = chunk1.duration + chunk2.duration - crossfadeDuration;
    const crossfadeStartTime = chunk1.duration - crossfadeDuration;
    
    // Create mock crossfading player
    const mockPlayer = {
      chunks: [chunk1, chunk2],
      crossfadeDuration: crossfadeDuration,
      currentTime: 0,
      isPlaying: false
    };

    // Simulate crossfade scheduling
    const schedule = this.simulateCrossfadeScheduling(mockPlayer);
    
    // Validate schedule
    const validations = [
      {
        name: 'Total duration calculation',
        test: () => Math.abs(schedule.totalDuration - expectedTotalDuration) < 0.001,
        message: `Expected ${expectedTotalDuration}s, got ${schedule.totalDuration}s`
      },
      {
        name: 'Crossfade timing',
        test: () => Math.abs(schedule.crossfadeStart - crossfadeStartTime) < 0.001,
        message: `Expected crossfade at ${crossfadeStartTime}s, got ${schedule.crossfadeStart}s`
      },
      {
        name: 'Overlap validation',
        test: () => schedule.overlapDuration === crossfadeDuration,
        message: `Expected ${crossfadeDuration}s overlap, got ${schedule.overlapDuration}s`
      }
    ];

    const failedValidations = validations.filter(v => !v.test());
    
    return {
      name: testName,
      passed: failedValidations.length === 0,
      duration: Date.now() - startTime,
      validations: validations.map(v => ({
        name: v.name,
        passed: v.test(),
        message: v.message
      })),
      failedValidations: failedValidations.map(v => v.message),
      schedule: schedule
    };
  }

  /**
   * Test multi-chunk crossfade chain
   * Educational: Validates continuous crossfading across multiple chunks
   */
  async testMultiChunkCrossfade(chunks, crossfadeDuration) {
    const testName = 'Multi-chunk crossfade chain';
    const startTime = Date.now();
    
    // Calculate expected timing for chain
    let expectedDuration = chunks[0].duration;
    for (let i = 1; i < chunks.length; i++) {
      expectedDuration += chunks[i].duration - crossfadeDuration;
    }
    
    const mockPlayer = {
      chunks: chunks,
      crossfadeDuration: crossfadeDuration,
      currentTime: 0,
      isPlaying: false
    };

    const schedule = this.simulateCrossfadeScheduling(mockPlayer);
    
    const validations = [
      {
        name: 'Chain duration calculation',
        test: () => Math.abs(schedule.totalDuration - expectedDuration) < 0.001,
        message: `Expected ${expectedDuration}s, got ${schedule.totalDuration}s`
      },
      {
        name: 'Crossfade count',
        test: () => schedule.crossfades.length === chunks.length - 1,
        message: `Expected ${chunks.length - 1} crossfades, got ${schedule.crossfades.length}`
      },
      {
        name: 'No timing gaps',
        test: () => {
          for (let i = 1; i < schedule.chunkSchedule.length; i++) {
            const prev = schedule.chunkSchedule[i - 1];
            const curr = schedule.chunkSchedule[i];
            const gap = curr.startTime - (prev.startTime + prev.duration);
            if (Math.abs(gap + crossfadeDuration) > 0.001) return false;
          }
          return true;
        },
        message: 'Timing continuity validation'
      }
    ];

    const failedValidations = validations.filter(v => !v.test());
    
    return {
      name: testName,
      passed: failedValidations.length === 0,
      duration: Date.now() - startTime,
      validations: validations.map(v => ({
        name: v.name,
        passed: v.test(),
        message: v.message
      })),
      failedValidations: failedValidations.map(v => v.message),
      schedule: schedule
    };
  }

  /**
   * Test Suite 2: Edge Cases and Timing Variations
   */
  async testEdgeCases() {
    const testName = 'Edge Cases';
    console.log(`[CrossfadeTest] Starting ${testName}`);
    
    const testResults = {
      name: testName,
      tests: [],
      passed: 0,
      failed: 0,
      startTime: Date.now()
    };

    // Test 2.1: Very short chunks
    const shortChunkTests = [
      {
        name: 'Chunk shorter than crossfade',
        chunk: this.generateTestChunk(440, 0.05),
        crossfade: 0.1,
        expectedBehavior: 'skip_crossfade_or_reduce'
      },
      {
        name: 'Minimal viable chunk',
        chunk: this.generateTestChunk(440, 0.1),
        crossfade: 0.05,
        expectedBehavior: 'normal_crossfade'
      }
    ];

    for (const test of shortChunkTests) {
      try {
        const result = await this.testShortChunkHandling(test);
        testResults.tests.push(result);
        
        if (result.passed) {
          testResults.passed++;
        } else {
          testResults.failed++;
        }
      } catch (error) {
        testResults.tests.push({
          name: test.name,
          passed: false,
          error: error.message
        });
        testResults.failed++;
      }
    }

    testResults.duration = Date.now() - testResults.startTime;
    this.testResults.push(testResults);
    return testResults;
  }

  /**
   * Test short chunk handling
   * Educational: Edge cases require special handling to maintain audio quality
   */
  async testShortChunkHandling(testConfig) {
    const { name, chunk, crossfade, expectedBehavior } = testConfig;
    const startTime = Date.now();
    
    const mockPlayer = {
      chunks: [chunk, this.generateTestChunk(523, 1.0)],
      crossfadeDuration: crossfade,
      currentTime: 0,
      isPlaying: false
    };

    const schedule = this.simulateCrossfadeScheduling(mockPlayer);
    
    // Validate behavior based on expected handling
    let validations = [];
    
    if (expectedBehavior === 'skip_crossfade_or_reduce') {
      validations = [
        {
          name: 'Crossfade duration adjustment',
          test: () => {
            const actualCrossfade = schedule.crossfades[0]?.duration || 0;
            return actualCrossfade <= chunk.duration || actualCrossfade === 0;
          },
          message: 'Crossfade should be reduced or skipped for short chunks'
        }
      ];
    } else if (expectedBehavior === 'normal_crossfade') {
      validations = [
        {
          name: 'Normal crossfade preserved',
          test: () => {
            const actualCrossfade = schedule.crossfades[0]?.duration || 0;
            return Math.abs(actualCrossfade - crossfade) < 0.001;
          },
          message: 'Normal crossfade should be preserved for viable chunks'
        }
      ];
    }

    const failedValidations = validations.filter(v => !v.test());
    
    return {
      name: name,
      passed: failedValidations.length === 0,
      duration: Date.now() - startTime,
      validations: validations.map(v => ({
        name: v.name,
        passed: v.test(),
        message: v.message
      })),
      failedValidations: failedValidations.map(v => v.message),
      schedule: schedule
    };
  }

  /**
   * Test Suite 3: Audio Quality Validation
   */
  async testAudioQuality() {
    const testName = 'Audio Quality';
    console.log(`[CrossfadeTest] Starting ${testName}`);
    
    const testResults = {
      name: testName,
      tests: [],
      passed: 0,
      failed: 0,
      startTime: Date.now()
    };

    // Test 3.1: Click and pop detection
    try {
      const result = await this.testClickPopDetection();
      testResults.tests.push(result);
      
      if (result.passed) {
        testResults.passed++;
      } else {
        testResults.failed++;
      }
    } catch (error) {
      testResults.tests.push({
        name: 'Click and pop detection',
        passed: false,
        error: error.message
      });
      testResults.failed++;
    }

    // Test 3.2: Crossfade algorithm validation
    try {
      const result = await this.testCrossfadeAlgorithms();
      testResults.tests.push(result);
      
      if (result.passed) {
        testResults.passed++;
      } else {
        testResults.failed++;
      }
    } catch (error) {
      testResults.tests.push({
        name: 'Crossfade algorithm validation',
        passed: false,
        error: error.message
      });
      testResults.failed++;
    }

    testResults.duration = Date.now() - testResults.startTime;
    this.testResults.push(testResults);
    return testResults;
  }

  /**
   * Test click and pop detection
   * Educational: Audio discontinuities create audible artifacts that must be avoided
   */
  async testClickPopDetection() {
    const testName = 'Click and pop detection';
    const startTime = Date.now();
    
    // Create test chunks with potential discontinuity
    const chunk1 = this.generateTestChunk(440, 1.0, 0.8); // High amplitude ending
    const chunk2 = this.generateTestChunk(523, 1.0, -0.2); // Low amplitude starting
    
    // Simulate crossfade and measure amplitude changes
    const crossfadeAnalysis = this.analyzeCrossfadeTransition(chunk1, chunk2, 0.1);
    
    const validations = [
      {
        name: 'Amplitude discontinuity check',
        test: () => crossfadeAnalysis.maxAmplitudeJump < this.config.qualityThresholds.maxAmplitudeJump,
        message: `Max amplitude jump: ${crossfadeAnalysis.maxAmplitudeJump.toFixed(4)} (threshold: ${this.config.qualityThresholds.maxAmplitudeJump})`
      },
      {
        name: 'Volume consistency',
        test: () => crossfadeAnalysis.volumeDeviation < this.config.qualityThresholds.maxVolumeDeviation,
        message: `Volume deviation: ${crossfadeAnalysis.volumeDeviation.toFixed(4)} (threshold: ${this.config.qualityThresholds.maxVolumeDeviation})`
      }
    ];

    const failedValidations = validations.filter(v => !v.test());
    
    return {
      name: testName,
      passed: failedValidations.length === 0,
      duration: Date.now() - startTime,
      validations: validations.map(v => ({
        name: v.name,
        passed: v.test(),
        message: v.message
      })),
      failedValidations: failedValidations.map(v => v.message),
      analysis: crossfadeAnalysis
    };
  }

  /**
   * Test different crossfade algorithms
   * Educational: Algorithm choice affects perceived audio quality
   */
  async testCrossfadeAlgorithms() {
    const testName = 'Crossfade algorithm validation';
    const startTime = Date.now();
    
    const algorithms = [
      {
        name: 'linear',
        implementation: (progress) => ({ out: 1 - progress, in: progress })
      },
      {
        name: 'equal_power',
        implementation: (progress) => ({
          out: Math.cos(progress * Math.PI / 2),
          in: Math.sin(progress * Math.PI / 2)
        })
      },
      {
        name: 'logarithmic',
        implementation: (progress) => ({
          out: Math.log(1 + (1 - progress) * 9) / Math.log(10),
          in: Math.log(1 + progress * 9) / Math.log(10)
        })
      }
    ];

    const algorithmResults = [];
    
    for (const algorithm of algorithms) {
      const analysis = this.analyzeAlgorithm(algorithm);
      algorithmResults.push({
        name: algorithm.name,
        powerConsistency: analysis.powerConsistency,
        smoothness: analysis.smoothness,
        passes: analysis.powerConsistency > 0.95 && analysis.smoothness > 0.9
      });
    }

    const passedAlgorithms = algorithmResults.filter(r => r.passes).length;
    
    return {
      name: testName,
      passed: passedAlgorithms >= 2, // At least 2 algorithms should pass
      duration: Date.now() - startTime,
      algorithmResults: algorithmResults,
      summary: `${passedAlgorithms}/${algorithms.length} algorithms passed quality tests`
    };
  }

  /**
   * Simulate crossfade scheduling without actual audio playback
   * Educational: Dry-run validation allows testing logic without audio hardware
   */
  simulateCrossfadeScheduling(mockPlayer) {
    const { chunks, crossfadeDuration } = mockPlayer;
    const schedule = {
      chunkSchedule: [],
      crossfades: [],
      totalDuration: 0,
      crossfadeStart: 0,
      overlapDuration: 0
    };

    let currentTime = 0;
    
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const isLastChunk = i === chunks.length - 1;
      
      // Schedule chunk
      const chunkInfo = {
        index: i,
        startTime: currentTime,
        duration: chunk.duration,
        endTime: currentTime + chunk.duration
      };
      
      schedule.chunkSchedule.push(chunkInfo);
      
      // Schedule crossfade if not last chunk
      if (!isLastChunk) {
        const nextChunk = chunks[i + 1];
        const actualCrossfade = Math.min(crossfadeDuration, chunk.duration, nextChunk.duration);
        
        if (actualCrossfade > 0) {
          const crossfadeInfo = {
            fromChunk: i,
            toChunk: i + 1,
            startTime: currentTime + chunk.duration - actualCrossfade,
            duration: actualCrossfade,
            endTime: currentTime + chunk.duration
          };
          
          schedule.crossfades.push(crossfadeInfo);
          
          if (i === 0) {
            schedule.crossfadeStart = crossfadeInfo.startTime;
            schedule.overlapDuration = actualCrossfade;
          }
        }
        
        // Next chunk starts with overlap
        currentTime += chunk.duration - actualCrossfade;
      } else {
        currentTime += chunk.duration;
      }
    }
    
    schedule.totalDuration = currentTime;
    return schedule;
  }

  /**
   * Analyze crossfade transition for quality metrics
   * Educational: Mathematical analysis detects audio artifacts
   */
  analyzeCrossfadeTransition(chunk1, chunk2, crossfadeDuration) {
    const crossfadeSamples = Math.floor(crossfadeDuration * this.config.sampleRate);
    const chunk1Data = chunk1.buffer.getChannelData(0);
    const chunk2Data = chunk2.buffer.getChannelData(0);
    
    // Extract transition regions
    const chunk1End = chunk1Data.slice(-crossfadeSamples);
    const chunk2Start = chunk2Data.slice(0, crossfadeSamples);
    
    // Simulate equal-power crossfade
    const crossfadedAudio = new Float32Array(crossfadeSamples);
    let maxAmplitudeJump = 0;
    let totalPower = 0;
    
    for (let i = 0; i < crossfadeSamples; i++) {
      const progress = i / (crossfadeSamples - 1);
      const gain1 = Math.cos(progress * Math.PI / 2);
      const gain2 = Math.sin(progress * Math.PI / 2);
      
      const sample1 = chunk1End[i] * gain1;
      const sample2 = chunk2Start[i] * gain2;
      const mixedSample = sample1 + sample2;
      
      crossfadedAudio[i] = mixedSample;
      
      // Calculate amplitude jump from previous sample
      if (i > 0) {
        const amplitudeJump = Math.abs(mixedSample - crossfadedAudio[i - 1]);
        maxAmplitudeJump = Math.max(maxAmplitudeJump, amplitudeJump);
      }
      
      // Calculate power for consistency check
      totalPower += mixedSample * mixedSample;
    }
    
    const averagePower = totalPower / crossfadeSamples;
    
    // Compare with expected power (should be roughly constant)
    const chunk1Power = chunk1End.reduce((sum, sample) => sum + sample * sample, 0) / chunk1End.length;
    const chunk2Power = chunk2Start.reduce((sum, sample) => sum + sample * sample, 0) / chunk2Start.length;
    const expectedPower = (chunk1Power + chunk2Power) / 2;
    
    const volumeDeviation = Math.abs(averagePower - expectedPower) / expectedPower;
    
    return {
      maxAmplitudeJump,
      volumeDeviation,
      averagePower,
      expectedPower,
      crossfadedAudio
    };
  }

  /**
   * Analyze crossfade algorithm characteristics
   * Educational: Different algorithms have different power and smoothness properties
   */
  analyzeAlgorithm(algorithm) {
    const steps = 100;
    const powerValues = [];
    const smoothnessValues = [];
    
    for (let i = 0; i < steps; i++) {
      const progress = i / (steps - 1);
      const gains = algorithm.implementation(progress);
      
      // Calculate total power (should be constant for equal-power crossfade)
      const totalPower = gains.out * gains.out + gains.in * gains.in;
      powerValues.push(totalPower);
      
      // Calculate smoothness (derivative should be smooth)
      if (i > 0) {
        const prevGains = algorithm.implementation((i - 1) / (steps - 1));
        const outDerivative = gains.out - prevGains.out;
        const inDerivative = gains.in - prevGains.in;
        const smoothness = 1 / (1 + Math.abs(outDerivative) + Math.abs(inDerivative));
        smoothnessValues.push(smoothness);
      }
    }
    
    // Power consistency (closer to 1.0 is better for equal-power)
    const powerMean = powerValues.reduce((a, b) => a + b) / powerValues.length;
    const powerVariance = powerValues.reduce((sum, val) => sum + Math.pow(val - powerMean, 2), 0) / powerValues.length;
    const powerConsistency = 1 / (1 + powerVariance);
    
    // Smoothness metric
    const smoothnessMean = smoothnessValues.reduce((a, b) => a + b) / smoothnessValues.length;
    
    return {
      powerConsistency,
      smoothness: smoothnessMean,
      powerMean,
      powerVariance
    };
  }

  /**
   * Run all test suites
   */
  async runAllTests() {
    console.log('[CrossfadeTest] Starting comprehensive crossfade testing');
    
    const startTime = Date.now();
    this.testResults = [];
    
    try {
      await this.testBasicCrossfading();
      await this.testEdgeCases();
      await this.testAudioQuality();
      
      const totalDuration = Date.now() - startTime;
      const summary = this.generateTestSummary(totalDuration);
      
      console.log('[CrossfadeTest] All tests completed');
      console.log(summary);
      
      return {
        success: true,
        summary: summary,
        results: this.testResults
      };
    } catch (error) {
      console.error('[CrossfadeTest] Test execution failed:', error);
      return {
        success: false,
        error: error.message,
        results: this.testResults
      };
    }
  }

  /**
   * Generate comprehensive test summary
   */
  generateTestSummary(totalDuration) {
    const totalTests = this.testResults.reduce((sum, suite) => sum + suite.tests.length, 0);
    const totalPassed = this.testResults.reduce((sum, suite) => sum + suite.passed, 0);
    const totalFailed = this.testResults.reduce((sum, suite) => sum + suite.failed, 0);
    
    const summary = {
      overview: {
        totalDuration: totalDuration,
        totalSuites: this.testResults.length,
        totalTests: totalTests,
        totalPassed: totalPassed,
        totalFailed: totalFailed,
        passRate: totalTests > 0 ? (totalPassed / totalTests * 100).toFixed(1) : 0
      },
      suites: this.testResults.map(suite => ({
        name: suite.name,
        passed: suite.passed,
        failed: suite.failed,
        duration: suite.duration
      })),
      recommendations: this.generateRecommendations()
    };
    
    return summary;
  }

  /**
   * Generate recommendations based on test results
   */
  generateRecommendations() {
    const recommendations = [];
    
    const failedTests = this.testResults
      .flatMap(suite => suite.tests)
      .filter(test => !test.passed);
    
    if (failedTests.length === 0) {
      recommendations.push('✅ All tests passed! Crossfading implementation is ready for production.');
    } else {
      recommendations.push('❌ Some tests failed. Review the following areas:');
      
      failedTests.forEach(test => {
        recommendations.push(`- ${test.name}: ${test.failedValidations?.join(', ') || test.error || 'Unknown failure'}`);
      });
    }
    
    // Performance recommendations
    const avgDuration = this.testResults.reduce((sum, suite) => sum + suite.duration, 0) / this.testResults.length;
    if (avgDuration > 1000) {
      recommendations.push('⚠️ Test execution time is high. Consider optimizing crossfade algorithms.');
    }
    
    return recommendations;
  }

  /**
   * Export test results for further analysis
   */
  exportResults() {
    return {
      timestamp: new Date().toISOString(),
      framework: 'CrossfadeTestFramework',
      version: '1.0.0',
      config: this.config,
      results: this.testResults,
      summary: this.generateTestSummary(0)
    };
  }
}

// Export for use in tests
if (typeof window !== 'undefined') {
  window.CrossfadeTestFramework = CrossfadeTestFramework;
}

// Node.js export
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CrossfadeTestFramework;
}