// Fixture for the built-in voice's word timings and phonemes.
//   node make_kokoro_fixture.mjs <bench-results.json>
// <bench-results.json> holds what the Kokoro model returned in the browser for
// a few sentences: its input tokens and its duration for each one (recorded
// with the extension's engine; see extension/js/engine/kokoro.js).
// Needs the libraries the engine is built from: cd ../../../tools && npm install
// Writes ../engine-kokoro.json
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import path from 'path';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const tools = createRequire(path.join(HERE, '../../../tools/package.json'));
const { phonemize } = await import(pathToFileURL(tools.resolve('phonemizer')).href);
const { toPhonemes, normalizeText } = await import('../../../extension/js/engine/phonemes.js');
const { pageWords, sounds } = await import('../../../extension/js/engine/timings.js');

// kokoro-js's own (unexported) text-to-phonemes function, to compare against
const src = readFileSync(tools.resolve('kokoro-js').replace(/kokoro\.(js|cjs)$/, 'kokoro.js'), 'utf8');
const library = new Function('l', src.slice(src.indexOf('function o(e)'), src.indexOf('function p(e,a=!0)')) + '; return m;')(phonemize);

const bench = JSON.parse(readFileSync(process.argv[2]));
const sentences = [];
for (const s of bench.sentences.slice(1)) {
  const words = pageWords(s.text);
  const wordSounds = [];
  for (const w of words) wordSounds.push(sounds(await toPhonemes(phonemize, w, 'a')));
  sentences.push({ text: s.text, audioSeconds: s.audioSeconds, tokens: s.tokens, durations: s.durations.map(d => Math.round(d * 1000) / 1000), words, wordSounds });
}
const TEXTS = [
  'The quick brown fox jumps over the lazy dog.', 'In 1998, the company earned $4.5 million, which was 20 percent more than the year before.',
  'Dr. Smith and Mr. Jones met Mrs. Brown at 10:30, then at 9:05 and 12:00.', 'It cost £1.50 or $1 or $20.01 (roughly) in the 1980s; see pp. 3-7.',
  'Kokoro is “great”, yeah? The U.S.A. and e.g. NASA’s X\'s 3.14159 values… etc. And so on.', 'Nine hundred ninety nineteen 1900 2005 2010 1,000,000 items — wow!',
  'Hello world', 'She said: «bonjour» [quietly] {ok}. What?! No.', "It's the readers' choice; 50% off, 3S models and B's."
];
const phonemes = [];
for (const text of TEXTS) for (const accent of ['a', 'b']) {
  const mine = await toPhonemes(phonemize, text, accent), theirs = await library(text, accent);
  if (mine !== theirs) throw new Error(`phonemes.js differs from kokoro-js for ${JSON.stringify(text)}`);
  phonemes.push({ text, accent, normalized: normalizeText(text), phonemes: theirs });
}
writeFileSync(path.join(HERE, '..', 'engine-kokoro.json'), JSON.stringify({ sentences, phonemes }, null, 1));
console.log(`${sentences.length} sentences with durations, ${phonemes.length} phoneme cases`);
