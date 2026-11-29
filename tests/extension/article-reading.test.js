const { JSDOM } = require('jsdom'); const fs = require('fs');
const EXT = require('path').join(__dirname, '../../extension/js/') + '';
const html = `<body class="has-sidebar theme-light">
<header class="site-header"><nav><a>Home</a> <a>World</a> <a>Tech</a></nav><div class="promo-banner">Subscribe now for 50% off your first year of news.</div></header>
<div class="layout">
 <main>
  <article>
   <h1>Speech technology for local languages</h1>
   <div class="byline-share share-bar"><button>Share</button> <a>Tweet this story</a></div>
   <p>Information technology is essential for many to thrive. Six billion people still lack broadband access in their homes today.</p>
   <div class="ad-slot" data-ad="1"><p>Buy the new SuperPhone now, it is the best phone ever made by anyone anywhere.</p></div>
   <p>Literacy rate relates to the official language of a country.<sup>[12]</sup> In Senegal, the official language is French but it is seldom spoken at home.</p>
   <figure><img src="x.png"><figcaption>A classroom in Dakar, photographed last spring by our reporter.</figcaption></figure>
   <p>Research shows that conversational voice services in local languages are a promising way of making services accessible. Robust speech recognition systems need to be designed for these languages.</p>
   <p hidden>This hidden paragraph is only for screen readers and should not be read aloud ever.</p>
   <h2>Why it matters</h2>
   <p>Agriculture is the primary source of income for two billion people around the world. Digital tools help farmers reach markets.</p>
   <div class="related-stories"><h3>Related</h3><ul><li>Ten gadgets you need this summer for the beach and the pool</li></ul></div>
  </article>
  <section class="comments"><p>Great article, thanks for sharing all of this information with us readers!</p></section>
 </main>
 <aside class="sidebar"><p>Most popular stories this week across the whole network of websites.</p></aside>
</div>
<footer><p>Copyright 2026 The Example Times. All rights reserved worldwide forever.</p></footer>
</body>`;
const dom = new JSDOM(html, { runScripts: 'outside-only' });
const w = dom.window;
w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {}; w.matchMedia = () => ({ matches: false });
w.Range.prototype.getClientRects = () => [{ left: 1, top: 1, width: 5, height: 5 }];
w.Range.prototype.getBoundingClientRect = () => ({ top: 300, bottom: 320, width: 5, height: 5 });
const sent = []; w.chrome = { runtime: { lastError: null, sendMessage: (m, cb) => { sent.push(m); cb && cb(); } } };
w.setTimeout = (fn) => 0; w.console.log = () => {};
const prelude = `
let currentVoice='af_bella', currentSpeed=1, userPreferences={initialPlaybackDelay:0}, selectedTextCache=null,
  pendingReadRange=null, lastSelectionRange=null, isStreamingMode=false, audioCache=null, currentStreamCache=null,
  simpleTextSync=null, textHighlighter=null, currentPlayingContainer=null, isHighlightingEnabled=true,
  visualFeedbackManager=null, progressInterval=null, currentTime=0, audioDuration=0, currentAudio=null,
  floatingWidget=null, wordSync=null, currentVolume=1;
const AudioState={STOPPED:'stopped',PLAYING:'playing',PAUSED:'paused',LOADING:'loading'}; let audioState='stopped';
function showStatus(){} function hideStatus(){} function showError(m){ window.lastErr=m; } function updatePlayPauseButton(){}
function savePreferences(){} function initializeSimpleTextSync(){ return false; } function initializeHighlightingSystem(){}
let streamingPlayer = { isPlaying:false, getCurrentTime(){return 0}, getAudioPosition(){return -1}, getDuration(){return 0},
  startStreaming(){}, addChunk(){}, endStreaming(){}, stop(){}, setVolume(){} };
`;
const code = prelude + ['word-sync.js', 'read-timeline.js', 'article-finder.js', 'audio-playback.js', 'system-speech.js'].map(f => fs.readFileSync(EXT + f, 'utf8')).join('\n') +
  `\nwordSync = new WordSync();
   window.T = { startArticleRead, playSelectedText, get tl(){return readTimeline},
     set prefs(p){ Object.assign(userPreferences, p) }, set sel(r){ lastSelectionRange = r }, set selected(t){ selectedTextCache = t } };`;
w.eval(code);
const T = w.T, d = w.document, ok = c => c ? 'OK  ' : 'FAIL';
const lastText = () => sent.filter(m => m.action === 'readText').pop().text;
const has = (t, s) => t.includes(s);
(async () => {
  const root = w.ArticleFinder.findRoot();
  console.log(ok(root.tagName === 'ARTICLE'), `article found: <${root.tagName.toLowerCase()}> (not the page, sidebar or comments)`);

  await T.startArticleRead();
  let t = lastText();
  console.log(ok(t.startsWith('Speech technology for local languages')), `"Read this page" starts with the headline: "${t.slice(0, 40)}…"`);
  const unwanted = { 'menu': 'World', 'promo banner': 'Subscribe now', 'share bar': 'Tweet', 'ad': 'SuperPhone', 'citation [12]': '[12]',
    'image caption': 'classroom in Dakar', 'hidden text': 'hidden paragraph', 'related stories': 'gadgets', 'comments': 'Great article',
    'sidebar': 'Most popular', 'footer': 'Copyright' };
  const leaked = Object.entries(unwanted).filter(([, s]) => has(t, s)).map(([k]) => k);
  console.log(ok(leaked.length === 0), `skipped: ${Object.keys(unwanted).join(', ')}${leaked.length ? '  — LEAKED: ' + leaked.join(', ') : ''}`);
  const wanted = ['Six billion', 'official language of a country.\nIn Senegal'.split('\n')[0], 'seldom spoken', 'Robust speech', 'Why it matters', 'reach markets.'];
  console.log(ok(wanted.every(s => has(t, s))), 'kept: all article paragraphs and the subheading');
  console.log(ok(has(t, 'country. In Senegal')), 'the citation is removed cleanly: "…of a country. In Senegal…"');

  // "Read from here": click in the middle of the 3rd paragraph's 2nd sentence
  const p3 = d.querySelectorAll('article > p')[2];
  const node = p3.firstChild, offset = node.nodeValue.indexOf('speech recognition');
  await T.startArticleRead(node, offset);
  t = lastText();
  console.log(ok(t.startsWith('Robust speech recognition') && has(t, 'reach markets.') && !has(t, 'Six billion')),
    `"Read from here" in mid-sentence starts at that sentence: "${t.slice(0, 35)}…" and reads to the end`);
  console.log(ok(T.tl.totalWords === t.split(/\s+/).filter(x => /\w/.test(x)).length), `progress bar covers ${T.tl.totalWords} words from there`);

  // Keep reading after the selection
  const p1 = d.querySelectorAll('article > p')[0].firstChild;
  const r = d.createRange(); r.setStart(p1, p1.nodeValue.indexOf('Six')); r.setEnd(p1, p1.nodeValue.indexOf('in their'));
  T.sel = r; T.selected = r.toString();
  T.prefs = { continueAfterSelection: false };
  await T.playSelectedText(); t = lastText();
  console.log(ok(t.trim() === 'Six billion people still lack broadband access'), `setting off: reads just the selection ("${t}")`);
  T.sel = r; T.selected = r.toString(); T.prefs = { continueAfterSelection: true };
  await T.playSelectedText(); t = lastText();
  console.log(ok(t.startsWith('Six billion') && has(t, 'reach markets.') && !has(t, 'SuperPhone')), `setting on: from the selection to the end of the article, still skipping the ad`);

  // A plain page with no <article>, text in divs
  const dom2 = new JSDOM(`<body><div id="menu">Home About Contact</div><div id="content"><div>${'Plain div text sentence number one is here. '.repeat(20)}</div><div>${'Second block of plain text keeps going on. '.repeat(15)}</div></div></body>`);
  w.eval(''); // no-op
  const af2 = new w.Function('doc', 'return ArticleFinder.findRoot(doc)');
  const root2 = af2(dom2.window.document);
  console.log(ok(root2 && root2.tagName === 'BODY'), `page without paragraphs: falls back to the whole page body`);
})();
