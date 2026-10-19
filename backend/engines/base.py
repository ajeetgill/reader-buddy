"""Common pieces for Reader Buddy TTS engines.

An engine turns a list of sentences into audio, one Segment at a time, so the
server can stream each piece as soon as it exists and stop between pieces when
a read is cancelled.

To add an engine: subclass TTSEngine, fill in the class attributes, implement
is_available(), voices() and synthesize(), and register it in engines/__init__.py.
"""
import re
from dataclasses import dataclass, field
from typing import Iterator, List, Optional

import numpy as np

# Everything the extension receives is 24 kHz mono; engines with another rate
# are resampled by the server.
OUTPUT_SAMPLE_RATE = 24000


@dataclass
class Segment:
    """One piece of generated speech.

    audio: mono float32 samples at the engine's sample_rate
    words: [{'text', 'start', 'end'}] in seconds, relative to this segment
    """
    audio: np.ndarray
    words: List[dict] = field(default_factory=list)


class TTSEngine:
    id = 'base'                 # used in voice ids: "<engine id>:<voice>"
    name = 'Base engine'        # shown in the voice dropdown
    sample_rate = OUTPUT_SAMPLE_RATE
    exact_timings = False       # True if word timings come from the model itself
    min_speed = 0.5
    max_speed = 4.0
    install_hint = ''           # how to install this engine, for logs

    @staticmethod
    def is_available() -> bool:
        """True if the engine's Python package is installed (don't load models here)."""
        raise NotImplementedError

    def voices(self) -> List[dict]:
        """[{'id': voice id without engine prefix, 'name': display name}]"""
        raise NotImplementedError

    def default_voice(self) -> str:
        return self.voices()[0]['id']

    def is_loaded(self) -> bool:
        """True if the model is in memory."""
        return False

    def unload(self) -> None:
        """Free the model's memory (it reloads on next use)."""

    def effective_speed(self, speed: float) -> float:
        return max(self.min_speed, min(self.max_speed, float(speed)))

    def synthesize(self, sentences: List[str], voice: str, speed: float,
                   lang: Optional[str] = None) -> Iterator[Segment]:
        """Yield Segments for the given sentences, in order. Blocking; the
        server runs each step in a worker thread."""
        raise NotImplementedError


# ---------------------------------------------------------------------------
# Audio helpers
# ---------------------------------------------------------------------------

def resample(audio: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    """Band-limited resampling with numpy's FFT (no scipy needed).

    Fine for sentence-length segments; edges are near-silent anyway.
    """
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if src_rate == dst_rate or audio.size == 0:
        return audio
    n_out = int(round(audio.size * dst_rate / src_rate))
    spectrum = np.fft.rfft(audio)
    n_bins_out = n_out // 2 + 1
    if n_bins_out <= spectrum.size:
        spectrum = spectrum[:n_bins_out]
    else:
        spectrum = np.concatenate([spectrum, np.zeros(n_bins_out - spectrum.size, dtype=spectrum.dtype)])
    out = np.fft.irfft(spectrum, n=n_out) * (n_out / audio.size)
    return out.astype(np.float32)


def voiced_span(audio: np.ndarray, sample_rate: int, threshold: float = 0.02):
    """(start, end) in seconds of the part of `audio` that isn't silence."""
    audio = np.asarray(audio).reshape(-1)
    if audio.size == 0:
        return 0.0, 0.0
    peak = float(np.max(np.abs(audio))) or 1.0
    loud = np.nonzero(np.abs(audio) > peak * threshold)[0]
    if loud.size == 0:
        return 0.0, audio.size / sample_rate
    return loud[0] / sample_rate, (loud[-1] + 1) / sample_rate


_WORD_RE = re.compile(r'\S+')


def estimate_word_timings(text: str, start: float, end: float) -> List[dict]:
    """Spread the words of `text` over [start, end] seconds.

    For engines that don't report word timings. Each word gets time in
    proportion to its letters, plus a little extra after commas and sentence
    ends, which is close enough to keep the highlight on the right word most
    of the time.
    """
    tokens = [m.group(0) for m in _WORD_RE.finditer(text)]
    tokens = [t for t in tokens if any(ch.isalnum() for ch in t)]
    if not tokens or end <= start:
        return []
    weights = []
    for t in tokens:
        w = sum(ch.isalnum() for ch in t) + 1.5        # +1.5: per-word overhead
        if t[-1] in ',;:':
            w += 2.0
        elif t[-1] in '.!?…' or t.rstrip('"\'”’)]')[-1:] in ('.', '!', '?'):
            w += 3.0
        weights.append(w)
    total = sum(weights)
    span = end - start
    words, t = [], start
    for tok, w in zip(tokens, weights):
        d = span * w / total
        words.append({'text': tok, 'start': round(t, 3), 'end': round(t + d, 3)})
        t += d
    return words
