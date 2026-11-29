// Built-in voice setup: resuming by itself after an interruption, and the
// messages that say how setup is going and where its time went (D-003).
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension', 'js', 'engine');
const ok = c => c ? 'OK  ' : 'FAIL';
const { loadWithRetry, RETRY_DELAYS_S } = await import(path.join(ENGINE, 'setup-retry.js'));

const ctx = {};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(path.join(ENGINE, 'model-catalog.js'), 'utf8'), ctx);
const { progressText, setupSummary } = ctx.ReaderBuddyModels;

const retryable = message => Object.assign(new Error(message), { retryable: true });
function run(failures) {
  const statuses = [];
  let calls = 0;
  const load = async () => {
    const failure = failures[calls++];
    if (failure) throw failure;
    return 'ready';
  };
  const promise = loadWithRetry(load, s => statuses.push(s), { sleep: async () => {}, log: () => {} });
  return { promise, statuses, calls: () => calls };
}

// --- resuming by itself
let r = run([retryable('The voice download stalled.'), retryable('The voice connection was interrupted.')]);
let result = await r.promise;
const countdown = r.statuses.filter(s => s.retryInSeconds).map(s => s.retryInSeconds);
console.log(ok(result === 'ready' && r.calls() === 3 && countdown.join() === '2,1,5,4,3,2,1'),
  'two interruptions: counts down 2 s, then 5 s, and the third attempt finishes', countdown.join());
console.log(ok(r.statuses.every(s => !s.state || s.state === 'downloading') && r.statuses.at(-1).retryInSeconds === null),
  'while waiting the voice still shows as downloading, and the countdown clears before resuming');

r = run([Object.assign(new Error('The voice download did not pass its integrity check.'), { retryable: false })]);
let error = await r.promise.catch(e => e);
console.log(ok(error.message.includes('integrity') && r.calls() === 1 && !r.statuses.length),
  'an error that can\'t be fixed by waiting (bad checksum) is reported at once');

r = run(Array.from({ length: 10 }, () => retryable('No connection.')));
error = await r.promise.catch(e => e);
console.log(ok(error.message === 'No connection.' && r.calls() === RETRY_DELAYS_S.length + 1),
  `it gives up after ${RETRY_DELAYS_S.length} waits (${RETRY_DELAYS_S.join(', ')} s), so Play or Try again can start over`);

// --- what the player and Settings say
console.log(ok(progressText({ state: 'downloading', retryInSeconds: 15, loaded: 1, total: 2 }) === 'Connection lost · resuming in 15 s…'),
  'the player says the connection was lost and when it resumes');
console.log(ok(progressText({ state: 'downloading', loaded: 163e6, total: 325532171, etaSeconds: 90 }) === 'Downloading voice · 163 of 326 MB · about 2 min left'),
  'download progress shows MB and time left');

const base = { bytes: 325532171, startMs: 1900, warmupMs: 400, metadataMs: 50 };
const fresh = setupSummary({ ...base, downloaded: true, downloadedBytes: 325532171, resumedFromBytes: 0,
  downloadMs: 14200, checkpointWaitMs: 300, verifyMs: 600, saveMs: 400 });
console.log(ok(fresh === 'Downloaded 326 MB in 14.2 s, 22.9 MB/s; verified in 0.6 s, saved in 0.4 s; started in 2.3 s.'),
  'a fresh download reports its speed:', fresh);
const resumed = setupSummary({ ...base, downloaded: true, downloadedBytes: 209532171, resumedFromBytes: 116e6,
  downloadMs: 70000, checkpointWaitMs: 4000, verifyMs: 600, saveMs: 400 });
console.log(ok(/resumed at 116 MB/.test(resumed) && /3\.0 MB\/s/.test(resumed) && /4\.0 s of it saving progress/.test(resumed)),
  'a resumed download says where it resumed, and slow progress saving is called out:', resumed);
console.log(ok(setupSummary({ ...base, downloaded: false }) === 'Already downloaded; started in 2.3 s.'),
  'a voice that was already downloaded only reports its start');
console.log(ok(!/NaN|undefined/.test(setupSummary({ ...base, downloaded: true, downloadedBytes: 0, resumedFromBytes: 325532171, verifyMs: 500 }))),
  'a download completed entirely from saved parts still reads sensibly');
