// voices.js — Voice list shared by the widget (content script) and options page.
//
// The server reports which engines are installed and their voices; when it
// can't be reached we fall back to Kokoro's built-in voices.

(function () {
  const FALLBACK = [
    ['af_bella', 'Bella (American Female)'],
    ['af_nicole', 'Nicole (American Female)'],
    ['af_sarah', 'Sarah (American Female)'],
    ['af_sky', 'Sky (American Female)'],
    ['af_heart', 'Heart (American Female)'],
    ['am_adam', 'Adam (American Male)'],
    ['am_michael', 'Michael (American Male)'],
    ['bf_emma', 'Emma (British Female)'],
    ['bf_isabella', 'Isabella (British Female)'],
    ['bm_george', 'George (British Male)'],
    ['bm_lewis', 'Lewis (British Male)'],
  ].map(([id, name]) => ({ id, name, engine: 'kokoro', engineName: 'Kokoro' }));

  // Ask the background worker for the server's voice list.
  function fetchVoices() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action: 'getVoices' }, (resp) => {
          void chrome.runtime.lastError;
          const voices = resp && Array.isArray(resp.voices) && resp.voices.length ? resp.voices : null;
          resolve(voices || FALLBACK);
        });
      } catch {
        resolve(FALLBACK); // extension context invalidated
      }
    });
  }

  // Engine a voice id belongs to: "supertonic:F1" -> "supertonic"; plain ids are Kokoro
  function engineOf(voiceId) {
    const id = voiceId || '';
    return id.includes(':') ? id.split(':')[0] : 'kokoro';
  }

  // Installed engines, in the server's order: [{ id, name }]
  function listEngines(voices) {
    const seen = new Map();
    for (const v of (voices && voices.length ? voices : FALLBACK)) {
      const id = v.engine || engineOf(v.id);
      if (!seen.has(id)) seen.set(id, { id, name: v.engineName || id });
    }
    return [...seen.values()];
  }

  // Fill the Model <select>; returns the engine selected.
  function populateModels(select, voices, currentEngine) {
    const engines = listEngines(voices);
    if (select) {
      select.textContent = '';
      for (const e of engines) {
        const opt = document.createElement('option');
        opt.value = e.id;
        opt.textContent = e.name;
        select.appendChild(opt);
      }
    }
    const chosen = engines.some(e => e.id === currentEngine) ? currentEngine : engines[0].id;
    if (select) select.value = chosen;
    return chosen;
  }

  // Fill the Voice <select> with one engine's voices; returns the voice selected.
  function populate(select, voices, current, engine) {
    const all = voices && voices.length ? voices : FALLBACK;
    const eng = engine || engineOf(current);
    let list = all.filter(v => (v.engine || engineOf(v.id)) === eng);
    if (!list.length) list = all.filter(v => (v.engine || engineOf(v.id)) === listEngines(all)[0].id);
    if (select) {
      select.textContent = '';
      for (const v of list) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.name;
        select.appendChild(opt);
      }
    }
    const chosen = list.some(v => v.id === current) ? current : list[0].id;
    if (select) select.value = chosen;
    return chosen;
  }

  window.ReaderBuddyVoices = { FALLBACK, fetchVoices, populate, populateModels, listEngines, engineOf };
})();
