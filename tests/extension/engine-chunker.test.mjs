// Built-in voice: sentence splitting and chunking must match the Python server's
// (fixtures/engine-chunking.json is made from the server's own functions).
import { readFileSync } from 'fs';
import * as c from '../../extension/js/engine/text-chunker.js';
import { STREAM_EACH_SEGMENT_SECONDS } from '../../extension/js/engine/stream.js';
const f = JSON.parse(readFileSync(new URL('../fixtures/engine-chunking.json', import.meta.url)));
const ok = (cond) => cond ? 'OK  ' : 'FAIL';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log(ok(eq(c.BATCH_CONFIG.min_words, f.config.BATCH_CONFIG.min_words) && eq(c.BATCH_CONFIG.max_words, f.config.BATCH_CONFIG.max_words) &&
  eq(c.BATCH_CONFIG.short_sentence_threshold, f.config.BATCH_CONFIG.short_sentence_threshold) && eq(c.FIRST_CHUNK_WORDS, f.config.FIRST_CHUNK_WORDS) &&
  eq(c.SECOND_CHUNK_WORDS, f.config.SECOND_CHUNK_WORDS) && c.MAX_PARAGRAPH_CHARS === f.config.MAX_PARAGRAPH_CHARS && STREAM_EACH_SEGMENT_SECONDS === f.config.STREAM_EACH_SEGMENT_SECONDS),
  'same chunk sizes as the server');

const bad = { sentences: [], group: [], groupFirst: [], takeFirst: [], takeSecond: [], firstClause: [], pieces: [], estimate: [], plan: [] };
for (const k of f.cases) {
  const name = JSON.stringify(k.text.slice(0, 40));
  const s = k.sentences;   // the server's sentences, so each grouping step is compared on equal input
  if (!eq(c.splitIntoSentences(k.text.replace(/\n/g, ' ')), s)) bad.sentences.push(name);
  if (!eq(c.groupSentencesIntoChunks(s), k.group)) bad.group.push(name);
  if (!eq(c.groupSentencesIntoChunks(s, true), k.groupFirst)) bad.groupFirst.push(name);
  if (!eq(c.takeSentences(s, ...c.FIRST_CHUNK_WORDS), k.takeFirst)) bad.takeFirst.push(name);
  if (!eq(c.takeSentences(s, ...c.SECOND_CHUNK_WORDS), k.takeSecond)) bad.takeSecond.push(name);
  if (!eq(s.slice(0, 3).map(x => c.splitFirstClause(x)), k.firstClause)) bad.firstClause.push(name);
  if (!eq([...c.textPieces(k.text)], k.pieces)) bad.pieces.push(name);
  if (c.estimateSentences(k.text) !== k.estimate) bad.estimate.push(name);
  if (!eq([...c.chunkPlan(k.text)], k.plan)) bad.plan.push(name);
}
const n = f.cases.length;
console.log(ok(!bad.sentences.length), `sentences split like the server's on ${n - bad.sentences.length}/${n} texts`, bad.sentences.join(' '));
console.log(ok(!bad.group.length && !bad.groupFirst.length), 'sentences grouped into the same chunks', [...bad.group, ...bad.groupFirst].join(' '));
console.log(ok(!bad.takeFirst.length && !bad.takeSecond.length && !bad.firstClause.length), 'same fast-start pieces (first clause, first and second chunk)', [...bad.takeFirst, ...bad.takeSecond, ...bad.firstClause].join(' '));
console.log(ok(!bad.pieces.length && !bad.estimate.length), 'same paragraph pieces and sentence estimate', [...bad.pieces, ...bad.estimate].join(' '));
console.log(ok(!bad.plan.length), `whole read planned into the same chunks on ${n - bad.plan.length}/${n} texts`, bad.plan.join(' '));

const split = (t) => c.splitIntoSentences(t);
console.log(ok(eq(split('Dr. Smith met J. K. Rowling at 5 p.m. The talk, see Fig. 3 and No. 5, was short.'), ['Dr. Smith met J. K. Rowling at 5 p.m.', 'The talk, see Fig. 3 and No. 5, was short.'])),
  'titles, initials and "Fig. 3" don\'t end a sentence');
console.log(ok(eq(split('Yes. No. Maybe so.'), ['Yes.', 'No.', 'Maybe so.'])), '"No." on its own is a sentence');
console.log(ok(eq(split('"Is that all?" she asked. It was.'), ['"Is that all?" she asked.', 'It was.'])), 'a quoted question stays with "she asked"');
console.log(ok(eq(split('It grew 3.5 percent. See https://example.com/a.b for more!'), ['It grew 3.5 percent.', 'See https://example.com/a.b for more!'])), 'decimals and web addresses stay whole');
console.log(ok(eq([...c.chunkPlan('   \n\n  ')], []) && eq([...c.chunkPlan('Hello')], [['Hello']])), 'empty text gives nothing; text with no full stop is still read');
