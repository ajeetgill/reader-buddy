// time-stretch.js — make speech faster without raising its pitch (WSOLA).
//
// Kokoro clips the first sounds of every sentence when it is asked to speak
// fast: at 1.75x, speech starts about 0.13 s after the first word should
// (D-012). So the voice speaks at a moderate speed and this speeds the audio
// up the rest of the way.
//
// WSOLA (waveform-similarity overlap-add): the output is built from 30 ms
// Hann-windowed slices of the input, half-overlapped. Each slice is taken
// near where the speed-up says it should come from, nudged by up to 10 ms
// to where it best continues the previous slice, so the waveforms join
// without clicks or a change of pitch.

const FRAME_SECONDS = 0.030;
const TOLERANCE_SECONDS = 0.010;

// x: Float32Array of samples; rate > 1 makes it shorter (2 = twice as fast).
// Returns a new Float32Array of about x.length / rate samples.
export function timeStretch(x, rate, sampleRate = 24000) {
  if (!(rate > 0) || Math.abs(rate - 1) < 1e-3 || x.length === 0) return Float32Array.from(x);
  let N = Math.round(FRAME_SECONDS * sampleRate);
  if (N % 2) N++;
  const hop = N / 2;
  const tol = Math.round(TOLERANCE_SECONDS * sampleRate);
  const outLen = Math.max(1, Math.round(x.length / rate));
  if (x.length < N * 2) return resampleLinear(x, outLen);   // too short to stretch: a few ms at most

  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);   // periodic Hann: halves sum to 1
  const y = new Float32Array(outLen + N);
  const weight = new Float32Array(outLen + N);
  const lastStart = x.length - N;

  let prev = 0;
  for (let k = 0; k * hop < outLen; k++) {
    const target = Math.min(lastStart, Math.round(k * hop * rate));
    let pos = target;
    if (k > 0) {
      const natural = Math.min(lastStart, prev + hop);   // where the previous slice would carry on
      let best = -Infinity;
      const lo = Math.max(0, target - tol), hi = Math.min(lastStart, target + tol);
      for (let p = lo; p <= hi; p += 2) {                 // coarse search, then refine
        let c = 0;
        for (let i = 0; i < N; i += 4) c += x[natural + i] * x[p + i];
        if (c > best) { best = c; pos = p; }
      }
      for (let p = Math.max(lo, pos - 1); p <= Math.min(hi, pos + 1); p++) {
        let c = 0;
        for (let i = 0; i < N; i += 2) c += x[natural + i] * x[p + i];
        if (c > best) { best = c; pos = p; }
      }
      if (best <= 0) pos = target;                         // silence: no shape to follow
    }
    const at = k * hop;
    for (let i = 0; i < N; i++) {
      y[at + i] += x[pos + i] * win[i];
      weight[at + i] += win[i];
    }
    prev = pos;
  }
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) out[i] = weight[i] > 0.1 ? y[i] / weight[i] : x[Math.min(x.length - 1, Math.round(i * rate))];
  return out;
}

function resampleLinear(x, n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i * (x.length - 1) / (n - 1) : 0, a = Math.floor(t), f = t - a;
    out[i] = x[a] * (1 - f) + (x[Math.min(a + 1, x.length - 1)] || 0) * f;
  }
  return out;
}

// A synthesized piece { audio, words } made `rate` times faster; word times scale with it.
export function speedUpSegment(segment, rate, sampleRate = 24000) {
  if (!(rate > 1.001)) return segment;
  const r3 = (t) => Math.round((t / rate) * 1000) / 1000;
  return {
    ...segment,
    audio: timeStretch(segment.audio, rate, sampleRate),
    words: (segment.words || []).map(w => ({ ...w, start: r3(w.start), end: r3(w.end) }))
  };
}
