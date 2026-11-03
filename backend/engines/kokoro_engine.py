"""Kokoro-82M engine: English voices with exact word timings."""
import importlib.util
import logging
from threading import Lock
from typing import List, Optional

from .base import Segment, TTSEngine

logger = logging.getLogger(__name__)

VOICES = [
    ('af_bella', 'Bella (American Female)'),
    ('af_nicole', 'Nicole (American Female)'),
    ('af_sarah', 'Sarah (American Female)'),
    ('af_sky', 'Sky (American Female)'),
    ('af_heart', 'Heart (American Female)'),
    ('am_adam', 'Adam (American Male)'),
    ('am_michael', 'Michael (American Male)'),
    ('bf_emma', 'Emma (British Female)'),
    ('bf_isabella', 'Isabella (British Female)'),
    ('bm_george', 'George (British Male)'),
    ('bm_lewis', 'Lewis (British Male)'),
]


class KokoroEngine(TTSEngine):
    id = 'kokoro'
    name = 'Kokoro'
    sample_rate = 24000
    exact_timings = True
    min_speed = 0.5
    max_speed = 4.0
    install_hint = 'pip install kokoro'

    def __init__(self):
        # One pipeline per accent ('a' American, 'b' British) sharing one model
        self._pipelines = {}
        self._lock = Lock()

    @staticmethod
    def is_available() -> bool:
        return importlib.util.find_spec('kokoro') is not None

    def voices(self) -> List[dict]:
        return [{'id': vid, 'name': name} for vid, name in VOICES]

    def default_voice(self) -> str:
        return 'af_bella'

    def is_loaded(self) -> bool:
        return bool(self._pipelines)

    def unload(self) -> None:
        with self._lock:
            self._pipelines.clear()
        try:
            import torch
            if hasattr(torch, 'mps') and torch.backends.mps.is_available():
                torch.mps.empty_cache()
        except Exception:
            pass

    @staticmethod
    def lang_code_for_voice(voice: str) -> str:
        """Kokoro voice ids start with the language code: 'a' American, 'b' British."""
        return 'b' if voice.startswith('b') else 'a'

    def pipeline(self, voice: str):
        from kokoro import KPipeline
        lang = self.lang_code_for_voice(voice)
        with self._lock:
            if lang not in self._pipelines:
                logger.info(f"Loading Kokoro pipeline for lang_code='{lang}'...")
                existing = next(iter(self._pipelines.values()), None)
                model = existing.model if existing is not None else True
                self._pipelines[lang] = KPipeline(lang_code=lang, model=model)
                logger.info(f"Kokoro pipeline '{lang}' loaded")
            return self._pipelines[lang]

    @staticmethod
    def word_timings(result) -> List[dict]:
        """Kokoro's own word timestamps for one result, punctuation dropped."""
        words = []
        for t in (result.tokens or []):
            start = getattr(t, 'start_ts', None)
            end = getattr(t, 'end_ts', None)
            if start is None or end is None:
                continue
            if not any(ch.isalnum() for ch in t.text):
                continue
            words.append({'text': t.text, 'start': round(start, 3), 'end': round(end, 3)})
        return words

    def synthesize(self, sentences, voice, speed, lang: Optional[str] = None):
        pipeline = self.pipeline(voice)
        # One sentence per call, so each step is short: a cancel (stop, speed or
        # voice change) then waits at most one sentence before the new read
        # starts. Kokoro handles each piece of text independently anyway.
        for sentence in sentences:
            if not sentence.strip():
                continue
            for result in pipeline(sentence, voice=voice, speed=self.effective_speed(speed)):
                if result.output is None or result.output.audio is None:
                    continue
                audio = result.output.audio.cpu().numpy()
                yield Segment(audio=audio, words=self.word_timings(result))
