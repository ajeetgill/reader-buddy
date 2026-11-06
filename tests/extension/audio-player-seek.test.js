const fs = require('fs'); let NOW = 0; const sources = [];
class Src { constructor(){ this.playbackRate={value:1}; sources.push(this);} connect(){} disconnect(){} start(t, off=0){ this.t=t; this.off=off; } stop(){ this.stopped=true; } }
global.window = global;
global.AudioContext = class { constructor(){ this.state='running'; this.destination={}; } get currentTime(){ return NOW; } resume(){}
  createGain(){ return { connect(){}, gain:{value:1} }; }
  createBuffer(c,n,sr){ const d=new Float32Array(n); return { duration:n/sr, getChannelData:()=>d }; }
  createBufferSource(){ return new Src(); } };
global.AudioTransitioner = class { stopAll(){} };
global.atob = s => Buffer.from(s,'base64').toString('binary');
eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/streaming-audio-player.js'),'utf8') + ';global.SAP=StreamingAudioPlayer;');
const pcm = secs => Buffer.from(new Int16Array(secs*24000).buffer).toString('base64');
const ok = c => c ? 'OK  ' : 'FAIL';
const p = new SAP(); p.setCrossfadingEnabled(false); p.stopProgressTracking = () => {}; p.startProgressTracking = () => {};
let ended = 0; p.setCallbacks(()=>{}, ()=>ended++, ()=>{}, ()=>{});
p.startStreaming(24000, 0);
NOW = 0; p.addChunk(pcm(4), 0); p.addChunk(pcm(4), 1);   // 8 s generated
NOW = 1.0;
let pos = p.seekTo(6.0);
const at = t => { NOW = t; return p.getAudioPosition(); };
console.log(ok(pos === 6 && Math.abs(at(1.55) - 6.5) < 0.02), 'jump forward 1s → 6s: plays from', at(1.55).toFixed(2), 'half a second later');
pos = p.seekTo(0.5);
console.log(ok(Math.abs(at(1.85) - 0.75) < 0.02), 'jump back to 0.5s: position', at(1.85).toFixed(2));
pos = p.seekTo(30);
console.log(ok(Math.abs(pos - 7.95) < 0.01), 'jump past what\'s generated → clamped to', pos);
NOW = 2.0; p.addChunk(pcm(4), 2);                         // more audio arrives after a seek
const last = p.timeline[p.timeline.length - 1];
console.log(ok(last.audioStart === 8 && last.ctxStart >= 2.0), 'audio arriving after a seek is queued right after the seeked audio (starts', last.ctxStart.toFixed(2) + 's)');
NOW = 2.1; p.pause(); pos = p.seekTo(3.0); NOW = 5; p.resume();
console.log(ok(Math.abs(at(5.55) - 3.5) < 0.02), 'seek while paused → resumes from the new spot:', at(5.55).toFixed(2));
sources.filter(s => s.stopped && s.onended).forEach(s => s.onended());
console.log(ok(ended === 0), 'seeking never ends playback by accident');
