// Runs against the production downloader and Chromium's own Cache Storage
// and IndexedDB. Only the model server is simulated.
import { downloadModel } from './js/engine/model-download.js';

const MiB = 1024 * 1024;
const modelURL = scenario => `https://example.invalid/models/${scenario}.onnx`;

globalThis.checkpointBytes = async scenario => {
  const name = ReaderBuddyModels.checkpointDatabase;
  if (!(await indexedDB.databases()).some(database => database.name === name)) return 0;
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const url = modelURL(scenario);
      const range = IDBKeyRange.bound([url, 0], [url, Number.MAX_SAFE_INTEGER]);
      const transaction = db.transaction('chunks');
      const request = transaction.objectStore('chunks').getAll(range);
      transaction.oncomplete = () => resolve(request.result.reduce((sum, row) => sum + row.blob.size, 0));
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
};

globalThis.runDownload = async (scenario, behavior, size = 5 * MiB) => {
  const bytes = new Uint8Array(size).fill(23);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const url = modelURL(scenario);
  let requests = JSON.parse(sessionStorage.getItem(scenario) || '[]');
  const originalFetch = globalThis.fetch;
  const originalTimer = globalThis.setTimeout;
  const openCache = caches.open;
  const openDatabase = indexedDB.open;
  if (behavior === 'storage-failure') {
    caches.open = async () => { throw new Error('Quota exceeded'); };
    indexedDB.open = () => { throw new Error('IndexedDB unavailable'); };
  }
  if (behavior === 'stall') {
    globalThis.setTimeout = (fn, ms, ...args) => originalTimer(fn, ms === 20000 ? 25 : ms, ...args);
  }

  globalThis.fetch = async (request, init) => {
    if (request !== url) return originalFetch(request, init);
    const range = init.headers.Range;
    requests.push(range || null);
    sessionStorage.setItem(scenario, JSON.stringify(requests));
    if (behavior === 'bad-range' && range) {
      return new Response(null, { status: 206, headers: { 'Content-Range': 'bytes 1-2/3' } });
    }
    const offset = range && behavior !== 'ignore-range' ? Number(range.slice(6, -1)) : 0;
    let cursor = offset;
    const stream = new ReadableStream({
      start(controller) {
        init.signal.addEventListener('abort', () => controller.error(init.signal.reason));
      },
      async pull(controller) {
        if (behavior === 'stall') return new Promise(() => {});
        if ((behavior === 'pause' || behavior === 'interrupt') && cursor >= 4 * MiB) {
          if (behavior === 'interrupt') controller.error(new Error('Connection lost'));
          return new Promise(() => {});
        }
        if (cursor === size) {
          controller.close();
          return;
        }
        await new Promise(resolve => originalTimer(resolve, 10));
        const end = Math.min(size, cursor + MiB);
        const chunk = bytes.slice(cursor, end);
        if (behavior === 'bad-data') chunk[0] = 0;
        controller.enqueue(chunk);
        cursor = end;
      }
    });
    return new Response(stream, offset
      ? { status: 206, headers: { 'Content-Range': `bytes ${offset}-${size - 1}/${size}` } }
      : { status: 200 });
  };

  try {
    const result = await downloadModel({ url, bytes: size, sha256 }, () => {});
    return { requests, saved: result.saved, size: (await result.response.blob()).size };
  } catch (error) {
    return { requests, error: error.message, retryable: error.retryable };
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimer;
    caches.open = openCache;
    indexedDB.open = openDatabase;
  }
};
