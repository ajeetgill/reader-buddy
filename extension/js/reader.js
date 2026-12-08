// reader.js — Reader Buddy's own page for PDF, Word (.docx) and text files.
//
// The page loads the same scripts as web pages (widget, playback, word
// highlighting, timer), so reading works identically. This file only turns a
// file into readable text on the page:
//   - PDF: drawn with PDF.js; the invisible text over each page is reordered
//     into reading order with pdf-layout.js (paragraphs, columns, rejoined
//     words, headers/footers/page numbers skipped)
//   - Word: converted to HTML with mammoth.js
//   - Text: split into paragraphs
// Files are read in the browser and never uploaded.

import * as pdfjsLib from '../lib/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdfjs/pdf.worker.min.mjs');

const docEl = document.getElementById('doc');
const dropZone = document.getElementById('drop-zone');
const statusEl = document.getElementById('reader-status');
const nameEl = document.getElementById('doc-name');
const playBtn = document.getElementById('play-doc');
const fileInput = document.getElementById('file-input');

// Tells article-finder.js what "the article" is on this page
window.ReaderBuddyDocument = { root: () => docEl, kind: null };

// Let the background know this tab is a reader page (for message routing)
try { chrome.runtime.sendMessage({ action: 'registerReader' }, () => void chrome.runtime.lastError); } catch {}

let pageObserver = null;
let loadToken = 0;

function setStatus(text, isError = false) {
  statusEl.hidden = !text;
  statusEl.textContent = text || '';
  statusEl.classList.toggle('rb-error', !!isError);
}

function resetDocument() {
  if (typeof stopAudio === 'function') stopAudio();
  if (pageObserver) pageObserver.disconnect();
  pageObserver = null;
  docEl.textContent = '';
  docEl.hidden = true;
  playBtn.disabled = true;
  window.ReaderBuddyDocument.kind = null;
}

function kindOf(name, mime, bytes) {
  const n = (name || '').toLowerCase();
  const head = String.fromCharCode(...bytes.slice(0, 5));
  if (head.startsWith('%PDF') || /pdf/.test(mime || '') || n.endsWith('.pdf')) return 'pdf';
  if (n.endsWith('.docx') || /wordprocessingml/.test(mime || '')) return 'docx';
  if (n.endsWith('.txt') || n.endsWith('.md') || /^text\//.test(mime || '')) return 'text';
  if (head.startsWith('PK')) return 'docx'; // zip without a known name: try Word
  return null;
}

function beginOpen() {
  const token = ++loadToken;
  resetDocument();
  dropZone.hidden = true;
  setStatus('Opening…');
  return token;
}

function failOpen(token, message) {
  if (token !== loadToken) return;
  setStatus(message, true);
  dropZone.hidden = false;
}

async function openBuffer(name, mime, buffer, { autoplay = false } = {}, token = beginOpen()) {
  if (token !== loadToken) return;
  nameEl.textContent = name || '';
  document.title = name ? `${name} — Reader Buddy` : 'Reader Buddy';
  const bytes = new Uint8Array(buffer);
  const kind = kindOf(name, mime, bytes);
  let hasText = true;
  try {
    if (kind === 'pdf') hasText = await renderPdf(bytes, token);
    else if (kind === 'docx') await renderDocx(buffer, token);
    else if (kind === 'text') renderText(new TextDecoder().decode(bytes));
    else throw new Error('This file type isn\'t supported yet. Reader Buddy can open PDF, Word (.docx) and text files.');
  } catch (e) {
    if (token !== loadToken) return;
    console.error('[Reader] Failed to open file:', e);
    failOpen(token, e.message || 'Couldn\'t open this file.');
    return;
  }
  if (token !== loadToken) return;
  window.ReaderBuddyDocument.kind = kind;
  docEl.hidden = false;
  playBtn.disabled = !hasText;
  setStatus(hasText ? '' : 'This PDF has no text to read (it may be scanned images). Text recognition isn\'t supported yet.', !hasText);
  if (autoplay && hasText) startReading();
}

function startReading() {
  if (typeof refuseWhileOff === 'function' && refuseWhileOff()) return;
  if (typeof ensureWidget === 'function') ensureWidget();
  if (typeof startArticleRead === 'function') startArticleRead();
}

// ---------------------------------------------------------------- PDF

async function renderPdf(bytes, token) {
  setStatus('Opening PDF…');
  const pdf = await pdfjsLib.getDocument({
    data: bytes,
    isEvalSupported: false,
    cMapUrl: chrome.runtime.getURL('lib/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: chrome.runtime.getURL('lib/pdfjs/standard_fonts/')
  }).promise;

  if (token !== loadToken) return;
  try {
    const meta = await pdf.getMetadata();
    const lang = meta && meta.info && meta.info.Language;
    if (token === loadToken && lang) document.documentElement.lang = lang;
  } catch { /* no metadata */ }

  // 1. Text of every page (needed to spot repeated headers/footers)
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    if (token !== loadToken) return;
    setStatus(`Preparing page ${n} of ${pdf.numPages}…`);
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    pages.push({ page, textContent, items: textContent.items, width: base.width, height: base.height });
  }
  if (token !== loadToken) return;
  const layouts = PdfLayout.layoutDocument(pages);
  const hasText = pages.some(p => p.items.some(i => (i.str || '').trim()));

  // 2. Page boxes with the text layer in reading order; canvases drawn lazily
  const maxWidth = Math.max(...pages.map(p => p.width));
  const available = Math.max(320, Math.min(window.innerWidth - 48, 1100));
  const scale = Math.min(1.75, available / maxWidth);
  docEl.hidden = false;
  pageObserver = new IntersectionObserver(onPagesVisible, { rootMargin: '1200px 0px' });

  for (let k = 0; k < pages.length; k++) {
    if (token !== loadToken) return;
    const { page, textContent } = pages[k];
    const viewport = page.getViewport({ scale });
    const box = document.createElement('div');
    box.className = 'rb-pdf-page';
    box.dataset.page = String(k + 1);
    box.style.width = `${viewport.width}px`;
    box.style.height = `${viewport.height}px`;
    box.style.setProperty('--scale-factor', String(scale));
    const layer = document.createElement('div');
    layer.className = 'textLayer';
    box.appendChild(layer);
    docEl.appendChild(box);

    const textLayer = new pdfjsLib.TextLayer({ textContentSource: textContent, container: layer, viewport });
    await textLayer.render();
    if (token !== loadToken) return;
    arrangeTextLayer(layer, textLayer.textDivs, layouts[k]);

    box._rb = { page, viewport, drawn: false };
    pageObserver.observe(box);
  }
  return hasText;
}

// Put the text layer's spans into reading order, one <div> per paragraph, so
// highlighting and the spoken text follow the layout (not the PDF's internal order)
function arrangeTextLayer(layer, textDivs, layout) {
  layer.querySelectorAll('br').forEach(br => br.remove());
  const used = new Set();
  for (const block of layout.blocks) {
    const wrap = document.createElement('div');
    wrap.className = 'rb-pdf-block' + (block.skip ? ' rb-skip' : '') + (block.heading ? ' rb-pdf-heading' : '');
    for (const i of block.items) {
      const span = textDivs[i];
      if (!span || used.has(i)) continue;
      used.add(i);
      if (layout.flags[i]) span.dataset.rbNext = layout.flags[i];
      wrap.appendChild(span);
    }
    if (wrap.childNodes.length) layer.appendChild(wrap);
  }
  // Anything left over (shouldn't happen) stays readable at the end
  const rest = textDivs.filter((d, i) => !used.has(i) && d && d.textContent);
  if (rest.length) {
    const wrap = document.createElement('div');
    wrap.className = 'rb-pdf-block';
    rest.forEach(d => wrap.appendChild(d));
    layer.appendChild(wrap);
  }
}

function onPagesVisible(entries) {
  for (const entry of entries) {
    const box = entry.target;
    if (!entry.isIntersecting || !box._rb || box._rb.drawn) continue;
    box._rb.drawn = true;
    drawPage(box).catch(e => console.warn('[Reader] Page draw failed:', e));
  }
}

async function drawPage(box) {
  const { page, viewport } = box._rb;
  const ratio = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  box.insertBefore(canvas, box.firstChild);
  await page.render({
    canvasContext: canvas.getContext('2d'),
    viewport,
    transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null
  }).promise;
}

// ---------------------------------------------------------------- Word & text

async function renderDocx(buffer, token) {
  setStatus('Opening Word document…');
  if (!window.mammoth) throw new Error('Word support failed to load.');
  const result = await window.mammoth.convertToHtml({ arrayBuffer: buffer });
  if (token !== loadToken) return;
  const article = document.createElement('article');
  article.className = 'rb-flow';
  article.innerHTML = result.value;
  // Links can't run script on this page
  article.querySelectorAll('a[href]').forEach(a => {
    if (/^\s*javascript:/i.test(a.getAttribute('href'))) a.removeAttribute('href');
    else { a.target = '_blank'; a.rel = 'noopener'; }
  });
  if (!article.textContent.trim()) throw new Error('This Word document has no text to read.');
  docEl.appendChild(article);
}

function renderText(text) {
  const article = document.createElement('article');
  article.className = 'rb-flow';
  const paras = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  for (const para of paras) {
    const t = para.replace(/\s*\n\s*/g, ' ').trim();
    if (!t) continue;
    const p = document.createElement('p');
    p.textContent = t;
    article.appendChild(p);
  }
  docEl.appendChild(article);
  if (!article.textContent.trim()) throw new Error('This file is empty.');
}

// ---------------------------------------------------------------- Opening

async function openFile(file, opts) {
  if (!file) return;
  const token = beginOpen();
  try {
    const buffer = await file.arrayBuffer();
    await openBuffer(file.name, file.type, buffer, opts, token);
  } catch (e) {
    failOpen(token, e.message || 'Couldn\'t open this file.');
  }
}

async function openUrl(src, opts) {
  const token = beginOpen();
  setStatus('Downloading…');
  try {
    const res = await fetch(src, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (token !== loadToken) return;
    const name = decodeURIComponent(new URL(src).pathname.split('/').pop() || 'document');
    const buffer = await res.arrayBuffer();
    await openBuffer(name, res.headers.get('content-type') || '', buffer, opts, token);
  } catch (e) {
    failOpen(token, src.startsWith('file:')
      ? 'Can\'t open files from your computer by link. Turn on "Allow access to file URLs" for Reader Buddy in chrome://extensions, or use "Open a file…".'
      : `Couldn't download this file (${e.message}).`);
  }
}

document.getElementById('open-file').addEventListener('click', () => fileInput.click());
document.getElementById('choose-file').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  openFile(fileInput.files[0]);
  fileInput.value = '';
});
playBtn.addEventListener('click', startReading);

// Drag and drop anywhere on the page
window.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('rb-dragging'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dropZone.classList.remove('rb-dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('rb-dragging');
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openFile(file);
});

// reader.html?src=<url>&autoplay=1 — opened by "Read this page" on a PDF tab
const params = new URLSearchParams(location.search);
if (params.get('src')) openUrl(params.get('src'), { autoplay: params.get('autoplay') === '1' });

// "Show original": back to the tab the PDF was in, or open the PDF if that tab is gone
const originalBtn = document.getElementById('show-original');
if (originalBtn && params.get('src')) {
  originalBtn.hidden = false;
  originalBtn.addEventListener('click', async () => {
    const src = params.get('src');
    try {
      const me = await chrome.tabs.getCurrent();
      if (me && me.openerTabId != null) {
        const opener = await chrome.tabs.get(me.openerTabId);
        await chrome.tabs.update(opener.id, { active: true });
        await chrome.windows.update(opener.windowId, { focused: true });
        return;
      }
    } catch (e) { /* original tab closed */ }
    chrome.tabs.create({ url: src });
  });
}

// For tests
window.ReaderBuddyReader = { openBuffer, kindOf, arrangeTextLayer };
