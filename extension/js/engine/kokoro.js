// kokoro.js — the Kokoro voice model running in the browser (WebGPU).
//
// Loads the model once, then turns one sentence at a time into audio plus the
// time each word is spoken. Runs inside engine-worker.js.

import { KokoroTTS, env, phonemize as espeak } from '../../lib/tts/kokoro-engine.mjs';
import { toPhonemes } from './phonemes.js';
import { pageWords, sounds, spokenSounds, alignWords, voicedSpan, estimateWordTimings } from './timings.js';

// The export of Kokoro-82M that also returns how long each phoneme lasts
export const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
export const SAMPLE_RATE = 24000;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 4.0;
export const DEFAULT_VOICE = 'af_bella';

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

// Harmless notices that chrome://extensions would list as errors:
// - the download code warns when a file comes without a size header (it grows its buffer instead)
// - ONNX Runtime says a few small shape steps run on the CPU (expected for this
//   model). It prints through console.error, which it picks up when it loads,
//   after this file has run.
const QUIET = [/Unable to determine content-length/, /onnxruntime.*VerifyEachNodeIsAssignedToAnEp/];
for (const level of ['warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    if (typeof args[0] === 'string' && QUIET.some(re => re.test(args[0]))) return;
    original(...args);
  };
}

// Where the download code keeps the model (see options.js, which removes it)
const MODEL_CACHE = 'transformers-cache';
const MODEL_FILE_URL = `https://huggingface.co/${MODEL_ID}/resolve/main/onnx/model.onnx`;

export class KokoroEngine {
  constructor() {
    this.tts = null;
    this.loading = null;
    this.lastOutputs = null;
    this.tokenText = new Map();     // token id -> its text
    this.wordSoundCache = new Map(); // "accent:word" -> its sounds
  }

  get loaded() { return !!this.tts; }

  // Is the model already on this computer? Loading it then reads it from the
  // browser's cache, which still reports progress but isn't a download.
  async isDownloaded() {
    try {
      if (!(await caches.has(MODEL_CACHE))) return false;
      return !!(await (await caches.open(MODEL_CACHE)).match(MODEL_FILE_URL));
    } catch { return false; }
  }

  // Download (first time only) and start the model. onProgress({ loaded, total })
  // reports the download. Safe to call again: returns the same load.
  load(onProgress) {
    if (!this.loading) {
      this.loading = this._load(onProgress).catch((e) => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  async _load(onProgress) {
    const adapter = self.navigator && navigator.gpu ? await navigator.gpu.requestAdapter().catch(() => null) : null;
    if (!adapter) throw new UnsupportedError('WebGPU is not available in this browser');

    // ONNX Runtime's WebAssembly files ship with the extension (no CDN)
    env.wasmPaths = new URL('../../lib/tts/', import.meta.url).href;

    const files = new Map();   // file -> [loaded, total]
    const tts = await KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: 'fp32',
      device: 'webgpu',
      progress_callback: (p) => {
        if (p.status !== 'progress' || !onProgress) return;
        files.set(p.file, [p.loaded || 0, p.total || 0]);
        let loaded = 0, total = 0;
        for (const [l, t] of files.values()) { loaded += l; total += t; }
        onProgress({ loaded, total });
      }
    });

    // Keep the model's raw outputs: the timestamped export adds `durations`
    const run = tts.model;
    tts.model = async (inputs) => {
      const outputs = await run(inputs);
      this.lastOutputs = { durations: outputs.durations ? outputs.durations.data : null, ids: inputs.input_ids.data };
      return outputs;
    };
    this.tts = tts;

    // The first run compiles the GPU programs (a second or two); do it now
    await this._speak('Ready.', DEFAULT_VOICE, 1);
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
    const result = await this.tts.generate_from_ids(input_ids, { voice, speed });
    const audio = result.audio;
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
    for (const piece of await this._pieces(sentence, v[0])) {
      if (!/[\p{L}\p{N}]/u.test(piece)) continue;
      yield await this._speak(piece, v, s);
    }
  }
}
