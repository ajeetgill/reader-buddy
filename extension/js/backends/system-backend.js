// system-backend.js — this computer's own voice (chrome.tts), used while the
// built-in voice downloads so a first read starts at once (DECISIONS.md D-004).
//
// Unlike the other backends it sends no audio: the operating system speaks,
// and this backend relays its progress as messages:
//   { type: 'system_speech', requestId, event, charIndex, error }
//   event: 'start' | 'word' (charIndex = where the word starts in the text)
//          | 'end' | 'interrupted' | 'cancelled' | 'error'
//
// Only voices that run on this computer are used. Chrome also lists network
// voices (remote: true, such as "Google US English") that send the text to a
// server, and voices other extensions provide, which could do anything with
// it. Neither is ever used (AGENTS.md I4).
//
// Loaded by the service worker (background_streaming.js) with importScripts.

const SYSTEM_SPEECH_DONE = ['end', 'interrupted', 'cancelled', 'error'];

// The best local voice for a page language ('en' when the page doesn't say),
// or null. Prefers the higher-quality "Premium"/"Enhanced" voices, then voices
// that report each word (for the highlight).
function pickSystemVoice(voices, lang) {
  const want = String(lang || 'en').toLowerCase().split(/[-_]/)[0];
  const usable = (voices || []).filter(v => v && v.voiceName && v.remote !== true && !v.extensionId &&
    String(v.lang || '').toLowerCase().split(/[-_]/)[0] === want);
  if (!usable.length) return null;
  const words = v => (v.eventTypes || []).includes('word');
  return usable.find(v => /\b(premium|enhanced)\b/i.test(v.voiceName) && words(v)) ||
    usable.find(words) || usable[0];
}

// hooks:
//   onEvent(message)  a { type: 'system_speech', ... } message (see above)
function createSystemBackend(hooks) {
  let current = null;   // the read being spoken: { requestId }

  const tts = () => (typeof chrome !== 'undefined' && chrome.tts) || null;
  const report = (requestId, event, extra = {}) => hooks.onEvent({ type: 'system_speech', requestId, event, ...extra });

  function voices() {
    return new Promise(resolve => {
      const api = tts();
      if (!api) { resolve([]); return; }
      try { api.getVoices(list => { void chrome.runtime.lastError; resolve(list || []); }); }
      catch { resolve([]); }
    });
  }

  return {
    id: 'system',
    name: "This computer's voice",

    start() {}, restart() {}, stop() {}, keepAlive() {},
    isReady() { return !!tts(); },

    // The voice this backend would use for a page language, or null
    async voiceFor(lang) { return pickSystemVoice(await voices(), lang); },

    // Speak one read: { requestId, text, speed, lang, voice } (voice from voiceFor)
    speak({ requestId, text, speed, voice }) {
      const api = tts();
      if (!api || !voice) { report(requestId, 'error', { error: "This computer's voice isn't available" }); return; }
      // Only one utterance plays at a time: a read in another tab ends this one
      if (current && current.requestId !== requestId) report(current.requestId, 'interrupted');
      const read = { requestId };
      current = read;
      api.speak(text, {
        voiceName: voice.voiceName,
        lang: voice.lang,
        rate: Math.max(0.5, Math.min(4, Number(speed) || 1)),
        enqueue: false,
        onEvent: (e) => {
          if (current !== read) return;   // replaced or stopped: its events don't matter
          if (SYSTEM_SPEECH_DONE.includes(e.type)) current = null;
          report(requestId, e.type, { charIndex: e.charIndex, error: e.errorMessage });
        }
      }, () => {
        const error = chrome.runtime.lastError;
        if (error && current === read) {
          current = null;
          report(requestId, 'error', { error: error.message });
        }
      });
    },

    pause(requestId) { if (current && current.requestId === requestId) tts()?.pause(); },
    resume(requestId) { if (current && current.requestId === requestId) tts()?.resume(); },

    cancel(requestIds) {
      if (current && requestIds.includes(current.requestId)) {
        current = null;
        tts()?.stop();
      }
    },

    // The voice menu lists the natural voices; this one isn't chosen there
    getVoices() { return Promise.resolve(null); }
  };
}
