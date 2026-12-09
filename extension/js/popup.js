// Reading goes through the service worker (inspectTab, readInTab): it can put
// Reader Buddy into a tab opened before it was installed or reloaded, and
// routes reader-page tabs (audit F5).
const READER_URL = chrome.runtime.getURL('reader.html');

document.addEventListener('DOMContentLoaded', async () => {
  const statusDiv    = document.getElementById('status');
  const readButton   = document.getElementById('read');
  const fileButton   = document.getElementById('open-file');
  const enableToggle = document.getElementById('enabled-toggle');
  const optionsLink  = document.getElementById('open-options');

  const { readerBuddyEnabled } = await chrome.storage.local.get(['readerBuddyEnabled']);
  enableToggle.checked = readerBuddyEnabled !== false;

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);

  // One Read button: the selected text if there is some, otherwise the page.
  // Some pages can't be read at all (Chrome's own pages, the Web Store).
  let tabReadable = !!activeTab;
  async function inspectTab() {
    if (!activeTab || !enableToggle.checked) return;
    let info = null;
    try { info = await chrome.runtime.sendMessage({ action: 'inspectTab', tabId: activeTab.id }); } catch {}
    tabReadable = !!(info && info.readable);
    readButton.textContent = info && info.selection ? 'Read selected text' : 'Read this page';
    refreshStatus();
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
    if (!tabReadable) {
      statusDiv.textContent = 'Reader Buddy can\'t read this page';
      statusDiv.className = 'status error';
      readButton.disabled = true;
      return;
    }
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
  inspectTab();

  readButton.addEventListener('click', async () => {
    if (!activeTab) return;
    readButton.disabled = true;
    let reply = null;
    try { reply = await chrome.runtime.sendMessage({ action: 'readInTab', tabId: activeTab.id }); } catch {}
    if (reply && reply.result !== 'unreadable') { window.close(); return; }
    tabReadable = false;
    refreshStatus();
  });

  fileButton.addEventListener('click', () => {
    chrome.tabs.create({ url: READER_URL });
    window.close();
  });

  enableToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ readerBuddyEnabled: enableToggle.checked });
    await refreshStatus();
    inspectTab();
  });

  // Theme: the same setting as Settings → Theme. page-theme.js repaints this
  // popup; open pages repaint their player (content.js applyStoredPreferences).
  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];
  function showTheme(theme) {
    for (const b of themeButtons) b.setAttribute('aria-checked', String(b.dataset.themeChoice === theme));
  }
  const { readerBuddyPrefs } = await chrome.storage.local.get(['readerBuddyPrefs']);
  showTheme((readerBuddyPrefs && readerBuddyPrefs.theme) || 'auto');
  for (const b of themeButtons) {
    b.addEventListener('click', async () => {
      const theme = b.dataset.themeChoice;
      showTheme(theme);
      const { readerBuddyPrefs: current } = await chrome.storage.local.get(['readerBuddyPrefs']);
      await chrome.storage.local.set({ readerBuddyPrefs: { ...ReaderBuddyPrefs.migrate(current || {}), theme } });
    });
  }

  optionsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
});
