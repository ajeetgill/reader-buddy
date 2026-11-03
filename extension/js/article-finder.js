// article-finder.js — Finds the article on a page and what to skip in it.
//
// Used to read a whole page, or from any point to the end of the article,
// without selecting text. Works on the live page (not a copy), so the word
// highlighting lands on the real words.

const ArticleFinder = (() => {
  // Elements never read aloud
  const SKIP_TAGS = new Set([
    'NAV', 'ASIDE', 'FOOTER', 'FORM', 'BUTTON', 'SELECT', 'TEXTAREA', 'INPUT', 'LABEL',
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED',
    'VIDEO', 'AUDIO', 'FIGCAPTION', 'PRE', 'DIALOG', 'MENU', 'MATH'
  ]);
  const SKIP_ROLES = new Set([
    'navigation', 'complementary', 'banner', 'contentinfo', 'dialog', 'alertdialog',
    'button', 'menu', 'menubar', 'search', 'toolbar', 'tablist', 'tooltip'
  ]);
  // Parts of class/id names that mark non-article content ("ad-slot", "share_bar", ...)
  const SKIP_WORDS = new Set([
    'ad', 'ads', 'advert', 'advertisement', 'adslot', 'sponsor', 'sponsored', 'promo', 'promoted',
    'share', 'sharing', 'social', 'related', 'recommended', 'recirc', 'newsletter', 'subscribe',
    'subscription', 'signup', 'comment', 'comments', 'cookie', 'cookies', 'consent', 'banner',
    'sidebar', 'popup', 'modal', 'breadcrumb', 'breadcrumbs', 'toolbar', 'nav', 'navbar', 'menu',
    'outbrain', 'taboola', 'paywall', 'byline-share', 'disclaimer-ad', 'skip'
  ]);
  const SKIP_CLASSES = new Set(['sr-only', 'visually-hidden', 'screen-reader-text', 'screenreader-only']);
  // Blocks whose text counts as article text when scoring
  const TEXT_BLOCKS = 'p, blockquote, li, dd, h1, h2, h3, h4, h5, h6';

  function markedAsSkip(el) {
    if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
    if (el.classList && el.classList.contains('reader-buddy-widget')) return true;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
    const role = el.getAttribute('role');
    if (role && SKIP_ROLES.has(role)) return true;
    if (el.hasAttribute('data-ad') || el.hasAttribute('data-ad-slot')) return true;
    // Citation markers like [12] or ¹
    if (el.tagName === 'SUP' && /^[\s\d,\[\]\-–]*$/.test(el.textContent)) return true;
    const names = `${typeof el.className === 'string' ? el.className : ''} ${el.id || ''}`.toLowerCase();
    for (const token of names.split(/\s+/)) {
      if (!token) continue;
      if (SKIP_CLASSES.has(token)) return true;
      for (const part of token.split(/[-_]+/)) {
        if (SKIP_WORDS.has(part)) return true;
      }
    }
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return true;
    return false;
  }

  // Returns el => true if `el` (inside `root`) shouldn't be read. Only looks at
  // elements inside root, so a page-level class like "has-sidebar" on <body>
  // doesn't hide the whole article.
  function makeSkip(root) {
    const cache = new WeakMap();
    const skip = (el) => {
      if (!el || el === root || el.nodeType !== 1 || !root.contains(el)) return false;
      if (cache.has(el)) return cache.get(el);
      const result = markedAsSkip(el) || skip(el.parentElement);
      cache.set(el, result);
      return result;
    };
    return skip;
  }

  function textLength(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim().length;
  }

  // The element holding the main article: the container with the most
  // paragraph text, preferring the page's own <article>/<main> when it holds
  // about the same text (so the headline is included).
  // On Reader Buddy's own reader page (PDF/Word), the document is known
  function readerRoot() {
    const rb = typeof window !== 'undefined' && window.ReaderBuddyDocument;
    return rb && typeof rb.root === 'function' ? rb.root() : null;
  }

  function findRoot(doc = document) {
    const known = readerRoot();
    if (known) return known;
    const body = doc.body;
    if (!body) return doc.documentElement;
    const pageSkip = makeSkip(body);
    const scores = new Map();
    const add = (el, n) => { if (el && el !== doc.documentElement) scores.set(el, (scores.get(el) || 0) + n); };
    for (const block of body.querySelectorAll(TEXT_BLOCKS)) {
      if (pageSkip(block)) continue;
      const len = textLength(block);
      if (len < 25) continue;
      const p = block.parentElement;
      add(p, len);
      add(p && p.parentElement, len / 2);
      add(p && p.parentElement && p.parentElement.parentElement, len / 4);
    }
    let best = null, bestScore = 0;
    for (const [el, s] of scores) {
      if (s > bestScore) { best = el; bestScore = s; }
    }
    if (!best) return body;
    const semantic = best.closest('article, main, [role="main"], [itemprop="articleBody"]');
    if (semantic && semantic !== body && textLength(semantic) <= textLength(best) * 1.6) return semantic;
    return best;
  }

  // Root to read for a point on the page: the article if the point is in it,
  // otherwise the nearest container with a decent amount of text.
  function rootFor(node, doc = document) {
    const known = readerRoot();
    if (known && node && known.contains(node)) return known;
    const article = findRoot(doc);
    if (!node || article.contains(node)) return article;
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el !== doc.body && textLength(el) < 400) el = el.parentElement;
    return el || doc.body;
  }

  // Range covering all of `root`, or from (node, offset) to the end of it
  function rangeFrom(root, node = null, offset = 0) {
    const range = (root.ownerDocument || document).createRange();
    range.selectNodeContents(root);
    if (node && root.contains(node)) range.setStart(node, offset);
    return range;
  }

  return { findRoot, rootFor, rangeFrom, makeSkip, markedAsSkip };
})();

window.ArticleFinder = ArticleFinder;
