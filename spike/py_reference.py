# Reference word timings from the Python Kokoro engine, for the same sentences as ext/bench.js.
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'backend'))
from engines.kokoro_engine import KokoroEngine

src = open(os.path.join(HERE, 'ext', 'bench.js')).read()
block = src[src.index('const SENTENCES = ['):src.index('];', src.index('const SENTENCES = ['))]
sentences = [m.group(1).replace("\\'", "'") for m in re.finditer(r"^\s*'(.*)',?\s*$", block, re.M)]
eng = KokoroEngine()
out = []
for s in sentences:
    words, n, offset = [], 0, 0.0
    for seg in eng.synthesize([s], 'af_bella', 1.0):
        for w in seg.words:
            words.append({'text': w['text'], 'start': round(offset + w['start'], 3), 'end': round(offset + w['end'], 3)})
        n += len(seg.audio); offset = n / 24000
    out.append({'text': s, 'audioSeconds': round(n / 24000, 3), 'words': words})
os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
json.dump(out, open(os.path.join(HERE, 'results', 'python-reference.json'), 'w'), indent=1)
print(len(out), 'sentences')
for o in out[:3]: print(o['audioSeconds'], [(w['text'], w['start'], w['end']) for w in o['words']])
