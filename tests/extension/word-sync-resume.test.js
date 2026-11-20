const { JSDOM } = require('jsdom'); const fs = require('fs');
const dom = new JSDOM(`<div id="d">
<p>While information is essential, 6 billion people lack broadband <a href="#">Zelezny-Green et al. (2018)</a>. Latest estimations from <a href="#">UNESCO Institute for Statistics (2023)</a> indicates around 213 million adults (15-24 years old).<br>In Senegal, <a href="#">ANSD (2021)</a> reports an illiteracy rate of 48,2%.</p>
<p>Literacy rate relates to the official language of a country. In Senegal, the official language is French</p>
</div>`, { runScripts: 'outside-only' });
const w = dom.window;
w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {}; w.matchMedia = () => ({ matches: false });
w.Range.prototype.getClientRects = () => [{left:1,top:1,width:5,height:5}];
w.Range.prototype.getBoundingClientRect = () => ({top:300,bottom:320,width:5,height:5});
w.console.log = () => {};
w.eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/word-sync.js'), 'utf8'));
const ws = new w.WordSync(); const r = w.document.createRange(); r.selectNodeContents(w.document.getElementById('d')); ws.prepare(r);
const words = ws.pageWords.map(p => p.range.toString());
const ok = c => c ? 'OK  ' : 'FAIL';
const at = (word, nth = 0) => { let idx = -1; for (let k = 0; k <= nth; k++) idx = words.indexOf(word, idx + 1); ws.currentWord = idx; return ws.remainingFromCurrentSentence().text; };
const check = (word, expect, nth) => { const t = at(word, nth); console.log(ok(t.startsWith(expect)), `speaking "${word}" → resumes at "${t.slice(0, 50).replace(/\n/g,'⏎')}…"`); };
check('indicates', 'Latest estimations');                 // sentence after "(2018)" + separate "."
check('reports', 'In Senegal, ANSD');                     // after "old)." and a <br>
check('relates', 'Literacy rate');                        // new paragraph after a sentence ending in "%."
check('French', 'In Senegal, the official');           // second "Senegal" sentence
const t = at('Latest');
console.log(ok(t.startsWith('Latest') && !t.includes('broadband')), 'old behaviour went back to the paragraph start; now it does not');
const t2 = at('broadband');
console.log(ok(t2.includes('(2018). Latest')), 'resumed text keeps the "." after the link:', JSON.stringify(t2.slice(t2.indexOf('(2018)'), t2.indexOf('(2018)') + 16)));
const t3 = at('illiteracy');
console.log(ok(t3.includes('48,2%.\nLiteracy')), 'paragraph break kept as a line break in resumed text:', JSON.stringify(t3.slice(t3.indexOf('48,2'), t3.indexOf('48,2') + 18)));
