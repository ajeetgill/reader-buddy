// options.js — Settings page for Reader Buddy
// Self-contained: no shared globals from content scripts.

const DEFAULTS = {
  speed: 1.0,
  voice: 'af_bella',
  volume: 1.0,
  theme: 'auto',
  crossfadingEnabled: true,
  initialPlaybackDelay: 500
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

  // Populate controls
  speedEl.value   = prefs.speed;
  speedVal.textContent = `${prefs.speed}x`;
  voiceEl.value   = prefs.voice;
  volumeEl.value  = prefs.volume;
  volumeVal.textContent = `${Math.round(prefs.volume * 100)}%`;
  themeEl.value   = prefs.theme;
  crossEl.checked = prefs.crossfadingEnabled;
  delayEl.value   = prefs.initialPlaybackDelay;

  // Change listeners
  speedEl.addEventListener('input', () => {
    const val = parseFloat(speedEl.value);
    speedVal.textContent = `${val}x`;
    savePrefs({ speed: val });
  });

  voiceEl.addEventListener('change', () => {
    savePrefs({ voice: voiceEl.value });
  });

  volumeEl.addEventListener('input', () => {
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
