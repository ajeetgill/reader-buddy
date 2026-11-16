// Built-in voice: word timings from the model's phoneme durations.
// fixtures/engine-kokoro.json holds what the model returned in the browser.
import { readFileSync } from 'fs';
import { spokenSounds, alignWords, estimateWordTimings, voicedSpan, pageWords, sounds } from '../../extension/js/engine/timings.js';
const f = JSON.parse(readFileSync(new URL('../fixtures/engine-kokoro.json', import.meta.url)));
const py = JSON.parse(readFileSync(new URL('../fixtures/engine-chunking.json', import.meta.url)));
const ok = (cond) => cond ? 'OK  ' : 'FAIL';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const timed = (s) => alignWords(s.words, s.wordSounds, spokenSounds(s.tokens, s.durations));
const find = (start) => f.sentences.find(s => s.text.startsWith(start));

// The model's rounded durations add up to the audio it produced (25 ms per step)
const frames = f.sentences.every(s => Math.abs(s.durations.reduce((a, d) => a + Math.max(1, Math.round(d)), 0) * 0.025 - s.audioSeconds) < 0.001);
console.log(ok(frames), 'durations account for the whole audio, to the sample');

let all = true, ordered = true, inside = true, total = 0;
for (const s of f.sentences) {
  const w = timed(s); total += w.length;
  if (!eq(w.map(x => x.text), pageWords(s.text))) all = false;
  if (!w.every((x, i) => x.end >= x.start && (i === 0 || x.start >= w[i - 1].start))) ordered = false;
  if (!w.every(x => x.start >= 0 && x.end <= s.audioSeconds)) inside = false;
}
console.log(ok(all), `every word on the page gets a time (${total} words in ${f.sentences.length} sentences)`);
console.log(ok(ordered && inside), 'times rise through the sentence and stay inside its audio');

const fox = timed(find('The quick brown fox'));
console.log(ok(eq(fox.map(w => [w.text, w.start]), [['The', 0.35], ['quick', 0.425], ['brown', 0.675], ['fox', 1.063], ['jumps', 1.7], ['over', 2.088], ['the', 2.238], ['lazy', 2.325], ['dog.', 2.7]])),
  'simple sentence: each word starts where its first sound starts', fox.map(w => `${w.text}@${w.start}`).join(' '));
console.log(ok(fox.every((w, i) => i === 0 || Math.abs(w.start - fox[i - 1].end) < 0.001)), 'a word ends where the next begins (the space between is shared)');

const times = timed(find('It was the best of times'));
const was = times[1], the = times[2];
console.log(ok(was.text === 'was' && the.text === 'the' && the.start > was.start && the.start < times[3].start && the.end > the.start),
  '"was the" (spoken as one word by the phonemizer) is split into two words', `was@${was.start} the@${the.start} best@${times[3].start}`);

const money = timed(find('In 1998'));
const at = (t) => money.find(w => w.text === t);
console.log(ok(at('1998,').end - at('1998,').start > 0.8 && at('$4.5').start > at('earned').start && at('million,').start > at('$4.5').start && at('which').start > at('million,').start),
  'a year and "$4.5 million" (reordered when spoken) keep their place', `1998@${at('1998,').start} $4.5@${at('$4.5').start} million@${at('million,').start} which@${at('which').start}`);

const none = alignWords(['Hello', '###', 'world'], [['h', 'ə', 'l', 'oʊ'], [], ['w', 'ɜ', 'l', 'd']], [{ ch: 'h', start: 0.1, end: 0.2 }, { ch: 'ə', start: 0.2, end: 0.3 }, { ch: 'l', start: 0.3, end: 0.4 }, { ch: 'w', start: 0.5, end: 0.6 }, { ch: 'l', start: 0.6, end: 0.7 }, { ch: 'd', start: 0.7, end: 0.8 }]);
console.log(ok(none.length === 3 && none[1].start === none[2].start && none[2].start === 0.5), 'a word with no sounds takes the time of the next word');
console.log(ok(eq(alignWords([], [], []), []) && eq(alignWords(['a'], [['a']], []), [])), 'nothing to line up gives no timings (the engine then estimates)');

console.log(ok(py.timings.every(t => eq(estimateWordTimings(t.text, t.start, t.end), t.words))), `estimated timings equal the server's on ${py.timings.length} cases`);
const audio = new Float32Array(24000); for (let i = 6000; i < 18000; i++) audio[i] = 0.5 * Math.sin(i / 10);
const [a, b] = voicedSpan(audio, 24000);
console.log(ok(Math.abs(a - 0.25) < 0.01 && Math.abs(b - 0.75) < 0.01 && eq(voicedSpan(new Float32Array(0), 24000), [0, 0]) && eq(voicedSpan(new Float32Array(2400), 24000), [0, 0.1])),
  'the voiced part of the audio is found (silence at both ends skipped)');
console.log(ok(eq(sounds('ðə kwˈɪk, bɹˈaʊn!'), ['ð', 'ə', 'k', 'w', 'ɪ', 'k', 'b', 'ɹ', 'a', 'ʊ', 'n'])), 'stress marks, spaces and punctuation are not sounds');
