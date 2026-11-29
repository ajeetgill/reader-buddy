import './model-catalog.js';

const { cacheName, checkpointDatabase } = ReaderBuddyModels;
const CHUNK_SIZE = 4 * 1024 * 1024;
const STALL_MS = 20000;

export class DownloadError extends Error {
  constructor(message, { retryable = true, restart = false } = {}) {
    super(message);
    this.retryable = retryable;
    this.restart = restart;
  }
}

function openCheckpoints() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(checkpointDatabase, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('chunks', { keyPath: ['url', 'offset'] });
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
}

function transaction(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chunks', mode);
    const request = operation(tx.objectStore('chunks'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

function chunkRange(model) {
  return IDBKeyRange.bound([model.url, 0], [model.url, model.bytes]);
}

function clearCheckpoints(db, model) {
  return transaction(db, 'readwrite', store => store.delete(chunkRange(model)));
}

async function resumeChunks(db, model) {
  const records = await transaction(db, 'readonly', store => store.getAll(chunkRange(model)));
  let offset = 0;
  for (const record of records) {
    const size = Math.min(CHUNK_SIZE, model.bytes - offset);
    if (record.offset !== offset || record.blob.size !== size || size === 0) {
      await clearCheckpoints(db, model);
      return [];
    }
    offset += size;
  }
  return records.map(record => record.blob);
}

function validateResponse(response, model, offset) {
  if (response.status === 416 || response.status === 206) {
    const expected = `bytes ${offset}-${model.bytes - 1}/${model.bytes}`;
    if (response.status !== 206 || !offset || response.headers.get('Content-Range') !== expected) {
      throw new DownloadError('The server returned an invalid download range.', { restart: true });
    }
  } else if (response.status !== 200) {
    const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
    throw new DownloadError(`The voice download returned HTTP ${response.status}.`, { retryable });
  }
}

// timings (filled in): resumedFromBytes, firstByteMs, downloadMs, checkpointWaitMs
async function readWeights(model, saved, checkpoint, clear, report, timings) {
  let loaded = saved.reduce((bytes, chunk) => bytes + chunk.size, 0);
  timings.resumedFromBytes = loaded;
  if (loaded === model.bytes) return saved;

  const controller = new AbortController();
  let timer;
  const resetTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), STALL_MS);
  };
  resetTimer();
  try {
    report({ state: 'downloading', loaded, total: model.bytes });
    const requested = performance.now();
    const response = await fetch(model.url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: loaded ? { Range: `bytes=${loaded}-` } : {}
    });
    timings.firstByteMs = performance.now() - requested;
    validateResponse(response, model, loaded);
    if (loaded && response.status === 200) {
      await clear();
      saved = [];
      loaded = 0;
      timings.resumedFromBytes = 0;
      report({ state: 'downloading', loaded, total: model.bytes });
    }
    if (!response.body) throw new DownloadError('The voice download returned no data.');

    const reader = response.body.getReader();
    let block = new Uint8Array(Math.min(CHUNK_SIZE, model.bytes - loaded));
    let written = 0;
    const samples = [[performance.now(), loaded]];
    let lastReport = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      resetTimer();
      if (loaded + value.length > model.bytes) {
        throw new DownloadError('The model is larger than expected.', { restart: true });
      }
      let cursor = 0;
      while (cursor < value.length) {
        const count = Math.min(block.length - written, value.length - cursor);
        block.set(value.subarray(cursor, cursor + count), written);
        written += count;
        cursor += count;
        loaded += count;
        if (written === block.length) {
          const blob = new Blob([block]);
          const waited = performance.now();
          await checkpoint(loaded - written, blob);
          timings.checkpointWaitMs += performance.now() - waited;
          saved.push(blob);
          block = new Uint8Array(Math.min(CHUNK_SIZE, model.bytes - loaded));
          written = 0;
        }
      }
      const now = performance.now();
      if (now - lastReport >= 250 || loaded === model.bytes) {
        lastReport = now;
        while (samples.length > 1 && now - samples[1][0] >= 5000) samples.shift();
        const [since, firstBytes] = samples[0];
        const delta = loaded - firstBytes;
        const etaSeconds = now - since >= 5000 && delta > 0
          ? Math.ceil((model.bytes - loaded) * (now - since) / (delta * 1000)) : null;
        samples.push([now, loaded]);
        report({ state: 'downloading', loaded, total: model.bytes, etaSeconds });
      }
    }
    if (loaded !== model.bytes) throw new DownloadError('The voice download ended early. Try again to resume.');
    timings.downloadMs = performance.now() - requested;
    return saved;
  } catch (error) {
    if (controller.signal.aborted) throw new DownloadError('The voice download stalled. Try again to resume.');
    if (error instanceof DownloadError) throw error;
    throw new DownloadError('The voice connection was interrupted. Try again to resume.');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function verifiedBlob(model, chunks) {
  const blob = new Blob(chunks, { type: 'application/octet-stream' });
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (blob.size !== model.bytes || hash !== model.sha256) {
    throw new DownloadError('The voice download did not pass its integrity check.', { restart: true });
  }
  return blob;
}

// Download, verify and save the model. Returns { response, saved, timings }:
// timings say where the time went (logged as "[Reader Buddy] voice setup: …").
export async function downloadModel(model, report) {
  const timings = { checkpointWaitMs: 0 };
  let database;
  let persistent = true;
  const loseCheckpoints = () => { persistent = false; };
  async function clear() {
    if (database) await clearCheckpoints(database, model).catch(loseCheckpoints);
  }
  try {
    database = await openCheckpoints().catch(loseCheckpoints);
    const saved = database ? await resumeChunks(database, model).catch(() => {
      loseCheckpoints();
      return [];
    }) : [];
    const checkpoint = async (offset, blob) => {
      if (persistent) {
        await transaction(database, 'readwrite', store => store.put({ url: model.url, offset, blob }))
          .catch(loseCheckpoints);
      }
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const chunks = await readWeights(model, attempt === 0 ? saved : [], checkpoint, clear, report, timings);
        report({ state: 'checking', loaded: model.bytes, total: model.bytes });
        let started = performance.now();
        const blob = await verifiedBlob(model, chunks);
        timings.verifyMs = performance.now() - started;
        timings.downloadedBytes = model.bytes - timings.resumedFromBytes;
        const response = () => new Response(blob, {
          headers: { 'Content-Length': String(model.bytes), 'Content-Type': blob.type }
        });
        started = performance.now();
        try {
          const cache = await caches.open(cacheName);
          await cache.put(model.url, response());
          await clear();
          timings.saveMs = performance.now() - started;
          return { response: response(), saved: true, timings };
        } catch {
          return { response: response(), saved: false, timings };
        }
      } catch (error) {
        if (!error.restart) throw error;
        await clear();
        if (attempt === 1) throw new DownloadError(error.message, { retryable: false });
      }
    }
  } finally {
    database?.close();
  }
}
