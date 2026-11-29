const { JSDOM } = require('jsdom'); const fs = require('fs');
const EXT = require('path').join(__dirname, '../../extension/js/') + '';
const P = ['First sentence of the article is here.', 'Second sentence talks about broadband access today.',
  'Third sentence is about literacy rates in Senegal.', 'Fourth sentence mentions national languages again.',
  'Fifth sentence wraps up the paragraph nicely.'];
const dom = new JSDOM(`<div id="d"><p>${P.slice(0,3).join(' ')}</p><p>${P.slice(3).join(' ')}</p></div>`, { runScripts: 'outside-only' });
const w = dom.window;
w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {}; w.matchMedia = () => ({ matches: false });
w.Range.prototype.getClientRects = () => [{ left: 1, top: 1, width: 5, height: 5 }];
w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 5, height: 5 });
const sent = []; const timers = [];
w.chrome = { runtime: { lastError: null, sendMessage: (m, cb) => { sent.push(m); cb && cb(); } } };
w.setTimeout = (fn, ms) => { timers.push(fn); return timers.length; }; w.clearTimeout = () => {};
w.console.log = () => {};
const prelude = `
let currentVoice='af_bella', currentSpeed=1, userPreferences={initialPlaybackDelay:0}, selectedTextCache=null,
  pendingReadRange=null, lastSelectionRange=null, isStreamingMode=false, audioCache=null, currentStreamCache=null,
  simpleTextSync=null, textHighlighter=null, currentPlayingContainer=null, isHighlightingEnabled=true,
  visualFeedbackManager=null, progressInterval=null, currentTime=0, audioDuration=0, currentAudio=null,
  floatingWidget=null, wordSync=null, currentVolume=1;
const AudioState={STOPPED:'stopped',PLAYING:'playing',PAUSED:'paused',LOADING:'loading'}; let audioState='stopped';
function showStatus(){} function hideStatus(){} function showError(m){ window.lastError=m; } function updatePlayPauseButton(){}
function savePreferences(){} function initializeSimpleTextSync(){ return false; } function initializeHighlightingSystem(){}
const player = { isPlaying:false, isPaused:false, pos:0, dur:0, seeks:[],
  getCurrentTime(){return this.isPlaying ? this.pos : 0}, getAudioPosition(){return this.isPlaying?this.pos:-1}, getDuration(){return this.dur},
  startStreaming(){ this.pos=0; this.dur=0; this.isPlaying=true; }, addChunk(b64){ this.dur += atob(b64).length/2/24000; },
  endStreaming(){}, stop(){ this.isPlaying=false; }, setVolume(){}, seekTo(p){ this.pos=Math.min(p,this.dur-0.05); this.seeks.push(this.pos); return this.pos; } };
let streamingPlayer = player;
`;
const code = prelude + ['word-sync.js', 'read-timeline.js', 'article-finder.js', 'audio-playback.js', 'system-speech.js'].map(f => fs.readFileSync(EXT + f, 'utf8')).join('\n') +
  `\nwordSync = new WordSync();\nwindow.T = { playSelectedText, handleStreamStart, handleAudioChunk, handleStreamEnd, seekToFraction, restartAtNewSpeed,
     timelineSnapshot, player, get ws(){ return wordSync }, get tl(){ return readTimeline }, setState(s){ audioState=s },
     set selected(t){ selectedTextCache=t }, set pending(r){ pendingReadRange=r } };`;
w.eval(code);
const T = w.T, ok = c => c ? 'OK  ' : 'FAIL';
const words = s => s.split(/\s+/).map(x => x.replace(/[^\w]/g, '')).filter(Boolean);
const fmt = s => s === null ? '--:--' : `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
// stream helper: one chunk per sentence, 0.3 s per word
let nextChunk = 0;
function streamSentences(sentences, rid, start = true) {
  if (start) { T.handleStreamStart({ requestId: rid, sampleRate: 24000, wordTimings: true }); nextChunk = 0; }
  sentences.forEach((s) => { const i = nextChunk++;
    const ws = words(s); const secs = ws.length * 0.3 + 0.2;
    T.handleAudioChunk({ chunk: Buffer.alloc(Math.round(secs * 24000) * 2).toString('base64'), chunkIndex: i, samples: Math.round(secs * 24000),
      words: ws.map((t, k) => ({ text: t, start: k * 0.3, end: k * 0.3 + 0.25 })) });
  });
}
async function main() {
  const range = w.document.createRange(); range.selectNodeContents(w.document.getElementById('d'));
  T.selected = w.document.getElementById('d').textContent.trim(); T.pending = range;
  await T.playSelectedText();
  const total = T.tl.totalWords;
  console.log(ok(total === 35), `fresh read: ${total} words in the selection`);
  streamSentences(P.slice(0, 2), 'r1'); T.setState('playing');
  let snap = T.timelineSnapshot();
  console.log(ok(snap.total === null && snap.fraction === 0), `start: bar 0%, time ${fmt(snap.position)} / ${fmt(snap.total)} (total unknown)`);
  T.player.pos = 2.6; T.ws.update(); snap = T.timelineSnapshot();
  const f1 = snap.fraction;
  console.log(ok(f1 > 0.2 && f1 < 0.3), `speaking word ${T.ws.currentWord + 1}: bar ${(f1*100).toFixed(0)}%, time ${fmt(snap.position)} / ${fmt(snap.total)}`);
  streamSentences(P.slice(2), 'r1', false);   // more audio arrives (same stream in reality)
  T.ws.update(); snap = T.timelineSnapshot();
  console.log(ok(snap.fraction === f1 && snap.total === null), `more audio arrives: bar stays at ${(snap.fraction*100).toFixed(0)}%, total still ${fmt(snap.total)} — nothing jumps`);
  T.handleStreamEnd({ duration: T.player.dur });
  snap = T.timelineSnapshot();
  console.log(ok(snap.total !== null && Math.abs(snap.total - T.player.dur) < 1e-6), `all audio generated: total appears = ${fmt(snap.total)} (exact)`);
  T.player.pos = 4.0; T.ws.update(); snap = T.timelineSnapshot();
  console.log(ok(Math.abs(snap.total - T.player.dur) < 1e-6), `later: total unchanged ${fmt(snap.total)}`);

  // --- jump within generated audio (instant seek)
  T.seekToFraction(0.5);
  const target = Math.floor(0.5 * total);   // word 17
  const ev = T.ws.events.find(e => e.wordIndex >= target);
  console.log(ok(T.player.seeks.length === 1 && Math.abs(T.player.seeks[0] - ev.start) < 1e-6 && sent.filter(m => m.action === 'readText').length === 1),
    `drag to 50%: instant seek to word ${target + 1} at ${T.player.seeks[0].toFixed(2)}s, no regeneration`);
  T.player.pos = T.player.seeks[0] + 0.01; T.ws.update(); snap = T.timelineSnapshot();
  console.log(ok(Math.abs(snap.fraction - target / total) < 0.03), `bar now at ${(snap.fraction*100).toFixed(0)}%`);

  // --- new read, only 2 sentences generated, then jump past them
  sent.length = 0; T.player.seeks.length = 0;
  T.selected = w.document.getElementById('d').textContent.trim(); T.pending = range;
  await T.playSelectedText(); streamSentences(P.slice(0, 2), 'r2'); T.setState('playing');
  T.player.pos = 3.0; T.ws.update(); const before = T.timelineSnapshot();
  T.seekToFraction(0.85);
  console.log(ok(T.player.seeks.length === 0 && timers.length > 0), 'drag to 85% (not generated yet): restarts there instead of stopping at the end of the generated audio');
  await timers.pop()();
  const req = sent.filter(m => m.action === 'readText').pop();
  console.log(ok(req.text.startsWith('Fifth sentence')), `server asked to read from: "${req.text.slice(0, 30)}…"`);
  snap = T.timelineSnapshot();
  console.log(ok(Math.abs(snap.fraction - 28 / 35) < 1e-6), `bar jumps to the start of that sentence: ${(snap.fraction*100).toFixed(0)}% (word 29 of 35)`);
  console.log(ok(Math.abs(snap.position - before.position) < 1e-6 && snap.total === null), `time carries on from ${fmt(before.position)} (doesn't reset to 0:00), total ${fmt(snap.total)}`);

  // --- speed change while resumed: clock and bar continue
  streamSentences([P[4]], 'r3'); T.setState('playing'); T.player.pos = 1.0; T.ws.update();
  const s1 = T.timelineSnapshot();
  T.restartAtNewSpeed(); await timers.pop()();
  const s2 = T.timelineSnapshot();
  console.log(ok(Math.abs(s2.position - s1.position) < 1e-6 && Math.abs(s2.fraction - 28 / 35) < 1e-6),
    `speed change: time stays ${fmt(s2.position)}, bar at sentence start ${(s2.fraction*100).toFixed(0)}% (was ${(s1.fraction*100).toFixed(0)}%)`);
  streamSentences([P[4]], 'r4'); T.handleStreamEnd({}); const s3 = T.timelineSnapshot();
  console.log(ok(Math.abs(s3.total - (s2.position + T.player.dur)) < 1e-6), `when generated, total = time so far + rest = ${fmt(s3.total)}`);
}
main().then(() => console.log('done'));
