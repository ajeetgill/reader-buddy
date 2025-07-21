#!/usr/bin/env python3
import os
import io
import json
import base64
import asyncio
import logging
import websockets
from flask import Flask, jsonify
from flask_cors import CORS
import soundfile as sf
import numpy as np
from kokoro import KPipeline
from threading import Thread
import pysbd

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
        "service": "Reader Buddy TTS Backend (WebSocket)",
        "websocket": True
    })

def split_into_sentences(text):
    """Split text into sentences using advanced boundary detection"""
    # Initialize pySBD segmenter with proper language support
    seg = pysbd.Segmenter(language="en", clean=False)
    
    # Use pySBD to segment text into sentences
    sentences = seg.segment(text)
    
    # Filter out empty sentences and clean up
    sentences = [s.strip() for s in sentences if s.strip()]
    
    logger.debug(f"Split text into {len(sentences)} sentences")
    return sentences

async def handle_tts_request(websocket, message):
    """Handle TTS request via WebSocket"""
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
        
        # Validate voice
        valid_voices = ['af_bella', 'af_nicole', 'af_sarah', 'af_sky', 'am_adam', 
                       'am_michael', 'bf_emma', 'bf_isabella', 'bm_george', 
                       'bm_lewis', 'af_heart']
        if voice not in valid_voices:
            logger.warning(f"Invalid voice '{voice}', defaulting to 'af_bella'")
            voice = 'af_bella'
        
        # Get TTS pipeline
        pipeline = get_tts_pipeline()
        
        # Generate speech
        try:
            # Split text into sentences for better prosody
            sentences = split_into_sentences(text)
            logger.info(f"Processing {len(sentences)} sentences")
            
            # Process sentences in batches for natural flow
            all_audio_samples = []
            batch_size = 5  # Process 5 sentences at a time for good prosody
            
            for i in range(0, len(sentences), batch_size):
                batch_sentences = sentences[i:i+batch_size]
                batch_text = ' '.join(batch_sentences)
                
                if not batch_text.strip():
                    continue
                
                logger.debug(f"Processing batch {i//batch_size + 1}: {len(batch_sentences)} sentences")
                
                # Process batch through the pipeline
                batch_audio = []
                for result in pipeline(batch_text, voice=voice, speed=speed):
                    if result.output and result.output.audio is not None:
                        batch_audio.append(result.output.audio.cpu().numpy())
                
                if batch_audio:
                    all_audio_samples.extend(batch_audio)
            
            if not all_audio_samples:
                raise ValueError("No audio generated")
            
            # Concatenate all audio samples
            audio_data = np.concatenate(all_audio_samples)
            
            # Convert to WAV format
            with io.BytesIO() as wav_buffer:
                sf.write(wav_buffer, audio_data, 24000, format='WAV')
                wav_buffer.seek(0)
                audio_bytes = wav_buffer.read()
            
            # Convert to base64 for transmission
            audio_base64 = base64.b64encode(audio_bytes).decode('utf-8')
            
            # Send audio data back to client
            await websocket.send(json.dumps({
                'type': 'audio',
                'audio': f'data:audio/wav;base64,{audio_base64}',
                'requestId': request_id,
                'text': text
            }))
            
            logger.info(f"Audio generated successfully, size: {len(audio_bytes)} bytes")
            
        except Exception as e:
            logger.error(f"TTS generation error: {str(e)}")
            await websocket.send(json.dumps({
                'type': 'error',
                'error': f'TTS generation failed: {str(e)}',
                'requestId': request_id
            }))
            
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
            'message': 'Connected to TTS server'
        }))
        
        # Handle messages
        async for message in websocket:
            try:
                data = json.loads(message)
                msg_type = data.get('type', '')
                
                if msg_type == 'tts':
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
    logger.info("Starting WebSocket server on ws://localhost:8001")
    async with websockets.serve(handle_websocket, "localhost", 8001):
        await asyncio.Future()  # Run forever

if __name__ == '__main__':
    logger.info("Starting Reader Buddy WebSocket server...")
    asyncio.run(main())