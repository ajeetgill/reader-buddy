# Stand-in for the supertonic package (API per its docs): 44.1 kHz, (1, N) float32 wav
import os, time, numpy as np
CALLS = []
class TTS:
    def __init__(self, model='supertonic-2', model_dir=None, auto_download=True, **kw):
        if os.environ.get('FAKE_ST_NO_MODEL_KW') and model != 'supertonic-2':
            raise ValueError(f"Unknown model {model}")
        self.model_name = model
        self.sample_rate = 44100
        self.voice_style_names = [f'F{i}' for i in range(1,6)] + [f'M{i}' for i in range(1,6)]
        CALLS.append(('init', model))
    def get_voice_style(self, voice_name):
        if voice_name not in self.voice_style_names: raise KeyError(voice_name)
        return {'style': voice_name}
    def synthesize(self, text, voice_style, total_steps=5, speed=1.05, max_chunk_length=None, silence_duration=0.3, lang='en', verbose=False):
        if not (0.7 <= speed <= 2.0): raise ValueError(f'speed {speed} out of range')
        if os.environ.get('FAKE_ST_FAIL'): raise RuntimeError('onnx exploded')
        time.sleep(0.2)
        CALLS.append(('synth', lang, round(speed,3), voice_style['style'], text[:25]))
        sr = self.sample_rate
        voiced = 0.06 * len(text) / speed          # seconds of speech
        lead, tail = 0.12, 0.2                     # silence the model leaves around speech
        t = np.arange(int(voiced*sr)) / sr
        speech = 0.5*np.sin(2*np.pi*220*t).astype(np.float32)
        wav = np.concatenate([np.zeros(int(lead*sr), np.float32), speech, np.zeros(int(tail*sr), np.float32)])
        return wav.reshape(1, -1), np.array([len(wav)/sr], dtype=np.float32)
