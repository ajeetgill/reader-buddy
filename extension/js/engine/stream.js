// stream.js — one read, from text to the stream of messages the extension plays.
//
// A port of handle_tts_streaming in backend/server_streaming.py: the same
// messages (stream_start, audio_chunk with word timings, stream_end,
// stream_cancelled, error) in the same shapes, so the player, cache and
// highlight can't tell which backend produced them.

import { chunkPlan, estimateSentences } from './text-chunker.js';

export const STREAM_EACH_SEGMENT_SECONDS = 20.0;  // send every generated piece until this much audio is out

export function pcm16Base64(float32) {
  const pcm = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const v = Math.max(-1, Math.min(1, float32[i]));
    pcm[i] = Math.trunc(v * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function concat(list) {
  if (list.length === 1) return list[0];
  const out = new Float32Array(list.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of list) { out.set(a, at); at += a.length; }
  return out;
}

// Audio can't start until the first piece is made, and a long first sentence
// takes a second or more (the model runs about 6x faster than speech). Cut it
// at a comma near its middle so the first piece is short; the rest follows
// while that plays. Short sentences are left alone.
export const FIRST_SENTENCE_SPLIT_WORDS = 14;
export function splitFirstSentence(sentence) {
  const words = sentence.split(/\s+/).filter(Boolean).length;
  if (words < FIRST_SENTENCE_SPLIT_WORDS) return [sentence];
  const mid = sentence.length / 2;
  let cut = -1;
  for (const m of sentence.matchAll(/[,;:—–]\s+/g)) {
    const at = m.index + m[0].length;
    const left = sentence.slice(0, at).split(/\s+/).filter(Boolean).length;
    if (left < 4 || words - left < 4) continue;
    if (cut < 0 || Math.abs(at - mid) < Math.abs(cut - mid)) cut = at;
  }
  if (cut < 0) return [sentence];
  return [sentence.slice(0, cut).trim(), sentence.slice(cut).trim()];
}

// request: { requestId, text, voice, speed, lang }
// engine:  { id, name, sampleRate, exactTimings, effectiveSpeed(speed), synthesize(sentence, voice, speed) }
// send(message), isCancelled()
export async function streamRead(request, engine, send, isCancelled) {
  const requestId = request.requestId || '';
  const rate = engine.sampleRate;
  try {
    const text = request.text || '';
    const speed = Number(request.speed) || 1.0;
    if (!text) {
      send({ type: 'error', error: 'No text provided', requestId });
      return;
    }
    const effective = engine.effectiveSpeed(speed);

    send({
      type: 'stream_start',
      requestId,
      sampleRate: rate,
      channels: 1,
      format: 'pcm16',
      totalSentences: estimateSentences(text),
      wordTimings: true,
      timing: engine.exactTimings ? 'exact' : 'estimated',
      engine: engine.id,
      engineName: engine.name,
      speed,
      effectiveSpeed: effective
    });

    let chunkIndex = 0;
    let totalSamples = 0;
    let processedChunks = 0;

    const sendAudio = (samplesList, words, batchComplete = false) => {
      const combined = concat(samplesList);
      const message = {
        type: 'audio_chunk',
        requestId,
        chunk: pcm16Base64(combined),
        chunkIndex,
        chunkNumber: processedChunks,
        totalChunks: null,
        samples: combined.length,
        words   // times in seconds from the start of THIS chunk
      };
      if (batchComplete) message.batchComplete = true;
      send(message);
      chunkIndex++;
      totalSamples += combined.length;
    };

    let firstChunk = true;
    for (let sentences of chunkPlan(text, request.lang)) {
      if (isCancelled()) break;
      if (firstChunk) {
        firstChunk = false;
        if (sentences.length) sentences = [...splitFirstSentence(sentences[0]), ...sentences.slice(1)];
      }
      let batchSamples = [];
      let batchWords = [];
      let batchSeconds = 0;
      try {
        for (const sentence of sentences) {
          if (isCancelled()) break;
          for await (const segment of engine.synthesize(sentence, request.voice, effective)) {
            if (isCancelled()) break;
            if (!segment.audio.length) continue;
            for (const w of segment.words) {
              batchWords.push({
                text: w.text,
                start: Math.round((batchSeconds + w.start) * 1000) / 1000,
                end: Math.round((batchSeconds + w.end) * 1000) / 1000
              });
            }
            batchSamples.push(segment.audio);
            batchSeconds += segment.audio.length / rate;

            // Early on, send every piece as soon as it exists (fast start);
            // later, every 5 pieces (fewer, larger messages)
            const early = totalSamples / rate < STREAM_EACH_SEGMENT_SECONDS;
            if (batchSamples.length >= (early ? 1 : 5)) {
              sendAudio(batchSamples, batchWords);
              batchSamples = []; batchWords = []; batchSeconds = 0;
            }
          }
        }
        if (batchSamples.length && !isCancelled()) sendAudio(batchSamples, batchWords, true);
      } catch (e) {
        console.error(`Error processing chunk ${processedChunks} with ${engine.name}:`, e);
        if (chunkIndex === 0) {
          // Nothing played yet: tell the user instead of going quiet
          send({ type: 'error', error: `${engine.name} failed: ${e && e.message || e}`, requestId });
          return;
        }
        // Otherwise continue with the next chunk
      }
      processedChunks++;
    }

    if (isCancelled()) {
      send({ type: 'stream_cancelled', requestId });
      return;
    }
    send({
      type: 'stream_end',
      requestId,
      totalChunks: chunkIndex,
      totalSamples,
      duration: totalSamples / rate
    });
  } catch (e) {
    console.error('Streaming error:', e);
    send({ type: 'error', error: `Streaming failed: ${e && e.message || e}`, requestId });
  }
}
