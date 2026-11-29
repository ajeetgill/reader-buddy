// word-sync.js — Word-level highlighting driven by real audio timing.
//
// The server sends Kokoro's per-word timestamps with every audio chunk.
// We line those words up with the words on the page, then follow the
// streaming player's actual playback position, so the highlight stays on
// the word being spoken through buffering gaps, pauses and speed changes.
//
// The highlight is drawn as boxes in our own overlay layer, positioned over
// the word's on-screen rectangles. The page's text nodes are never modified,
// so links, formatting and page scripts are left alone. (The CSS Custom
// Highlight API is not reliable from an extension content script.)

class WordSync {
  constructor() {
    this.supported = typeof document.createRange === 'function';
    this.layer = null;   // overlay container for highlight boxes
    this.boxes = [];     // reusable box elements
    this.reset();
  }

  reset() {
    this.stop();
    this.pageWords = [];      // [{ range, start, end }] start/end index into this.norm
    this.norm = '';           // all page words, letters/digits only, lowercased
    this.charToWord = [];     // index in this.norm -> index in this.pageWords
    this.cursor = 0;          // alignment cursor into this.norm (persists across chunks)
    this.events = [];         // [{ wordIndex, start, end }] seconds into current stream
    this.audioOffset = 0;     // seconds of audio received in the current stream
    this.currentWord = -1;
    this.player = null;
    this.ready = false;
    this.fullRange = null;
  }

  static normalize(text) {
    return (text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  }

  // Collect the words inside `range` (a selection, or part of an article).
  // `skip`: optional el => true for elements not to read (see article-finder.js)
  prepare(range, skip = null) {
    this.reset();
    this.skip = skip;
    if (!this.supported || !range || range.collapsed) return false;

    const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentNode
      : range.commonAncestorContainer;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (parent && parent.closest('script, style, noscript, .reader-buddy-widget')) {
          return NodeFilter.FILTER_REJECT;
        }
        if (skip && parent && skip(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const wordRe = /\S+/g;
    const endsSentence = /[.!?…]["'”’)\]]*$/;
    let node;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue;
      const block = WordSync.blockOf(node);
      const prev = this.pageWords[this.pageWords.length - 1];
      // A new paragraph (or list item, heading, cell) ends the previous sentence
      if (prev && prev.block !== block) prev.endsSentence = true;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : text.length;
      wordRe.lastIndex = from;
      let m;
      let lastInNode = null;
      while ((m = wordRe.exec(text)) && m.index < to) {
        const end = Math.min(m.index + m[0].length, to);
        const token = text.slice(m.index, end);
        const n = WordSync.normalize(token);
        if (!n) {
          // Punctuation on its own, e.g. the "." after a citation link:
          // it still ends the sentence of the word before it
          const last = this.pageWords[this.pageWords.length - 1];
          if (last) {
            last.suffix = (last.suffix || '') + token;   // keep it in resumed text
            if (/[.!?…]/.test(token)) last.endsSentence = true;
          }
          continue;
        }
        const r = document.createRange();
        r.setStart(node, m.index);
        r.setEnd(node, end);
        const wordIndex = this.pageWords.length;
        this.pageWords.push({
          range: r, start: this.norm.length, end: this.norm.length + n.length,
          block, endsSentence: endsSentence.test(token)
        });
        for (let i = 0; i < n.length; i++) this.charToWord.push(wordIndex);
        this.norm += n;
        lastInNode = this.pageWords[wordIndex];
      }
      // PDF text marks how this piece meets the next one (pdf-layout.js):
      // 'join' = word split across lines ("acces-" + "sible"), 'glue' = no space
      const joinMark = node.parentElement && node.parentElement.dataset && node.parentElement.dataset.rbNext;
      if (lastInNode && joinMark && !/\S/.test(text.slice(lastInNode.range.endOffset, to))) {
        lastInNode.next = joinMark;
      }
    }

    this.ready = this.pageWords.length > 0;
    if (this.ready) this.fullRange = range.cloneRange();
    console.log(`[WordSync] Prepared ${this.pageWords.length} words from the page`);
    return this.ready;
  }

  // Called at the start of every audio stream (each chunk of a long read
  // is its own stream). Times restart at 0; the text cursor carries on.
  beginStream(player) {
    this.player = player;
    this.events = [];
    this.audioOffset = 0;
    this.currentWord = -1;
    this.loggedFirstPaint = false;
    if (this.ready) this.start();
    console.log('[WordSync] Stream started');
  }

  // Add the words for one audio chunk. `words` times are relative to the chunk.
  addChunk(words, samples, sampleRate = 24000) {
    if (this.ready && Array.isArray(words)) {
      for (const w of words) {
        const n = WordSync.normalize(w.text);
        if (!n) continue;
        // Look a bounded distance ahead so one odd token (e.g. a number the
        // page writes differently) can't drag the alignment far off.
        const pos = this.norm.indexOf(n, this.cursor);
        if (pos === -1 || pos - this.cursor > 200) continue;
        this.events.push({
          wordIndex: this.charToWord[pos],
          start: this.audioOffset + w.start,
          end: this.audioOffset + w.end
        });
        this.cursor = pos + n.length;
      }
    }
    const received = Array.isArray(words) ? words.length : 0;
    if (!received) console.warn('[WordSync] Audio chunk arrived without word timings — is the server updated and restarted?');
    else console.log(`[WordSync] Chunk: ${received} timed words, ${this.events.length} aligned so far`);
    this.audioOffset += samples / sampleRate;
  }

  // Live speech (this computer's voice, system-speech.js): the voice says it
  // has reached `charIndex` in `text`. Highlight that word, lining it up with
  // the page the same way addChunk does, so it works however the text was put
  // together. Returns the page word index, or -1.
  speakingAt(text, charIndex) {
    if (!this.ready || typeof text !== 'string') return -1;
    const tokenRe = /\S+/g;
    tokenRe.lastIndex = Math.max(0, charIndex | 0);
    const m = tokenRe.exec(text);
    const n = WordSync.normalize(m && m[0]);
    if (!n) return this.currentWord;
    const pos = this.norm.indexOf(n, this.cursor);
    if (pos === -1 || pos - this.cursor > 200) return this.currentWord;
    this.cursor = pos + n.length;
    const wordIndex = this.charToWord[pos];
    if (wordIndex !== this.currentWord) {
      this.currentWord = wordIndex;
      this.paint(wordIndex, true);
    }
    return wordIndex;
  }

  start() {
    if (this.timer) return;
    const tick = () => {
      this.update();
      this.timer = requestAnimationFrame(tick);
    };
    this.timer = requestAnimationFrame(tick);
  }

  stop() {
    if (this.timer) cancelAnimationFrame(this.timer);
    this.timer = null;
  }

  update() {
    if (!this.player || this.events.length === 0) return;
    const t = this.player.getAudioPosition();
    if (t < 0) return;

    // Last word whose start time has passed (binary search; events are sorted)
    let lo = 0, hi = this.events.length - 1, found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.events[mid].start <= t) { found = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (found === -1) return;
    const wordIndex = this.events[found].wordIndex;
    if (wordIndex !== this.currentWord) {
      this.currentWord = wordIndex;
      this.paint(wordIndex, true);
    } else {
      this.paint(wordIndex, false); // follow scrolling / layout changes
    }
  }

  ensureLayer() {
    if (this.layer && this.layer.isConnected) return this.layer;
    const layer = document.createElement('rb-word-layer');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;display:block;margin:0;padding:0;border:0;';
    document.documentElement.appendChild(layer);
    this.layer = layer;
    this.boxes = [];
    return layer;
  }

  paint(wordIndex, isNewWord) {
    const word = this.pageWords[wordIndex];
    if (!word) return;
    let rects;
    try {
      rects = Array.from(word.range.getClientRects());
      // A word split across lines in a PDF ("acces-" + "sible"): highlight both halves
      for (let k = wordIndex; this.pageWords[k] && this.pageWords[k].next === 'join' && this.pageWords[k + 1]; k++) {
        rects.push(...this.pageWords[k + 1].range.getClientRects());
      }
      rects = rects.filter(r => r.width > 0 && r.height > 0);
    } catch (e) {
      return; // page changed under us (node removed)
    }
    const layer = this.ensureLayer();
    while (this.boxes.length < rects.length) {
      const box = document.createElement('rb-word-box');
      box.className = 'rb-word-box';
      layer.appendChild(box);
      this.boxes.push(box);
    }
    this.boxes.forEach((box, i) => {
      const r = rects[i];
      if (!r) { box.style.display = 'none'; return; }
      box.style.cssText = `display:block;position:fixed;left:${r.left - 2}px;top:${r.top - 1}px;` +
        `width:${r.width + 4}px;height:${r.height + 2}px;` +
        'background-color:rgba(99,102,241,0.32);outline:1.5px solid rgba(99,102,241,0.75);' +
        'border-radius:3px;box-sizing:border-box;pointer-events:none;';
    });
    if (isNewWord) {
      if (!this.loggedFirstPaint) {
        console.log(`[WordSync] Highlighting started at "${word.range.toString()}"`);
        this.loggedFirstPaint = true;
      }
      this.scrollIntoViewIfNeeded(word.range);
    }
  }

  scrollIntoViewIfNeeded(range) {
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    const margin = 120;
    if (rect.top < margin || rect.bottom > window.innerHeight - margin) {
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({
        top: rect.top - window.innerHeight / 2,
        behavior: prefersReduced ? 'auto' : 'smooth'
      });
    }
  }

  // What's left to read, starting from the sentence being spoken: { range, text }.
  // Used to carry on from here (e.g. after a speed change). The text is built
  // from the words themselves, with a line break between paragraphs, because
  // Range.toString() glues words from separate paragraphs together.
  remainingFromCurrentSentence() {
    if (!this.ready || this.currentWord < 0 || !this.fullRange) return null;
    let i = this.currentWord;
    while (i > 0 && !this.pageWords[i - 1].endsSentence) i--;

    const text = this.textFrom(i);

    try {
      const r = document.createRange();
      r.setStart(this.pageWords[i].range.startContainer, this.pageWords[i].range.startOffset);
      r.setEnd(this.fullRange.endContainer, this.fullRange.endOffset);
      return r.collapsed || !text.trim() ? null : { range: r, text };
    } catch (e) {
      return null; // page changed under us
    }
  }

  // Text to speak from word `i` to the end, with a line break between
  // paragraphs (Range.toString() would glue them together)
  textFrom(i = 0) {
    let text = '';
    for (let k = Math.max(0, i); k < this.pageWords.length; k++) {
      const w = this.pageWords[k];
      if (k > i) {
        const prev = this.pageWords[k - 1];
        if (prev.next === 'join') text = text.replace(/-$/, '');      // "acces-" + "sible"
        else if (prev.next !== 'glue') text += (w.block !== prev.block) ? '\n' : ' ';
      }
      text += w.range.toString() + (w.suffix || '');
    }
    return text;
  }

  // Index of the word at or just after a point on the page (node, offset)
  wordIndexAt(node, offset) {
    for (let k = 0; k < this.pageWords.length; k++) {
      try {
        if (this.pageWords[k].range.comparePoint(node, offset) <= 0) return k;
      } catch (e) { /* point in another document */ }
    }
    return -1;
  }

  static blockOf(node) {
    let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const blockTags = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|TD|TH|PRE|SECTION|ARTICLE|ASIDE|MAIN|DD|DT|FIGCAPTION|HEADER|FOOTER|BODY)$/;
    while (el && !blockTags.test(el.tagName)) el = el.parentElement;
    return el;
  }

  clear() {
    this.stop();
    this.boxes.forEach(box => { box.style.display = 'none'; });
    this.currentWord = -1;
  }

  cleanup() {
    this.clear();
    this.reset();
  }
}

window.WordSync = WordSync;
