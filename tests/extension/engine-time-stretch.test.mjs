// time-stretch.js: speeding speech up without changing its pitch, and
// without losing the start of a sound (D-012).
import { timeStretch, speedUpSegment } from '../../extension/js/engine/time-stretch.js';
const ok = (c, label) => console.log(`${c ? 'OK  ' : 'FAIL'} ${label}`);
const R = 24000;
const tone = (secs, hz, from = 0) => Float32Array.from({ length: Math.round(secs * R) }, (_, i) => i / R < from ? 0 : 0.5 * Math.sin(2 * Math.PI * hz * i / R));
const crossings = (x) => { let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) n++; return n; };
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };

for (const rate of [1.25, 1.75, 2, 3]) {
  const x = tone(2, 200);
  const y = timeStretch(x, rate, R);
  ok(Math.abs(y.length - x.length / rate) <= 1, `${rate}x: the audio is ${rate} times shorter (${(y.length / R).toFixed(3)} s from 2 s)`);
  const hz = crossings(y.subarray(1200, y.length - 1200)) / 2 / ((y.length - 2400) / R);
  ok(Math.abs(hz - 200) < 4, `${rate}x: the pitch stays at 200 Hz (${hz.toFixed(1)} Hz)`);
  ok(Math.abs(rms(y, 1200, y.length - 1200) - rms(x, 1200, x.length - 1200)) < 0.03, `${rate}x: the loudness stays the same`);
}

// A sound that starts after silence, like a sentence after its lead-in
{
  const x = tone(1.5, 180, 0.3);
  const rate = 1.75;
  const y = timeStretch(x, rate, R);
  const at = Math.round(0.3 / rate * R);                 // where the sound should start now
  ok(rms(y, at - 480, at - 240) < 0.01, 'the silence before a sound stays silent');
  ok(rms(y, at + 240, at + 720) > 0.3, 'the sound is at full level within 10 ms of where it should start');
}

ok(timeStretch(Float32Array.of(0.1, 0.2), 1, R).length === 2, 'speed 1 leaves the audio unchanged');
ok(timeStretch(new Float32Array(100), 2, R).length === 50, 'very short audio is still shortened');

const seg = speedUpSegment({ audio: tone(1, 200), words: [{ text: 'Hi', start: 0.35, end: 0.7 }] }, 1.75, R);
ok(Math.abs(seg.words[0].start - 0.2) < 0.001 && Math.abs(seg.words[0].end - 0.4) < 0.001, 'word times speed up with the audio');
ok(speedUpSegment(seg, 1, R) === seg, 'nothing changes at the model\'s own speed');
