// pdf-layout.js — Reading order for PDF pages.
//
// PDF.js gives text as positioned pieces ("items"), in whatever order the PDF
// stores them. To read a page naturally we:
//   - group pieces into lines, and lines into paragraphs
//   - read two-column pages left column first, then right
//   - mark repeated page headers/footers and page numbers to be skipped
//   - mark words split across lines ("acces-" / "sible") to be rejoined,
//     and pieces of one word split by the PDF ("Infor" "mation") to be glued
//
// Pure functions (no DOM), so they can be tested on their own.

const PdfLayout = (() => {
  const EDGE = 0.08;  // top/bottom 8% of the page: where headers/footers live
  const PAGE_NUMBER = /^\s*(page\s*)?[\divxlc]{1,6}(\s*(of|\/)\s*\d{1,5})?\s*$/i;
  const SENTENCE_END = /[.!?:;…]["'”’)\]]*$/;

  // Normalise PDF.js items: [{ i, str, x, y (top, in page units from top), w, h }]
  function geometry(items, pageHeight) {
    const out = [];
    items.forEach((it, i) => {
      if (typeof it.str !== 'string') return;
      const t = it.transform || [1, 0, 0, 1, 0, 0];
      const h = Math.abs(it.height) || Math.hypot(t[2], t[3]) || 10;
      const baseline = t[5];                       // PDF y: from the bottom
      // Sideways text (arXiv stamps in the margin, rotated axis labels) isn't part
      // of the reading flow, and its width runs up the page, not across it
      const rotated = Math.abs(t[1]) > 0.1 * Math.abs(t[0]) || Math.abs(t[2]) > 0.1 * Math.abs(t[3]);
      out.push({ i, str: it.str, x: t[4], w: Math.abs(it.width) || 0, h,
                 y: pageHeight - baseline - h, blank: it.str.trim() === '', rotated });
    });
    return out;
  }

  // The empty strip between two columns, if the page has one: { x0, x1 }.
  // Columns can sit closer together than a loose word gap (IEEE papers: ~12pt),
  // so the gap size alone can't tell them apart; an x range near the middle that
  // no text crosses, with plenty of text on both sides, can.
  function findGutter(pieces, pageWidth) {
    if (!pageWidth || pieces.length < 10) return null;
    const bins = Math.ceil(pageWidth);
    const cover = new Array(bins + 1).fill(0);
    for (const g of pieces) {
      const a = Math.max(0, Math.floor(g.x)), b = Math.min(bins, Math.ceil(g.x + g.w));
      for (let x = a; x < b; x++) cover[x]++;
    }
    const lo = Math.floor(pageWidth * 0.3), hi = Math.ceil(pageWidth * 0.7);
    // A few full-width lines (title, authors, figures) may cross the gutter
    const allowed = Math.max(2, Math.round(pieces.length * 0.03));
    let best = null, start = -1;
    for (let x = lo; x <= hi + 1; x++) {
      const empty = x <= hi && cover[x] <= allowed;
      if (empty && start < 0) start = x;
      if (!empty && start >= 0) {
        if (!best || x - start > best.x1 - best.x0) best = { x0: start, x1: x };
        start = -1;
      }
    }
    if (!best) return null;
    const bodyH = median(pieces.map(g => g.h), 10);
    if (best.x1 - best.x0 < 0.5 * bodyH) return null;
    // Both columns need real text, on overlapping rows
    const left = pieces.filter(g => g.x + g.w <= best.x0 + 1);
    const right = pieces.filter(g => g.x >= best.x1 - 1);
    if (left.length < 5 || right.length < 5) return null;
    const rows = new Set(left.map(g => Math.round(g.y / bodyH)));
    if (right.filter(g => rows.has(Math.round(g.y / bodyH))).length < 3) return null;
    return best;
  }

  // Lines (really line segments): pieces at the same height and close together
  function buildLines(geo, pageWidth) {
    const pieces = geo.filter(g => !g.blank && !g.rotated).sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const gutter = findGutter(pieces, pageWidth);
    const lines = [];
    for (const g of pieces) {
      let best = null;
      for (let k = lines.length - 1; k >= 0 && k >= lines.length - 12; k--) {
        const l = lines[k];
        const sameRow = Math.abs(l.y - g.y) < 0.5 * Math.max(l.h, g.h);
        const gap = g.x - l.x1;
        const acrossGutter = gutter && l.x1 <= gutter.x0 + 1 && g.x >= gutter.x1 - 1;
        if (sameRow && !acrossGutter && gap > -0.5 * g.h && gap < 1.5 * Math.max(l.h, g.h)) { best = l; break; }
      }
      if (best) {
        const prev = best.items[best.items.length - 1];
        best.gaps.push(g.x - (prev.x + prev.w));
        best.items.push(g);
        best.x1 = Math.max(best.x1, g.x + g.w);
        best.h = Math.max(best.h, g.h);
      } else {
        lines.push({ items: [g], gaps: [], x0: g.x, x1: g.x + g.w, y: g.y, h: g.h });
      }
    }
    for (const l of lines) {
      l.text = l.items.map(g => g.str).join(' ').replace(/\s+/g, ' ').trim();
    }
    lines.gutter = gutter;
    return lines;
  }

  // Order lines for reading; detects simple two-column layouts
  function orderLines(lines, pageWidth) {
    const byTop = [...lines].sort((a, b) => (a.y - b.y) || (a.x0 - b.x0));
    const g = lines.gutter;
    const mid = g ? (g.x0 + g.x1) / 2 : pageWidth / 2;
    const tol = g ? (g.x1 - g.x0) / 2 : pageWidth * 0.03;
    const side = l => l.x1 <= mid + tol ? 'L' : l.x0 >= mid - tol ? 'R' : 'F';
    const sized = byTop.filter(l => l.x1 - l.x0 > pageWidth * 0.2);
    const lefts = sized.filter(l => side(l) === 'L').length;
    const rights = sized.filter(l => side(l) === 'R').length;
    const twoColumns = lefts >= 3 && rights >= 3 && (lefts + rights) >= 0.5 * sized.length;
    for (const l of byTop) l.column = twoColumns ? side(l) : 'F';
    if (!twoColumns) return byTop;
    // Lines across the middle (titles, figures) split the page into bands; within a
    // band read the left column, then the right
    const out = [];
    let band = [];
    const flush = () => {
      out.push(...band.filter(l => l.column === 'L'), ...band.filter(l => l.column === 'R'));
      band = [];
    };
    for (const l of byTop) {
      // A line crossing the middle can't be in either column (titles, figures)
      if (l.column === 'F') { flush(); out.push(l); }
      else band.push(l);
    }
    flush();
    return out;
  }

  function median(values, fallback) {
    const v = values.filter(x => x > 0).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : fallback;
  }

  // Group ordered lines into paragraphs: [{ lines, heading }]
  function buildParagraphs(ordered) {
    const bodyH = median(ordered.map(l => l.h), 10);
    const pitches = [];
    for (let k = 1; k < ordered.length; k++) {
      const a = ordered[k - 1], b = ordered[k];
      if (a.column === b.column && b.y > a.y) pitches.push(b.y - a.y);
    }
    const pitch = median(pitches, bodyH * 1.3);
    const colRight = {};
    for (const l of ordered) colRight[l.column] = Math.max(colRight[l.column] || 0, l.x1);
    const colLeft = {};
    for (const l of ordered) colLeft[l.column] = Math.min(colLeft[l.column] ?? Infinity, l.x0);

    const paras = [];
    let cur = null;
    for (const l of ordered) {
      const heading = l.h > bodyH * 1.15;
      let fresh = !cur;
      if (cur) {
        const p = cur.lines[cur.lines.length - 1];
        const gap = l.y - p.y;
        if (l.column !== p.column) fresh = true;
        else if (gap > pitch * 1.45 || gap < 0) fresh = true;            // blank line / jump back up
        else if (Math.abs(l.h - p.h) > 0.15 * bodyH) fresh = true;      // font size change (heading)
        else if (SENTENCE_END.test(p.text) && p.x1 < (colRight[p.column] - 3 * bodyH)) fresh = true; // short last line
        else if (SENTENCE_END.test(p.text) && l.x0 > colLeft[l.column] + 1.2 * bodyH) fresh = true;  // indented first line
      }
      if (fresh) {
        cur = { lines: [], heading };
        paras.push(cur);
      }
      cur.lines.push(l);
    }
    return paras;
  }

  // Lines near the top/bottom edge, as candidates for running headers/footers
  function edgeLines(lines, pageHeight) {
    return lines.filter(l => l.y < pageHeight * EDGE || l.y + l.h > pageHeight * (1 - EDGE));
  }

  function headerKey(text) {
    return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  }

  // Header/footer texts repeated on many pages (page numbers normalised away)
  function repeatedEdges(pages) {
    const counts = new Map();
    for (const pg of pages) {
      const seen = new Set();
      for (const l of edgeLines(pg.lines, pg.height)) {
        const key = headerKey(l.text);
        if (key && !seen.has(key)) { seen.add(key); counts.set(key, (counts.get(key) || 0) + 1); }
      }
    }
    const need = Math.max(3, Math.ceil(pages.length * 0.4));
    return new Set([...counts].filter(([, n]) => n >= need).map(([k]) => k));
  }

  // Lay out one page. Returns blocks in reading order:
  // [{ items: [itemIndex...], skip, heading }] plus per-item flags:
  // flags[itemIndex] = 'join' (drop trailing hyphen, no space) | 'glue' (no space)
  function layoutPage(page, repeated = new Set()) {
    const { lines, width, height, geo } = page;
    const ordered = orderLines(lines, width);
    const paras = buildParagraphs(ordered);
    const edges = new Set(edgeLines(lines, height));
    const flags = {};
    const blocks = [];
    for (const para of paras) {
      const allEdge = para.lines.every(l => edges.has(l));
      const text = para.lines.map(l => l.text).join(' ');
      const skip = allEdge && (PAGE_NUMBER.test(text) || para.lines.every(l => repeated.has(headerKey(l.text))));
      const items = [];
      para.lines.forEach((l, li) => {
        l.items.forEach((g, gi) => {
          items.push(g.i);
          const next = l.items[gi + 1];
          // Pieces of one word split by the PDF: no space between them
          if (next && l.gaps[gi] < 0.12 * g.h && !/\s$/.test(g.str) && !/^\s/.test(next.str)) flags[g.i] = 'glue';
        });
        const last = l.items[l.items.length - 1];
        const nextLine = para.lines[li + 1];
        // "acces-" at the end of a line + "sible" starting the next: one word
        if (nextLine && /[A-Za-zÀ-ÿ]-\s*$/.test(last.str)) {
          if (/^\s*[a-zà-ÿ]/.test(nextLine.items[0].str)) flags[last.i] = 'join';
          // "Zelezny-" + "Green": a real hyphen, keep it but no space
          else if (/^\s*[A-ZÀ-Þ]/.test(nextLine.items[0].str)) flags[last.i] = 'glue';
        }
      });
      blocks.push({ items, skip, heading: para.heading });
    }
    // Blank pieces (spaces): put them with the block of the nearest line
    const placed = new Set(blocks.flatMap(b => b.items));
    const sideways = geo.filter(g => g.rotated).map(g => g.i);
    if (sideways.length) { blocks.push({ items: sideways, skip: true, heading: false }); sideways.forEach(i => placed.add(i)); }
    for (const g of geo) {
      if (placed.has(g.i)) continue;
      let best = blocks.length ? blocks.length - 1 : -1, bestD = Infinity;
      blocks.forEach((b, bi) => {
        for (const ii of b.items) {
          const o = geo.find(q => q.i === ii);
          const d = Math.abs(o.y - g.y) * 10 + Math.abs(o.x - g.x);
          if (d < bestD) { bestD = d; best = bi; }
        }
      });
      if (best >= 0) blocks[best].items.push(g.i);
      else blocks.push({ items: [g.i], skip: true, heading: false });
    }
    return { blocks, flags, twoColumns: ordered.some(l => l.column !== 'F') };
  }

  // Prepare all pages: pages = [{ items, width, height }] → per page layout
  function layoutDocument(pages) {
    const prepared = pages.map(p => {
      const geo = geometry(p.items, p.height);
      return { geo, lines: buildLines(geo, p.width), width: p.width, height: p.height };
    });
    const repeated = pages.length >= 3 ? repeatedEdges(prepared) : new Set();
    return prepared.map(p => layoutPage(p, repeated));
  }

  return { layoutDocument, layoutPage, geometry, buildLines, orderLines, buildParagraphs, repeatedEdges };
})();

if (typeof window !== 'undefined') window.PdfLayout = PdfLayout;
if (typeof module !== 'undefined') module.exports = PdfLayout;
