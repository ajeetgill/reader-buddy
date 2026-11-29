// setup-retry.js — start the voice, resuming by itself after an interruption.
//
// A download that stalls or loses its connection throws an error with
// `retryable: true`. Instead of stopping there, wait and try again: the
// download carries on from its last saved part (DECISIONS.md D-003). While
// waiting, the status counts down ("Connection lost · resuming in 15 s…").

export const RETRY_DELAYS_S = [2, 5, 15, 30, 60];

// load(): starts the voice (downloading it if needed); throws on failure
// setStatus(change): merges a change into the engine status and reports it
// Resolves when load() succeeds; rethrows the last error otherwise.
export async function loadWithRetry(load, setStatus, {
  delays = RETRY_DELAYS_S,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  log = (message) => console.warn(message)
} = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      const delay = delays[attempt];
      if (!(error && error.retryable === true) || delay === undefined) throw error;
      const message = error.message || String(error);
      log(`[Reader Buddy] voice setup: ${message} Resuming in ${delay} s.`);
      for (let left = delay; left > 0; left--) {
        setStatus({ state: 'downloading', retryInSeconds: left, error: message });
        await sleep(1000);
      }
      setStatus({ retryInSeconds: null, error: null });
    }
  }
}
