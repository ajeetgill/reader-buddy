document.addEventListener('DOMContentLoaded', async () => {
  const statusDiv    = document.getElementById('status');
  const readButton   = document.getElementById('read-selection');
  const pageButton   = document.getElementById('read-page');
  const stopButton   = document.getElementById('stop-reading');
  const enableToggle = document.getElementById('enabled-toggle');
  const optionsLink  = document.getElementById('open-options');

  const { readerBuddyEnabled } = await chrome.storage.local.get(['readerBuddyEnabled']);
  enableToggle.checked = readerBuddyEnabled !== false;

  try {
    const response = await chrome.runtime.sendMessage({ action: 'checkBackend' });
    if (response?.status === 'ok') {
      statusDiv.textContent = 'Server connected';
      statusDiv.className = 'status ok';
    } else {
      statusDiv.textContent = 'Server not running';
      statusDiv.className = 'status error';
      readButton.disabled = true;
      pageButton.disabled = true;
    }
  } catch {
    statusDiv.textContent = 'Server not running';
    statusDiv.className = 'status error';
    readButton.disabled = true;
    pageButton.disabled = true;
  }

  pageButton.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) chrome.tabs.sendMessage(tab.id, { action: 'readPage' });
    } catch { /* tab query failed */ }
    window.close();
  });

  enableToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ readerBuddyEnabled: enableToggle.checked });
  });

  readButton.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;
      chrome.tabs.sendMessage(tab.id, { action: 'getSelectedText' }, (response) => {
        if (chrome.runtime.lastError || !response?.text) {
          statusDiv.textContent = 'No text selected';
          statusDiv.className = 'status error';
          return;
        }
        chrome.tabs.sendMessage(tab.id, { action: 'readSelectedText' });
        window.close();
      });
    } catch { /* tab query failed */ }
  });

  stopButton.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) chrome.tabs.sendMessage(tab.id, { action: 'stopAudio' });
    } catch { /* tab query failed */ }
    window.close();
  });

  optionsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
});
