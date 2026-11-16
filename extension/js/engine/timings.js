// timings.js — when each word is spoken, for the highlight.
//
// Kokoro predicts how long every phoneme lasts. The words on the page are
// lined up with those phonemes, so each word gets the time of the sounds it
// was actually spoken with (the same rule the Python Kokoro package uses).
// When that isn't possible, words are spread over the audio by length.

const FRAME_SECONDS = 600 / 24000;   // one duration step = 600 samples = 25 ms
const STRESS = 'ˈˌ';
const isSound = (ch) => /[\p{L}ːᵊᵻʰʲ]/u.test(ch) && !STRESS.includes(ch);

// Words as the page has them (split at spaces), skipping bare punctuation
export function pageWords(text) {
  return text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
}

// The sounds of a phoneme string, without stress marks, spaces or punctuation
export function sounds(phonemes) {
  return [...phonemes].filter(isSound);
}

// [{ ch, start, end }] in seconds for every sound the model spoke.
// tokens: the model's input tokens as text (first and last are the start/end
// markers); durations: the model's duration for each token.
// A space's time is shared between the words either side of it; a stress
// mark's time goes to the sound after it; punctuation is a pause.
export function spokenSounds(tokens, durations) {
  const d = Array.from(durations, x => Math.max(1, Math.round(x)));
  const out = [];
  let t = Math.max(0, d[0] - 3);   // leading silence, as Kokoro counts it
  let lead = 0, carry = 0;
  for (let i = 1; i < tokens.length - 1; i++) {
    const tok = tokens[i], dur = d[i];
    if (tok === ' ') {
      if (out.length) out.at(-1).end = t + dur / 2;
      lead = dur / 2;
    } else if (STRESS.includes(tok)) {
      carry += dur;
    } else if (isSound(tok)) {
      out.push({ ch: tok, start: t - carry - lead, end: t + dur });
      carry = 0; lead = 0;
    } else {
      carry = 0; lead = 0;         // punctuation
    }
    t += dur;
  }
  for (const s of out) { s.start *= FRAME_SECONDS; s.end *= FRAME_SECONDS; }
  return out;
}

// Line up each word's own sounds with the sounds that were spoken (edit
// distance) and read the word's time off them.
//   words:      ['The', 'quick', ...]
//   wordSounds: [['ð','ə'], ['k','w','ɪ','k'], ...]  each word phonemized on its own
//   spoken:     from spokenSounds()
// Small words the phonemizer runs together ("was the") and words it moves or
// expands (numbers, "$4.5 million") still land in the right place.
export function alignWords(words, wordSounds, spoken) {
  if (!words.length || !spoken.length) return [];
  const A = [];
  wordSounds.forEach((list, k) => { for (const ch of list) A.push({ ch, word: k }); });
  const n = A.length, m = spoken.length;
  const cost = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = 0; i <= n; i++) cost[i][0] = i;
  for (let j = 0; j <= m; j++) cost[0][j] = j;
  for (let i = 1; i <= n; i++) {
    const row = cost[i], above = cost[i - 1], ch = A[i - 1].ch;
    for (let j = 1; j <= m; j++) {
      row[j] = Math.min(above[j - 1] + (ch === spoken[j - 1].ch ? 0 : 1), above[j] + 1, row[j - 1] + 1);
    }
  }
  const first = new Array(words.length).fill(-1);
  const last = new Array(words.length).fill(-1);
  for (let i = n, j = m; i > 0 && j > 0;) {
    const same = A[i - 1].ch === spoken[j - 1].ch;
    if (cost[i][j] === cost[i - 1][j - 1] + (same ? 0 : 1)) {
      const w = A[i - 1].word;
      first[w] = j - 1;
      if (last[w] < 0) last[w] = j - 1;
      i--; j--;
    } else if (cost[i][j] === cost[i - 1][j] + 1) i--;
    else j--;
  }
  const out = words.map((text, k) => first[k] < 0 ? null
    : { text, start: spoken[first[k]].start, end: spoken[last[k]].end });
  // A word that matched nothing sits at the start of the next word that did
  for (let k = words.length - 1; k >= 0; k--) {
    if (out[k]) continue;
    const at = out[k + 1] ? out[k + 1].start : spoken.at(-1).end;
    out[k] = { text: words[k], start: at, end: at };
  }
  for (let k = 1; k < out.length; k++) {                 // keep them in order
    if (out[k].start < out[k - 1].start) out[k].start = out[k - 1].start;
    if (out[k].end < out[k].start) out[k].end = out[k].start;
  }
  return out.map(w => ({ text: w.text, start: round3(w.start), end: round3(w.end) }));
}

const round3 = (x) => Math.round(x * 1000) / 1000;

// (start, end) in seconds of the part of `audio` that isn't silence.
// (Port of voiced_span in backend/engines/base.py.)
export function voicedSpan(audio, sampleRate, threshold = 0.02) {
  if (!audio.length) return [0, 0];
  let peak = 0;
  for (let i = 0; i < audio.length; i++) { const v = Math.abs(audio[i]); if (v > peak) peak = v; }
  const limit = (peak || 1) * threshold;
  let a = 0, b = audio.length - 1;
  while (a < audio.length && Math.abs(audio[a]) <= limit) a++;
  if (a === audio.length) return [0, audio.length / sampleRate];
  while (b > a && Math.abs(audio[b]) <= limit) b--;
  return [a / sampleRate, (b + 1) / sampleRate];
}

// Spread the words of `text` over [start, end] seconds: each word gets time in
// proportion to its letters, plus a little extra after commas and sentence ends.
// (Port of estimate_word_timings in backend/engines/base.py.)
export function estimateWordTimings(text, start, end) {
  const tokens = (text.match(/\S+/g) || []).filter(t => /[\p{L}\p{N}]/u.test(t));
  if (!tokens.length || end <= start) return [];
  const weights = tokens.map(t => {
    let w = [...t].filter(ch => /[\p{L}\p{N}]/u.test(ch)).length + 1.5;   // +1.5: per-word overhead
    const lastCh = t.at(-1);
    const bare = t.replace(/["'”’)\]]+$/, '');
    if (',;:'.includes(lastCh)) w += 2.0;
    else if ('.!?…'.includes(lastCh) || '.!?'.includes(bare.slice(-1) || '\u0000')) w += 3.0;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const span = end - start;
  const words = [];
  let t = start;
  tokens.forEach((tok, k) => {
    const dur = span * weights[k] / total;
    words.push({ text: tok, start: round3(t), end: round3(t + dur) });
    t += dur;
  });
  return words;
}
