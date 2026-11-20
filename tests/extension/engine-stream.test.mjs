// Built-in voice: a read produces the same messages the local server sends.
import { streamRead, pcm16Base64, splitFirstSentence } from '../../extension/js/engine/stream.js';
const ok = (cond) => cond ? 'OK  ' : 'FAIL';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.error = () => {};   // the read logs the stand-in model's deliberate failures

// A stand-in model: one second of sound per sentence, each word a quarter second apart
function fakeEngine({ failOn = -1, onCall = () => {} } = {}) {
  let calls = 0;
  return {
    id: 'kokoro', name: 'Kokoro', sampleRate: 24000, exactTimings: true,
    effectiveSpeed: (s) => Math.max(0.5, Math.min(4, s)),
    async *synthesize(sentence, voice, speed) {
      const n = calls++;
      onCall(n, sentence, voice, speed);
      if (n === failOn) throw new Error('model broke');
      const words = sentence.split(/\s+/).filter(Boolean).map((text, i) => ({ text, start: 0.25 * i, end: 0.25 * (i + 1) }));
      yield { audio: new Float32Array(24000).fill(0.5), words };
    }
  };
}
const run = async (request, engine, cancelAfter = Infinity) => {
  const sent = [];
  await streamRead({ requestId: 'r1', voice: 'af_bella', speed: 1, ...request }, engine, (m) => sent.push(m), () => sent.filter(m => m.type === 'audio_chunk').length >= cancelAfter);
  return sent;
};

const TEXT = 'First sentence here. Second one follows it. Third.';
let sent = await run({ text: TEXT }, fakeEngine());
const start = sent[0], end = sent.at(-1), chunks = sent.filter(m => m.type === 'audio_chunk');
console.log(ok(start.type === 'stream_start' && end.type === 'stream_end' && sent.every(m => m.requestId === 'r1')), 'a read is stream_start, audio chunks, stream_end:', sent.map(m => m.type).join(' '));
console.log(ok(eq(Object.keys(start).sort(), ['channels', 'effectiveSpeed', 'engine', 'engineName', 'format', 'requestId', 'sampleRate', 'speed', 'timing', 'totalSentences', 'type', 'wordTimings']) &&
  start.sampleRate === 24000 && start.format === 'pcm16' && start.wordTimings === true && start.timing === 'exact' && start.totalSentences === 3),
  'stream_start has the server\'s fields');
console.log(ok(chunks.every((c, i) => c.chunkIndex === i && c.samples === 24000 && typeof c.chunk === 'string' && c.totalChunks === null) && end.totalChunks === chunks.length &&
  end.totalSamples === 24000 * chunks.length && end.duration === chunks.length), 'chunks are numbered and add up to the total');
console.log(ok(eq(chunks.flatMap(c => c.words.map(w => w.text)), TEXT.split(' ')) && chunks.every(c => c.words[0].start === 0)), 'word times are counted from the start of their own chunk');
const bytes = Uint8Array.from(atob(chunks[0].chunk), ch => ch.charCodeAt(0));
console.log(ok(bytes.length === 48000 && new Int16Array(bytes.buffer)[0] === 16383), 'audio is 16-bit PCM in base64');
const clipped = new Int16Array(Uint8Array.from(atob(pcm16Base64(new Float32Array([2, -2, 0, 1]))), ch => ch.charCodeAt(0)).buffer);
console.log(ok(eq([...clipped], [32767, -32767, 0, 32767])), 'samples louder than full scale are clipped, not wrapped');

// later in a long read, pieces are sent five at a time
const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i + 1} is here.`).join(' ');
sent = await run({ text: long }, fakeEngine());
const sizes = sent.filter(m => m.type === 'audio_chunk').map(m => m.samples / 24000);
console.log(ok(sizes.slice(0, 20).every(s => s === 1) && sizes.slice(20).some(s => s === 5) && sizes.reduce((a, b) => a + b, 0) === 60),
  'the first 20 seconds go out one sentence at a time, then in groups of five:', sizes.join(' '));
const batch = sent.filter(m => m.type === 'audio_chunk').find(m => m.samples === 5 * 24000);
console.log(ok(batch.words.filter(w => w.text === 'Sentence').map(w => w.start).join() === '0,1,2,3,4'), 'in a group, each sentence\'s words are offset by the audio before them');

// speed
const seen = [];
sent = await run({ text: 'Hello there.', speed: 9 }, fakeEngine({ onCall: (n, s, v, speed) => seen.push(speed) }));
console.log(ok(sent[0].speed === 9 && sent[0].effectiveSpeed === 4 && seen[0] === 4), 'a speed the voice can\'t reach is capped, and the cap is reported');

// cancel
sent = await run({ text: long }, fakeEngine(), 3);
console.log(ok(sent.at(-1).type === 'stream_cancelled' && !sent.some(m => m.type === 'stream_end') && sent.filter(m => m.type === 'audio_chunk').length === 3), 'cancel stops after the current sentence with stream_cancelled');

// errors
sent = await run({ text: TEXT }, fakeEngine({ failOn: 0 }));
console.log(ok(sent.length === 2 && sent[1].type === 'error' && /Kokoro failed: model broke/.test(sent[1].error)), 'the model failing before any audio: one clear error');
sent = await run({ text: long }, fakeEngine({ failOn: 30 }));
console.log(ok(sent.at(-1).type === 'stream_end' && !sent.some(m => m.type === 'error')), 'the model failing mid-read: that piece is skipped and the read goes on');
sent = await run({ text: '' }, fakeEngine());
console.log(ok(sent.length === 1 && sent[0].type === 'error' && sent[0].error === 'No text provided'), 'no text: an error, as from the server');

// A long first sentence is cut at a comma so the first audio comes sooner; later ones are not
{
  const LONG = 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.';
  console.log(ok(eq(splitFirstSentence('Hello world.'), ['Hello world.'])), 'a short first sentence is left whole');
  console.log(ok(eq(splitFirstSentence('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen.'), ['one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen.'])), 'a long sentence with no comma is left whole');
  console.log(ok(eq(splitFirstSentence(LONG), ['It was the best of times, it was the worst of times,', 'it was the age of wisdom, it was the age of foolishness.'])), 'a long sentence is cut at the comma nearest its middle');
  const said = [];
  const sent2 = await run({ text: `${LONG} ${LONG}` }, fakeEngine({ onCall: (n, sentence) => said.push(sentence) }));
  console.log(ok(said.length === 3 && said[2] === LONG), 'only the first sentence of a read is cut');
  const spoken = sent2.filter(m => m.type === 'audio_chunk').flatMap(m => m.words.map(w => w.text)).join(' ');
  console.log(ok(spoken === `${LONG} ${LONG}`), 'every word is still read, in order');
}
