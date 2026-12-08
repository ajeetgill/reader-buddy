// Settings reach pages that are already open, right away, and a page saving
// one setting never undoes another (audit F3). Two pages share one storage,
// like two tabs; "Settings" writes the way options.js's savePrefs does.
import { ok, sleep, openPage, makeStore } from './content-harness.mjs';
process.on('unhandledRejection', () => {});

const store = makeStore();
const settingsSave = async (patch) => {     // options.js savePrefs: read, merge, write
  const { readerBuddyPrefs } = await store.get(['readerBuddyPrefs']);
  await store.set({ readerBuddyPrefs: { ...(readerBuddyPrefs || {}), ...patch } });
  await sleep(30);
};
const stored = async () => (await store.get(['readerBuddyPrefs'])).readerBuddyPrefs || {};
const A = await openPage({ store, tabId: 1 });
await A.readAloud('The first sentence is here. The second sentence follows it. A third one ends the text.', 20);
A.E('streamingPlayer.audioContext').currentTime = 7; A.E('wordSync.update()');   // in the second sentence
const reads = () => A.sent.filter(m => m.action === 'readText');
const readsBefore = reads().length;

await settingsSave({ speed: 1.5 });
await sleep(260);   // the player's 200 ms restart delay
const restart = reads().slice(readsBefore).pop();
console.log(ok(A.E('currentSpeed') === 1.5 && A.d.querySelector('.speed-slider').value === '1.5' && A.d.querySelector('.speed-value').textContent === '1.5x'),
  `Settings → Speed reaches the open player (speed ${A.E('currentSpeed')}, slider ${A.d.querySelector('.speed-slider').value})`);
console.log(ok(restart && restart.speed === 1.5 && restart.text.startsWith("The second")),
  `…and the read carries on at the new speed from the current sentence (${restart ? `"${restart.text.slice(0, 22)}…" at ${restart.speed}x` : 'no restart'})`);

await settingsSave({ theme: 'dark' });
console.log(ok(A.d.querySelector('.reader-buddy-widget').getAttribute('data-theme') === 'dark'), 'Settings → Theme Dark reaches the open player');

await settingsSave({ volume: 0.4, crossfadingEnabled: false, continueAfterSelection: true, initialPlaybackDelay: 250 });
console.log(ok(A.E('currentVolume') === 0.4 && A.d.querySelector('.volume-slider-compact').value === '0.4'
  && A.d.querySelector('#crossfading-toggle').checked === false && A.d.querySelector('#continue-toggle').checked === true
  && A.d.querySelector('#initial-delay-select').value === '250'),
  'Settings → volume, crossfade, keep reading and start delay reach the open player and its controls');

// The page saving its own change keeps everything Settings set
const slider = A.d.querySelector('.volume-slider-compact');
slider.value = '0.6'; slider.dispatchEvent(new A.w.Event('input', { bubbles: true }));
await sleep(30);
let p = await stored();
console.log(ok(p.volume === 0.6 && p.speed === 1.5 && p.theme === 'dark' && p.crossfadingEnabled === false),
  `a player change keeps the Settings changes (volume ${p.volume}, speed ${p.speed}, theme ${p.theme}, crossfade ${p.crossfadingEnabled})`);

// A second tab: changes go both ways, and neither undoes the other
const B = await openPage({ store, tabId: 2 });
await sleep(30);
console.log(ok(B.E('currentSpeed') === 1.5 && B.E('userPreferences.theme') === 'dark'), 'a tab opened later starts with the saved settings');
B.E('ensureWidget()');
slider.value = '0.2'; slider.dispatchEvent(new A.w.Event('input', { bubbles: true }));
await sleep(30);
console.log(ok(B.E('currentVolume') === 0.2), `a volume change in one tab reaches the other (${B.E('currentVolume')})`);
const bSpeed = B.d.querySelector('.speed-slider');
bSpeed.value = '2'; bSpeed.dispatchEvent(new B.w.Event('input', { bubbles: true }));
await sleep(300);
p = await stored();
console.log(ok(p.speed === 2 && p.volume === 0.2 && A.E('currentSpeed') === 2),
  `the other tab's speed change keeps this tab's volume (stored speed ${p.speed}, volume ${p.volume}; tab A speed ${A.E('currentSpeed')})`);

// Dragging a slider: this page's earlier saves echo back late and mustn't pull it backwards
const aSpeed = A.d.querySelector('.speed-slider');
for (const v of ['1.25', '1.5', '1.75']) { aSpeed.value = v; aSpeed.dispatchEvent(new A.w.Event('input', { bubbles: true })); }
await sleep(300);
p = await stored();
console.log(ok(A.E('currentSpeed') === 1.75 && aSpeed.value === '1.75' && p.speed === 1.75),
  `dragging the speed slider ends where it was let go (player ${A.E('currentSpeed')}, slider ${aSpeed.value}, stored ${p.speed})`);
process.exit(0);
