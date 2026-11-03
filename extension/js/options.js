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
});
