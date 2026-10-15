// Popup script for Reader Buddy

document.addEventListener('DOMContentLoaded', async () => {
  const statusDiv    = document.getElementById('status');
  const readButton   = document.getElementById('read-selection');
  const stopButton   = document.getElementById('stop-reading');
  const enableToggle = document.getElementById('enabled-toggle');
  const optionsLink  = document.getElementById('open-options');

  // ---- Load enabled state ----
  const { readerBuddyPrefs } = await chrome.storage.local.get(['readerBuddyPrefs']);
  const prefs = readerBuddyPrefs || {};
  const isEnabled = prefs.enabled !== false; // default true
  enableToggle.checked = isEnabled;

  // ---- Check backend ----
  try {
    const response = await chrome.runtime.sendMessage({ action: 'checkBackend' });
    if (response && response.status === 'ok') {
      statusDiv.textContent = 'Server connected';
      statusDiv.className = 'status ok';
    } else {
      statusDiv.textContent = 'Server not running';
      statusDiv.className = 'status error';
      readButton.disabled = true;
    }
  } catch {
    statusDiv.textContent = 'Server not running';
    statusDiv.className = 'status error';
    readButton.disabled = true;
  }

  // ---- Enable / disable toggle ----
  enableToggle.addEventListener('change', async () => {
    const enabled = enableToggle.checked;
    const { readerBuddyPrefs: current } = await chrome.storage.local.get(['readerBuddyPrefs']);
    await chrome.storage.local.set({ readerBuddyPrefs: { ...(current || {}), enabled } });
  });

  // ---- Read button ----
  readButton.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.sendMessage(tab.id, { action: 'getSelectedText' }, (response) => {
      if (chrome.runtime.lastError || !response?.text) {
        statusDiv.textContent = 'No text selected';
        statusDiv.className = 'status error';
        return;
      }
      chrome.tabs.sendMessage(tab.id, { action: 'readSelectedText' });
      window.close();
    });
  });

  // ---- Stop button ----
  stopButton.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.sendMessage(tab.id, { action: 'stopAudio' });
    window.close();
  });

  // ---- Options link ----
  optionsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
});
