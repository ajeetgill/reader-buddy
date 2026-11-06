const fs = require('fs');
let NOW = 0; const sources = [];
class Src { constructor(){ this.playbackRate={value:1}; this.stopped=false; sources.push(this);} connect(){} disconnect(){}
  start(t, off=0){ this.t=t; this.off=off; } stop(){ this.stopped=true; } }
global.window = global;
global.AudioContext = class { constructor(o){ this.state='running'; this.destination={}; }
  get currentTime(){ return NOW; } resume(){}
  createGain(){ return { connect(){}, gain:{value:1} }; }
  createBuffer(c, n, sr){ const d=new Float32Array(n); return { duration:n/sr, getChannelData:()=>d }; }
  createBufferSource(){ return new Src(); } };
global.AudioTransitioner = class { stopAll(){} };
global.atob = s => Buffer.from(s,'base64').toString('binary');
eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/streaming-audio-player.js'),'utf8') + ';global.SAP=StreamingAudioPlayer;');
const pcm = secs => Buffer.from(new Int16Array(secs*24000).buffer).toString('base64');
const p = new SAP(); p.setCrossfadingEnabled(false);
let ended = 0; p.setCallbacks(()=>{}, ()=>ended++, e=>console.log('ERR',e), ()=>{});
const at = (t, label, expect) => { NOW = t; const v = p.getAudioPosition();
  console.log(`${label.padEnd(44)} t=${t.toFixed(2)} pos=${v.toFixed(2)} ${Math.abs(v-expect)<0.02?'OK':'FAIL expected '+expect}`); };
p.startStreaming(24000, 500);
NOW = 0; p.addChunk(pcm(2), 0);
at(0.3, 'before first audio (initial delay)', -1);
at(1.5, 'playing chunk 1', 1.0);
at(3.0, 'buffer ran dry: holds at end of chunk 1', 2.0);
NOW = 4.0; p.addChunk(pcm(2), 1);
at(4.6, 'chunk 2 started late at 4.1', 2.5);
NOW = 5.1; p.pause();
at(9.0, 'paused (holds)', 3.0);
NOW = 10.0; p.resume();
at(10.55, 'resumed from same spot', 3.5);
NOW = 10.6; console.log('pos before rate', p.getAudioPosition()); p.setPlaybackRate(2.0); console.log('tl after rate', JSON.stringify(p.timeline));
at(10.75, 'at 2x speed after rate change', 3.55 + 0.10*2);
p.endStreaming();
NOW = 10.8; p.pause();
sources.filter(s=>s.stopped && s.onended).forEach(s=>s.onended());
console.log('pause after stream end does not trigger "ended":', ended === 0 ? 'OK' : 'FAIL');
NOW = 12; p.resume();
console.log("timeline", JSON.stringify(p.timeline), "sched", p.scheduledSources.length, "streaming", p.isStreaming, "paused", p.isPaused); const live = sources.filter(s=>!s.stopped && s.onended); console.log("live", live.length); live.forEach(s=>s.onended());
console.log('natural end after resume fires "ended" once:', ended === 1 ? 'OK' : 'FAIL '+ended);
process.exit(0);
