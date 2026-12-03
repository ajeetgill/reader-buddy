// kokoro.js — the Kokoro voice model running in the browser (WebGPU).
//
// Loads the model once, then turns one sentence at a time into audio plus the
// time each word is spoken. Runs inside engine-worker.js.

import './model-catalog.js';
import { KokoroTTS, env, modelEnv, Tensor, phonemize as espeak } from '../../lib/tts/kokoro-engine.mjs';
import { toPhonemes } from './phonemes.js';
import { pageWords, sounds, spokenSounds, alignWords, voicedSpan, estimateWordTimings } from './timings.js';
import { speedUpSegment } from './time-stretch.js';

// The export of Kokoro-82M that also returns how long each phoneme lasts. Its
// files ship inside the extension (model-catalog.js, D-009): nothing is
// downloaded. Always fp32: fp16 makes the voice noisy (D-001).
const { id: MODEL_ID, dtype: DTYPE, dir: MODEL_DIR, files: MODEL_FILES } = ReaderBuddyModels;
const packaged = (path) => new URL(`../../${MODEL_DIR}${path}`, import.meta.url);
export const SAMPLE_RATE = 24000;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 4.0;
export const DEFAULT_VOICE = 'af_bella';
// Above this speed the model clips the first sounds of each sentence (D-012),
// so it speaks at this speed and the audio is sped up the rest of the way.
export const MODEL_SPEED_LIMIT = 1.0;

// The same voices the local server offers, so saved choices work with both
export const VOICES = [
  ['af_bella', 'Bella (American Female)'],
  ['af_nicole', 'Nicole (American Female)'],
  ['af_sarah', 'Sarah (American Female)'],
  ['af_sky', 'Sky (American Female)'],
  ['af_heart', 'Heart (American Female)'],
  ['am_adam', 'Adam (American Male)'],
  ['am_michael', 'Michael (American Male)'],
  ['bf_emma', 'Emma (British Female)'],
  ['bf_isabella', 'Isabella (British Female)'],
  ['bm_george', 'George (British Male)'],
  ['bm_lewis', 'Lewis (British Male)'],
];

export function voiceList() {
  return VOICES.map(([id, name]) => ({
    id, name, engine: 'kokoro', engineName: 'Kokoro',
    exactTimings: true, minSpeed: MIN_SPEED, maxSpeed: MAX_SPEED
  }));
}

export const effectiveSpeed = (speed) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, Number(speed) || 1));
export const resolveVoice = (voice) => VOICES.some(([id]) => id === voice) ? voice : DEFAULT_VOICE;

// The model reads at most 510 phonemes at a time
const MAX_PHONEMES = 500;

export class UnsupportedError extends Error {}

// A harmless notice that chrome://extensions would list as an error: ONNX
// Runtime says a few small shape steps run on the CPU (expected for this
// model). It prints through console.error, which it picks up when it loads,
// after this file has run.
const QUIET = [/onnxruntime.*VerifyEachNodeIsAssignedToAnEp/];
for (const level of ['warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    if (typeof args[0] === 'string' && QUIET.some(re => re.test(args[0]))) return;
    original(...args);
  };
}

const MISSING_FILES = 'The voice files are missing from this copy of the extension. ' +
  'If you are developing it, run: node tools/fetch-model.mjs';

// A file from the extension package, or a clear error if it isn't there
async function packagedFile(path) {
  let response;
  try { response = await fetch(packaged(path)); } catch { throw new Error(MISSING_FILES); }
  if (!response.ok) throw new Error(MISSING_FILES);
  return response;
}

// Each voice's style vectors (voices/<id>.bin), read once from the package
const voiceData = new Map();
function voiceVectors(voice) {
  if (!voiceData.has(voice)) {
    const loading = packagedFile(`voices/${voice}.bin`)
      .then(r => r.arrayBuffer())
      .then(buffer => new Float32Array(buffer));
    loading.catch(() => voiceData.delete(voice));
    voiceData.set(voice, loading);
  }
  return voiceData.get(voice);
}

export class KokoroEngine {
  constructor() {
    this.tts = null;
    this.loading = null;
    this.timings = null;     // how long the last start took (see _load)
    this.lastOutputs = null;
    this.tokenText = new Map();     // token id -> its text
    this.wordSoundCache = new Map(); // "accent:word" -> its sounds
  }

  // Start the model from the files inside the extension. report(status)
  // receives { state } updates. Safe to call again: returns the same load.
  load(report) {
    if (!this.loading) {
      this.loading = this._load(report).catch(error => {
        this.tts = null;
        this.loading = null;
        throw error;
      });
    }
    return this.loading;
  }

  async _load(report) {
    const began = performance.now();
    const adapter = self.navigator && navigator.gpu ? await navigator.gpu.requestAdapter().catch(() => null) : null;
    if (!adapter) throw new UnsupportedError('WebGPU is not available in this browser');
    report({ state: 'starting' });
    const { startMs, warmupMs } = await this._initialize();
    this.timings = { startMs, warmupMs, totalMs: performance.now() - began };
  }

  // Returns { startMs, warmupMs }
  async _initialize() {
    const started = performance.now();
    // ONNX Runtime's WebAssembly files ship with the extension (no CDN)
    env.wasmPaths = new URL('../../lib/tts/', import.meta.url).href;

    // The model and its configuration come from the extension package, through
    // the library's custom cache. Remote loading stays off: nothing is
    // downloaded. (The library needs one source enabled even on a cache hit.)
    const modelFiles = MODEL_FILES.map(f => f.path).filter(path => !path.startsWith('voices/'));
    modelEnv.allowLocalModels = true;
    modelEnv.allowRemoteModels = false;
    modelEnv.useCustomCache = true;
    modelEnv.customCache = {
      match: async url => {
        const file = modelFiles.find(path => String(url).endsWith(`/${path}`));
        return file ? packagedFile(file) : undefined;
      },
      put: async () => {}
    };
    let tts;
    try {
      tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: DTYPE, device: 'webgpu' });
    } finally {
      modelEnv.useCustomCache = false;
      modelEnv.customCache = null;
    }

    // Keep the model's raw outputs: the timestamped export adds `durations`
    const run = tts.model;
    tts.model = async (inputs) => {
      const outputs = await run(inputs);
      this.lastOutputs = { durations: outputs.durations ? outputs.durations.data : null, ids: inputs.input_ids.data };
      return outputs;
    };
    this.tts = tts;
    const startMs = performance.now() - started;

    // The first run compiles the GPU programs (a second or two); do it now
    const warming = performance.now();
    await this._speak('Ready.', DEFAULT_VOICE, 1);
    return { startMs, warmupMs: performance.now() - warming };
  }

  // What kokoro-js's generate_from_ids does, with the voice read from the
  // extension instead of downloaded: the style vector for this many tokens,
  // then one model call. Returns the waveform (Float32Array, 24 kHz).
  async _generate(input_ids, voice, speed) {
    const vectors = await voiceVectors(voice);
    const offset = 256 * Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
    const { waveform } = await this.tts.model({
      input_ids,
      style: new Tensor('float32', vectors.slice(offset, offset + 256), [1, 256]),
      speed: new Tensor('float32', [speed], [1])
    });
    return waveform.data;
  }

  _tokens(ids) {
    return Array.from(ids, (raw) => {
      const id = Number(raw);
      if (!this.tokenText.has(id)) this.tokenText.set(id, this.tts.tokenizer.decode([id]));
      return this.tokenText.get(id);
    });
  }

  async _wordSounds(word, accent) {
    const key = `${accent}:${word}`;
    let list = this.wordSoundCache.get(key);
    if (!list) {
      list = sounds(await toPhonemes(espeak, word, accent));
      if (this.wordSoundCache.size > 20000) this.wordSoundCache.clear();
      this.wordSoundCache.set(key, list);
    }
    return list;
  }

  // One model call. Returns { audio: Float32Array, words: [{ text, start, end }] }
  async _speak(text, voice, speed) {
    const accent = voice[0];
    const phonemes = await toPhonemes(espeak, text, accent);
    const { input_ids } = this.tts.tokenizer(phonemes, { truncation: true });
    this.lastOutputs = null;
    const audio = await this._generate(input_ids, voice, speed);
    const words = pageWords(text);
    let timed = [];
    const out = this.lastOutputs;
    if (out && out.durations && words.length) {
      const spoken = spokenSounds(this._tokens(out.ids), out.durations);
      const perWord = [];
      for (const w of words) perWord.push(await this._wordSounds(w, accent));
      timed = alignWords(words, perWord, spoken);
    }
    if (!timed.length && words.length) {
      // No durations (or nothing to line up): spread the words over the speech
      const [start, end] = voicedSpan(audio, SAMPLE_RATE);
      timed = estimateWordTimings(text, start, end);
    }
    return { audio, words: timed };
  }

  // Cut a sentence that is too long for one model call at a comma (or a space)
  // near its middle, as many times as needed.
  async _pieces(text, accent) {
    const phonemes = await toPhonemes(espeak, text, accent);
    if (phonemes.length <= MAX_PHONEMES) return [text];
    const mid = Math.floor(text.length / 2);
    let cut = -1;
    for (const pattern of [/[,;:—]\s/g, /\s/g]) {
      for (const m of text.matchAll(pattern)) {
        const at = m.index + 1;
        if (cut < 0 || Math.abs(at - mid) < Math.abs(cut - mid)) cut = at;
      }
      if (cut > 0) break;
    }
    if (cut <= 0 || cut >= text.length - 1) return [text];   // one enormous word: let the model truncate it
    const left = text.slice(0, cut).trim(), right = text.slice(cut).trim();
    if (!left || !right) return [text];
    return [...await this._pieces(left, accent), ...await this._pieces(right, accent)];
  }

  // Speak one sentence. Yields { audio, words } once per model call (one,
  // unless the sentence is very long).
  async *synthesize(sentence, voice, speed) {
    const v = resolveVoice(voice);
    const s = effectiveSpeed(speed);
    const modelSpeed = Math.min(s, MODEL_SPEED_LIMIT);
    for (const piece of await this._pieces(sentence, v[0])) {
      if (!/[\p{L}\p{N}]/u.test(piece)) continue;
      yield speedUpSegment(await this._speak(piece, v, modelSpeed), s / modelSpeed, SAMPLE_RATE);
    }
  }
}
