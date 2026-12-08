// Settings → Theme for the extension's own pages (popup, Settings, reader).
// Light or Dark goes on <html data-theme>, which theme.css follows; Auto
// leaves it off, so the pages follow the system. The on-page player reads the
// same setting itself (widget-ui.js).
(function () {
  function apply(prefs) {
    const theme = prefs && prefs.theme;
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }
  chrome.storage.local.get('readerBuddyPrefs').then(({ readerBuddyPrefs }) => apply(readerBuddyPrefs)).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.readerBuddyPrefs) apply(changes.readerBuddyPrefs.newValue);
  });
})();
