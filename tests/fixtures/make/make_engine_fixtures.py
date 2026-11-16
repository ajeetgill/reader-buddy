# Expected values for the built-in voice's JavaScript ports, taken from the
# Python server's own functions. Run with the server's Python:
#   ../../../backend/venv/bin/python make_engine_fixtures.py
# Writes ../engine-chunking.json
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', '..', 'backend'))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'server', 'fakes'))   # no model needed
import server_streaming as srv
from engines.base import estimate_word_timings

TEXTS = [
    "Reader Buddy reads web pages aloud with natural sounding voices, and it runs entirely on your own computer. Nothing you read is sent anywhere. Dr. Smith said the results were, in a word, extraordinary.",
    "In 1998, the company earned $4.5 million, which was 20 percent more than the year before. It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness. What do you think about that? The model predicts a duration for every phoneme, and those durations decide how long each word lasts.",
    "Yes. No. Maybe so. She sells sea shells by the sea shore, and the shells she sells are surely sea shells. The quick brown fox jumps over the lazy dog. Is that all? It is. A second paragraph gives the chunker something to group, so that later pieces are larger than the first ones. That is the whole point of the ramp: start quickly, then settle into longer pieces that sound more natural. The end.",
    "First paragraph, short.\n\nSecond paragraph is a little longer and has two sentences. Here is the second one!\n\n\nThird.",
    "Mr. Jones met Mrs. Brown at 10:30 a.m. near St. Paul's. They talked about the U.S. economy, e.g. prices, for an hour. Prices rose 3.5 percent vs. last year, see Fig. 3 and p. 12. \"Is that all?\" she asked. Visit https://example.com/a.b for more! Done",
    "A sentence with no final punctuation",
    "One very long opening sentence that keeps going for quite a while before it reaches a comma, and then carries on with a second clause that is also fairly long; finally it stops. Short one.",
    " ".join(f"Sentence number {i} is here to make a long article with many sentences in it." for i in range(1, 41)),
]
LONG_PARAGRAPH = " ".join(f"This is sentence {i} of a very long paragraph without any line breaks." for i in range(1, 60))

def plan(text):
    """The chunks handle_tts_streaming would synthesize, in order."""
    out, processed = [], 0
    for piece in srv.text_pieces(text):
        sentences = srv.split_into_sentences(piece)
        p = []
        while sentences and processed + len(p) < 2:
            first = processed + len(p) == 0
            if first:
                clause, rest = srv.split_first_clause(sentences[0])
                if rest:
                    sentences = [clause, rest] + sentences[1:]
            limits = srv.FIRST_CHUNK_WORDS if first else srv.SECOND_CHUNK_WORDS
            head, sentences = srv.take_sentences(sentences, *limits)
            if first and len(head) > 1 and head[0].endswith((',', ';', ':')):
                sentences = head[1:] + sentences
                head = head[:1]
            p.append(head)
        if sentences:
            p += srv.group_sentences_into_chunks(sentences)
        for chunk in p:
            if not ' '.join(chunk).strip():
                continue
            out.append(chunk); processed += 1
    return out

cases = []
for text in TEXTS + [LONG_PARAGRAPH]:
    sentences = srv.split_into_sentences(text.replace('\n', ' '))
    cases.append({
        'text': text,
        'sentences': sentences,
        'group': srv.group_sentences_into_chunks(sentences),
        'groupFirst': srv.group_sentences_into_chunks(sentences, is_first_batch=True),
        'takeFirst': list(srv.take_sentences(sentences, *srv.FIRST_CHUNK_WORDS)),
        'takeSecond': list(srv.take_sentences(sentences, *srv.SECOND_CHUNK_WORDS)),
        'firstClause': [list(srv.split_first_clause(s)) for s in sentences[:3]],
        'pieces': list(srv.text_pieces(text)),
        'estimate': srv.estimate_sentences(text),
        'plan': plan(text),
    })
timings = [{'text': t, 'start': a, 'end': b, 'words': estimate_word_timings(t, a, b)} for t, a, b in [
    ('Hello there, world.', 0.5, 2.5), ('One two three four five six.', 0.0, 3.0), ('"Really?" she said; yes!', 0.2, 2.2),
    ('Nothing.', 1.0, 1.0), ('... --- ...', 0.0, 1.0), ('It cost $4.5 million (roughly).', 0.1, 4.0)]]
out = os.path.join(HERE, '..', 'engine-chunking.json')
json.dump({'config': {'BATCH_CONFIG': srv.BATCH_CONFIG, 'FIRST_CHUNK_WORDS': srv.FIRST_CHUNK_WORDS, 'SECOND_CHUNK_WORDS': srv.SECOND_CHUNK_WORDS,
                      'STREAM_EACH_SEGMENT_SECONDS': srv.STREAM_EACH_SEGMENT_SECONDS, 'MAX_PARAGRAPH_CHARS': srv.MAX_PARAGRAPH_CHARS},
           'cases': cases, 'timings': timings}, open(out, 'w'), indent=1, ensure_ascii=False)
print(len(cases), 'texts ->', os.path.normpath(out))
