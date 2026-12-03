// The crossfader between audio chunks (audio-transitioner.js).
// Regression: when two chunks lined up well (waveform correlation > 0.7) it
// used `overlapMs`, whose declaration 89cbce8 had deleted, so the read failed
// with "overlapMs is not defined".
const fs = require('fs');
const path = require('path');
const ok = (c, label) => console.log(`${c ? 'OK  ' : 'FAIL'} ${label}`);

const param = () => ({ value: 1, setValueAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {}, linearRampToValueAtTime() {} });
global.window = global;
global.setTimeout = () => 0;   // the crossfader's flag reset timers aren't needed here
const ctx = {
  currentTime: 0, sampleRate: 24000,
  createGain() { return { gain: param(), connect() {}, disconnect() {} }; },
  createBufferSource() { return { playbackRate: { value: 1 }, connect() {}, disconnect() {}, start(t) { this.t = t; }, stop() {} }; }
};
const buffer = (fn, n = 24000) => {
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = fn(i);
  return { sampleRate: 24000, length: n, duration: n / 24000, getChannelData: () => d };
};
eval(fs.readFileSync(path.join(__dirname, '../../extension/js/audio-transitioner.js'), 'utf8') + ';global.AT = AudioTransitioner;');
console.log = ((log) => (...a) => { if (!String(a[0]).startsWith('[AudioTransitioner]')) log(...a); })(console.log);

const t = new AT(ctx, { connect() {} });
const tone = i => Math.sin(2 * Math.PI * 220 * i / 24000);   // the same tone in both chunks: correlation ≈ 1
const silence = () => 0;

let r, err = null;
try { r = t.calculateWSOLATimingAdjustment(buffer(tone), buffer(tone), 24000); } catch (e) { err = e; }
ok(!err, `chunks that line up well are analysed without an error${err ? ` (${err.message})` : ''}`);
ok(r && r.wsolaRecommended && r.correlationQuality > 0.7, 'a well-correlated join is recognised');
ok(r && r.recommendedOverlapMs === 5, 'it recommends the short 5 ms overlap');
ok(r && r.timingAdjustmentMs >= 0 && r.timingAdjustmentMs <= 10, 'the timing adjustment stays within the 10 ms search window');

r = t.calculateWSOLATimingAdjustment(buffer(silence), buffer(silence), 24000);
ok(!r.wsolaRecommended && r.recommendedOverlapMs === t.crossfadeDurationMs, 'silence at a join keeps the normal crossfade');

// Scheduling the second of two well-correlated chunks
err = null;
let info;
try {
  t.scheduleChunkWithWSLOA(buffer(tone), null, 1.0, 1);
  info = t.scheduleChunkWithWSLOA(buffer(tone), buffer(tone), 2.0, 1);
} catch (e) { err = e; }
ok(!err && info, `a well-correlated chunk is scheduled${err ? ` (failed: ${err.message})` : ''}`);
ok(info && info.timingAdjusted === true, 'with the timing adjustment applied');
ok(t.crossfadeDurationMs === 100, 'and the normal crossfade length is restored afterwards');
ok(info && info.source.t <= 2.0 && info.source.t >= 2.0 - 0.005 - 0.010 - 1e-9, 'it starts at most 15 ms early (5 ms overlap + 10 ms alignment)');
