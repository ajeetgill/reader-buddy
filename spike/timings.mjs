// Phase 0 spike: turn the timestamped model's per-token durations into word
// timings, and compare with the Python engine's timings for the same sentences.
//   node timings.mjs [results/webgpu-fp32.json]
import { readFileSync } from 'fs';
import { phonemize } from 'phonemizer';

const FRAME = 600 / 24000;            // one duration frame = 600 samples = 25 ms
const CLAUSE_PUNCT = ';:,.!?—…';

// --- kokoro-js's text normalization (not exported; lifted from its source for the spike)
const src = readFileSync(new URL('./node_modules/kokoro-js/dist/kokoro.js', import.meta.url), 'utf8');
const helpers = src.slice(src.indexOf('function o(e)'), src.indexOf('const u=new RegExp'));
const body = src.slice(src.indexOf('t&&(e=function(e){return ') + 't&&(e=function(e){return '.length, src.indexOf('}(e));const r=function'));
const normalize = new Function('e', `${helpers}; return ${body}`);

// --- phoneme side: Kokoro's own timing rule (KPipeline.join_timestamps), in frames.
// Half of each space's duration goes to the word before it, half to the word after.
function phonemeWords(tokens, durations) {
  const d = durations.map(x => Math.max(1, Math.round(x)));
  const items = [];                 // { type: 'word'|'punct', start, end } in seconds
  let t = Math.max(0, d[0] - 3);    // leading silence (BOS), as Kokoro trims it
  let i = 1;
  const last = tokens.length - 1;   // EOS
  let cur = null;
  const close = () => { if (cur) { items.push(cur); cur = null; } };
  for (; i < last; i++) {
    const tok = tokens[i], dur = d[i];
    if (tok === ' ') {
      if (cur) cur.end = t + dur / 2;
      close();
      t += dur;
      // the second half of the space belongs to the next word
      items.pendingStart = t - dur / 2;
    } else if (CLAUSE_PUNCT.includes(tok) || '"“”«»()'.includes(tok)) {
      if (cur) cur.end = t;
      close();
      if (CLAUSE_PUNCT.includes(tok)) items.push({ type: 'punct', start: t, end: t + dur });
      t += dur;
      items.pendingStart = undefined;
    } else {
      if (!cur) { cur = { type: 'word', start: items.pendingStart ?? t, end: t }; items.pendingStart = undefined; }
      t += dur;
      cur.end = t;
    }
  }
  close();
  return items.map(x => ({ ...x, start: x.start * FRAME, end: x.end * FRAME }));
}

// --- text side: the words as the page has them, how many spoken words each becomes,
// and whether a clause ends after it.
const bare = w => w.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
async function textWords(text) {
  const words = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  const out = [];
  for (const w of words) {
    const ph = (await phonemize(normalize(w), 'en-us')).join(' ').trim();
    const n = ph ? ph.split(/\s+/).length : 0;
    const clauseEnd = new RegExp(`[${CLAUSE_PUNCT}]["'”’)\\]]*$`).test(w);
    out.push({ text: w, n, clauseEnd });
  }
  return out;
}

function estimate(words, start, end) {   // port of estimate_word_timings (backend/engines/base.py)
  const weights = words.map(({ text: t }) => {
    let w = [...t].filter(ch => /[\p{L}\p{N}]/u.test(ch)).length + 1.5;
    if (',;:'.includes(t.at(-1))) w += 2; else if ('.!?…'.includes(t.at(-1))) w += 3;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return words.map((wd, k) => { const dur = (end - start) * weights[k] / total; const r = { text: wd.text, start: t, end: t + dur, how: 'estimated' }; t += dur; return r; });
}

function assign(words, pw) {           // counts agree: each text word takes its n spoken words
  const out = []; let k = 0;
  for (const w of words) {
    if (w.n === 0) { const at = pw[Math.min(k, pw.length - 1)]; out.push({ text: w.text, start: at.start, end: at.start, how: 'exact' }); continue; }
    out.push({ text: w.text, start: pw[k].start, end: pw[k + w.n - 1].end, how: 'exact' });
    k += w.n;
  }
  return out;
}

const splitBy = (arr, isEnd) => { const groups = [[]]; for (const x of arr) { groups.at(-1).push(x); if (isEnd(x)) groups.push([]); } return groups.filter(g => g.length); };

export async function wordTimingsByCount(text, tokens, durations) {
  const items = phonemeWords(tokens, durations);
  const words = await textWords(text);
  const allPw = items.filter(x => x.type === 'word');
  if (!words.length || !allPw.length) return [];
  const sum = ws => ws.reduce((a, w) => a + w.n, 0);

  // 1. clause by clause
  const pClauses = splitBy(items, x => x.type === 'punct').map(g => g.filter(x => x.type === 'word')).filter(g => g.length);
  const tClauses = splitBy(words, w => w.clauseEnd);
  if (pClauses.length === tClauses.length) {
    return tClauses.flatMap((tw, c) => sum(tw) === pClauses[c].length
      ? assign(tw, pClauses[c])
      : estimate(tw, pClauses[c][0].start, pClauses[c].at(-1).end));
  }
  // 2. whole sentence by count, 3. whole sentence estimated
  return sum(words) === allPw.length ? assign(words, allPw) : estimate(words, allPw[0].start, allPw.at(-1).end);
}


// ---------------------------------------------------------------------------
// Better: align phonemes, not word counts. espeak joins small words ("was the"
// -> "wʌzðə") and moves words around numbers ("$4.5 million"), so counts often
// disagree. Each page word is phonemized on its own, and those phonemes are
// aligned (edit distance) against the phonemes the model actually spoke, each
// of which has a time. A word starts at its first aligned phoneme.
// ---------------------------------------------------------------------------
const STRESS = 'ˈˌ';
function spokenPhonemes(tokens, durations) {
  const d = durations.map(x => Math.max(1, Math.round(x)));
  const out = [];                       // { ch, start, end } in frames
  let t = Math.max(0, d[0] - 3), lead = 0, carry = 0;
  for (let i = 1; i < tokens.length - 1; i++) {
    const tok = tokens[i], dur = d[i];
    if (tok === ' ') { if (out.length) out.at(-1).end = t + dur / 2; lead = dur / 2; t += dur; }
    else if (STRESS.includes(tok)) { carry += dur; t += dur; }          // belongs to the next phoneme
    else if (/[\p{L}]/u.test(tok) || /[ːᵊᵻʰʲ]/.test(tok)) { out.push({ ch: tok, start: t - carry - lead, end: t + dur }); carry = 0; lead = 0; t += dur; }
    else { t += dur; lead = 0; carry = 0; }                             // punctuation: time passes
  }
  return out.map(x => ({ ch: x.ch, start: x.start * FRAME, end: x.end * FRAME }));
}

export async function wordTimings(text, tokens, durations) {
  const B = spokenPhonemes(tokens, durations);
  const words = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  if (!words.length || !B.length) return [];
  const A = [];                         // { ch, word }
  for (let k = 0; k < words.length; k++) {
    const ph = (await phonemize(normalize(words[k]), 'en-us')).join(' ');
    for (const ch of ph) if (!STRESS.includes(ch) && /[\p{L}ːᵊᵻʰʲ]/u.test(ch)) A.push({ ch, word: k });
  }
  const n = A.length, m = B.length;
  // edit distance with traceback (substitution 1, gap 1)
  const cost = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = 0; i <= n; i++) cost[i][0] = i;
  for (let j = 0; j <= m; j++) cost[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    cost[i][j] = Math.min(cost[i - 1][j - 1] + (A[i - 1].ch === B[j - 1].ch ? 0 : 1), cost[i - 1][j] + 1, cost[i][j - 1] + 1);
  const first = new Array(words.length).fill(-1), lastIdx = new Array(words.length).fill(-1), same = new Array(words.length).fill(0), len = new Array(words.length).fill(0);
  for (const a of A) len[a.word]++;
  for (let i = n, j = m; i > 0 && j > 0;) {
    const eq = A[i - 1].ch === B[j - 1].ch;
    if (cost[i][j] === cost[i - 1][j - 1] + (eq ? 0 : 1)) {
      const w = A[i - 1].word;
      first[w] = j - 1; if (lastIdx[w] < 0) lastIdx[w] = j - 1; if (eq) same[w]++;
      i--; j--;
    } else if (cost[i][j] === cost[i - 1][j] + 1) i--; else j--;
  }
  const out = words.map((w, k) => first[k] < 0 ? null : { text: w, start: B[first[k]].start, end: B[lastIdx[k]].end, how: same[k] / Math.max(1, len[k]) >= 0.5 ? 'exact' : 'weak' });
  // words that matched nothing sit at the start of the next word that did
  for (let k = words.length - 1; k >= 0; k--) if (!out[k]) { const at = out[k + 1] ? out[k + 1].start : B.at(-1).end; out[k] = { text: words[k], start: at, end: at, how: 'none' }; }
  for (let k = 1; k < out.length; k++) if (out[k].start < out[k - 1].start) out[k].start = out[k - 1].start;   // keep order
  return out;
}

// --- compare with Python
const file = process.argv[2] || 'results/webgpu-fp32.json';
const js = JSON.parse(readFileSync(new URL('./' + file, import.meta.url)));
const py = JSON.parse(readFileSync(new URL('./results/python-reference.json', import.meta.url)));
const errs = [], rel = [], cross = []; let exact = 0, total = 0, matched = 0;
for (const s of js.sentences) {
  const ref = py.find(p => p.text === s.text);
  const words = await wordTimings(s.text, s.tokens, s.durations);
  const byCount = await wordTimingsByCount(s.text, s.tokens, s.durations);
  if (byCount.length === words.length && byCount.every(w => w.how === 'exact')) { for (let k = 0; k < words.length; k++) cross.push(Math.abs(words[k].start - byCount[k].start)); }
  total += words.length; exact += words.filter(w => w.how === 'exact').length;
  const tail = s.audioSeconds - (words.at(-1)?.end ?? 0);
  console.log(`\n"${s.text}"  js ${s.audioSeconds}s / py ${ref?.audioSeconds}s  (${words.filter(w => w.how === 'exact').length}/${words.length} exact, ${tail.toFixed(2)}s after last word)`);
  let k = 0; const line = [];
  for (const w of words) {
    let hit = null;
    for (let j = k; ref && j < Math.min(k + 4, ref.words.length); j++) if (bare(ref.words[j].text) === bare(w.text)) { hit = ref.words[j]; k = j + 1; break; }
    if (hit) {
      matched++;
      errs.push(Math.abs(w.start - hit.start));
      rel.push(Math.abs(w.start / s.audioSeconds - hit.start / ref.audioSeconds) * s.audioSeconds);
    }
    line.push(`${w.text}${w.how === 'exact' ? '' : '~'} ${w.start.toFixed(2)}${hit ? `(${hit.start.toFixed(2)})` : ''}`);
  }
  console.log('  ' + line.join('  '));
}
const med = a => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const p90 = a => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length * 0.9)]; };
console.log(`\n${total} words, ${exact} on the exact path (${Math.round(100 * exact / total)}%), ${matched} matched to a Python word`);
console.log(`word start vs Python: median ${Math.round(med(errs) * 1000)} ms, 90th pct ${Math.round(p90(errs) * 1000)} ms`);
console.log(`same, after scaling for the different audio lengths: median ${Math.round(med(rel) * 1000)} ms, 90th pct ${Math.round(p90(rel) * 1000)} ms`);
console.log(`phoneme alignment vs count method (sentences where counting works): ${cross.length} words, max difference ${Math.round(Math.max(...cross) * 1000)} ms`);
