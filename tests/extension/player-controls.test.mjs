// The player's controls once the voice has finished generating (audit F1, F8):
// the real content scripts, the real StreamingAudioPlayer and the real player
// UI in jsdom (content-harness.mjs). Only the audio output is a stand-in, an
// AudioContext whose clock the test moves.
import { ok, openPage } from './content-harness.mjs';
process.on('unhandledRejection', () => {});

const { d, E, sent, readAloud, click } = await openPage();
await readAloud('The first sentence is here. The second sentence follows it. A third one ends the text.', 20);
const ctx = E('streamingPlayer.audioContext');
const pos = () => E('streamingPlayer.getAudioPosition()');

console.log(ok(E('audioState') === 'playing' && E('isGenerating') === false),
  `generation has ended and the audio is playing (state ${E('audioState')}, generating ${E('isGenerating')})`);
ctx.currentTime = 3;
const before = pos();
await click('.btn-play-pause');
const paused = pos();
console.log(ok(E('audioState') === 'paused' && E('streamingPlayer.isPaused') === true),
  `Pause after generation ended pauses the player (state ${E('audioState')}, player paused ${E('streamingPlayer.isPaused')})`);
ctx.currentTime = 7;
console.log(ok(Math.abs(pos() - paused) < 1e-9 && paused > 2 && paused <= before + 0.01),
  `while paused the position holds (${paused.toFixed(2)}s, then ${pos().toFixed(2)}s 4 s later)`);
const bar = d.querySelector('.progress-section').style.display;
console.log(ok(bar === 'flex'), `while paused the progress bar stays (display ${bar})`);
E('skipAudio(5)');
const skipped = pos();
console.log(ok(E('audioState') === 'paused' && Math.abs(skipped - (paused + 5)) < 0.01),
  `skip while paused moves the position and stays paused (${paused.toFixed(2)}s -> ${skipped.toFixed(2)}s)`);
await click('.btn-play-pause');
console.log(ok(E('audioState') === 'playing' && E('streamingPlayer.isPaused') === false), `Play resumes (state ${E('audioState')})`);
ctx.currentTime += 1.05;
const resumed = pos();
console.log(ok(resumed > skipped + 0.9 && resumed < skipped + 1.1),
  `it carries on from where it was (${skipped.toFixed(2)}s -> ${resumed.toFixed(2)}s one second later), not from the start`);
console.log(ok(sent.filter(m => m.action === 'readText').length === 1), 'resuming asks the voice for nothing new');
const slider = d.querySelector('.volume-slider-compact');
slider.value = '0.3'; slider.dispatchEvent(new d.defaultView.Event('input', { bubbles: true }));
const gain = E('streamingPlayer.gainNode.gain.value');
console.log(ok(Math.abs(gain - 0.3) < 1e-9), `the volume slider reaches the playing audio after generation ended (gain ${gain})`);
d.querySelector('.volume-icon').click();
console.log(ok(E('streamingPlayer.gainNode.gain.value') === 0), 'the mute button reaches the playing audio');
process.exit(0);
