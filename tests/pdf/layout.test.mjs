import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const PdfLayout = require(new URL('../../extension/js/pdf-layout.js', import.meta.url).pathname);
const fs = await import('fs');
const FIX = new URL('../fixtures/', import.meta.url).pathname;
const ok = c => c ? 'OK  ' : 'FAIL';
async function read(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(FIX + file)), isEvalSupported: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    pages.push({ items: tc.items, width: vp.width, height: vp.height });
  }
  const layouts = PdfLayout.layoutDocument(pages);
  // Text as it would be spoken: blocks in order, skipped ones dropped, flags applied
  const spoken = layouts.map((L, p) => L.blocks.filter(b => !b.skip).map(b => {
    let s = '';
    b.items.forEach((i, k) => {
      const str = pages[p].items[i].str;
      if (!str.trim()) return;
      const prev = b.items.slice(0, k).reverse().find(j => pages[p].items[j].str.trim());
      if (prev === undefined) s += str.trim();
      else if (L.flags[prev] === 'join') s = s.replace(/-\s*$/, '') + str.trim();
      else if (L.flags[prev] === 'glue') s += str.trim();
      else s += ' ' + str.trim();
    });
    return s;
  }));
  return { pages, layouts, spoken };
}
const a = await read('paper.pdf');
const p1 = a.spoken[0];
console.log('page 1 paragraphs as read:\n  ' + p1.join('\n  '));
const all = a.spoken.flat().join('\n');
console.log(ok(!all.includes('Speech Resources for Senegal')), 'running header skipped on every page');
console.log(ok(!a.spoken.flat().some(t => /^\d+$/.test(t))), 'page numbers skipped');
console.log(ok(p1.length === 4 && p1[0].startsWith('1. Introduction')), `4 blocks on page 1 (heading + 3 paragraphs): ${p1.length}`);
console.log(ok(p1[2].includes('local languages are') && p1[2].includes('more accessible. Robust')), 'hyphenated line breaks rejoined: "languages", "accessible"');
console.log(ok(p1[1].includes('many to thrive') && !p1[1].includes('\n')), 'lines inside a paragraph joined with spaces');
const b = await read('twocol.pdf');
const t = b.spoken[0];
console.log('two-column page as read:\n  ' + t.join('\n  '));
const joined = t.join(' ');
console.log(ok(joined.indexOf('left column nicely.') < joined.indexOf('Right column begins')), 'two columns: whole left column, then the right');
console.log(ok(t[0].startsWith('A Two Column Article')), 'full-width title read first');
console.log(ok(a.spoken[0][3].includes('Zelezny-Green et al.')), 'real hyphen kept across lines: "Zelezny-Green"');
