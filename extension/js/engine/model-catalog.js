// The one voice model the built-in voice uses, pinned to a revision and
// checked by SHA-256 (docs/agents/DECISIONS.md D-002). Shared by the service
// worker, the voice worker and the status displays.
//
// The model computes in fp32: half-precision variants make the voice noisy
// (D-001). To change the model: replace `model`, move the old URL to
// `obsoleteURLs` (deleted from users' machines at startup), bump
// AUDIO_CACHE_VERSION in audio-cache-manager.js (D-005), update the sizes in
// the docs, and pass `npm run test:voice`.
globalThis.ReaderBuddyModels = (() => {
  const id = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
  const revision = 'dd4401a9add81ac692d20e240d22ec9dda82cc29';
  const upstream = `https://huggingface.co/${id}/resolve/`;
  const cacheName = 'reader-buddy-models';
  const legacyCacheName = 'transformers-cache';
  const checkpointDatabase = 'reader-buddy-model-downloads';

  const model = Object.freeze({
    dtype: 'fp32', file: 'onnx/model.onnx', bytes: 325532171,
    sha256: '651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054',
    url: `${upstream}${revision}/onnx/model.onnx`
  });

  // Files earlier versions downloaded that are no longer used
  const obsoleteURLs = Object.freeze([
    `${upstream}${revision}/onnx/model_fp16.onnx`   // fp16, noisy (D-001)
  ]);

  // The completed download, or one saved by versions before the pinned
  // revision (Transformers.js's own cache, from the `main` branch).
  async function cachedResponse() {
    const completed = await caches.match(model.url, { cacheName });
    if (completed) return completed;
    const legacy = await caches.match(`${upstream}main/${model.file}`, { cacheName: legacyCacheName });
    // The old loader stored full responses only; a size match is the same file
    if (Number(legacy?.headers.get('Content-Length')) === model.bytes) return legacy;
  }

  async function isDownloaded() {
    return !!(await cachedResponse().catch(() => undefined));
  }

  function progressText(status) {
    if (status.state === 'checking') return 'Checking voice download…';
    if (status.state === 'starting') return 'Starting voice…';
    if (status.state === 'downloading') {
      if (status.retryInSeconds) return `Connection lost · resuming in ${status.retryInSeconds} s…`;
      const size = status.total ? ` · ${Math.floor(status.loaded / 1e6)} of ${Math.round(status.total / 1e6)} MB` : '';
      const eta = status.etaSeconds == null ? '' : status.etaSeconds < 60
        ? ` · about ${status.etaSeconds} sec left`
        : ` · about ${Math.ceil(status.etaSeconds / 60)} min left`;
      return `Downloading voice${size}${eta}`;
    }
  }

  // One line saying where the last setup's time went (kokoro.js fills in the
  // timings). Logged by the voice worker and shown in Settings (D-003).
  function setupSummary(t) {
    if (!t) return '';
    const sec = ms => `${(ms / 1000).toFixed(1)} s`;
    const mb = bytes => `${Math.round(bytes / 1e6)} MB`;
    const started = `started in ${sec(t.startMs + t.warmupMs)}`;
    if (!t.downloaded) return `Already downloaded; ${started}.`;
    if (!t.downloadMs) return `Put together from saved parts; verified in ${sec(t.verifyMs)}; ${started}.`;
    const resumed = t.resumedFromBytes ? ` (resumed at ${mb(t.resumedFromBytes)})` : '';
    const rate = t.downloadMs ? `, ${(t.downloadedBytes / 1e6 / (t.downloadMs / 1000)).toFixed(1)} MB/s` : '';
    const waiting = t.checkpointWaitMs > 1000 ? `, ${sec(t.checkpointWaitMs)} of it saving progress` : '';
    return `Downloaded ${mb(t.downloadedBytes)}${resumed} in ${sec(t.downloadMs)}${rate}${waiting}; ` +
      `verified in ${sec(t.verifyMs)}, saved in ${sec(t.saveMs || 0)}; ${started}.`;
  }

  return Object.freeze({ id, revision, upstream, cacheName, legacyCacheName, checkpointDatabase,
    model, obsoleteURLs, cachedResponse, isDownloaded, progressText, setupSummary });
})();
