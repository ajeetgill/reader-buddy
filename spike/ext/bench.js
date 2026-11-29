// Phase 0 spike: load Kokoro in an extension page and measure it.
//   bench.html?device=webgpu&dtype=fp32&model=onnx-community/Kokoro-82M-v1.0-ONNX-timestamped
import { KokoroTTS, env } from './lib/kokoro.web.js';

const q = new URLSearchParams(location.search);
const device = q.get('device') || 'webgpu';
const dtype = q.get('dtype') || 'fp32';
const model = q.get('model') || 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
const voice = q.get('voice') || 'af_bella';
const speed = parseFloat(q.get('speed') || '1');

const SENTENCES = [
  'Ready.',
  'The quick brown fox jumps over the lazy dog.',
  'Reader Buddy reads web pages aloud with natural sounding voices.',
  'She sells sea shells by the sea shore, and the shells she sells are surely sea shells.',
  'In 1998, the company earned $4.5 million, which was 20 percent more than the year before.',
  'Dr. Smith said the results were, in a word, extraordinary.',
  'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.',
  'What do you think about that?',
  'The model predicts a duration for every phoneme, and those durations decide how long each word lasts.',
  'Nothing you read is sent anywhere; everything runs on your own computer.',
  'Hello world.'
];

const out = document.getElementById('out');
const res = { where: q.get('where') || 'page', device, dtype, model, voice, speed, isolated: self.crossOriginIsolated, threads: navigator.hardwareConcurrency, log: [] };
const report = () => { try { chrome.runtime.sendMessage({ bench: res }).catch(() => {}); } catch {} };
const log = (m) => { res.log.push(m); out.textContent = res.log.join('\n'); report(); };
window.__results = res;

try {
  env.wasmPaths = chrome.runtime.getURL('lib/');
  if (device === 'webgpu') {
    const adapter = await navigator.gpu?.requestAdapter();
    res.adapter = adapter ? (adapter.info ? `${adapter.info.vendor} ${adapter.info.architecture}` : 'yes') : null;
    log(`WebGPU adapter: ${res.adapter}`);
    if (!adapter) throw new Error('no WebGPU adapter');
  }

  res.stage = 'loading model';
  let bytes = 0;
  const seen = new Map();
  const t0 = performance.now();
  const tts = await KokoroTTS.from_pretrained(model, {
    dtype, device,
    progress_callback: (p) => { if (p.status === 'progress') { seen.set(p.file, p.total); } }
  });
  res.loadMs = Math.round(performance.now() - t0);
  for (const v of seen.values()) bytes += v || 0;
  res.downloadMB = +(bytes / 1e6).toFixed(1);
  res.stage = 'loaded';
  log(`model loaded in ${res.loadMs} ms (${res.downloadMB} MB of files)`);

  // Capture the raw model outputs (the timestamped export adds durations)
  let last = null;
  const orig = tts.model;
  tts.model = async (inputs) => { last = await orig(inputs); last.__ids = inputs.input_ids; return last; };

  res.sentences = [];
  for (const text of SENTENCES) {
    res.stage = 'synthesizing: ' + text.slice(0, 30);
    const t = performance.now();
    const audio = await tts.generate(text, { voice, speed });
    const samples = audio.audio.length;
    let sq = 0, peak = 0, bad = 0;
    for (const v of audio.audio) { if (!Number.isFinite(v)) { bad++; continue; } sq += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
    const phonemes = tts.tokenizer.decode(Array.from(last.__ids.data, Number), { skip_special_tokens: true });
    const ms = performance.now() - t;
    const seconds = samples / 24000;
    const entry = { text, phonemes, ms: Math.round(ms), audioSeconds: +seconds.toFixed(3), rtf: +(seconds / (ms / 1000)).toFixed(2), rms: +Math.sqrt(sq / samples).toFixed(4), peak: +peak.toFixed(3), badSamples: bad };
    entry.outputs = Object.fromEntries(Object.entries(last).filter(([k]) => !k.startsWith('__')).map(([k, v]) => [k, v.dims]));
    if (last.durations) {
      entry.durations = Array.from(last.durations.data, Number);
      entry.ids = Array.from(last.__ids.data, Number);
      entry.tokens = entry.ids.map(id => tts.tokenizer.decode([id]));
    }
    res.sentences.push(entry);
    log(`${entry.rtf}x  ${entry.ms} ms for ${entry.audioSeconds}s  "${text.slice(0, 50)}"`);
  }
  const body = res.sentences.slice(1); // first one is warm-up
  res.warmupMs = res.sentences[0].ms;
  res.rtf = +(body.reduce((a, s) => a + s.audioSeconds, 0) / body.reduce((a, s) => a + s.ms / 1000, 0)).toFixed(2);
  res.firstAudioWarmMs = res.sentences[res.sentences.length - 1].ms;
  if (performance.memory) res.jsHeapMB = Math.round(performance.memory.usedJSHeapSize / 1e6);
  log(`\nOVERALL real-time factor ${res.rtf}x, warm-up ${res.warmupMs} ms, short sentence warm ${res.firstAudioWarmMs} ms`);
  res.done = true;
} catch (e) {
  res.error = String(e && e.stack || e);
  log('ERROR ' + res.error);
  res.done = true;
}

report();
