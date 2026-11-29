// Shared by the service worker, voice worker, and status displays.
globalThis.ReaderBuddyModels = (() => {
  const id = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
  const revision = 'dd4401a9add81ac692d20e240d22ec9dda82cc29';
  const upstream = `https://huggingface.co/${id}/resolve/`;
  const cacheName = 'reader-buddy-models';
  const legacyCacheName = 'transformers-cache';
  const checkpointDatabase = 'reader-buddy-model-downloads';
  const models = {
    fp16: {
      dtype: 'fp16', file: 'model_fp16.onnx', bytes: 163232776,
      sha256: '220724d5c5e0cc01be30f38faa6cf0c895a7cde6e7773e91db2973c8c7e5123c'
    },
    fp32: {
      dtype: 'fp32', file: 'model.onnx', bytes: 325532171,
      sha256: '651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054'
    }
  };
  for (const model of Object.values(models)) {
    model.url = `${upstream}${revision}/onnx/${model.file}`;
    Object.freeze(model);
  }

  async function cachedResponse(model) {
    const completed = await caches.match(model.url, { cacheName });
    if (completed) return completed;
    if (model.dtype !== 'fp32') return;
    const legacy = await caches.match(`${upstream}main/onnx/${model.file}`, { cacheName: legacyCacheName });
    // The old loader only stored full responses from this upstream export.
    if (Number(legacy?.headers.get('Content-Length')) === model.bytes) return legacy;
  }

  async function cachedModel() {
    for (const model of [models.fp32, models.fp16]) {
      if (await cachedResponse(model).catch(() => undefined)) return model;
    }
  }

  function progressText(status) {
    if (status.state === 'checking') return 'Checking voice download…';
    if (status.state === 'starting') return 'Starting voice…';
    if (status.state === 'downloading') {
      const size = status.total ? ` · ${Math.floor(status.loaded / 1e6)} of ${Math.round(status.total / 1e6)} MB` : '';
      const eta = status.etaSeconds == null ? '' : status.etaSeconds < 60
        ? ` · about ${status.etaSeconds} sec left`
        : ` · about ${Math.ceil(status.etaSeconds / 60)} min left`;
      return `Downloading voice${size}${eta}`;
    }
  }

  return { id, revision, upstream, cacheName, legacyCacheName, checkpointDatabase,
    models: Object.freeze(models), cachedResponse, cachedModel, progressText };
})();
