// Reading carries on in a background tab and stops when the page goes away
// (audit F2): the whole content-script stack in jsdom (content-harness.mjs).
import { ok, sleep, openPage } from './content-harness.mjs';
process.on('unhandledRejection', () => {});

const { w, d, E, readAloud } = await openPage();
await readAloud('The first sentence is here. The second sentence follows it. A third one ends the text.', 20);
const ctx = E('streamingPlayer.audioContext');
ctx.currentTime = 2;
const playing = () => E('audioState') === 'playing' && E('streamingPlayer.isPlaying') && !!d.querySelector('.reader-buddy-widget');

// Another tab comes to the front: the page is hidden
Object.defineProperty(d, 'visibilityState', { configurable: true, get: () => 'hidden' });
Object.defineProperty(d, 'hidden', { configurable: true, get: () => true });
d.dispatchEvent(new w.Event('visibilitychange'));
await sleep(20);
ctx.currentTime = 6;
console.log(ok(playing() && E('streamingPlayer.getAudioPosition()') > 4),
  `switching to another tab: still reading, player open (position ${E('streamingPlayer.getAudioPosition()').toFixed(1)}s)`);

// Back to this tab
Object.defineProperty(d, 'visibilityState', { configurable: true, get: () => 'visible' });
Object.defineProperty(d, 'hidden', { configurable: true, get: () => false });
d.dispatchEvent(new w.Event('visibilitychange'));
await sleep(20);
E('wordSync.update()');
const word = E('wordSync.currentWord');
console.log(ok(playing() && word >= 4), `back on the tab: still reading, the highlight is on the word being spoken (word ${word + 1})`);

// The page goes away (closed, navigated, back-forward cache)
w.dispatchEvent(new w.Event('pagehide'));
await sleep(350);   // the player fades out for 300 ms before it's removed
console.log(ok(E('audioState') === 'stopped' && !E('streamingPlayer.isPlaying') && !d.querySelector('.reader-buddy-widget')),
  `leaving the page stops reading and closes the player (state ${E('audioState')}, player playing ${E('streamingPlayer.isPlaying')}, widget ${!!d.querySelector('.reader-buddy-widget')})`);
process.exit(0);
