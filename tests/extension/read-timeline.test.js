const fs = require('fs'); global.window = global;
eval(fs.readFileSync(require('path').join(__dirname, '../../extension/js/') + 'read-timeline.js', 'utf8') + ';global.RT=ReadTimeline;');
const ok = c => c ? 'OK  ' : 'FAIL';
// 3 parts of 100 words each; each part's audio 40 s
const t = new RT({ totalWords: 300, parts: 3 });
let s = t.snapshot({ streamPosition: 20, streamDuration: 40, wordIndex: 49 });
console.log(ok(s.fraction === 49 / 300 && s.total === null), `part 1 halfway: bar ${(s.fraction*100).toFixed(0)}%, total unknown`);
t.completePart(); s = t.snapshot({ streamPosition: 30, streamDuration: 40, wordIndex: 80 });
console.log(ok(s.total === null), 'part 1 fully generated but more parts to come: total still hidden');
t.endPart(40); t.startPart(1);
s = t.snapshot({ streamPosition: 0, streamDuration: 0, wordIndex: -1 });
console.log(ok(s.fraction === 80 / 300 && s.position === 40), `between parts: bar holds at ${(s.fraction*100).toFixed(0)}%, time ${s.position}s (no reset)`);
s = t.snapshot({ streamPosition: 5, streamDuration: 10, wordIndex: 110 });
console.log(ok(s.fraction === 110 / 300 && s.position === 45), `part 2: bar ${(s.fraction*100).toFixed(0)}%, time 45s — one timer across parts`);
t.completePart(); t.endPart(40); t.startPart(2); t.completePart();
s = t.snapshot({ streamPosition: 10, streamDuration: 40, wordIndex: 220 });
console.log(ok(s.total === 120), `last part generated: total appears = ${s.total}s`);
s = t.snapshot({ streamPosition: 40, streamDuration: 40, wordIndex: 299 });
console.log(ok(s.fraction === 1), 'end of the read: bar at 100%');
