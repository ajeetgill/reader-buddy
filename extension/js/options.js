// options.js — Settings page for Reader Buddy
// Self-contained: no shared globals from content scripts.

function syncRangeStyle(input) {
  const min = parseFloat(input.min) || 0;
  const max = parseFloat(input.max) || 1;
  const val = parseFloat(input.value) || 0;
  const pct = ((val - min) / (max - min)) * 100;
  input.style.setProperty('--range-fill', `${pct}%`);
}

async function loadPrefs() {
  const { readerBuddyPrefs } = await chrome.storage.local.get(['readerBuddyPrefs']);
  return ReaderBuddyPrefs.migrate(readerBuddyPrefs);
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
  const lastSetupEl = document.getElementById('engine-last-setup');
  // Read with this computer's voice while the natural voice downloads (on unless turned off)
  const fallbackEl = document.getElementById('system-voice-fallback');
  const { systemVoiceFallback } = await chrome.storage.local.get('systemVoiceFallback');
  fallbackEl.checked = systemVoiceFallback !== false;
  fallbackEl.addEventListener('change', async () => {
    await chrome.storage.local.set({ systemVoiceFallback: fallbackEl.checked });
    showSaved();
  });
  // Sizes come from the model catalog so they can't drift from the real file (D-002)
  const modelMB = Math.round(ReaderBuddyModels.model.bytes / 1e6);
  const HINTS = {
    auto: 'Uses the Reader Buddy local server when it is running, and the built-in voice otherwise.',
    browser: `Always uses the built-in voice. Nothing to install; the voice (about ${modelMB} MB) is downloaded once.`,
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

  let engineTimer = null;
  let changing = false;
  let errorMessage = '';
  async function refreshEngine() {
    let engine = { state: 'idle' };
    try {
      engine = await chrome.runtime.sendMessage({ action: 'getBuiltInVoiceStatus' }) || engine;
    } catch {}
    const size = engine.cachedBytes ? ` (${Math.round(engine.cachedBytes / 1e6)} MB on this computer)` : '';
    const text = {
      ready: engine.saved === false ? 'Voice ready for this session. Chrome could not save the download.' : `Voice ready${size}`,
      unsupported: 'The built-in voice needs WebGPU.',
      failed: engine.error || 'The built-in voice could not start.'
    }[engine.state] || (engine.cachedBytes ? `Voice downloaded${size}` : `Not downloaded yet (about ${modelMB} MB)`);
    statusEl.textContent = errorMessage || ReaderBuddyModels.progressText(engine) || text;
    const busy = changing || ['checking', 'downloading', 'starting'].includes(engine.state);
    downloadEl.textContent = engine.state === 'failed' ? 'Try again' : 'Download now';
    downloadEl.style.display = !busy && engine.state !== 'unsupported' &&
      ((!engine.cachedBytes && engine.state === 'idle') || engine.state === 'failed') ? '' : 'none';
    removeEl.style.display = engine.cachedBytes || engine.hasCheckpoints || busy ? '' : 'none';
    removeEl.disabled = changing;
    // Where the last setup's time went, to tell a slow network from a slow computer
    const { voiceSetupTimings: timings } = await chrome.storage.local.get('voiceSetupTimings');
    lastSetupEl.hidden = !timings;
    if (timings) {
      const when = new Date(timings.finishedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      lastSetupEl.textContent = `Last setup (${when}): ${ReaderBuddyModels.setupSummary(timings)}`;
    }
    clearTimeout(engineTimer);
    engineTimer = setTimeout(refreshEngine, busy ? 700 : 5000);
  }

  async function changeVoice(message) {
    if (changing) return;
    changing = true;
    errorMessage = '';
    statusEl.textContent = message.action === 'unloadEngine' ? 'Removing downloaded voice…' : 'Checking voice download…';
    for (const button of [downloadEl, removeEl]) button.disabled = true;
    try {
      if (!(await chrome.runtime.sendMessage(message))?.ok) throw new Error('Voice change failed');
    } catch {
      errorMessage = message.action === 'unloadEngine'
        ? 'Could not remove all voice files. Try again.'
        : 'Could not start voice setup. Try again.';
    } finally {
      changing = false;
      for (const button of [downloadEl, removeEl]) button.disabled = false;
      refreshEngine();
    }
  }

  downloadEl.addEventListener('click', () => changeVoice({ action: 'prepareEngine' }));
  removeEl.addEventListener('click', () => changeVoice({ action: 'unloadEngine' }));
  refreshEngine();
});
