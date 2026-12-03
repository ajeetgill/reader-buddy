// The keep-alive signal: while a read plays, a faint noise far below hearing
// runs under the voice so Bluetooth headphones (AirPods) don't let the link
// idle between sentences and cut off each sentence's first sounds.
const fs = require('fs');
const path = require('path');
const ok = (c, label) => console.log(`${c ? 'OK  ' : 'FAIL'} ${label}`);

let NOW = 0; const sources = [];
const DEST = { name: 'destination' };
class Src { constructor() { this.playbackRate = { value: 1 }; this.stopped = false; this.started = false; this.dest = null; sources.push(this); }
  connect(d) { this.dest = d; } disconnect() { this.dest = null; } start() { this.started = true; } stop() { this.stopped = true; } }
global.window = global;
global.AudioContext = class { constructor() { this.state = 'running'; this.destination = DEST; this.sampleRate = 24000; }
  get currentTime() { return NOW; } resume() {}
  createGain() { return { connect() {}, gain: { value: 1 } }; }
  createBuffer(c, n, sr) { const d = new Float32Array(n); return { duration: n / sr, length: n, getChannelData: () => d }; }
  createBufferSource() { return new Src(); } };
global.AudioTransitioner = class { stopAll() {} };
global.atob = s => Buffer.from(s, 'base64').toString('binary');
console.log = ((log) => (...a) => { if (!String(a[0]).startsWith('[StreamingAudioPlayer]')) log(...a); })(console.log);
eval(fs.readFileSync(path.join(__dirname, '../../extension/js/streaming-audio-player.js'), 'utf8') + ';global.SAP=StreamingAudioPlayer;');

const pcm = secs => Buffer.from(new Int16Array(secs * 24000).buffer).toString('base64');
const live = () => sources.filter(s => s.loop && s.started && !s.stopped && s.dest === DEST);
const p = new SAP(); p.setCrossfadingEnabled(false);
let ended = 0; p.setCallbacks(() => {}, () => ended++, () => {}, () => {});

ok(live().length === 0, 'no keep-alive before a read');
p.startStreaming(24000, 0);
p.addChunk(pcm(1), 0);
ok(live().length === 1, 'it starts when playback starts');
const data = live()[0] && live()[0].buffer.getChannelData(0);
const peak = data ? data.reduce((m, v) => Math.max(m, Math.abs(v)), 0) : 1;
ok(peak > 0 && 20 * Math.log10(peak) < -70, `it is far below hearing (peak ${(20 * Math.log10(peak)).toFixed(0)} dBFS) but not silent`);
ok(live()[0] && live()[0].dest === DEST, 'it goes straight to the output, whatever the volume');
p.addChunk(pcm(1), 1);
ok(live().length === 1, 'more chunks do not start a second one');
NOW = 0.5; p.pause();
ok(live().length === 0, 'pause stops it');
NOW = 2; p.resume();
ok(live().length === 1, 'resume starts it again');
p.stop();
ok(live().length === 0, 'stop stops it');
p.startStreaming(24000, 0); p.addChunk(pcm(1), 0); p.endStreaming();
sources.filter(s => !s.loop && !s.stopped && s.onended).forEach(s => s.onended());
ok(ended === 1 && live().length === 0, 'it stops when the read ends by itself');
