// Spike service worker: creates the offscreen document on request.
self.ensureOffscreen = async (query = '') => {
  const have = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (have.length) return 'existing';
  await chrome.offscreen.createDocument({
    url: 'bench.html' + query,
    reasons: ['WORKERS'],
    justification: 'Runs the text-to-speech model.'
  });
  return 'created';
};
self.offscreenCount = async () =>
  (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length;
self.lastBench = null;
chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.bench && msg.bench.where === 'offscreen') self.lastBench = msg.bench; });
