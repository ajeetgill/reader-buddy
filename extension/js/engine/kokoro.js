// kokoro.js — the Kokoro voice model running in the browser (WebGPU).
//
// Loads the model once, then turns one sentence at a time into audio plus the
// time each word is spoken. Runs inside engine-worker.js.

import { KokoroTTS, env, modelEnv, Tensor, phonemize as espeak } from '../../lib/tts/kokoro-engine.mjs';
import { downloadModel, DownloadError } from './model-download.js';
import { toPhonemes } from './phonemes.js';
import { pageWords, sounds, spokenSounds, alignWords, voicedSpan, estimateWordTimings } from './timings.js';

// The export of Kokoro-82M that also returns how long each phoneme lasts,
// pinned in model-catalog.js. Always fp32: fp16 makes the voice noisy (D-001).
const { id: MODEL_ID, revision, upstream, model: MODEL, cachedResponse, legacyCacheName } = ReaderBuddyModels;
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

const METADATA_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json'];

async function loadMetadata() {
  const cache = await caches.open(legacyCacheName).catch(() => undefined);
  const files = await Promise.all(METADATA_FILES.map(async file => {
    const url = `${upstream}${revision}/${file}`;
    const existing = await cache?.match(url).catch(() => undefined) ||
      await cache?.match(`${upstream}main/${file}`).catch(() => undefined);
    if (existing) return [url, existing];
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // Read the whole body now, so a network failure shows as a download
      // error rather than as a failure to start the model
      const body = await response.blob();
      response = new Response(body, { headers: response.headers });
    } catch {
      throw new DownloadError('Could not download the voice configuration. Try again.');
    }
    await cache?.put(url, response.clone()).catch(() => {});
    return [url, response];
  }));
  return new Map(files);
}

export class KokoroEngine {
  constructor() {
    this.tts = null;
    this.loading = null;
    this.timings = null;     // how the last load spent its time (see _load)
    this.lastOutputs = null;
    this.tokenText = new Map();     // token id -> its text
    this.wordSoundCache = new Map(); // "accent:word" -> its sounds
  }

  // Download (first time only) and start the model. report(status) receives
  // { state, loaded, total, ... } updates. Safe to call again: returns the same load.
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

    const update = status => report({ model: MODEL.dtype, total: MODEL.bytes, etaSeconds: null, ...status });
    update({ state: 'checking', loaded: 0 });
    const cached = await cachedResponse().catch(() => undefined);
    const weights = cached ? { response: cached, saved: true } : await downloadModel(MODEL, update);
    let started = performance.now();
    const metadata = await loadMetadata();
    const metadataMs = performance.now() - started;
    update({ state: 'starting', loaded: MODEL.bytes, saved: weights.saved });
    const { startMs, warmupMs } = await this._initialize(weights.response, metadata);
    // Where setup time went: logged by engine-worker.js and shown in Settings (D-003)
    this.timings = { bytes: MODEL.bytes, downloaded: !cached, ...weights.timings,
      metadataMs, startMs, warmupMs, totalMs: performance.now() - began, finishedAt: Date.now() };
  }

  // Returns { startMs, warmupMs }
  async _initialize(weights, metadata) {
    const started = performance.now();
    // ONNX Runtime's WebAssembly files ship with the extension (no CDN)
    env.wasmPaths = new URL('../../lib/tts/', import.meta.url).href;

    modelEnv.remotePathTemplate = `{model}/resolve/${revision}/`;
    // The library requires at least one source enabled even on a cache hit.
    // Keep remote fetches disabled because the downloader owns weights.
    modelEnv.allowLocalModels = true;
    modelEnv.allowRemoteModels = false;
    modelEnv.useCustomCache = true;
    modelEnv.customCache = {
      match: async url => url === MODEL.url ? weights : metadata.get(url)?.clone(),
      put: async () => {}
    };
    let tts;
    try {
      tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: MODEL.dtype, device: 'webgpu' });
    } finally {
      metadata.clear();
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
    await this._speak('Ready.', DEFAULT_VOICE, 1, true);
    return { startMs, warmupMs: performance.now() - warming };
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
  async _speak(text, voice, speed, warmup = false) {
    const accent = voice[0];
    const phonemes = await toPhonemes(espeak, text, accent);
    const { input_ids } = this.tts.tokenizer(phonemes, { truncation: true });
    this.lastOutputs = null;
    // Warm the GPU without a separate network request for the default voice.
    if (warmup) {
      const silenceStyle = new Tensor('float32', new Float32Array(256), [1, 256]);
      const rate = new Tensor('float32', [speed], [1]);
      await this.tts.model({ input_ids, style: silenceStyle, speed: rate });
      return;
    }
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
