// Is extension/js/engine/phonemes.js identical to kokoro-js's own (unexported) phonemizer?
import { readFileSync } from 'fs';
import { phonemize } from 'phonemizer';
import { toPhonemes, normalizeText } from '../extension/js/engine/phonemes.js';
const src = readFileSync(new URL('./node_modules/kokoro-js/dist/kokoro.js', import.meta.url), 'utf8');
const lib = new Function('l', src.slice(src.indexOf('function o(e)'), src.indexOf('function p(e,a=!0)')) + '; return m;')(phonemize);
const texts = [
  'The quick brown fox jumps over the lazy dog.', 'In 1998, the company earned $4.5 million, which was 20 percent more than the year before.',
  'Dr. Smith and Mr. Jones met Mrs. Brown at 10:30, then at 9:05 and 12:00.', 'It cost £1.50 or $1 or $20.01 (roughly) in the 1980s; see pp. 3-7.',
  'Kokoro is “great”, yeah? The U.S.A. and e.g. NASA’s X\'s 3.14159 values… etc. And so on.', 'Nine hundred ninety nineteen 1900 2005 2010 1,000,000 items — wow!',
  'Hello world', 'She said: «bonjour» [quietly] {ok}. What?! No.', "It's the readers' choice; 50% off, 3S models and B's."
];
let bad = 0;
for (const t of texts) for (const accent of ['a', 'b']) {
  const mine = await toPhonemes(phonemize, t, accent), theirs = await lib(t, accent);
  if (mine !== theirs) { bad++; console.log('DIFF', accent, JSON.stringify(t), '\n  mine  ', mine, '\n  theirs', theirs); }
}
console.log(bad ? `${bad} differences` : `identical on ${texts.length * 2} cases`);
