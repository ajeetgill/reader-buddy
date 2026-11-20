const fs=require('fs'); let NOW=0;
class Src{constructor(){this.playbackRate={value:1}} connect(){} disconnect(){} start(){} stop(){this.stopped=true}}
global.window=global; global.AudioContext=class{constructor(){this.state='running';this.destination={}} get currentTime(){return NOW} resume(){}
 createGain(){return{connect(){},gain:{value:1}}} createBuffer(c,n,sr){const d=new Float32Array(n);return{duration:n/sr,getChannelData:()=>d}} createBufferSource(){return new Src()}};
global.AudioTransitioner=class{stopAll(){}}; global.atob=s=>Buffer.from(s,'base64').toString('binary');
eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/streaming-audio-player.js'),'utf8')+';global.SAP=StreamingAudioPlayer;');
const p=new SAP(); p.setCrossfadingEnabled(false); let ended=0; p.setCallbacks(()=>{},()=>ended++,()=>{},()=>{});
p.startStreaming(24000,0); p.addChunk(Buffer.from(new Int16Array(24000).buffer).toString('base64'),0); p.endStreaming();
NOW=5; p.pause(); NOW=6; p.resume();
console.log('resume at the very end fires "ended":', ended===1?'OK':'FAIL'); process.exit(0);
