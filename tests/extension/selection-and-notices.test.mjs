// The popup sees only the live selection (audit F4), and on-page notices
// follow Settings → Theme like the player (audit F9). Whole content-script
// stack in jsdom (content-harness.mjs).
import { ok, sleep, openPage, makeStore } from './content-harness.mjs';
process.on('unhandledRejection', () => {});

// F4: read a selection, then clear it: the popup must not see the old one
{
  const { w, d, E, deliver } = await openPage();
  await w.ReaderBuddyReader.openBuffer('notes.txt', 'text/plain', new w.TextEncoder().encode('One two three four five. Six seven eight nine ten.').buffer);
  const r = d.createRange(); r.selectNodeContents(d.getElementById('doc'));
  w.getSelection().removeAllRanges(); w.getSelection().addRange(r);
  const before = deliver({ action: 'getSelectedText' });
  deliver({ action: 'readSelectedText' }); await sleep(30);
  E('stopAudio()');
  w.getSelection().removeAllRanges();
  const after = deliver({ action: 'getSelectedText' });
  console.log(ok(before && before.text.startsWith('One two') && after && after.text === ''),
    `the popup sees the selection while it's there, and nothing once it's cleared (before ${JSON.stringify(before?.text.slice(0, 12))}, after ${JSON.stringify(after?.text)})`);
  console.log(ok(E('selectedTextCache') && E('selectedTextCache').startsWith('One two')), 'the player still remembers what it read, so its Play can read it again');
}

// F9: Theme Dark on a light system: notices are dark too
{
  const store = makeStore({ readerBuddyPrefs: { theme: 'dark' } });
  const { d, E } = await openPage({ store });
  await sleep(30);
  E("showStatus('Generating speech...')");
  const status = d.getElementById('reader-buddy-status');
  E("showError('Something went wrong')");
  const error = d.querySelector('.reader-buddy-error');
  console.log(ok(status?.getAttribute('data-theme') === 'dark' && error?.getAttribute('data-theme') === 'dark'),
    `with Theme Dark on a light system, the notices are marked dark (status ${status?.getAttribute('data-theme')}, error ${error?.getAttribute('data-theme')})`);
  const store2 = makeStore({ readerBuddyPrefs: { theme: 'auto' } });
  const light = await openPage({ store: store2 });
  await sleep(30);
  light.E("showError('x')");
  console.log(ok(light.d.querySelector('.reader-buddy-error')?.getAttribute('data-theme') === 'light'), 'with Auto on a light system, they are light');
}
// A status message is shown as text, never as HTML
{
  const { d, E } = await openPage();
  await sleep(30);
  E(`showStatus('<img src=x onerror="window.rbInjected=1">Kokoro goes up to 2×')`);
  const status = d.getElementById('reader-buddy-status');
  console.log(ok(status && !status.querySelector('img') && status.textContent.includes('<img src=x') && status.querySelector('.reader-buddy-spinner')),
    `a status message is shown as text, with its spinner (${JSON.stringify(status?.textContent.trim().slice(0, 30))})`);
}
process.exit(0);
