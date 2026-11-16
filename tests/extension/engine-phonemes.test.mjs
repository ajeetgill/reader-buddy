// Built-in voice: text is prepared for the model exactly as kokoro-js does it
// (fixtures/engine-kokoro.json was checked against the library when it was made).
import { readFileSync, existsSync } from 'fs';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { normalizeText, toPhonemes } from '../../extension/js/engine/phonemes.js';
const f = JSON.parse(readFileSync(new URL('../fixtures/engine-kokoro.json', import.meta.url)));
const ok = (cond) => cond ? 'OK  ' : 'FAIL';

console.log(ok(f.phonemes.every(p => normalizeText(p.text) === p.normalized)), `text is tidied the same way on ${f.phonemes.length / 2} texts`);
const n = (t) => normalizeText(t);
console.log(ok(n('In 1998 and the 1980s, at 10:30, 9:05 and 12:00.') === "In 19 98 and the 19 80s, at 10 30, 9 oh 5 and 12 o'clock."), 'years and times are said the way people say them:', n('In 1998 and the 1980s, at 10:30, 9:05 and 12:00.'));
console.log(ok(n('$4.5 million, £1.50, $1 and 3.14') === '4 point 5 million dollars, 1 pound and 50 pence, 1 dollar and 3 point 1 4'), 'money and decimals:', n('$4.5 million, £1.50, $1 and 3.14'));
console.log(ok(n('Dr. Smith, Mr. Jones and Mrs. Brown (pp. 3-7)') === 'Doctor Smith, Mister Jones and Mrs Brown «pp. 3 to 7»'), 'titles and ranges:', n('Dr. Smith, Mr. Jones and Mrs. Brown (pp. 3-7)'));

// espeak is only asked about the words between punctuation; the punctuation is kept
const asked = [];
const fake = async (text, language) => { asked.push([text, language]); return [text.trim().split(/\s+/).map(w => `<${w.toLowerCase()}>`).join(' ')]; };
const out = await toPhonemes(fake, 'Hello there, world! Fine.', 'b');
console.log(ok(out === '<hello> <theɹe>, <woɹld>! <fine>.' && asked.map(a => a[0]).join('|') === 'Hello there|world|Fine' && asked.every(a => a[1] === 'en')),
  'punctuation is kept between the phonemized parts; a British voice uses British English', out);
asked.length = 0; await toPhonemes(fake, 'Hi', 'a');
console.log(ok(asked[0][1] === 'en-us'), 'an American voice uses American English');

// With the real phonemizer (installed for rebuilding the engine: cd tools && npm install): identical to kokoro-js
const toolsPkg = new URL('../../tools/package.json', import.meta.url);
let espeak = null;
try { if (existsSync(toolsPkg)) espeak = (await import(pathToFileURL(createRequire(toolsPkg).resolve('phonemizer')).href)).phonemize; } catch {}
if (espeak) {
  let same = 0;
  for (const p of f.phonemes) if (await toPhonemes(espeak, p.text, p.accent) === p.phonemes) same++;
  console.log(ok(same === f.phonemes.length), `phonemes identical to kokoro-js's on ${same}/${f.phonemes.length} cases`);
} else {
  console.log('     (skipped the check with the real phonemizer: run "npm install" in tools/ to include it)');
}
