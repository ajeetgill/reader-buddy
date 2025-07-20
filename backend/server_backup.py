#!/usr/bin/env python3
import os
import io
import tempfile
import logging
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import soundfile as sf
import numpy as np
from kokoro import KPipeline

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

# For now, we'll use a single pipeline instance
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
        "service": "Reader Buddy TTS Backend"
    })

@app.route('/tts', methods=['POST'])
def text_to_speech():
    """Convert text to speech using Kokoro TTS"""
    try:
        data = request.get_json()
        if not data:
            return jsonify({"error": "No data provided"}), 400
        
        text = data.get('text', '').strip()
        speed = float(data.get('speed', 1.0))
        
        if not text:
            return jsonify({"error": "No text provided"}), 400
        
        if not 0.5 <= speed <= 2.0:
            return jsonify({"error": "Speed must be between 0.5 and 2.0"}), 400
        
        logger.info(f"TTS request - Speed: {speed}, Text length: {len(text)}")
        
        pipeline = get_tts_pipeline()
        
        # Generate audio using the pipeline
        audio_samples = []
        sample_rate = 24000  # Default sample rate for kokoro
        
        # Process text through the pipeline
        # For KPipeline, we don't specify individual voices - they're built into the model
        for result in pipeline(text, speed=speed):
            if result.output and result.output.audio is not None:
                audio_samples.append(result.output.audio.cpu().numpy())
        
        if not audio_samples:
            raise ValueError("No audio generated")
        
        # Concatenate all audio samples
        samples = np.concatenate(audio_samples)
        
        audio_buffer = io.BytesIO()
        sf.write(audio_buffer, samples, sample_rate, format='WAV')
        audio_buffer.seek(0)
        
        return send_file(
            audio_buffer,
            mimetype='audio/wav',
            as_attachment=False,
            download_name='speech.wav'
        )
    
    except Exception as e:
        logger.error(f"TTS error: {str(e)}")
        return jsonify({"error": f"TTS generation failed: {str(e)}"}), 500

@app.route('/voices', methods=['GET'])
def get_voices():
    """Get available voices"""
    return jsonify({
        "voices": [
            {"id": "default", "name": "Default Voice"}
        ]
    })

if __name__ == '__main__':
    logger.info("Starting Reader Buddy TTS Backend on port 8000")
    
    try:
        logger.info("Pre-loading TTS pipeline...")
        get_tts_pipeline()
    except Exception as e:
        logger.warning(f"Failed to pre-load TTS pipeline: {str(e)}")
    
    app.run(host='0.0.0.0', port=8000, debug=False)