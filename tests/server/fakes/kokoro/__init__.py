# Stand-in for kokoro.KPipeline: ~0.4s CPU-ish work per segment, word timestamps
import time, re, numpy as np
LOG = []
class _A:
    def __init__(s, a): s.a = a
    def cpu(s): return s
    def numpy(s): return s.a
class _Out:
    def __init__(s, a): s.audio = _A(a)
class _Tok:
    def __init__(s, text, st, en): s.text, s.start_ts, s.end_ts = text, st, en
class _Res:
    def __init__(s, toks, audio): s.tokens, s.output = toks, _Out(audio)
class KPipeline:
    def __init__(self, lang_code='a', model=True):
        self.lang_code = lang_code
        self.model = object() if model is True else model
        LOG.append(('init', lang_code, id(self.model)))
    def __call__(self, text, voice=None, speed=1.0):
        for seg in re.split(r'(?<=[.!?])\s+', text):
            if not seg: continue
            time.sleep(0.4)  # blocking, like real inference
            LOG.append(('step', self.lang_code, voice, seg[:20]))
            words = re.findall(r"\w+|[^\w\s]", seg)
            toks, t = [], 0.1
            for w in words:
                d = 0.3 / speed
                toks.append(_Tok(w, t, t + d)); t += d
            yield _Res(toks, np.zeros(int((t + 0.1) * 24000), dtype=np.float32))
