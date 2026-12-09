// Loaded first of the content scripts. When the extension is reloaded or
// updated, Chrome cuts off the copy of these scripts already running in each
// open tab, but leaves it in the page: its player stays on screen, and its
// handlers still answer selections and Alt+click, with nothing behind them.
// When Reader Buddy is put into such a tab again (background_streaming.js
// refreshOpenTabs and ensurePageScripts), the old player sat on top of the
// new one and pressing it did nothing.
//
// So each copy marks everything it adds to the page, removes Reader Buddy
// elements left by any other copy (now, and whenever one appears later), and
// stops reacting to the page once it is cut off itself.

const RB_COPY = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// Every element a Reader Buddy copy adds directly to the page. The last
// three are no longer made (visual-feedback.js was removed in December
// 2026), but copies from older versions can still leave them in tabs open
// across an update, so keep them here.
const RB_PAGE_ELEMENTS = '.reader-buddy-widget, #reader-buddy-status, .reader-buddy-error, rb-word-layer, '
  + '.rb-reading-progress, .rb-streaming-status, .rb-floating-status';

// Mark an element as this copy's; returns it
function ownElement(element) {
  element.setAttribute('data-rb-copy', RB_COPY);
  return element;
}

// False once the extension has been reloaded, updated or removed
function extensionAlive() {
  try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; }
}

function removeOtherCopies(root = document) {
  for (const element of root.querySelectorAll(RB_PAGE_ELEMENTS)) {
    if (element.getAttribute('data-rb-copy') !== RB_COPY) element.remove();
  }
}

(function watchForOtherCopies() {
  removeOtherCopies();
  const observer = new MutationObserver((records) => {
    if (!extensionAlive()) { observer.disconnect(); return; }   // a newer copy takes over
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.matches(RB_PAGE_ELEMENTS) && node.getAttribute('data-rb-copy') !== RB_COPY) node.remove();
      }
    }
  });
  // Reader Buddy adds its elements to <html> or <body> directly
  const watch = () => {
    observer.observe(document.documentElement, { childList: true });
    if (document.body) observer.observe(document.body, { childList: true });
  };
  if (document.body) watch();
  else document.addEventListener('DOMContentLoaded', () => { removeOtherCopies(); watch(); }, { once: true });
})();
