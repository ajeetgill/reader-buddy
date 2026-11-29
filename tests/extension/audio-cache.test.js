// The replay cache (audio-cache-manager.js). IndexedDB stores a structured
// clone of each entry, which drops class methods; audio read back after a page
// reload must still play (it used to fail with "cachedData.toStreamingFormat is
// not a function" and silently regenerate the audio).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ok = c => c ? 'OK  ' : 'FAIL';

// A minimal IndexedDB that, like the real one, keeps structured clones
function fakeIndexedDB() {
  const rows = new Map();
  const request = (fn) => {
    const r = {};
    queueMicrotask(() => {
      try { r.result = fn(); r.onsuccess && r.onsuccess({ target: r }); }
      catch (e) { r.error = e; r.onerror && r.onerror(); }
    });
    return r;
  };
  const store = {
    get: key => request(() => structuredClone(rows.get(key))),
    put: value => request(() => { rows.set(value.key, structuredClone(value)); }),
    delete: key => request(() => rows.delete(key)),
    clear: () => request(() => rows.clear()),
    openCursor: () => request(() => null),
    index: () => ({ openCursor: () => request(() => null) })
  };
  const db = { transaction: () => ({ objectStore: () => store }), objectStoreNames: { contains: () => true } };
  return { open: () => request(() => db), rows };
}

const idb = fakeIndexedDB();
const ctx = { indexedDB: idb, IDBKeyRange: { upperBound: () => null }, crypto: globalThis.crypto, TextEncoder,
  structuredClone, queueMicrotask, setTimeout, console: { log() {}, error() {}, warn() {} }, window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../extension/js/audio-cache-manager.js'), 'utf8'), ctx);
const { AudioCacheManager, CachedAudioData } = ctx.window;

(async () => {
  const pcm = new Int16Array([1, 2, 3, 4]).buffer;
  const audio = new CachedAudioData([pcm], { sampleRate: 24000, chunkDurations: [0.5], duration: 0.5, chunkWords: [[]] });
  await new AudioCacheManager().store('Hello there.', 'af_bella', 1, audio);
  console.log(ok(idb.rows.size === 1 && !(idb.rows.values().next().value.data instanceof CachedAudioData)),
    'stored entries come back from IndexedDB as plain copies (as in a real browser)');

  // A page reload: a new manager with an empty memory cache, reading from IndexedDB
  const reloaded = new AudioCacheManager();
  const fromDB = await reloaded.get('Hello there.', 'af_bella', 1);
  let format = null;
  try { format = fromDB.toStreamingFormat(); } catch {}
  console.log(ok(format && format.chunks.length === 1 && format.chunks[0].buffer.byteLength === 8 && format.sampleRate === 24000),
    'audio read back from IndexedDB plays (toStreamingFormat works)');
  const fromMemory = await reloaded.get('Hello there.', 'af_bella', 1);
  console.log(ok(reloaded.stats.memoryHits === 1 && typeof fromMemory.toStreamingFormat === 'function'),
    'after that it comes from the memory cache, and still plays');
  console.log(ok(await reloaded.get('Something else.', 'af_bella', 1) === null), 'text that was never read is a miss');
  console.log(ok(CachedAudioData.from(audio) === audio), 'CachedAudioData.from leaves a real instance unchanged');
})();
