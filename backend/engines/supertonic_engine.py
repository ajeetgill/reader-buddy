"""Supertonic 3 engine: 31 languages, fast on CPU (ONNX Runtime).

Optional. Install into the server's venv with:  pip install supertonic
The model (~400 MB) downloads from Hugging Face on first use.

Supertonic doesn't report word timings, so each sentence is generated on its
own and its words are spread over the sentence's audio (see
estimate_word_timings). The highlight is close but not exact.
"""
import importlib.util
import logging
import os
from threading import Lock
from typing import List, Optional

import numpy as np

from .base import Segment, TTSEngine, estimate_word_timings, voiced_span

logger = logging.getLogger(__name__)

# Languages Supertonic 3 supports (ISO 639-1)
LANGUAGES = {
    'en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr',
    'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk',
    'sl', 'sv', 'tr', 'uk', 'vi',
}

# Built-in voice styles
VOICES = [(f'F{i}', f'Female {i}') for i in range(1, 6)] + \
         [(f'M{i}', f'Male {i}') for i in range(1, 6)]

# Pause added between sentences (each sentence is generated separately)
SENTENCE_PAUSE_SECONDS = 0.15

# Supertonic's natural pace is a little slower than Kokoro's; its own default
# speed is 1.05, which we treat as "1x".
SPEED_BASE = 1.05


class SupertonicEngine(TTSEngine):
    id = 'supertonic'
    name = 'Supertonic 3'
    exact_timings = False
    # Supertonic accepts 0.7–2.0 on its own scale; in Reader Buddy terms:
    min_speed = round(0.7 / SPEED_BASE, 2)   # ≈ 0.67x
    max_speed = round(2.0 / SPEED_BASE, 2)   # ≈ 1.9x
    install_hint = 'pip install supertonic'

    def __init__(self):
        self._tts = None
        self._styles = {}
        self._lock = Lock()
        self.sample_rate = 44100  # replaced by the model's real rate once loaded

    @staticmethod
    def is_available() -> bool:
        return importlib.util.find_spec('supertonic') is not None

    def voices(self) -> List[dict]:
        return [{'id': vid, 'name': name} for vid, name in VOICES]

    def default_voice(self) -> str:
        return 'F1'

    def is_loaded(self) -> bool:
        return self._tts is not None

    def unload(self) -> None:
        with self._lock:
            self._tts = None
            self._styles.clear()

    def _load(self):
        with self._lock:
            if self._tts is not None:
                return self._tts
            from supertonic import TTS
            model = os.environ.get('READER_BUDDY_SUPERTONIC_MODEL', 'supertonic-3')
            logger.info(f"Loading Supertonic model '{model}' (first run downloads it)...")
            try:
                tts = TTS(model=model, auto_download=True)
            except (TypeError, ValueError) as e:
                # Older/newer package versions name models differently; use its default
                logger.warning(f"Supertonic didn't accept model='{model}' ({e}); using the package default")
                tts = TTS(auto_download=True)
            self.sample_rate = int(getattr(tts, 'sample_rate', None) or 44100)
            names = set(getattr(tts, 'voice_style_names', []) or [])
            if names and not names.issuperset(v for v, _ in VOICES):
                logger.warning(f"Supertonic voice styles differ from expected: {sorted(names)}")
            logger.info(f"Supertonic loaded: {getattr(tts, 'model_name', model)}, {self.sample_rate} Hz")
            self._tts = tts
            return tts

    def _style(self, tts, voice):
        if voice not in self._styles:
            self._styles[voice] = tts.get_voice_style(voice)
        return self._styles[voice]

    @staticmethod
    def pick_language(lang: Optional[str]) -> str:
        code = (lang or '').lower().split('-')[0].split('_')[0]
        return code if code in LANGUAGES else 'en'

    def synthesize(self, sentences, voice, speed, lang: Optional[str] = None):
        tts = self._load()
        style = self._style(tts, voice)
        language = self.pick_language(lang)
        st_speed = self.effective_speed(speed) * SPEED_BASE
        st_speed = max(0.7, min(2.0, st_speed))
        sr = self.sample_rate
        pause = np.zeros(int(SENTENCE_PAUSE_SECONDS * sr), dtype=np.float32)

        for i, sentence in enumerate(sentences):
            if not sentence.strip():
                continue
            wav, _duration = tts.synthesize(sentence, voice_style=style, lang=language, speed=st_speed)
            audio = np.asarray(wav, dtype=np.float32).reshape(-1)
            start, end = voiced_span(audio, sr)
            words = estimate_word_timings(sentence, start, end)
            # Pause after every sentence, including the last of a chunk, so
            # sentences either side of a chunk boundary don't run together
            audio = np.concatenate([audio, pause])
            yield Segment(audio=audio, words=words)
