// Reading with this computer's voice while the natural voice downloads (D-004):
// word highlighting from the voice's character positions (WordSync.speakingAt),
// and the player driven by the voice's events (system-speech.js).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const JS = path.join(__dirname, '../../extension/js/');
const ok = c => c ? 'OK  ' : 'FAIL';

const dom = new JSDOM(`<p id="p">Dr. Smith's team didn't pay <a href="#">$5</a> for the well-known 3.5-inch disk.
  <b>Twenty</b> people agreed &mdash; "really"? Yes.</p>
  <div class="reader-buddy-widget"><div class="widget-content"><div class="controls"></div></div></div>`, { runScripts: 'outside-only' });
const w = dom.window;
w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {};
w.matchMedia = () => ({ matches: false });
w.Range.prototype.getClientRects = function () { return [{ left: 0, top: 50, width: 30, height: 18 }]; };
w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 10, height: 20 });
w.console.log = () => {};
w.eval(fs.readFileSync(JS + 'word-sync.js', 'utf8'));

// --- WordSync.speakingAt: the voice reports where each word starts in the text
let ws = new w.WordSync();
const painted = []; const paint = ws.paint.bind(ws);
ws.paint = (i, isNew) => { if (isNew) painted.push(ws.pageWords[i].range.toString()); paint(i, isNew); };
const range = w.document.createRange(); range.selectNodeContents(w.document.getElementById('p'));
ws.prepare(range);
const text = ws.textFrom(0);
for (const m of text.matchAll(/\S+/g)) ws.speakingAt(text, m.index);
console.log(ok(painted.join(' | ') === "Dr. | Smith's | team | didn't | pay | $5 | for | the | well-known | 3.5-inch | disk. | Twenty | people | agreed | \"really\"? | Yes."),
  'every word is highlighted in order from the voice\'s character positions:', painted.join(' | '));
ws = new w.WordSync(); ws.prepare(range);
const spaced = ws.textFrom(0);
const at = spaced.indexOf(' team');   // a position on the space before a word
console.log(ok(ws.pageWords[ws.speakingAt(spaced, at)].range.toString() === 'team'), 'a position on a space highlights the next word');
const before = ws.currentWord;
console.log(ok(ws.speakingAt('five dollars', 0) === before), 'a word that isn\'t on the page leaves the highlight where it was');

// --- system-speech.js: the player follows the voice's events
const calls = [];
const sent = [];
const g = w;
g.AudioState = { STOPPED: 'stopped', LOADING: 'loading', PLAYING: 'playing', PAUSED: 'paused' };
g.eval(`var activeReadId = 'r1', audioState = 'loading', isStreamingMode = true;
  var floatingWidget = document.querySelector('.reader-buddy-widget');`);
g.wordSync = new w.WordSync(); g.wordSync.prepare(range);
g.usingWordSync = () => true;
g.setAudioState = s => { g.audioState = s; calls.push(`state:${s}`); };
g.updateProgressDisplay = (pct) => calls.push(`progress:${Math.round(pct)}`);
g.showStatus = m => calls.push(`status:${m}`); g.hideStatus = () => {};
g.onChunkEnded = () => { calls.push('ended'); g.audioState = 'stopped'; };
g.stopAudio = () => calls.push('stopAudio');
g._abortPlayback = m => calls.push(`abort:${m}`);
g.restartWithNewSettings = m => calls.push(`restart:${m}`);
g.chrome = { runtime: { sendMessage: (m, cb) => { sent.push(m); cb && cb(); }, lastError: null } };
g.performance = { now: () => Date.now() };
g.eval(fs.readFileSync(JS + 'system-speech.js', 'utf8'));
const say = (event, extra = {}) => g.handleSystemSpeech({ action: 'systemSpeech', requestId: 'r1', event, ...extra });

say('chosen', { text, voiceName: 'Samantha', natural: { state: 'downloading', loaded: 25, total: 100 } });
const note = () => w.document.querySelector('.rb-voice-note');
console.log(ok(note() && /this computer's voice/.test(note().textContent) && /25%/.test(note().textContent) && note().querySelector('button').hidden),
  'the player says this computer\'s voice is reading while the natural voice downloads (25%)');
say('start');
say('word', { charIndex: text.indexOf('team') });
console.log(ok(g.audioState === 'playing' && g.wordSync.pageWords[g.wordSync.currentWord].range.toString() === 'team' &&
  calls.some(c => c.startsWith('progress:'))), 'start plays; a word event moves the highlight and the progress bar');
console.log(ok(g.pauseSystemSpeech() && g.audioState === 'paused' && sent.at(-1).command === 'pause' &&
  g.resumeSystemSpeech() && g.audioState === 'playing' && sent.at(-1).command === 'resume'), 'pause and resume go to the service worker');
g.handleNaturalVoiceStatus({ requestId: 'r1', state: 'ready' });
const button = note().querySelector('button');
console.log(ok(!button.hidden && /ready/.test(note().textContent)), 'when the natural voice is ready the player offers to switch');
button.click();
console.log(ok(calls.includes('restart:Switching to the natural voice...')), 'Switch carries on from the current sentence with the natural voice');
g.handleSystemSpeech({ requestId: 'old', event: 'end' });
console.log(ok(!calls.includes('ended')), 'events from an earlier read are ignored');
say('end');
console.log(ok(calls.includes('ended') && !note()), 'the end of the text moves on to the next part (or finishes) and removes the note');

say('chosen', { text, natural: { state: 'downloading', retryInSeconds: 5 } });
console.log(ok(/resuming/.test(note().textContent)), 'a lost connection shows in the note');
say('start'); say('interrupted');
console.log(ok(calls.includes('stopAudio') && calls.some(c => /another tab/.test(c))), 'another tab taking the voice stops this player, and says why');
say('chosen', { text }); say('error', { error: 'synthesis failed' });
console.log(ok(calls.some(c => c.startsWith('abort:') && /synthesis failed/.test(c))), 'an error from the voice is shown');
