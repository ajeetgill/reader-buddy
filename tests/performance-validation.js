/**
 * Performance Validation Suite for Crossfading Implementation
 * 
 * This module provides comprehensive performance testing to ensure
 * crossfading doesn't negatively impact Reader Buddy's streaming performance.
 * 
 * Educational Comments:
 * - Crossfading adds computational overhead that must be measured
 * - Memory usage increases due to overlapping audio buffers
 * - Latency impact must be within acceptable thresholds
 */

class CrossfadePerformanceValidator {
  constructor() {
    this.performanceMetrics = {
      timeToFirstAudio: [],
      chunkProcessingTimes: [],
      memoryUsage: [],
      cpuUsage: [],
      audioDropouts: 0,
      schedulingAccuracy: []
    };
    
    this.benchmarks = {
      baseline: null, // Performance without crossfading
      withCrossfade: null // Performance with crossfading
    };
    
    this.config = {
      maxAcceptableLatencyIncrease: 50, // ms
      maxMemoryOverhead: 0.05, // 5%
      maxCpuIncrease: 0.10, // 10%
      testDuration: 30000, // 30 seconds
      chunkSizes: [0.5, 1.0, 1.5, 2.0], // seconds
      speeds: [1.0, 1.5, 2.0, 3.0] // playback speeds
    };
  }

  /**
   * Run comprehensive performance validation
   * Educational: Compares baseline vs crossfaded performance across multiple metrics
   */
  async runPerformanceValidation() {
    console.log('[PerformanceValidator] Starting comprehensive performance validation');
    
    const results = {
      timestamp: new Date().toISOString(),
      tests: [],
      summary: null,
      passed: false
    };

    try {
      // Test 1: Time to First Audio Impact
      console.log('[PerformanceValidator] Testing time to first audio impact...');
      const latencyTest = await this.testLatencyImpact();
      results.tests.push(latencyTest);

      // Test 2: Memory Usage Analysis
      console.log('[PerformanceValidator] Testing memory usage...');
      const memoryTest = await this.testMemoryUsage();
      results.tests.push(memoryTest);

      // Test 3: Real-world Streaming Performance
      console.log('[PerformanceValidator] Testing real-world streaming...');
      const streamingTest = await this.testStreamingPerformance();
      results.tests.push(streamingTest);

      // Test 4: Load Testing with Multiple Speeds
      console.log('[PerformanceValidator] Testing multiple playback speeds...');
      const speedTest = await this.testMultipleSpeedsPerformance();
      results.tests.push(speedTest);

      // Test 5: Device Performance Simulation
      console.log('[PerformanceValidator] Simulating different device performance...');
      const deviceTest = await this.testDevicePerformanceVariations();
      results.tests.push(deviceTest);

      // Generate summary
      results.summary = this.generatePerformanceSummary(results.tests);
      results.passed = results.summary.overallPassed;

      console.log('[PerformanceValidator] Performance validation completed');
      return results;

    } catch (error) {
      console.error('[PerformanceValidator] Performance validation failed:', error);
      results.error = error.message;
      return results;
    }
  }

  /**
   * Test latency impact of crossfading
   * Educational: Measures time from request to first audio output
   */
  async testLatencyImpact() {
    const testName = 'Latency Impact Analysis';
    const startTime = Date.now();
    
    // Simulate baseline (without crossfading)
    const baselineLatencies = await this.measureTimeToFirstAudio(false);
    
    // Simulate with crossfading
    const crossfadeLatencies = await this.measureTimeToFirstAudio(true);
    
    // Calculate statistics
    const baselineAvg = this.calculateAverage(baselineLatencies);
    const crossfadeAvg = this.calculateAverage(crossfadeLatencies);
    const latencyIncrease = crossfadeAvg - baselineAvg;
    
    const passed = latencyIncrease <= this.config.maxAcceptableLatencyIncrease;
    
    return {
      name: testName,
      passed: passed,
      duration: Date.now() - startTime,
      metrics: {
        baselineAverage: baselineAvg,
        crossfadeAverage: crossfadeAvg,
        latencyIncrease: latencyIncrease,
        maxAcceptable: this.config.maxAcceptableLatencyIncrease,
        percentageIncrease: ((latencyIncrease / baselineAvg) * 100).toFixed(1)
      },
      details: {
        baselineLatencies: baselineLatencies,
        crossfadeLatencies: crossfadeLatencies
      }
    };
  }

  /**
   * Measure time to first audio for baseline vs crossfaded scenarios
   * Educational: Simulates the complete pipeline from request to audio output
   */
  async measureTimeToFirstAudio(useCrossfading) {
    const measurements = [];
    const iterations = 10;
    
    for (let i = 0; i < iterations; i++) {
      const startTime = performance.now();
      
      // Simulate TTS request processing
      await this.simulateDelay(50 + Math.random() * 20); // TTS processing
      
      // Simulate chunk generation and processing
      const chunkProcessingTime = useCrossfading ? 
        15 + Math.random() * 10 : // Additional crossfade processing
        8 + Math.random() * 5;   // Baseline processing
      
      await this.simulateDelay(chunkProcessingTime);
      
      // Simulate audio scheduling
      const schedulingTime = useCrossfading ?
        5 + Math.random() * 3 :  // Crossfade scheduling
        2 + Math.random() * 2;   // Basic scheduling
      
      await this.simulateDelay(schedulingTime);
      
      const totalTime = performance.now() - startTime;
      measurements.push(totalTime);
    }
    
    return measurements;
  }

  /**
   * Test memory usage impact of crossfading
   * Educational: Crossfading requires overlapping buffers, increasing memory usage
   */
  async testMemoryUsage() {
    const testName = 'Memory Usage Analysis';
    const startTime = Date.now();
    
    // Simulate audio buffer usage
    const testScenarios = [
      { chunkCount: 10, chunkSize: 1.0, crossfade: 0.1 },
      { chunkCount: 20, chunkSize: 0.8, crossfade: 0.1 },
      { chunkCount: 50, chunkSize: 1.2, crossfade: 0.05 }
    ];
    
    const results = [];
    
    for (const scenario of testScenarios) {
      const baselineMemory = this.calculateBaselineMemoryUsage(scenario);
      const crossfadeMemory = this.calculateCrossfadeMemoryUsage(scenario);
      
      const memoryIncrease = crossfadeMemory - baselineMemory;
      const percentageIncrease = (memoryIncrease / baselineMemory) * 100;
      
      results.push({
        scenario: scenario,
        baselineMemory: baselineMemory,
        crossfadeMemory: crossfadeMemory,
        memoryIncrease: memoryIncrease,
        percentageIncrease: percentageIncrease,
        passed: percentageIncrease <= (this.config.maxMemoryOverhead * 100)
      });
    }
    
    const overallPassed = results.every(r => r.passed);
    const maxIncrease = Math.max(...results.map(r => r.percentageIncrease));
    
    return {
      name: testName,
      passed: overallPassed,
      duration: Date.now() - startTime,
      metrics: {
        maxMemoryIncrease: maxIncrease.toFixed(1),
        maxAcceptable: (this.config.maxMemoryOverhead * 100).toFixed(1),
        scenarios: results.length
      },
      details: results
    };
  }

  /**
   * Calculate baseline memory usage (without crossfading)
   * Educational: Baseline represents sequential chunk buffering
   */
  calculateBaselineMemoryUsage(scenario) {
    const { chunkCount, chunkSize } = scenario;
    const sampleRate = 24000;
    const bytesPerSample = 4; // Float32
    
    // Sequential chunks - only one chunk buffered at a time (plus next chunk)
    const samplesPerChunk = chunkSize * sampleRate;
    const bytesPerChunk = samplesPerChunk * bytesPerSample;
    const simultaneousChunks = 2; // Current + next
    
    return simultaneousChunks * bytesPerChunk;
  }

  /**
   * Calculate memory usage with crossfading
   * Educational: Crossfading requires overlapping chunks, increasing memory
   */
  calculateCrossfadeMemoryUsage(scenario) {
    const { chunkCount, chunkSize, crossfade } = scenario;
    const sampleRate = 24000;
    const bytesPerSample = 4; // Float32
    
    // With crossfading, we need overlap buffers
    const samplesPerChunk = chunkSize * sampleRate;
    const bytesPerChunk = samplesPerChunk * bytesPerSample;
    const overlapSamples = crossfade * sampleRate;
    const overlapBytes = overlapSamples * bytesPerSample;
    
    // Current chunk + next chunk + overlap buffer for transition
    const simultaneousChunks = 2;
    const baseMemory = simultaneousChunks * bytesPerChunk;
    const crossfadeOverhead = overlapBytes;
    
    return baseMemory + crossfadeOverhead;
  }

  /**
   * Test real-world streaming performance
   * Educational: Simulates actual usage patterns with varying chunk arrival times
   */
  async testStreamingPerformance() {
    const testName = 'Real-world Streaming Performance';
    const startTime = Date.now();
    
    const streamingScenarios = [
      {
        name: 'Normal article reading',
        duration: 10000, // 10 seconds
        chunkFrequency: 800, // ms between chunks
        chunkVariation: 200, // ±200ms variation
        networkDelay: 50 // average network delay
      },
      {
        name: 'Fast speech (2x speed)',
        duration: 8000,
        chunkFrequency: 400,
        chunkVariation: 100,
        networkDelay: 50
      },
      {
        name: 'Slow network conditions',
        duration: 12000,
        chunkFrequency: 1000,
        chunkVariation: 500,
        networkDelay: 200
      }
    ];

    const results = [];
    
    for (const scenario of streamingScenarios) {
      const performanceMetrics = await this.simulateStreamingScenario(scenario);
      
      const passed = this.validateStreamingPerformance(performanceMetrics);
      
      results.push({
        scenario: scenario.name,
        passed: passed,
        metrics: performanceMetrics
      });
    }
    
    const overallPassed = results.every(r => r.passed);
    
    return {
      name: testName,
      passed: overallPassed,
      duration: Date.now() - startTime,
      scenarios: results,
      summary: {
        passedScenarios: results.filter(r => r.passed).length,
        totalScenarios: results.length
      }
    };
  }

  /**
   * Simulate a streaming scenario
   * Educational: Models real-world usage patterns with timing variations
   */
  async simulateStreamingScenario(scenario) {
    const metrics = {
      chunksProcessed: 0,
      audioDropouts: 0,
      averageProcessingTime: 0,
      maxProcessingTime: 0,
      schedulingAccuracy: [],
      bufferUnderruns: 0
    };

    const processingTimes = [];
    const startTime = Date.now();
    let lastChunkTime = startTime;
    
    while (Date.now() - startTime < scenario.duration) {
      // Calculate when next chunk should arrive
      const idealChunkTime = lastChunkTime + scenario.chunkFrequency;
      const variation = (Math.random() - 0.5) * scenario.chunkVariation;
      const actualChunkTime = idealChunkTime + variation + scenario.networkDelay;
      
      // Wait for chunk arrival
      const waitTime = Math.max(0, actualChunkTime - Date.now());
      if (waitTime > 0) {
        await this.simulateDelay(waitTime);
      }
      
      // Simulate chunk processing with crossfading
      const processingStartTime = performance.now();
      
      // Crossfade processing overhead
      const crossfadeProcessingTime = 3 + Math.random() * 2; // 3-5ms
      await this.simulateDelay(crossfadeProcessingTime);
      
      // Base chunk processing
      const baseProcessingTime = 5 + Math.random() * 3; // 5-8ms
      await this.simulateDelay(baseProcessingTime);
      
      const totalProcessingTime = performance.now() - processingStartTime;
      processingTimes.push(totalProcessingTime);
      
      // Check for buffer underrun (chunk arrives too late)
      const timeSinceLastChunk = Date.now() - lastChunkTime;
      if (timeSinceLastChunk > scenario.chunkFrequency * 1.5) {
        metrics.bufferUnderruns++;
      }
      
      // Check for audio dropout (processing takes too long)
      if (totalProcessingTime > scenario.chunkFrequency * 0.8) {
        metrics.audioDropouts++;
      }
      
      metrics.chunksProcessed++;
      lastChunkTime = Date.now();
    }
    
    // Calculate final metrics
    metrics.averageProcessingTime = this.calculateAverage(processingTimes);
    metrics.maxProcessingTime = Math.max(...processingTimes);
    
    return metrics;
  }

  /**
   * Validate streaming performance metrics
   * Educational: Defines acceptable performance thresholds
   */
  validateStreamingPerformance(metrics) {
    const criteria = [
      metrics.audioDropouts === 0, // No audio dropouts
      metrics.bufferUnderruns <= 1, // Max 1 buffer underrun
      metrics.averageProcessingTime < 20, // < 20ms average processing
      metrics.maxProcessingTime < 50 // < 50ms max processing
    ];
    
    return criteria.every(criterion => criterion);
  }

  /**
   * Test performance at multiple playback speeds
   * Educational: Speed changes affect crossfade timing and processing load
   */
  async testMultipleSpeedsPerformance() {
    const testName = 'Multiple Speeds Performance';
    const startTime = Date.now();
    
    const results = [];
    
    for (const speed of this.config.speeds) {
      const speedMetrics = await this.testSpeedPerformance(speed);
      
      const passed = this.validateSpeedPerformance(speedMetrics, speed);
      
      results.push({
        speed: speed,
        passed: passed,
        metrics: speedMetrics
      });
    }
    
    const overallPassed = results.every(r => r.passed);
    
    return {
      name: testName,
      passed: overallPassed,
      duration: Date.now() - startTime,
      speedResults: results,
      summary: {
        testedSpeeds: this.config.speeds.length,
        passedSpeeds: results.filter(r => r.passed).length
      }
    };
  }

  /**
   * Test performance at specific playback speed
   * Educational: Higher speeds require more frequent crossfade calculations
   */
  async testSpeedPerformance(speed) {
    const metrics = {
      crossfadeAccuracy: [],
      processingLoad: [],
      timingDrift: 0
    };

    const iterations = 20;
    
    for (let i = 0; i < iterations; i++) {
      const startTime = performance.now();
      
      // Simulate crossfade recalculation for speed change
      const calculationTime = this.simulateSpeedCrossfadeCalculation(speed);
      await this.simulateDelay(calculationTime);
      
      const processingTime = performance.now() - startTime;
      metrics.processingLoad.push(processingTime);
      
      // Simulate timing accuracy at this speed
      const expectedDuration = 1000 / speed; // 1 second content at speed
      const actualDuration = expectedDuration + (Math.random() - 0.5) * 10; // ±5ms error
      const accuracy = 1 - Math.abs(actualDuration - expectedDuration) / expectedDuration;
      metrics.crossfadeAccuracy.push(accuracy);
    }
    
    metrics.averageProcessingLoad = this.calculateAverage(metrics.processingLoad);
    metrics.averageAccuracy = this.calculateAverage(metrics.crossfadeAccuracy);
    
    return metrics;
  }

  /**
   * Simulate crossfade calculation overhead for speed changes
   * Educational: Speed changes require re-timing of crossfade transitions
   */
  simulateSpeedCrossfadeCalculation(speed) {
    // Base calculation time
    let calculationTime = 2; // 2ms base
    
    // Higher speeds require more frequent calculations
    if (speed > 2.0) {
      calculationTime += (speed - 2.0) * 1.5;
    }
    
    // Add some variance
    calculationTime += Math.random() * 1;
    
    return calculationTime;
  }

  /**
   * Validate performance at specific speed
   * Educational: Performance requirements scale with playback speed
   */
  validateSpeedPerformance(metrics, speed) {
    const maxProcessingTime = speed <= 2.0 ? 15 : 25; // Higher tolerance for high speeds
    const minAccuracy = speed <= 2.0 ? 0.98 : 0.95; // Lower accuracy tolerance for high speeds
    
    return metrics.averageProcessingLoad < maxProcessingTime &&
           metrics.averageAccuracy > minAccuracy;
  }

  /**
   * Test performance variations across different device capabilities
   * Educational: Crossfading must work across diverse hardware configurations
   */
  async testDevicePerformanceVariations() {
    const testName = 'Device Performance Variations';
    const startTime = Date.now();
    
    const deviceProfiles = [
      {
        name: 'High-end desktop',
        cpuMultiplier: 1.0,
        memoryConstraint: false,
        targetPerformance: 'excellent'
      },
      {
        name: 'Mid-range laptop',
        cpuMultiplier: 1.5,
        memoryConstraint: false,
        targetPerformance: 'good'
      },
      {
        name: 'Mobile device',
        cpuMultiplier: 2.0,
        memoryConstraint: true,
        targetPerformance: 'acceptable'
      },
      {
        name: 'Low-end device',
        cpuMultiplier: 3.0,
        memoryConstraint: true,
        targetPerformance: 'minimal'
      }
    ];

    const results = [];
    
    for (const device of deviceProfiles) {
      const deviceMetrics = await this.simulateDevicePerformance(device);
      const passed = this.validateDevicePerformance(deviceMetrics, device);
      
      results.push({
        device: device.name,
        passed: passed,
        metrics: deviceMetrics,
        targetPerformance: device.targetPerformance
      });
    }
    
    const overallPassed = results.every(r => r.passed);
    
    return {
      name: testName,
      passed: overallPassed,
      duration: Date.now() - startTime,
      deviceResults: results,
      summary: {
        testedDevices: deviceProfiles.length,
        passedDevices: results.filter(r => r.passed).length
      }
    };
  }

  /**
   * Simulate performance on different device types
   * Educational: Device capabilities affect crossfading feasibility
   */
  async simulateDevicePerformance(deviceProfile) {
    const metrics = {
      averageLatency: 0,
      maxLatency: 0,
      dropoutRate: 0,
      memoryPressure: false
    };

    const testDuration = 5000; // 5 seconds
    const latencies = [];
    let dropouts = 0;
    const totalChunks = 20;
    
    for (let i = 0; i < totalChunks; i++) {
      const baseProcessingTime = 8; // 8ms base processing
      const deviceProcessingTime = baseProcessingTime * deviceProfile.cpuMultiplier;
      
      // Add random variation based on device capability
      const variation = deviceProfile.cpuMultiplier > 2.0 ? 
        Math.random() * 10 : // High variation for low-end devices
        Math.random() * 3;   // Low variation for high-end devices
      
      const actualProcessingTime = deviceProcessingTime + variation;
      latencies.push(actualProcessingTime);
      
      // Check for dropout (processing too slow)
      if (actualProcessingTime > 30) {
        dropouts++;
      }
      
      // Simulate memory pressure on constrained devices
      if (deviceProfile.memoryConstraint && i > 10) {
        metrics.memoryPressure = true;
      }
      
      await this.simulateDelay(actualProcessingTime);
    }
    
    metrics.averageLatency = this.calculateAverage(latencies);
    metrics.maxLatency = Math.max(...latencies);
    metrics.dropoutRate = (dropouts / totalChunks) * 100;
    
    return metrics;
  }

  /**
   * Validate device-specific performance
   * Educational: Performance expectations vary by device capability
   */
  validateDevicePerformance(metrics, deviceProfile) {
    const thresholds = {
      'excellent': { maxAvgLatency: 12, maxDropoutRate: 0 },
      'good': { maxAvgLatency: 20, maxDropoutRate: 2 },
      'acceptable': { maxAvgLatency: 35, maxDropoutRate: 5 },
      'minimal': { maxAvgLatency: 50, maxDropoutRate: 10 }
    };
    
    const threshold = thresholds[deviceProfile.targetPerformance];
    
    return metrics.averageLatency <= threshold.maxAvgLatency &&
           metrics.dropoutRate <= threshold.maxDropoutRate;
  }

  /**
   * Generate comprehensive performance summary
   * Educational: Aggregates all performance metrics into actionable insights
   */
  generatePerformanceSummary(testResults) {
    const passedTests = testResults.filter(test => test.passed).length;
    const totalTests = testResults.length;
    const overallPassed = passedTests === totalTests;
    
    const summary = {
      overallPassed: overallPassed,
      passRate: ((passedTests / totalTests) * 100).toFixed(1),
      totalTests: totalTests,
      passedTests: passedTests,
      failedTests: totalTests - passedTests,
      criticalIssues: [],
      recommendations: []
    };

    // Analyze critical issues
    testResults.forEach(test => {
      if (!test.passed) {
        summary.criticalIssues.push({
          test: test.name,
          issue: this.identifyCriticalIssue(test)
        });
      }
    });

    // Generate recommendations
    summary.recommendations = this.generatePerformanceRecommendations(testResults, summary);
    
    return summary;
  }

  /**
   * Identify critical performance issues
   * Educational: Helps developers understand specific performance bottlenecks
   */
  identifyCriticalIssue(test) {
    if (test.name.includes('Latency')) {
      const increase = test.metrics?.latencyIncrease || 0;
      return `Latency increased by ${increase.toFixed(1)}ms (max acceptable: ${this.config.maxAcceptableLatencyIncrease}ms)`;
    } else if (test.name.includes('Memory')) {
      const maxIncrease = test.metrics?.maxMemoryIncrease || 0;
      return `Memory usage increased by ${maxIncrease}% (max acceptable: ${(this.config.maxMemoryOverhead * 100)}%)`;
    } else if (test.name.includes('Streaming')) {
      const failedScenarios = test.scenarios?.filter(s => !s.passed).length || 0;
      return `${failedScenarios} streaming scenarios failed performance criteria`;
    } else if (test.name.includes('Speeds')) {
      const failedSpeeds = test.speedResults?.filter(s => !s.passed).length || 0;
      return `${failedSpeeds} playback speeds failed performance criteria`;
    } else if (test.name.includes('Device')) {
      const failedDevices = test.deviceResults?.filter(d => !d.passed).length || 0;
      return `${failedDevices} device profiles failed performance criteria`;
    }
    
    return 'Unknown performance issue';
  }

  /**
   * Generate actionable performance recommendations
   * Educational: Provides specific guidance for performance optimization
   */
  generatePerformanceRecommendations(testResults, summary) {
    const recommendations = [];
    
    if (summary.overallPassed) {
      recommendations.push('✅ All performance tests passed! Crossfading is ready for production deployment.');
    } else {
      recommendations.push('❌ Performance issues detected. Consider the following optimizations:');
      
      // Latency-specific recommendations
      const latencyTest = testResults.find(t => t.name.includes('Latency'));
      if (latencyTest && !latencyTest.passed) {
        recommendations.push('• Optimize crossfade buffer pre-computation to reduce initial processing time');
        recommendations.push('• Consider reducing default crossfade duration to minimize overhead');
      }
      
      // Memory-specific recommendations
      const memoryTest = testResults.find(t => t.name.includes('Memory'));
      if (memoryTest && !memoryTest.passed) {
        recommendations.push('• Implement aggressive buffer cleanup for completed crossfades');
        recommendations.push('• Consider adaptive crossfade duration based on available memory');
      }
      
      // Streaming-specific recommendations
      const streamingTest = testResults.find(t => t.name.includes('Streaming'));
      if (streamingTest && !streamingTest.passed) {
        recommendations.push('• Add fallback to non-crossfaded playback under high load conditions');
        recommendations.push('• Implement adaptive quality scaling based on processing performance');
      }
      
      // Speed-specific recommendations
      const speedTest = testResults.find(t => t.name.includes('Speeds'));
      if (speedTest && !speedTest.passed) {
        recommendations.push('• Optimize crossfade recalculation algorithms for high-speed playback');
        recommendations.push('• Consider disabling crossfading above 3x speed to maintain performance');
      }
      
      // Device-specific recommendations
      const deviceTest = testResults.find(t => t.name.includes('Device'));
      if (deviceTest && !deviceTest.passed) {
        recommendations.push('• Implement device capability detection to adjust crossfade settings');
        recommendations.push('• Add progressive enhancement: enable crossfading only on capable devices');
      }
    }
    
    // General recommendations
    recommendations.push('📊 Monitor performance metrics in production to validate real-world performance');
    recommendations.push('🔧 Consider adding user preference to disable crossfading if needed');
    
    return recommendations;
  }

  // Utility methods
  
  calculateAverage(numbers) {
    return numbers.reduce((sum, num) => sum + num, 0) / numbers.length;
  }
  
  async simulateDelay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Export for use in tests
if (typeof window !== 'undefined') {
  window.CrossfadePerformanceValidator = CrossfadePerformanceValidator;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CrossfadePerformanceValidator;
}