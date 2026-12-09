const { JSDOM } = require('jsdom');
const fs = require('fs');
const dom = new JSDOM(`<p id="p">Dr. Smith's team didn't pay <a href="#">$5</a> for the well-known 3.5-inch disk.
  <b>Twenty</b> people agreed &mdash; "really"? Yes.</p><p id="q">Outside text.</p>`, { runScripts: 'outside-only' });
const w = dom.window;
w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {};
w.matchMedia = () => ({ matches: false });
// Fake layout: each word gets a rect; a hyphen-wrapped word gets two (line break)
w.Range.prototype.getClientRects = function () {
  const t = this.toString(); const x = t.length * 7;
  return t.includes('well') ? [{left:x,top:50,width:20,height:18},{left:0,top:70,width:30,height:18}] : [{left:x,top:50,width:30,height:18}];
};
w.Range.prototype.getBoundingClientRect = () => ({top:300,bottom:320,width:10,height:20});
const logs = []; w.console.log = (...a) => logs.push(a.join(' ')); w.console.warn = (...a) => logs.push('WARN ' + a.join(' '));
w.eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/page-copy.js'), 'utf8'));
w.eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/word-sync.js'), 'utf8'));
const ws = new w.WordSync();
const seq = []; const orig = ws.paint.bind(ws);
ws.paint = (i, isNew) => { if (isNew) seq.push(ws.pageWords[i].range.toString()); orig(i, isNew); };
const r = w.document.createRange(); r.selectNodeContents(w.document.getElementById('p'));
const prepared = ws.prepare(r);
console.log((prepared ? 'OK  ' : 'FAIL'), 'words prepared from the page');
const toks = ["Dr","Smith","'s","team","did","n't","pay","5","for","the","well","known","3.5","inch","disk","Twenty","people","agreed","really","Yes"];
const words = toks.map((t, i) => ({ text: t, start: i * 0.3, end: i * 0.3 + 0.25 }));
let pos = -1; ws.beginStream({ getAudioPosition: () => pos });
ws.addChunk(words.slice(0, 10), 3.0 * 24000);
ws.addChunk(words.slice(10).map(x => ({...x, start: x.start - 3.0, end: x.end - 3.0})), 3.5 * 24000);
ws.addChunk([], 24000); // simulate a server that sends no timings
for (pos = 0; pos < 6.0; pos += 0.1) ws.update();
const expectSeq = "Dr. | Smith's | team | didn't | pay | $5 | for | the | well-known | 3.5-inch | disk. | Twenty | people | agreed | \"really\"? | Yes.";
console.log((seq.join(' | ') === expectSeq ? 'OK  ' : 'FAIL'), 'every word highlighted in order:', seq.join(' | '));
const layer = w.document.querySelector('rb-word-layer');
const boxes = [...layer.querySelectorAll('rb-word-box')];
const shown = boxes.filter(b => b.style.display === 'block');
console.log((layer && shown.length ? 'OK  ' : 'FAIL'), 'overlay layer present, boxes shown for the last word:', shown.length);
console.log((shown[0] && shown[0].style.backgroundColor ? 'OK  ' : 'FAIL'), 'highlight colour set:', shown[0] && shown[0].style.backgroundColor);
ws.clear();
console.log((boxes.every(b => b.style.display === 'none') ? 'OK  ' : 'FAIL'), 'clearing hides the highlight boxes');
console.log(((w.document.getElementById('p').innerHTML.includes('<a href="#">$5</a>') && !w.document.getElementById('p').querySelector('rb-word-box')) ? 'OK  ' : 'FAIL'), 'page text untouched');

