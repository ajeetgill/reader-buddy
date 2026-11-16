// options.js — Settings page for Reader Buddy
// Self-contained: no shared globals from content scripts.

function syncRangeStyle(input) {
  const min = parseFloat(input.min) || 0;
  const max = parseFloat(input.max) || 1;
  const val = parseFloat(input.value) || 0;
  const pct = ((val - min) / (max - min)) * 100;
  input.style.setProperty('--range-fill', `${pct}%`);
}

const DEFAULTS = {
  speed: 1.0,
  voice: 'af_bella',
  volume: 1.0,
  theme: 'auto',
  crossfadingEnabled: true,
  initialPlaybackDelay: 0,
  continueAfterSelection: false
};

async function loadPrefs() {
  const { readerBuddyPrefs } = await chrome.storage.local.get(['readerBuddyPrefs']);
  return { ...DEFAULTS, ...(readerBuddyPrefs || {}) };
}

async function savePrefs(patch) {
  const current = await loadPrefs();
  await chrome.storage.local.set({ readerBuddyPrefs: { ...current, ...patch } });
  showSaved();
}

function showSaved() {
  const toast = document.getElementById('saved-toast');
  toast.classList.add('visible');
  setTimeout(() => toast.classList.remove('visible'), 1800);
}

document.addEventListener('DOMContentLoaded', async () => {
  const prefs = await loadPrefs();

  const speedEl   = document.getElementById('speed');
  const speedVal  = document.getElementById('speed-value');
  const voiceEl   = document.getElementById('voice');
  const volumeEl  = document.getElementById('volume');
  const volumeVal = document.getElementById('volume-value');
  const themeEl   = document.getElementById('theme');
  const crossEl   = document.getElementById('crossfading');
  const delayEl   = document.getElementById('initial-delay');
  const contEl    = document.getElementById('continue-after');
  contEl.checked  = !!prefs.continueAfterSelection;
  contEl.addEventListener('change', () => savePrefs({ continueAfterSelection: contEl.checked }));

  // Populate controls
  speedEl.value   = prefs.speed;
  speedVal.textContent = `${prefs.speed}x`;
  // Model + Voice: one model at a time, its voices in the Voice list
  const modelEl  = document.getElementById('model');
  const modelRow = document.getElementById('model-row');
  let voiceList = null;
  let currentVoice = prefs.voice;
  const render = () => {
    const engine = ReaderBuddyVoices.populateModels(modelEl, voiceList, ReaderBuddyVoices.engineOf(currentVoice));
    modelRow.style.display = ReaderBuddyVoices.listEngines(voiceList).length > 1 ? '' : 'none';
    currentVoice = ReaderBuddyVoices.populate(voiceEl, voiceList, currentVoice, engine);
  };
  render();
  ReaderBuddyVoices.fetchVoices().then((voices) => { voiceList = voices; render(); });

  modelEl.addEventListener('change', async () => {
    const engine = modelEl.value;
    const { readerBuddyPrefs } = await chrome.storage.local.get(['readerBuddyPrefs']);
    const remembered = ((readerBuddyPrefs || {}).voicePerEngine || {})[engine];
    const ofEngine = (voiceList || ReaderBuddyVoices.FALLBACK).filter(v => ReaderBuddyVoices.engineOf(v.id) === engine);
    currentVoice = (ofEngine.find(v => v.id === remembered) || ofEngine[0] || {}).id || currentVoice;
    render();
    saveVoice(currentVoice);
  });
  volumeEl.value  = prefs.volume;
  volumeVal.textContent = `${Math.round(prefs.volume * 100)}%`;
  themeEl.value   = prefs.theme;
  crossEl.checked = prefs.crossfadingEnabled;
  delayEl.value   = prefs.initialPlaybackDelay;

  // Sync initial fill
  syncRangeStyle(speedEl);
  syncRangeStyle(volumeEl);

  // Change listeners
  speedEl.addEventListener('input', () => {
    syncRangeStyle(speedEl);
    const val = parseFloat(speedEl.value);
    speedVal.textContent = `${val}x`;
    savePrefs({ speed: val });
  });

  voiceEl.addEventListener('change', () => {
    currentVoice = voiceEl.value;
    saveVoice(currentVoice);
  });

  async function saveVoice(voiceId) {
    const current = await loadPrefs();
    const engine = ReaderBuddyVoices.engineOf(voiceId);
    savePrefs({ voice: voiceId, voicePerEngine: { ...(current.voicePerEngine || {}), [engine]: voiceId } });
  }

  volumeEl.addEventListener('input', () => {
    syncRangeStyle(volumeEl);
    const val = parseFloat(volumeEl.value);
    volumeVal.textContent = `${Math.round(val * 100)}%`;
    savePrefs({ volume: val });
  });

  themeEl.addEventListener('change', () => {
    savePrefs({ theme: themeEl.value });
  });

  crossEl.addEventListener('change', () => {
    savePrefs({ crossfadingEnabled: crossEl.checked });
  });

  delayEl.addEventListener('change', () => {
    savePrefs({ initialPlaybackDelay: parseInt(delayEl.value) });
  });

  // ---- Voice engine: where it runs, and the built-in voice's downloaded files ----
  const locationEl = document.getElementById('engine-location');
  const hintEl     = document.getElementById('engine-hint');
  const statusEl   = document.getElementById('engine-status');
  const downloadEl = document.getElementById('engine-download');
  const removeEl   = document.getElementById('engine-remove');
  const HINTS = {
    auto: 'Uses the Reader Buddy local server when it is running, and the built-in voice otherwise.',
    browser: 'Always uses the built-in voice. Nothing to install; the voice (about 330 MB) is downloaded once.',
    server: 'Always uses the Reader Buddy local server, which you install and start yourself. See the README.'
  };
  const { engineLocation } = await chrome.storage.local.get(['engineLocation']);
  locationEl.value = HINTS[engineLocation] ? engineLocation : 'auto';
  hintEl.textContent = HINTS[locationEl.value];
  locationEl.addEventListener('change', async () => {
    hintEl.textContent = HINTS[locationEl.value];
    await chrome.storage.local.set({ engineLocation: locationEl.value });
    showSaved();
    refreshEngine();
  });

  // The built-in voice's files live in this extension's own cache storage
  const ENGINE_CACHES = ['transformers-cache', 'kokoro-voices'];
  async function downloadedMB() {
    try {
      const names = (await caches.keys()).filter(n => ENGINE_CACHES.includes(n));
      if (!names.length) return 0;
      const { usage } = await navigator.storage.estimate();
      return Math.round((usage || 0) / 1e6);
    } catch { return 0; }
  }

  let engineTimer = null;
  async function refreshEngine() {
    let engine = { state: 'idle' };
    try {
      const r = await chrome.runtime.sendMessage({ action: 'checkBackend' });
      if (r && r.engine) engine = r.engine;
    } catch {}
    const mb = await downloadedMB();
    const have = mb > 50;
    const size = have ? ` (${mb} MB on this computer)` : '';
    const text = {
      downloading: `Built-in voice: downloading ${engine.total ? Math.floor(100 * engine.loaded / engine.total) + '%' : ''}`,
      starting: 'Built-in voice: starting…',
      ready: `Built-in voice: ready${size}`,
      unsupported: 'Built-in voice: this browser can\'t run it (it needs WebGPU)',
      failed: `Built-in voice: couldn't start (${engine.error || 'unknown error'})`
    }[engine.state] || (have ? `Built-in voice: downloaded${size}` : 'Built-in voice: not downloaded yet (about 330 MB)');
    statusEl.textContent = text;
    const busy = engine.state === 'downloading' || engine.state === 'starting';
    downloadEl.style.display = !have && !busy && engine.state !== 'unsupported' ? '' : 'none';
    removeEl.style.display = have && !busy ? '' : 'none';
    clearTimeout(engineTimer);
    engineTimer = setTimeout(refreshEngine, busy ? 700 : 5000);
  }
  downloadEl.addEventListener('click', async () => {
    downloadEl.style.display = 'none';
    statusEl.textContent = 'Built-in voice: starting…';
    try { await chrome.runtime.sendMessage({ action: 'prepareEngine' }); } catch {}
    setTimeout(refreshEngine, 500);
  });
  removeEl.addEventListener('click', async () => {
    removeEl.disabled = true;
    try { await chrome.runtime.sendMessage({ action: 'unloadEngine' }); } catch {}
    try { await Promise.all(ENGINE_CACHES.map(n => caches.delete(n))); } catch {}
    removeEl.disabled = false;
    refreshEngine();
  });
  refreshEngine();
});
