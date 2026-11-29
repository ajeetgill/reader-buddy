// The natural voice ships inside the extension (docs/agents/DECISIONS.md D-009).
// These are its files, in extension/models/kokoro/, each pinned by size and
// SHA-256 (D-002). Nothing is downloaded while the extension runs: developers
// fetch the files once with `node tools/fetch-model.mjs`, and
// tools/package-extension.sh refuses to package without them.
//
// The model computes in fp32: half-precision variants make the voice noisy
// (D-001). To change a file: update it here, re-run the fetch tool, bump
// AUDIO_CACHE_VERSION in audio-cache-manager.js (D-005), update the sizes in
// the docs, and pass `npm run test:voice`.
//
// Shared by the service worker, the voice worker, the Settings page and the
// fetch tool.
globalThis.ReaderBuddyModels = (() => {
  // Where the files come from (used only by tools/fetch-model.mjs)
  const id = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
  const revision = 'dd4401a9add81ac692d20e240d22ec9dda82cc29';
  const dtype = 'fp32';
  const dir = 'models/kokoro/';   // inside the extension

  const VOICE_BYTES = 522240;
  const voice = (name, sha256) => ({ path: `voices/${name}.bin`, bytes: VOICE_BYTES, sha256 });
  const files = Object.freeze([
    { path: 'onnx/model.onnx', bytes: 325532171, sha256: '651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054' },
    { path: 'config.json', bytes: 44, sha256: 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f' },
    { path: 'tokenizer.json', bytes: 3497, sha256: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' },
    { path: 'tokenizer_config.json', bytes: 113, sha256: 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20' },
    // The voices in VOICES (kokoro.js)
    voice('af_bella', 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b'),
    voice('af_nicole', 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a'),
    voice('af_sarah', '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a'),
    voice('af_sky', '4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9'),
    voice('af_heart', 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'),
    voice('am_adam', '162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716'),
    voice('am_michael', '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'),
    voice('bf_emma', '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'),
    voice('bf_isabella', '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f'),
    voice('bm_george', 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'),
    voice('bm_lewis', 'b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97')
  ].map(Object.freeze));
  const model = files[0];
  const voiceBytes = files.reduce((sum, f) => sum + f.bytes, 0);

  // Where earlier versions kept a downloaded voice. The service worker deletes
  // all of it at startup, freeing about 330 MB for people who had one.
  const oldStorage = Object.freeze({
    caches: ['reader-buddy-models', 'transformers-cache', 'kokoro-voices'],
    databases: ['reader-buddy-model-downloads'],
    settings: ['voiceRemoved', 'voiceSetupTimings', 'voiceFP16FailedRevision', 'voiceFP32ApprovedRevision']
  });

  return Object.freeze({ id, revision, dtype, dir, files, model, voiceBytes, oldStorage });
})();
