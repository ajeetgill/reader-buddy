#!/usr/bin/env python3
"""Reader Buddy TTS server.

WebSocket on ws://localhost:8001 streams speech to the extension; a small
Flask app on http://localhost:8000/health reports status. Speech comes from
pluggable engines (see engines/): Kokoro by default, Supertonic 3 if installed.
"""
import gc
import os
import re
import json
import time
import base64
import asyncio
import logging
import websockets
from flask import Flask, jsonify
from flask_cors import CORS
import numpy as np
from threading import Thread, Lock, Event
import pysbd

import engines
from engines import OUTPUT_SAMPLE_RATE, resample

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app, resources={
    r"/*": {
        "origins": ["chrome-extension://*", "http://localhost:*"],
        "methods": ["GET", "POST", "OPTIONS"],
        "allow_headers": ["Content-Type"]
    }
})

# Models aren't built for concurrent calls, and parallel requests would only
# fight for the CPU anyway — one synthesis step at a time.
_synth_lock = Lock()

# Only the extension (and local scripts) may connect. A web page always sends
# its own Origin, so an ordinary site can't open a socket to this server;
# programs that aren't browsers send none.
ALLOWED_ORIGINS = [re.compile(r'chrome-extension://[a-p]{32}'), None]

# When the server is started at login (autostart_macos.sh / autostart_linux.sh)
# it shouldn't hold a model in memory all day:
#   READER_BUDDY_LAZY=1                  load the model on the first read, not at start
#   READER_BUDDY_IDLE_UNLOAD_MINUTES=15  free the model after this long without a read (0 = never)
LAZY_START = os.environ.get('READER_BUDDY_LAZY') == '1'
try:
    IDLE_UNLOAD_SECONDS = max(0.0, float(os.environ.get('READER_BUDDY_IDLE_UNLOAD_MINUTES', '0') or 0)) * 60
except ValueError:
    IDLE_UNLOAD_SECONDS = 0.0
_last_used = time.monotonic()


class _QuietRefusals(logging.Filter):
    """A refused web page is one line in the log, not a traceback."""
    def filter(self, record):
        exc = record.exc_info[1] if record.exc_info else None
        if isinstance(exc, websockets.exceptions.InvalidOrigin):
            logger.info(f"Refused a connection from a web page ({exc})")
            return False
        return True


logging.getLogger('websockets.server').addFilter(_QuietRefusals())


def _touch():
    global _last_used
    _last_used = time.monotonic()


def unload_if_idle(idle_seconds):
    """Free every loaded model if nothing has been read for idle_seconds.
    Returns True if something was unloaded. The next read loads it again."""
    if time.monotonic() - _last_used < idle_seconds:
        return False
    if not _synth_lock.acquire(blocking=False):
        return False  # a read is in progress
    try:
        if time.monotonic() - _last_used < idle_seconds:
            return False
        loaded = [e for e in engines.load_engines().values() if e.is_loaded()]
        for engine in loaded:
            logger.info(f"Idle for {idle_seconds / 60:.0f} min: unloading {engine.name}")
            engine.unload()
        if loaded:
            gc.collect()
        return bool(loaded)
    finally:
        _synth_lock.release()


async def idle_watch(idle_seconds):
    while True:
        await asyncio.sleep(min(60.0, max(1.0, idle_seconds / 2)))
        await asyncio.to_thread(unload_if_idle, idle_seconds)

# Batch size configuration
# Adjust these values to control audio cohesion vs initial latency trade-off
BATCH_CONFIG = {
    'initial_base': 7,      # Base sentences for first batch
    'initial_max': 10,      # Max sentences for first batch at high speed
    'regular_base': 12,     # Base sentences for subsequent batches  
    'regular_max': 18,      # Max sentences at high speed
    'min_words': 20,        # Minimum words per chunk (group short sentences)
    'max_words': 100,       # Maximum words per chunk
    'short_sentence_threshold': 10  # Words - sentences shorter than this are grouped
}

@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({
        "status": "ok",
        "service": "Reader Buddy TTS Backend (Streaming WebSocket)",
        "websocket": True,
        "streaming": True,
        "engines": [e.name for e in engines.load_engines().values()]
    })

def split_into_sentences(text, lang=None):
    """Split text into sentences using advanced boundary detection"""
    # Initialize pySBD segmenter with proper language support
    code = (lang or 'en').lower().split('-')[0].split('_')[0]
    try:
        seg = pysbd.Segmenter(language=code, clean=False)
    except ValueError:
        seg = pysbd.Segmenter(language="en", clean=False)
    
    # Use pySBD to segment text into sentences
    # This handles abbreviations, URLs, numbers, etc. automatically
    sentences = seg.segment(text)
    
    # Filter out empty sentences and clean up
    sentences = [s.strip() for s in sentences if s.strip()]
    
    # Log sentence boundaries for debugging
    logger.debug(f"Split text into {len(sentences)} sentences")
    for i, sent in enumerate(sentences[:5]):  # Log first 5 sentences
        logger.debug(f"Sentence {i}: {sent[:50]}...")
    
    return sentences

def group_sentences_into_chunks(sentences, is_first_batch=False):
    """Group sentences into chunks based on word count and natural boundaries"""
    chunks = []
    current_chunk = []
    current_word_count = 0
    
    # Use appropriate limits based on batch type
    min_words = BATCH_CONFIG['min_words']
    max_words = BATCH_CONFIG['max_words']
    short_threshold = BATCH_CONFIG['short_sentence_threshold']
    
    # For first batch, use smaller limits for faster initial playback
    if is_first_batch:
        max_words = min(50, max_words)  # Cap first batch at 50 words
    
    for idx, sentence in enumerate(sentences):
        word_count = len(sentence.split())
        
        # If adding this sentence would exceed max words and we have content
        if current_word_count + word_count > max_words and current_chunk:
            # Check if we meet minimum requirements
            if current_word_count >= min_words:
                chunks.append(current_chunk)
                current_chunk = [sentence]
                current_word_count = word_count
            else:
                # Still add to current chunk despite exceeding max
                current_chunk.append(sentence)
                current_word_count += word_count
        else:
            current_chunk.append(sentence)
            current_word_count += word_count
            
            # Check if this is a good breaking point
            # Break on paragraph boundaries or after questions
            if (sentence.endswith('?') or 
                sentence.endswith('.') and current_word_count >= min_words):
                # Don't break if next sentence is very short (like "Yes." or "No.")
                # (use the position, not sentences.index(): repeated sentences
                # would find the first copy, and index() is O(n) per sentence)
                next_idx = idx + 1
                if next_idx < len(sentences):
                    next_sentence = sentences[next_idx]
                    next_word_count = len(next_sentence.split())
                    if next_word_count > short_threshold or current_word_count >= max_words * 0.8:
                        chunks.append(current_chunk)
                        current_chunk = []
                        current_word_count = 0
    
    # Add remaining sentences
    if current_chunk:
        chunks.append(current_chunk)
    
    # Log chunking results
    logger.debug(f"Grouped {len(sentences)} sentences into {len(chunks)} chunks")
    for i, chunk in enumerate(chunks[:3]):  # Log first 3 chunks
        words = sum(len(s.split()) for s in chunk)
        logger.debug(f"Chunk {i}: {len(chunk)} sentences, {words} words")
    
    return chunks

# ---------------------------------------------------------------------------
# Fast start: the first audio should arrive after one sentence, not a whole
# chunk. Chunks ramp up (one sentence, then ~40 words, then normal size) and
# text is split into sentences a paragraph at a time while audio is generated.
# ---------------------------------------------------------------------------
FIRST_CHUNK_WORDS = (6, 30)     # (at least, at most) words in the first chunk
SECOND_CHUNK_WORDS = (40, 60)
STREAM_EACH_SEGMENT_SECONDS = 20.0  # send every generated piece until this much audio is out
MAX_PARAGRAPH_CHARS = 1500      # longer paragraphs are cut into pieces for the splitter

_ROUGH_SENTENCE_END = re.compile(r'(?<=[.!?])\s+(?=["“(\[]?[A-Z0-9])')


def take_sentences(sentences, min_words, max_words):
    """Take sentences from the front until min_words is reached (always at
    least one sentence, never more than max_words after the first)."""
    head, n = [], 0
    for s in sentences:
        w = len(s.split())
        if head and (n >= min_words or n + w > max_words):
            break
        head.append(s)
        n += w
    return head, sentences[len(head):]


def split_first_clause(sentence, min_words=6, max_words=16):
    """For a long opening sentence, return (first clause, rest) split at a
    comma/semicolon/colon between min_words and max_words, else (sentence, None).
    Kokoro pauses at that punctuation anyway, so it sounds the same."""
    words = sentence.split()
    if len(words) <= max_words:
        return sentence, None
    for i in range(min_words - 1, min(max_words, len(words) - min_words)):
        if words[i][-1:] in ',;:':
            return ' '.join(words[:i + 1]), ' '.join(words[i + 1:])
    return sentence, None


def text_pieces(text):
    """Paragraphs, with very long ones cut at rough sentence ends so the
    (slow) sentence splitter never has to process a huge block up front."""
    for para in re.split(r'\n+', text):
        para = para.strip()
        if not para:
            continue
        if len(para) <= MAX_PARAGRAPH_CHARS:
            yield para
            continue
        piece = ''
        for part in _ROUGH_SENTENCE_END.split(para):
            if piece and len(piece) + len(part) > MAX_PARAGRAPH_CHARS:
                yield piece
                piece = part
            else:
                piece = f'{piece} {part}'.strip()
        if piece:
            yield piece


def estimate_sentences(text):
    return max(1, len(re.findall(r'[.!?](?:\s|$)', text)))


# Remember the engine in use so the next server start warms up the right one
LAST_ENGINE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.last_engine')


def warm_up():
    """Load the last-used model and run a tiny synthesis, so the first real
    read doesn't pay for model loading and the slow first run."""
    try:
        available = engines.load_engines()
        last = None
        try:
            with open(LAST_ENGINE_FILE) as f:
                last = f.read().strip()
        except OSError:
            pass
        engine = available.get(last) or available.get(engines.DEFAULT_ENGINE) or next(iter(available.values()))
        logger.info(f"Warming up {engine.name}...")
        with _synth_lock:
            engines.use_only(engine)
            for _ in engine.synthesize(['Ready.'], engine.default_voice(), 1.0, 'en'):
                pass
        logger.info(f"{engine.name} ready")
    except Exception as e:
        logger.warning(f"Warm-up failed (the first read will be slower): {e}")


def _activate(engine):
    """One model in memory at a time; waits for any step in progress."""
    with _synth_lock:
        engines.use_only(engine)
        _touch()
    try:
        with open(LAST_ENGINE_FILE, 'w') as f:
            f.write(engine.id)
    except OSError:
        pass


def _next_segment(gen):
    """Run one engine step (blocking) — called via asyncio.to_thread."""
    with _synth_lock:
        try:
            return next(gen, None)
        finally:
            _touch()


async def handle_tts_streaming(websocket, data, cancel_event):
    """Stream speech for one request.

    Synthesis runs in a worker thread one engine step at a time, so the event
    loop stays free (pings, other requests, cancel messages) and a cancel takes
    effect after the current step instead of after the whole text.
    """
    request_id = data.get('requestId', '')
    try:
        text = data.get('text', '')
        speed = float(data.get('speed', 1.0) or 1.0)
        lang = data.get('lang')

        if not text:
            await websocket.send(json.dumps({
                'type': 'error',
                'error': 'No text provided',
                'requestId': request_id
            }))
            return

        engine, voice = engines.resolve_voice(data.get('voice', ''))
        await asyncio.to_thread(_activate, engine)
        effective_speed = engine.effective_speed(speed)
        logger.info(f"TTS streaming request {request_id} - {engine.name} voice {voice}, "
                    f"speed {speed}{f' (capped to {effective_speed})' if effective_speed != speed else ''}, "
                    f"lang {lang or '-'}, text length {len(text)}")

        await websocket.send(json.dumps({
            'type': 'stream_start',
            'requestId': request_id,
            'sampleRate': OUTPUT_SAMPLE_RATE,
            'channels': 1,
            'format': 'pcm16',
            'totalSentences': estimate_sentences(text),
            'wordTimings': True,
            'timing': 'exact' if engine.exact_timings else 'estimated',
            'engine': engine.id,
            'engineName': engine.name,
            'speed': speed,
            'effectiveSpeed': effective_speed
        }))

        chunk_index = 0
        total_samples = 0
        logger.info("Streaming with word timings; splitting text as it goes")

        async def send_audio(samples_list, words, processed_chunks, batch_complete=False):
            nonlocal chunk_index, total_samples
            if not words:
                logger.warning(f"Chunk {chunk_index}: no word timings for this audio")
            combined = np.concatenate(samples_list)
            audio_int16 = (np.clip(combined, -1.0, 1.0) * 32767).astype(np.int16)
            msg = {
                'type': 'audio_chunk',
                'requestId': request_id,
                'chunk': base64.b64encode(audio_int16.tobytes()).decode('utf-8'),
                'chunkIndex': chunk_index,
                'chunkNumber': processed_chunks,
                'totalChunks': None,  # not known up front any more
                'samples': len(audio_int16),
                # Word timings in seconds relative to the start of THIS chunk
                'words': words
            }
            if batch_complete:
                msg['batchComplete'] = True
            await websocket.send(json.dumps(msg))
            chunk_index += 1
            total_samples += len(audio_int16)

        processed_chunks = 0
        for piece in text_pieces(text):
            if cancel_event.is_set():
                break
            sentences = await asyncio.to_thread(split_into_sentences, piece, lang)
            plan = []
            while sentences and processed_chunks + len(plan) < 2:
                first = processed_chunks + len(plan) == 0
                if first:
                    clause, rest = split_first_clause(sentences[0])
                    if rest:
                        sentences = [clause, rest] + sentences[1:]
                limits = FIRST_CHUNK_WORDS if first else SECOND_CHUNK_WORDS
                head, sentences = take_sentences(sentences, *limits)
                if first and len(head) > 1 and head[0].endswith((',', ';', ':')):
                    sentences = head[1:] + sentences   # just the clause, rest goes next
                    head = head[:1]
                plan.append(head)
            if sentences:
                plan += group_sentences_into_chunks(sentences)

            for chunk_sentences in plan:
                if cancel_event.is_set():
                    break
                if not ' '.join(chunk_sentences).strip():
                    continue

                logger.info(f"Processing chunk {processed_chunks}: {len(chunk_sentences)} sentences, "
                            f"{len(' '.join(chunk_sentences).split())} words")

                batch_samples = []
                batch_words = []
                batch_seconds = 0.0
                try:
                    gen = engine.synthesize(chunk_sentences, voice, effective_speed, lang)
                    while not cancel_event.is_set():
                        segment = await asyncio.to_thread(_next_segment, gen)
                        if segment is None or cancel_event.is_set():
                            break
                        audio = np.asarray(segment.audio, dtype=np.float32).reshape(-1)
                        if audio.size == 0:
                            continue
                        if engine.sample_rate != OUTPUT_SAMPLE_RATE:
                            audio = resample(audio, engine.sample_rate, OUTPUT_SAMPLE_RATE)
                        for w in segment.words:
                            batch_words.append({
                                'text': w['text'],
                                'start': round(batch_seconds + w['start'], 3),
                                'end': round(batch_seconds + w['end'], 3),
                            })
                        batch_samples.append(audio)
                        batch_seconds += len(audio) / OUTPUT_SAMPLE_RATE

                        # Early on, send every piece as soon as it exists (fast
                        # start); later, every 5 pieces (fewer, larger messages)
                        early = total_samples / OUTPUT_SAMPLE_RATE < STREAM_EACH_SEGMENT_SECONDS
                        if len(batch_samples) >= (1 if early else 5):
                            await send_audio(batch_samples, batch_words, processed_chunks)
                            batch_samples, batch_words, batch_seconds = [], [], 0.0

                    if batch_samples and not cancel_event.is_set():
                        await send_audio(batch_samples, batch_words, processed_chunks, batch_complete=True)
                except websockets.exceptions.ConnectionClosed:
                    raise
                except Exception as e:
                    logger.exception(f"Error processing chunk {processed_chunks} with {engine.name}: {e}")
                    if chunk_index == 0:
                        # Nothing played yet: tell the user instead of going quiet
                        await websocket.send(json.dumps({
                            'type': 'error',
                            'error': f'{engine.name} failed: {e}',
                            'requestId': request_id
                        }))
                        return
                    # Otherwise continue with the next chunk

                processed_chunks += 1

        if cancel_event.is_set():
            logger.info(f"Request {request_id} cancelled after {chunk_index} chunks")
            await websocket.send(json.dumps({
                'type': 'stream_cancelled',
                'requestId': request_id
            }))
            return

        await websocket.send(json.dumps({
            'type': 'stream_end',
            'requestId': request_id,
            'totalChunks': chunk_index,
            'totalSamples': total_samples,
            'duration': total_samples / float(OUTPUT_SAMPLE_RATE)
        }))
        logger.info(f"Streaming completed: {chunk_index} chunks, {total_samples} samples")

    except websockets.exceptions.ConnectionClosed:
        logger.info(f"Connection closed during request {request_id}")
    except Exception as e:
        logger.exception(f"Streaming error: {e}")
        try:
            await websocket.send(json.dumps({
                'type': 'error',
                'error': f'Streaming failed: {str(e)}',
                'requestId': request_id
            }))
        except websockets.exceptions.ConnectionClosed:
            pass


async def handle_websocket(websocket):
    """Handle WebSocket connections"""
    logger.info(f"Client connected from {websocket.remote_address}")

    # requestId -> (task, cancel_event) for requests running on this connection
    active = {}

    def start_request(data):
        request_id = data.get('requestId', '')
        cancel_event = Event()
        task = asyncio.create_task(handle_tts_streaming(websocket, data, cancel_event))
        active[request_id] = (task, cancel_event)
        task.add_done_callback(lambda _t, rid=request_id: active.pop(rid, None))

    try:
        await websocket.send(json.dumps({
            'type': 'connected',
            'message': 'Connected to TTS streaming server',
            'features': ['streaming', 'sentence-based', 'pcm16', 'word-timings', 'cancel', 'engines']
        }))

        async for message in websocket:
            try:
                data = json.loads(message)
                msg_type = data.get('type', '')

                if msg_type == 'tts':
                    # Always streams; older clients' non-streaming flag is ignored
                    start_request(data)
                elif msg_type == 'cancel':
                    ids = data.get('requestIds') or [data.get('requestId', '')]
                    for rid in ids:
                        entry = active.get(rid)
                        if entry:
                            logger.info(f"Cancelling request {rid}")
                            entry[1].set()
                elif msg_type == 'ping':
                    await websocket.send(json.dumps({'type': 'pong'}))
                elif msg_type == 'get_voices':
                    await websocket.send(json.dumps({
                        'type': 'voices',
                        'voices': engines.list_voices()
                    }))

            except json.JSONDecodeError:
                await websocket.send(json.dumps({
                    'type': 'error',
                    'error': 'Invalid JSON message'
                }))
            except Exception as e:
                logger.error(f"Message handling error: {str(e)}")

    except websockets.exceptions.ConnectionClosed:
        logger.info(f"Client disconnected from {websocket.remote_address}")
    except Exception as e:
        logger.error(f"WebSocket error: {str(e)}")
    finally:
        # Stop any synthesis still running for this client
        for _task, cancel_event in list(active.values()):
            cancel_event.set()


def run_flask():
    """Run Flask server for health checks"""
    # localhost only: nothing else on your network needs to reach this
    app.run(host='127.0.0.1', port=8000, debug=False)


async def main():
    """Main async function"""
    engines.load_engines()
    # Load + warm the model in the background; requests that arrive first wait for it
    if LAZY_START:
        logger.info("Lazy start: the model loads on the first read")
    else:
        Thread(target=warm_up, daemon=True).start()

    # Start Flask in a separate thread for health checks
    flask_thread = Thread(target=run_flask, daemon=True)
    flask_thread.start()

    # Start WebSocket server
    logger.info("Starting WebSocket streaming server on ws://localhost:8001")
    async with websockets.serve(handle_websocket, "localhost", 8001, origins=ALLOWED_ORIGINS):
        if IDLE_UNLOAD_SECONDS:
            logger.info(f"Models are unloaded after {IDLE_UNLOAD_SECONDS / 60:.0f} min without a read")
            watcher = asyncio.create_task(idle_watch(IDLE_UNLOAD_SECONDS))
        await asyncio.Future()  # Run forever


if __name__ == '__main__':
    logger.info("Starting Reader Buddy WebSocket streaming server...")
    asyncio.run(main())
