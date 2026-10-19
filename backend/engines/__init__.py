"""TTS engine registry.

Engines whose Python package isn't installed are skipped, so the server runs
with whatever is available (Kokoro by default).

Voice ids sent by the extension are "<engine>:<voice>", e.g. "supertonic:F1".
A plain id with no prefix (e.g. "af_bella", what older versions saved) means
a Kokoro voice.
"""
import gc
import logging
from typing import Dict, List, Tuple

from .base import OUTPUT_SAMPLE_RATE, Segment, TTSEngine, resample  # noqa: F401
from .kokoro_engine import KokoroEngine
from .supertonic_engine import SupertonicEngine

logger = logging.getLogger(__name__)

ENGINE_CLASSES = [KokoroEngine, SupertonicEngine]
DEFAULT_ENGINE = 'kokoro'

_engines: Dict[str, TTSEngine] = {}


def load_engines() -> Dict[str, TTSEngine]:
    """Create every installed engine (cheap: models load on first use)."""
    if not _engines:
        for cls in ENGINE_CLASSES:
            if cls.is_available():
                _engines[cls.id] = cls()
                logger.info(f"Engine available: {cls.name}")
            else:
                logger.info(f"Engine not installed: {cls.name} (to add it: {cls.install_hint})")
    return _engines


def list_voices() -> List[dict]:
    """All voices from installed engines, for the extension's dropdown."""
    out = []
    for engine in load_engines().values():
        for v in engine.voices():
            out.append({
                'id': v['id'] if engine.id == DEFAULT_ENGINE else f"{engine.id}:{v['id']}",
                'name': v['name'],
                'engine': engine.id,
                'engineName': engine.name,
                'exactTimings': engine.exact_timings,
                'minSpeed': engine.min_speed,
                'maxSpeed': engine.max_speed,
            })
    return out


def use_only(active: TTSEngine) -> None:
    """Keep one model in memory: unload every other engine that's loaded."""
    unloaded = False
    for engine in load_engines().values():
        if engine is not active and engine.is_loaded():
            logger.info(f"Switching to {active.name}: unloading {engine.name}")
            engine.unload()
            unloaded = True
    if unloaded:
        gc.collect()


def resolve_voice(voice_id: str) -> Tuple[TTSEngine, str]:
    """Map a voice id from the extension to (engine, voice). Unknown ids fall
    back to the default engine's default voice."""
    engines = load_engines()
    engine_id, _, voice = (voice_id or '').partition(':')
    if not voice:  # no prefix: a Kokoro voice
        engine_id, voice = DEFAULT_ENGINE, engine_id
    engine = engines.get(engine_id)
    if engine is None:
        logger.warning(f"Voice '{voice_id}' needs engine '{engine_id}', which isn't installed; using the default")
        engine = engines.get(DEFAULT_ENGINE) or next(iter(engines.values()))
        return engine, engine.default_voice()
    if voice not in {v['id'] for v in engine.voices()}:
        logger.warning(f"Unknown voice '{voice}' for {engine.name}; using {engine.default_voice()}")
        voice = engine.default_voice()
    return engine, voice
