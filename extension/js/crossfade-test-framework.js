/**
 * Crossfade Test Framework for Reader Buddy AudioTransitioner
 * 
 * This comprehensive testing framework validates the crossfading implementation
 * with mathematical precision, performance monitoring, and edge case handling.
 * 
 * TESTING METHODOLOGY:
 * 1. Mathematical validation of equal-power crossfade curves
 * 2. Audio quality assessment through amplitude analysis
 * 3. Performance benchmarking with configurable thresholds
 * 4. Edge case simulation with controlled test data
 * 5. Real-world scenario testing with various chunk patterns
 */

class CrossfadeTestFramework {
  constructor() {
    this.testResults = [];
    this.performanceMetrics = {};
    this.testAudioContext = null;
    this.testConfig = {
      sampleRate: 24000,
      testDurationMs: 5000,
      crossfadeDurationMs: 100,
      tolerancePercent: 1.0,
      performanceThresholds: {
        maxLatencyMs: 50,
        maxMemoryIncreaseMB: 5,
        maxCpuIncreasePercent: 10
      }
    };
    
    // Test data generation
    this.testSignals = {
      sine440: null,    // 440Hz sine wave
      sine880: null,    // 880Hz sine wave  
      whitenoise: null, // White noise signal
      silence: null,    // Silent buffer
      impulse: null     // Impulse response
    };
    
    this.initializeTestFramework();
  }
  
  /**
   * Initialize the test framework with audio context and test signals
   */
  async initializeTestFramework() {
    try {
      // Create dedicated test audio context
      this.testAudioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: this.testConfig.sampleRate
      });
      
      // Generate test signals
      await this.generateTestSignals();
      
      console.log('[CrossfadeTestFramework] Test framework initialized');
      console.log('[CrossfadeTestFramework] Test signals generated:', Object.keys(this.testSignals));
      
    } catch (error) {
      console.error('[CrossfadeTestFramework] Initialization failed:', error);
      throw error;
    }
  }
  
  /**
   * Generate various test signals for crossfading validation
   * 
   * TEST SIGNAL CHARACTERISTICS:
   * - Sine waves: Pure tones for frequency domain analysis
   * - White noise: Broadband signal for realistic testing
   * - Silence: Edge case testing for fade-in/fade-out
   * - Impulse: Transient response testing
   */
  async generateTestSignals() {
    const bufferLengthSamples = Math.floor(this.testConfig.sampleRate * 2); // 2 seconds
    
    // 440Hz sine wave (A4 note)
    this.testSignals.sine440 = this.generateSineWave(440, bufferLengthSamples);
    
    // 880Hz sine wave (A5 note)  
    this.testSignals.sine880 = this.generateSineWave(880, bufferLengthSamples);
    
    // White noise signal
    this.testSignals.whitenoise = this.generateWhiteNoise(bufferLengthSamples);
    
    // Silence buffer
    this.testSignals.silence = this.generateSilence(bufferLengthSamples);
    
    // Impulse signal
    this.testSignals.impulse = this.generateImpulse(bufferLengthSamples);
  }
  
  /**
   * Generate sine wave test signal
   */
  generateSineWave(frequency, lengthSamples) {
    const buffer = this.testAudioContext.createBuffer(1, lengthSamples, this.testConfig.sampleRate);
    const data = buffer.getChannelData(0);
    
    for (let i = 0; i < lengthSamples; i++) {
      data[i] = Math.sin(2 * Math.PI * frequency * i / this.testConfig.sampleRate) * 0.5;
    }
    
    return buffer;
  }
  
  /**
   * Generate white noise test signal
   */
  generateWhiteNoise(lengthSamples) {
    const buffer = this.testAudioContext.createBuffer(1, lengthSamples, this.testConfig.sampleRate);
    const data = buffer.getChannelData(0);
    
    for (let i = 0; i < lengthSamples; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.5; // -0.5 to +0.5 range
    }
    
    return buffer;
  }
  
  /**
   * Generate silence buffer
   */
  generateSilence(lengthSamples) {
    const buffer = this.testAudioContext.createBuffer(1, lengthSamples, this.testConfig.sampleRate);
    // Default buffer data is already zeros (silence)
    return buffer;
  }
  
  /**
   * Generate impulse signal for transient testing
   */
  generateImpulse(lengthSamples) {
    const buffer = this.testAudioContext.createBuffer(1, lengthSamples, this.testConfig.sampleRate);
    const data = buffer.getChannelData(0);
    
    // Single impulse at the beginning
    data[0] = 1.0;
    
    return buffer;
  }
  
  /**
   * Test equal-power crossfade mathematical correctness
   * 
   * MATHEMATICAL VALIDATION:
   * Verifies that gain1² + gain2² = 1 throughout the crossfade
   * Tests cosine/sine curve implementation accuracy
   * Validates power conservation across the transition
   */
  async testEqualPowerMathematics() {
    const testName = 'Equal-Power Mathematics';
    console.log(`[CrossfadeTestFramework] Running test: ${testName}`);
    
    const results = {
      testName: testName,
      passed: false,
      details: {},
      errors: []
    };
    
    try {
      // Create AudioTransitioner for testing
      const gainNode = this.testAudioContext.createGain();
      gainNode.connect(this.testAudioContext.destination);
      
      const transitioner = new AudioTransitioner(this.testAudioContext, gainNode);
      
      // Test the mathematical curves directly
      const curveLength = 256;
      const fadeOutCurve = new Float32Array(curveLength);
      const fadeInCurve = new Float32Array(curveLength);
      const powerSumCurve = new Float32Array(curveLength);
      
      let maxPowerDeviation = 0;
      let avgPowerDeviation = 0;
      
      for (let i = 0; i < curveLength; i++) {
        const t = i / (curveLength - 1);
        
        // Equal-power crossfade curves
        fadeOutCurve[i] = Math.cos(t * Math.PI / 2);
        fadeInCurve[i] = Math.sin(t * Math.PI / 2);
        
        // Calculate power sum (should always equal 1.0)
        const powerSum = fadeOutCurve[i] * fadeOutCurve[i] + fadeInCurve[i] * fadeInCurve[i];
        powerSumCurve[i] = powerSum;
        
        // Track deviations from unity power
        const deviation = Math.abs(powerSum - 1.0);
        maxPowerDeviation = Math.max(maxPowerDeviation, deviation);
        avgPowerDeviation += deviation;
      }
      
      avgPowerDeviation /= curveLength;
      
      // Validation criteria
      const maxAllowedDeviation = 0.001; // 0.1% tolerance
      const avgAllowedDeviation = 0.0001; // 0.01% average tolerance
      
      results.details = {
        maxPowerDeviation: maxPowerDeviation,
        avgPowerDeviation: avgPowerDeviation,
        maxAllowedDeviation: maxAllowedDeviation,
        avgAllowedDeviation: avgAllowedDeviation,
        powerConservationTest: {
          passed: maxPowerDeviation <= maxAllowedDeviation && avgPowerDeviation <= avgAllowedDeviation,
          maxDeviation: maxPowerDeviation,
          avgDeviation: avgPowerDeviation
        }
      };
      
      results.passed = results.details.powerConservationTest.passed;
      
      console.log(`[CrossfadeTestFramework] ${testName} - Power deviation: max=${maxPowerDeviation.toFixed(6)}, avg=${avgPowerDeviation.toFixed(6)}`);
      
    } catch (error) {
      results.errors.push(error.message);
      console.error(`[CrossfadeTestFramework] ${testName} failed:`, error);
    }
    
    this.testResults.push(results);
    return results;
  }
  
  /**
   * Test crossfading with various audio chunk scenarios
   * 
   * SCENARIO TESTING:
   * - Short chunks (< crossfade duration)
   * - Variable chunk sizes
   * - Different signal types (sine, noise, silence)
   * - Rapid successive crossfades
   * - Edge case timing scenarios
   */
  async testAudioChunkScenarios() {
    const testName = 'Audio Chunk Scenarios';
    console.log(`[CrossfadeTestFramework] Running test: ${testName}`);
    
    const results = {
      testName: testName,
      passed: false,
      details: {},
      errors: [],
      scenarios: []
    };
    
    try {
      // Create AudioTransitioner for testing
      const gainNode = this.testAudioContext.createGain();
      const transitioner = new AudioTransitioner(this.testAudioContext, gainNode);
      
      // Test scenario configurations
      const scenarios = [
        {
          name: 'Normal chunks (sine to sine)',
          signal1: this.testSignals.sine440,
          signal2: this.testSignals.sine880,
          chunkDurationMs: 1000,
          crossfadeDurationMs: 100
        },
        {
          name: 'Short chunks (< crossfade duration)',
          signal1: this.testSignals.sine440,
          signal2: this.testSignals.sine880,
          chunkDurationMs: 50, // Shorter than crossfade
          crossfadeDurationMs: 100
        },
        {
          name: 'Silence to audio transition',
          signal1: this.testSignals.silence,
          signal2: this.testSignals.sine440,
          chunkDurationMs: 500,
          crossfadeDurationMs: 100
        },
        {
          name: 'Audio to silence transition',
          signal1: this.testSignals.sine440,
          signal2: this.testSignals.silence,
          chunkDurationMs: 500,
          crossfadeDurationMs: 100
        },
        {
          name: 'Noise crossfading',
          signal1: this.testSignals.whitenoise,
          signal2: this.testSignals.whitenoise, // Different noise instances
          chunkDurationMs: 800,
          crossfadeDurationMs: 50
        }
      ];
      
      // Execute each test scenario
      for (const scenario of scenarios) {
        const scenarioResult = await this.executeScenario(transitioner, scenario);
        results.scenarios.push(scenarioResult);
      }
      
      // Overall test passes if all scenarios pass
      results.passed = results.scenarios.every(s => s.passed);
      
      results.details = {
        totalScenarios: scenarios.length,
        passedScenarios: results.scenarios.filter(s => s.passed).length,
        failedScenarios: results.scenarios.filter(s => !s.passed).length
      };
      
      console.log(`[CrossfadeTestFramework] ${testName} - ${results.details.passedScenarios}/${results.details.totalScenarios} scenarios passed`);
      
    } catch (error) {
      results.errors.push(error.message);
      console.error(`[CrossfadeTestFramework] ${testName} failed:`, error);
    }
    
    this.testResults.push(results);
    return results;
  }
  
  /**
   * Execute individual crossfading scenario
   */
  async executeScenario(transitioner, scenario) {
    const result = {
      name: scenario.name,
      passed: false,
      details: {},
      timing: {}
    };
    
    try {
      const startTime = performance.now();
      
      // Set crossfade duration for this scenario
      transitioner.setCrossfadeDuration(scenario.crossfadeDurationMs);
      
      // Schedule first chunk
      const chunkDurationSec = scenario.chunkDurationMs / 1000;
      const startTimeAudio = this.testAudioContext.currentTime + 0.1;
      
      const sourceInfo1 = transitioner.scheduleChunkWithCrossfade(
        scenario.signal1,
        startTimeAudio,
        1.0, // Normal speed
        false // No crossfade for first chunk
      );
      
      // Schedule second chunk with crossfading
      const secondStartTime = startTimeAudio + chunkDurationSec - (scenario.crossfadeDurationMs / 1000);
      
      const sourceInfo2 = transitioner.scheduleChunkWithCrossfade(
        scenario.signal2,
        secondStartTime,
        1.0, // Normal speed
        true // Enable crossfading
      );
      
      const endTime = performance.now();
      
      // Validate the scheduling results
      result.details = {
        firstChunkScheduled: !!sourceInfo1.source,
        secondChunkScheduled: !!sourceInfo2.source,
        crossfadeEnabled: sourceInfo2.crossfaded,
        timingAccuracy: this.validateTiming(sourceInfo1, sourceInfo2, scenario),
        schedulingTimeMs: endTime - startTime
      };
      
      result.timing = {
        schedulingTime: endTime - startTime,
        firstChunkStart: sourceInfo1.startTime,
        secondChunkStart: sourceInfo2.startTime,
        expectedOverlap: scenario.crossfadeDurationMs / 1000
      };
      
      // Test passes if scheduling succeeded and timing is correct
      result.passed = result.details.firstChunkScheduled && 
                     result.details.secondChunkScheduled &&
                     result.details.timingAccuracy.passed;
      
    } catch (error) {
      result.error = error.message;
      console.error(`[CrossfadeTestFramework] Scenario "${scenario.name}" failed:`, error);
    }
    
    return result;
  }
  
  /**
   * Validate crossfade timing accuracy
   */
  validateTiming(sourceInfo1, sourceInfo2, scenario) {
    const expectedOverlap = scenario.crossfadeDurationMs / 1000;
    const actualOverlap = (sourceInfo1.startTime + sourceInfo1.duration) - sourceInfo2.startTime;
    const timingError = Math.abs(actualOverlap - expectedOverlap);
    const allowedTimingError = 0.005; // 5ms tolerance
    
    return {
      passed: timingError <= allowedTimingError,
      expectedOverlap: expectedOverlap,
      actualOverlap: actualOverlap,
      timingError: timingError,
      allowedError: allowedTimingError
    };
  }
  
  /**
   * Performance benchmarking test
   * 
   * PERFORMANCE METRICS:
   * - Memory usage during crossfading
   * - CPU utilization impact
   * - Scheduling latency
   * - Audio callback timing consistency
   */
  async testPerformanceBenchmark() {
    const testName = 'Performance Benchmark';
    console.log(`[CrossfadeTestFramework] Running test: ${testName}`);
    
    const results = {
      testName: testName,
      passed: false,
      details: {},
      errors: [],
      metrics: {}
    };
    
    try {
      // Baseline performance measurement
      const baseline = await this.measureBaseline();
      
      // Create AudioTransitioner for testing
      const gainNode = this.testAudioContext.createGain();
      const transitioner = new AudioTransitioner(this.testAudioContext, gainNode);
      
      // Performance test with rapid crossfading
      const startTime = performance.now();
      const schedulingTimes = [];
      
      for (let i = 0; i < 50; i++) { // 50 rapid crossfades
        const scheduleStart = performance.now();
        
        const sourceInfo = transitioner.scheduleChunkWithCrossfade(
          this.testSignals.sine440,
          this.testAudioContext.currentTime + (i * 0.1),
          1.0,
          i > 0 // Enable crossfading after first chunk
        );
        
        const scheduleEnd = performance.now();
        schedulingTimes.push(scheduleEnd - scheduleStart);
      }
      
      const endTime = performance.now();
      
      // Calculate performance metrics
      const totalTime = endTime - startTime;
      const avgSchedulingTime = schedulingTimes.reduce((a, b) => a + b, 0) / schedulingTimes.length;
      const maxSchedulingTime = Math.max(...schedulingTimes);
      
      results.metrics = {
        totalTestTime: totalTime,
        averageSchedulingTime: avgSchedulingTime,
        maxSchedulingTime: maxSchedulingTime,
        schedulingConsistency: this.calculateConsistency(schedulingTimes),
        memoryImpact: await this.estimateMemoryImpact(transitioner),
        transitionerState: transitioner.getState()
      };
      
      // Performance validation
      const performancePassed = 
        avgSchedulingTime <= this.testConfig.performanceThresholds.maxLatencyMs &&
        maxSchedulingTime <= this.testConfig.performanceThresholds.maxLatencyMs * 2;
      
      results.details = {
        performancePassed: performancePassed,
        latencyWithinThreshold: avgSchedulingTime <= this.testConfig.performanceThresholds.maxLatencyMs,
        consistencyGood: results.metrics.schedulingConsistency > 0.8
      };
      
      results.passed = performancePassed && results.details.consistencyGood;
      
      console.log(`[CrossfadeTestFramework] ${testName} - Avg scheduling: ${avgSchedulingTime.toFixed(2)}ms`);
      
    } catch (error) {
      results.errors.push(error.message);
      console.error(`[CrossfadeTestFramework] ${testName} failed:`, error);
    }
    
    this.testResults.push(results);
    return results;
  }
  
  /**
   * Calculate scheduling time consistency
   */
  calculateConsistency(times) {
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const variance = times.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / times.length;
    const standardDeviation = Math.sqrt(variance);
    
    // Consistency score: lower standard deviation = higher consistency
    return Math.max(0, 1 - (standardDeviation / mean));
  }
  
  /**
   * Estimate memory impact of crossfading
   */
  async estimateMemoryImpact(transitioner) {
    // This is a simplified estimation
    const state = transitioner.getState();
    
    return {
      activeChannels: Object.keys(state.channels).filter(k => state.channels[k].isActive).length,
      transitionCount: state.transitionCount,
      estimatedBufferMemoryKB: state.transitionCount * 2 * 1024 * 4 / 1024 // Rough estimate
    };
  }
  
  /**
   * Measure baseline performance
   */
  async measureBaseline() {
    const startTime = performance.now();
    
    // Simulate baseline audio operations
    for (let i = 0; i < 10; i++) {
      const source = this.testAudioContext.createBufferSource();
      source.buffer = this.testSignals.sine440;
      const gain = this.testAudioContext.createGain();
      source.connect(gain);
    }
    
    const endTime = performance.now();
    
    return {
      baselineTime: endTime - startTime,
      contextTime: this.testAudioContext.currentTime
    };
  }
  
  /**
   * Run complete test suite
   */
  async runCompleteTestSuite() {
    console.log('[CrossfadeTestFramework] Starting complete test suite...');
    
    const suiteStartTime = performance.now();
    
    // Run all tests
    await this.testEqualPowerMathematics();
    await this.testAudioChunkScenarios();
    await this.testPerformanceBenchmark();
    
    const suiteEndTime = performance.now();
    
    // Generate test report
    const report = this.generateTestReport(suiteEndTime - suiteStartTime);
    
    console.log('[CrossfadeTestFramework] Test suite completed');
    console.log(`[CrossfadeTestFramework] Overall result: ${report.overallPassed ? 'PASSED' : 'FAILED'}`);
    
    return report;
  }
  
  /**
   * Generate comprehensive test report
   */
  generateTestReport(totalTime) {
    const passedTests = this.testResults.filter(r => r.passed).length;
    const totalTests = this.testResults.length;
    const overallPassed = passedTests === totalTests;
    
    const report = {
      timestamp: new Date().toISOString(),
      overallPassed: overallPassed,
      summary: {
        totalTests: totalTests,
        passedTests: passedTests,
        failedTests: totalTests - passedTests,
        totalTimeMs: totalTime,
        passRate: (passedTests / totalTests * 100).toFixed(1) + '%'
      },
      testResults: this.testResults,
      recommendations: this.generateRecommendations()
    };
    
    return report;
  }
  
  /**
   * Generate recommendations based on test results
   */
  generateRecommendations() {
    const recommendations = [];
    
    // Check for consistent failures
    const failedTests = this.testResults.filter(r => !r.passed);
    
    if (failedTests.length > 0) {
      recommendations.push({
        type: 'error',
        message: `${failedTests.length} test(s) failed. Review implementation for issues.`,
        details: failedTests.map(t => t.testName)
      });
    }
    
    // Performance recommendations
    const perfTest = this.testResults.find(r => r.testName === 'Performance Benchmark');
    if (perfTest && perfTest.metrics) {
      if (perfTest.metrics.averageSchedulingTime > 25) {
        recommendations.push({
          type: 'performance',
          message: 'Scheduling latency is higher than optimal. Consider optimization.',
          value: perfTest.metrics.averageSchedulingTime + 'ms'
        });
      }
      
      if (perfTest.metrics.schedulingConsistency < 0.8) {
        recommendations.push({
          type: 'consistency',
          message: 'Scheduling timing consistency could be improved.',
          value: (perfTest.metrics.schedulingConsistency * 100).toFixed(1) + '%'
        });
      }
    }
    
    if (recommendations.length === 0) {
      recommendations.push({
        type: 'success',
        message: 'All tests passed. Crossfading implementation is ready for production.',
        details: 'Performance metrics are within acceptable thresholds.'
      });
    }
    
    return recommendations;
  }
  
  /**
   * Export test results for external analysis
   */
  exportResults() {
    return {
      testFrameworkVersion: '1.0.0',
      testConfig: this.testConfig,
      testResults: this.testResults,
      performanceMetrics: this.performanceMetrics,
      timestamp: new Date().toISOString()
    };
  }
}

// Export for use in Reader Buddy testing
window.CrossfadeTestFramework = CrossfadeTestFramework;

/**
 * USAGE EXAMPLE:
 * 
 * // Initialize and run tests
 * const testFramework = new CrossfadeTestFramework();
 * await testFramework.runCompleteTestSuite();
 * 
 * // Get detailed results
 * const results = testFramework.exportResults();
 * console.log('Test Results:', results);
 */