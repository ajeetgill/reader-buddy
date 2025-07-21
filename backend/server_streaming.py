#!/usr/bin/env python3
import os
import io
import json
import base64
import asyncio
import logging
import websockets
import struct
from flask import Flask, jsonify
from flask_cors import CORS
import numpy as np
from kokoro import KPipeline
from threading import Thread
import re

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

# TTS pipeline instance
tts_pipeline = None

def get_tts_pipeline():
    """Get or create the TTS pipeline"""
    global tts_pipeline
    if tts_pipeline is None:
        logger.info("Loading TTS pipeline...")
        tts_pipeline = KPipeline(lang_code='a')  # American English
        logger.info("TTS pipeline loaded successfully")
    return tts_pipeline

@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({
        "status": "ok",
        "service": "Reader Buddy TTS Backend (Streaming WebSocket)",
        "websocket": True,
        "streaming": True
    })

def split_into_sentences(text):
    """Split text into sentences for better prosody"""
    # Enhanced sentence splitting with abbreviation handling
    # Don't split on common abbreviations
    text = re.sub(r'\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr)\.\s*', r'\1<PERIOD>', text)
    
    # Split on sentence boundaries
    sentences = re.split(r'(?<=[.!?])\s+(?=[A-Z])', text)
    
    # Restore periods in abbreviations
    sentences = [s.replace('<PERIOD>', '. ') for s in sentences]
    
    # Filter out empty sentences and clean up
    return [s.strip() for s in sentences if s.strip()]

async def handle_tts_streaming(websocket, message):
    """Handle TTS request with streaming audio"""
    try:
        data = json.loads(message)
        text = data.get('text', '')
        voice = data.get('voice', 'af_bella')
        speed = data.get('speed', 1.0)
        request_id = data.get('requestId', '')
        streaming = data.get('streaming', True)
        
        if not text:
            await websocket.send(json.dumps({
                'type': 'error',
                'error': 'No text provided',
                'requestId': request_id
            }))
            return
        
        logger.info(f"TTS streaming request - Voice: {voice}, Speed: {speed}, Text length: {len(text)}")
        
        # Validate voice
        valid_voices = ['af_bella', 'af_nicole', 'af_sarah', 'af_sky', 'am_adam', 
                       'am_michael', 'bf_emma', 'bf_isabella', 'bm_george', 
                       'bm_lewis', 'af_heart']
        if voice not in valid_voices:
            logger.warning(f"Invalid voice '{voice}', defaulting to 'af_bella'")
            voice = 'af_bella'
        
        # Get TTS pipeline
        pipeline = get_tts_pipeline()
        
        if streaming:
            # Send stream start message
            await websocket.send(json.dumps({
                'type': 'stream_start',
                'requestId': request_id,
                'sampleRate': 24000,
                'channels': 1,
                'format': 'pcm16',
                'totalSentences': len(split_into_sentences(text))
            }))
            
            # Sentence-based streaming for better prosody
            sentences = split_into_sentences(text)
            chunk_index = 0
            total_samples = 0
            
            for sentence_idx, sentence in enumerate(sentences):
                if not sentence:
                    continue
                    
                # Generate audio for this sentence
                sentence_samples = []
                
                try:
                    for result in pipeline(sentence, voice=voice, speed=speed):
                        if result.output and result.output.audio is not None:
                            audio_chunk = result.output.audio.cpu().numpy()
                            sentence_samples.append(audio_chunk)
                            
                            # For very long sentences, we can still stream chunks
                            if len(sentence_samples) >= 3:  # Every 3 chunks
                                combined_chunk = np.concatenate(sentence_samples)
                                sentence_samples = []
                                
                                # Convert to PCM16
                                audio_int16 = (combined_chunk * 32767).astype(np.int16)
                                audio_bytes = audio_int16.tobytes()
                                
                                # Send audio chunk
                                await websocket.send(json.dumps({
                                    'type': 'audio_chunk',
                                    'requestId': request_id,
                                    'chunk': base64.b64encode(audio_bytes).decode('utf-8'),
                                    'chunkIndex': chunk_index,
                                    'sentenceIndex': sentence_idx,
                                    'samples': len(audio_int16)
                                }))
                                
                                chunk_index += 1
                                total_samples += len(audio_int16)
                    
                    # Send remaining samples for this sentence
                    if sentence_samples:
                        combined_chunk = np.concatenate(sentence_samples)
                        audio_int16 = (combined_chunk * 32767).astype(np.int16)
                        audio_bytes = audio_int16.tobytes()
                        
                        await websocket.send(json.dumps({
                            'type': 'audio_chunk',
                            'requestId': request_id,
                            'chunk': base64.b64encode(audio_bytes).decode('utf-8'),
                            'chunkIndex': chunk_index,
                            'sentenceIndex': sentence_idx,
                            'samples': len(audio_int16),
                            'sentenceEnd': True
                        }))
                        
                        chunk_index += 1
                        total_samples += len(audio_int16)
                        
                except Exception as e:
                    logger.error(f"Error processing sentence {sentence_idx}: {str(e)}")
                    # Continue with next sentence
                    continue
            
            # Send stream end message
            await websocket.send(json.dumps({
                'type': 'stream_end',
                'requestId': request_id,
                'totalChunks': chunk_index,
                'totalSamples': total_samples,
                'duration': total_samples / 24000.0  # Duration in seconds
            }))
            
            logger.info(f"Streaming completed: {chunk_index} chunks, {total_samples} samples")
            
        else:
            # Fall back to non-streaming mode for compatibility
            await handle_tts_request(websocket, message)
            
    except Exception as e:
        logger.error(f"Streaming error: {str(e)}")
        await websocket.send(json.dumps({
            'type': 'error',
            'error': f'Streaming failed: {str(e)}',
            'requestId': request_id
        }))

async def handle_tts_request(websocket, message):
    """Handle non-streaming TTS request (fallback)"""
    try:
        data = json.loads(message)
        text = data.get('text', '')
        voice = data.get('voice', 'af_bella')
        speed = data.get('speed', 1.0)
        request_id = data.get('requestId', '')
        
        if not text:
            await websocket.send(json.dumps({
                'type': 'error',
                'error': 'No text provided',
                'requestId': request_id
            }))
            return
        
        logger.info(f"TTS request - Voice: {voice}, Speed: {speed}, Text length: {len(text)}")
        
        # Get TTS pipeline
        pipeline = get_tts_pipeline()
        
        # Generate speech
        audio_samples = []
        for result in pipeline(text, voice=voice, speed=speed):
            if result.output and result.output.audio is not None:
                audio_samples.append(result.output.audio.cpu().numpy())
        
        if not audio_samples:
            raise ValueError("No audio generated")
        
        # Concatenate all audio samples
        audio_data = np.concatenate(audio_samples)
        
        # Convert to PCM16 and then base64
        audio_int16 = (audio_data * 32767).astype(np.int16)
        audio_bytes = audio_int16.tobytes()
        audio_base64 = base64.b64encode(audio_bytes).decode('utf-8')
        
        # Send audio data back to client
        await websocket.send(json.dumps({
            'type': 'audio',
            'audio': audio_base64,
            'requestId': request_id,
            'text': text,
            'format': 'pcm16',
            'sampleRate': 24000,
            'samples': len(audio_int16)
        }))
        
        logger.info(f"Audio generated successfully, size: {len(audio_bytes)} bytes")
            
    except Exception as e:
        logger.error(f"Request handling error: {str(e)}")
        await websocket.send(json.dumps({
            'type': 'error',
            'error': f'Request failed: {str(e)}',
            'requestId': request_id
        }))

async def handle_websocket(websocket):
    """Handle WebSocket connections"""
    logger.info(f"Client connected from {websocket.remote_address}")
    
    try:
        # Send connection confirmation
        await websocket.send(json.dumps({
            'type': 'connected',
            'message': 'Connected to TTS streaming server',
            'features': ['streaming', 'sentence-based', 'pcm16']
        }))
        
        # Handle messages
        async for message in websocket:
            try:
                data = json.loads(message)
                msg_type = data.get('type', '')
                
                if msg_type == 'tts':
                    # Check if client supports streaming
                    if data.get('streaming', False):
                        await handle_tts_streaming(websocket, message)
                    else:
                        await handle_tts_request(websocket, message)
                elif msg_type == 'ping':
                    await websocket.send(json.dumps({'type': 'pong'}))
                elif msg_type == 'get_voices':
                    voices = [
                        {'id': 'af_bella', 'name': 'Bella (American Female)'},
                        {'id': 'af_nicole', 'name': 'Nicole (American Female)'},
                        {'id': 'af_sarah', 'name': 'Sarah (American Female)'},
                        {'id': 'af_sky', 'name': 'Sky (American Female)'},
                        {'id': 'am_adam', 'name': 'Adam (American Male)'},
                        {'id': 'am_michael', 'name': 'Michael (American Male)'},
                        {'id': 'bf_emma', 'name': 'Emma (British Female)'},
                        {'id': 'bf_isabella', 'name': 'Isabella (British Female)'},
                        {'id': 'bm_george', 'name': 'George (British Male)'},
                        {'id': 'bm_lewis', 'name': 'Lewis (British Male)'},
                        {'id': 'af_heart', 'name': 'Heart (American Female)'}
                    ]
                    await websocket.send(json.dumps({
                        'type': 'voices',
                        'voices': voices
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

def run_flask():
    """Run Flask server for health checks"""
    app.run(host='0.0.0.0', port=8000, debug=False)

async def main():
    """Main async function"""
    # Start Flask in a separate thread for health checks
    flask_thread = Thread(target=run_flask, daemon=True)
    flask_thread.start()
    
    # Start WebSocket server
    logger.info("Starting WebSocket streaming server on ws://localhost:8001")
    async with websockets.serve(handle_websocket, "localhost", 8001):
        await asyncio.Future()  # Run forever

if __name__ == '__main__':
    logger.info("Starting Reader Buddy WebSocket streaming server...")
    asyncio.run(main())