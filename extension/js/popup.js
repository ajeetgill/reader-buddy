// The reader page (PDF/Word files) is an extension page: it gets messages
// through the runtime, tagged with its tab id. Web tabs as before.
const READER_URL = chrome.runtime.getURL('reader.html');

function isReaderTab(tab) {
  return !!(tab && tab.url && tab.url.startsWith(READER_URL));
}

function sendToReader(tab, message, callback) {
  chrome.runtime.sendMessage({ ...message, readerTabId: tab.id }, (response) => {
    void chrome.runtime.lastError;
    if (callback) callback(response);
  });
}

function sendToTab(tab, message, callback) {
  if (isReaderTab(tab)) {
    sendToReader(tab, message, callback);
    return;
  }
  chrome.tabs.sendMessage(tab.id, message, (response) => {
    // No content script answered: if this is a reader tab whose address Chrome
    // didn't show us, the reader route reaches it (and nothing else)
    if (chrome.runtime.lastError) sendToReader(tab, message, callback);
    else if (callback) callback(response);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  const statusDiv    = document.getElementById('status');
  const readButton   = document.getElementById('read');
  const fileButton   = document.getElementById('open-file');
  const enableToggle = document.getElementById('enabled-toggle');
  const optionsLink  = document.getElementById('open-options');

  const { readerBuddyEnabled } = await chrome.storage.local.get(['readerBuddyEnabled']);
  enableToggle.checked = readerBuddyEnabled !== false;

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);

  // One Read button: the selected text if there is some, otherwise the page
  let hasSelection = false;
  function labelReadButton() {
    readButton.textContent = hasSelection ? 'Read selected text' : 'Read this page';
  }
  if (activeTab) {
    sendToTab(activeTab, { action: 'getSelectedText' }, (response) => {
      hasSelection = !!(response && response.text);
      labelReadButton();
    });
  }

  // What the voice backend says about itself, as [text, usable]
  function describe(response) {
    if (!response) return ['Voice not available', false];
    if (response.backend === 'browser') {
      const engine = response.engine || {};
      switch (engine.state) {
        case 'ready':       return ['Built-in voice ready', true];
        case 'starting':    return ['Starting the voice…', true];
        case 'unsupported': return ['This browser can\'t run the built-in voice', false];
        case 'failed':      return ['The built-in voice couldn\'t start', true];   // pressing play tries again
        default:            return ['Built-in voice (starts on your first read)', true];
      }
    }
    return response.status === 'ok' ? ['Local server connected', true] : ['Local server not running', false];
  }

  let statusTimer = null;
  async function refreshStatus() {
    clearTimeout(statusTimer);
    if (!enableToggle.checked) {
      statusDiv.textContent = 'Switched off';
      statusDiv.className = 'status off';
      readButton.disabled = true;
      fileButton.disabled = true;
      return;
    }
    fileButton.disabled = false;
    let response = null;
    try { response = await chrome.runtime.sendMessage({ action: 'checkBackend' }); } catch {}
    if (!enableToggle.checked) return refreshStatus();
    const [text, usable] = describe(response);
    statusDiv.textContent = text;
    statusDiv.className = `status ${usable ? 'ok' : 'error'}`;
    readButton.disabled = !usable;
    // Keep the start-up status current while the popup is open
    const busy = response && response.engine && response.engine.state === 'starting';
    statusTimer = setTimeout(refreshStatus, busy ? 700 : 4000);
  }
  await refreshStatus();

  function readPage(tab) {
    if (isReaderTab(tab)) {
      sendToTab(tab, { action: 'readPage' });
      window.close();
      return;
    }
    chrome.tabs.sendMessage(tab.id, { action: 'readPage' }, () => {
      // No content script here (e.g. a PDF opened from your computer): open
      // PDFs in the reader page directly
      if (chrome.runtime.lastError) {
        if (/\.pdf($|[?#])/i.test(tab.url || '')) {
          chrome.runtime.sendMessage({ action: 'openReader', url: tab.url, tabId: tab.id }, () => void chrome.runtime.lastError);
        } else {
          sendToReader(tab, { action: 'readPage' }); // reader tab with a hidden address
        }
      }
      window.close();
    });
  }

  readButton.addEventListener('click', () => {
    if (!activeTab) return;
    // Check again: the selection may have changed since the popup opened
    sendToTab(activeTab, { action: 'getSelectedText' }, (response) => {
      if (response && response.text) {
        sendToTab(activeTab, { action: 'readSelectedText' });
        window.close();
      } else {
        readPage(activeTab);
      }
    });
  });

  fileButton.addEventListener('click', () => {
    chrome.tabs.create({ url: READER_URL });
    window.close();
  });

  enableToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ readerBuddyEnabled: enableToggle.checked });
    refreshStatus();
  });

  optionsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
});
