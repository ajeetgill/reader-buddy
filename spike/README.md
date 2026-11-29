# Engine spike

These are the November 2026 experiments that chose how the built-in voice runs. They are not shipped. The results in `results/` are evidence for decisions in `docs/agents/DECISIONS.md` (see D-001), so keep them.

## Setup (once)

```bash
cd spike
npm install
npm run lib     # copies kokoro-js and the ONNX Runtime files into ext/lib/ (not committed)
npx playwright install chromium
```

## Benchmark a model

```bash
node run.mjs webgpu fp32            # device dtype [model] [speed]
node run.mjs webgpu q8
OFFSCREEN=1 node run.mjs webgpu fp32   # inside an offscreen document, like the extension
```

Each run loads Kokoro in a small test extension (`ext/`) and synthesizes 11 fixed sentences. For each sentence it records speed (real-time factor), loudness (RMS), peak and bad samples. It writes `results/<device>-<dtype>.json`.

The first run of a dtype downloads that model into `.profile/`, which is gitignored.

## Other scripts

- `check-engine.mjs`: deeper checks of the real extension's built-in voice (long text, word timings, cancel, voices, speeds).
- `check-extension.mjs`, `check-ui.mjs`: end-to-end checks of the extension in Chromium.
- `check-phonemes.mjs`, `timings.mjs`, `py_reference.py`: compare phonemes and word timings with the Python server.
