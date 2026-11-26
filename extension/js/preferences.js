// Shared by Settings, the reader page, and the on-page player.
const ReaderBuddyPrefs = (() => {
  const defaults = {
    speed: 1.0,
    voice: 'af_bella',
    volume: 1.0,
    theme: 'auto',
    position: null,
    crossfadingEnabled: true,
    initialPlaybackDelay: 0,
    continueAfterSelection: false,
    prefsVersion: 2
  };

  function migrate(saved = {}) {
    const prefs = { ...defaults, ...saved };
    if ((saved.prefsVersion || 1) < defaults.prefsVersion) {
      // In v2 the default start delay changed from 500 ms to zero.
      if (saved.initialPlaybackDelay === 500) prefs.initialPlaybackDelay = 0;
      prefs.prefsVersion = defaults.prefsVersion;
    }
    return prefs;
  }

  return { migrate, version: defaults.prefsVersion };
})();
