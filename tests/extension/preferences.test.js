// Settings writes run the same migration the content script uses on first load.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const extension = path.join(__dirname, '../../extension/js');
const stored = {};
const context = vm.createContext({
  chrome: { storage: { local: {
    get: async () => structuredClone(stored),
    set: async (patch) => Object.assign(stored, structuredClone(patch)),
  } } },
  document: { addEventListener() {}, getElementById: () => ({ classList: { add() {}, remove() {} } }) },
  setTimeout() {},
});
for (const file of ['preferences.js', 'options.js']) {
  vm.runInContext(fs.readFileSync(path.join(extension, file), 'utf8'), context, { filename: file });
}

(async () => {
  await context.savePrefs({ initialPlaybackDelay: 500 });
  const current = await context.loadPrefs();
  console.log(current.initialPlaybackDelay === 500 && current.prefsVersion === 2 ? 'OK' : 'FAIL',
    'a new 500 ms preference is saved at the current version and is preserved');

  stored.readerBuddyPrefs = { initialPlaybackDelay: 500, volume: 0.5 };
  await context.savePrefs({ speed: 2 });
  const migrated = await context.loadPrefs();
  console.log(migrated.initialPlaybackDelay === 0 && migrated.volume === 0.5 &&
    migrated.speed === 2 && migrated.prefsVersion === 2 ? 'OK' : 'FAIL',
  'changing another setting migrates a legacy delay once and retains other preferences');
})().catch(error => { console.error(error); process.exitCode = 1; });
