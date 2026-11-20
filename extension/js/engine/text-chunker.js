// text-chunker.js — splits text into sentences and groups them into the
// pieces that are synthesized one at a time.
//
// A port of the chunking in backend/server_streaming.py, with the same
// numbers, so the built-in voice and the local server pace a read the same
// way: the first audio comes after one sentence, the next piece is about 40
// words, and later pieces are up to 100 words.

export const BATCH_CONFIG = {
  min_words: 20,                // Minimum words per chunk (group short sentences)
  max_words: 100,               // Maximum words per chunk
  short_sentence_threshold: 10  // Sentences shorter than this are grouped
};
export const FIRST_CHUNK_WORDS = [6, 30];    // [at least, at most] words in the first chunk
export const SECOND_CHUNK_WORDS = [40, 60];
export const MAX_PARAGRAPH_CHARS = 1500;     // longer paragraphs are cut into pieces first

const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;

// Abbreviations a sentence doesn't end after ("Dr. Smith", "Fig. 3", "e.g. this")
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'mt', 'sgt', 'col', 'gen', 'rep', 'sen', 'gov', 'lt', 'maj', 'capt',
  'vs', 'etc', 'inc', 'ltd', 'co', 'corp', 'dept', 'est', 'approx', 'no', 'nos', 'vol', 'vols', 'fig', 'figs', 'eq', 'eqs',
  'sec', 'ch', 'pp', 'p', 'pg', 'ed', 'eds', 'al', 'cf', 'ca', 'e.g', 'i.e', 'a.m', 'p.m', 'u.s', 'u.k', 'ph.d',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'
]);
// These are only abbreviations in front of a number ("No. 5", "p. 12"); otherwise "No." is a sentence
const BEFORE_NUMBER = new Set(['no', 'nos', 'p', 'pp', 'pg', 'fig', 'figs', 'eq', 'eqs', 'sec', 'ch', 'vol', 'vols']);
// After these a capital letter usually does start a new sentence ("...at 5 p.m. The...")
const MAY_END_SENTENCE = new Set(['etc', 'a.m', 'p.m', 'u.s', 'u.k', 'inc', 'ltd', 'co', 'corp', 'al', 'jr', 'sr', 'ph.d']);

function endsWithAbbreviation(sentence, next) {
  const m = /(?:^|[\s(\["“‘'])([\p{L}][\p{L}.]*)\.$/u.exec(sentence);
  if (!m) return false;
  const word = m[1].toLowerCase();
  const nextStartsLower = /^[\p{Ll}\d]/u.test(next);
  if (BEFORE_NUMBER.has(word)) return /^\d/.test(next);
  if (/^\p{L}$/u.test(m[1]) && m[1] === m[1].toUpperCase()) return true;      // an initial: "J. Smith"
  if (!ABBREVIATIONS.has(word)) return nextStartsLower && word.includes('.');   // "x.y. then lowercase"
  return MAY_END_SENTENCE.has(word) ? nextStartsLower : true;
}

// Split text into sentences. Intl.Segmenter does the splitting; pieces it cut
// after an abbreviation, or before a lowercase letter ("Is that all?" she
// asked.), are joined back.
export function splitIntoSentences(text, lang) {
  const code = (lang || 'en').toLowerCase().split(/[-_]/)[0];
  let segmenter;
  try { segmenter = new Intl.Segmenter(code, { granularity: 'sentence' }); }
  catch { segmenter = new Intl.Segmenter('en', { granularity: 'sentence' }); }
  const raw = [...segmenter.segment(text)].map(s => s.segment.trim()).filter(Boolean);
  const out = [];
  for (const piece of raw) {
    const prev = out.at(-1);
    if (prev !== undefined && (endsWithAbbreviation(prev, piece) || (/^\p{Ll}/u.test(piece) && !/[.!?…]$/.test(prev)))) {
      out[out.length - 1] = `${prev} ${piece}`;
    } else {
      out.push(piece);
    }
  }
  return out;
}

// Group sentences into chunks based on word count and natural boundaries
export function groupSentencesIntoChunks(sentences, isFirstBatch = false) {
  const chunks = [];
  let current = [];
  let count = 0;
  const minWords = BATCH_CONFIG.min_words;
  let maxWords = BATCH_CONFIG.max_words;
  const shortThreshold = BATCH_CONFIG.short_sentence_threshold;
  if (isFirstBatch) maxWords = Math.min(50, maxWords);

  sentences.forEach((sentence, idx) => {
    const words = wordCount(sentence);
    if (count + words > maxWords && current.length) {
      if (count >= minWords) {
        chunks.push(current);
        current = [sentence];
        count = words;
      } else {
        current.push(sentence);   // still too short to stand alone
        count += words;
      }
    } else {
      current.push(sentence);
      count += words;
      // A good place to break: after a question, or a full stop once long enough,
      // unless the next sentence is very short ("Yes." / "No.")
      if (sentence.endsWith('?') || (sentence.endsWith('.') && count >= minWords)) {
        const next = sentences[idx + 1];
        if (next !== undefined && (wordCount(next) > shortThreshold || count >= maxWords * 0.8)) {
          chunks.push(current);
          current = [];
          count = 0;
        }
      }
    }
  });
  if (current.length) chunks.push(current);
  return chunks;
}

// Take sentences from the front until minWords is reached (always at least one
// sentence, never more than maxWords after the first). Returns [head, rest].
export function takeSentences(sentences, minWords, maxWords) {
  const head = [];
  let n = 0;
  for (const s of sentences) {
    const w = wordCount(s);
    if (head.length && (n >= minWords || n + w > maxWords)) break;
    head.push(s);
    n += w;
  }
  return [head, sentences.slice(head.length)];
}

// For a long opening sentence, return [first clause, rest] split at a comma,
// semicolon or colon between minWords and maxWords, else [sentence, null].
// The voice pauses at that punctuation anyway, so it sounds the same.
export function splitFirstClause(sentence, minWords = 6, maxWords = 16) {
  const words = sentence.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [sentence, null];
  for (let i = minWords - 1; i < Math.min(maxWords, words.length - minWords); i++) {
    if (',;:'.includes(words[i].slice(-1))) {
      return [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')];
    }
  }
  return [sentence, null];
}

const ROUGH_SENTENCE_END = /(?<=[.!?])\s+(?=["“(\[]?[A-Z0-9])/;

// Paragraphs, with very long ones cut at rough sentence ends
export function* textPieces(text) {
  for (let para of text.split(/\n+/)) {
    para = para.trim();
    if (!para) continue;
    if (para.length <= MAX_PARAGRAPH_CHARS) { yield para; continue; }
    let piece = '';
    for (const part of para.split(ROUGH_SENTENCE_END)) {
      if (piece && piece.length + part.length > MAX_PARAGRAPH_CHARS) {
        yield piece;
        piece = part;
      } else {
        piece = `${piece} ${part}`.trim();
      }
    }
    if (piece) yield piece;
  }
}

export function estimateSentences(text) {
  return Math.max(1, (text.match(/[.!?](?:\s|$)/g) || []).length);
}

// Every chunk of a read, in order: arrays of sentences. Text is split a
// paragraph at a time, so a long article starts as fast as a short one.
export function* chunkPlan(text, lang) {
  let made = 0;
  for (const piece of textPieces(text)) {
    let sentences = splitIntoSentences(piece, lang);
    const plan = [];
    while (sentences.length && made + plan.length < 2) {
      const first = made + plan.length === 0;
      if (first) {
        const [clause, rest] = splitFirstClause(sentences[0]);
        if (rest) sentences = [clause, rest, ...sentences.slice(1)];
      }
      let [head, remaining] = takeSentences(sentences, ...(first ? FIRST_CHUNK_WORDS : SECOND_CHUNK_WORDS));
      if (first && head.length > 1 && /[,;:]$/.test(head[0])) {
        remaining = [...head.slice(1), ...remaining];   // just the clause, the rest goes next
        head = head.slice(0, 1);
      }
      sentences = remaining;
      plan.push(head);
    }
    if (sentences.length) plan.push(...groupSentencesIntoChunks(sentences));
    for (const chunk of plan) {
      if (!chunk.join(' ').trim()) continue;
      made++;
      yield chunk;
    }
  }
}
