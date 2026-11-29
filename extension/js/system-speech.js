// system-speech.js — reading with this computer's own voice while the natural
// (built-in) voice downloads, so a first read starts at once (DECISIONS.md D-004).
//
// The service worker speaks with chrome.tts (backends/system-backend.js) and
// sends this tab 'systemSpeech' messages:
//   chosen  (which voice, the text, how the natural voice's download is going)
//   start · word (charIndex into the text) · end · interrupted · cancelled · error
// and 'naturalVoiceStatus' messages while the natural voice downloads.
//
// There is no audio stream here, so these events drive the player state, the
// word highlight and the progress bar. Pause, resume and stop go back to the
// service worker. Skipping needs generated audio, so it waits for the natural
// voice. Nothing read this way goes into the replay cache.

let systemSpeech = null;   // { requestId, text, voiceName, startedAt, pausedAt, pausedFor }

function systemSpeechActive() {
  return !!systemSpeech && systemSpeech.requestId === activeReadId;
}

function sendSystemSpeechControl(command) {
  if (!systemSpeech) return;
  try {
    chrome.runtime.sendMessage({ action: 'systemSpeechControl', command, requestId: systemSpeech.requestId },
      () => { void chrome.runtime.lastError; });
  } catch { /* extension reloaded */ }
}

// Called by pauseAudio / resumeAudio (audio-playback.js); true if handled here
function pauseSystemSpeech() {
  if (!systemSpeechActive()) return false;
  sendSystemSpeechControl('pause');
  systemSpeech.pausedAt = performance.now();
  setAudioState(AudioState.PAUSED);
  return true;
}

function resumeSystemSpeech() {
  if (!systemSpeechActive()) return false;
  sendSystemSpeechControl('resume');
  if (systemSpeech.pausedAt) systemSpeech.pausedFor += performance.now() - systemSpeech.pausedAt;
  systemSpeech.pausedAt = 0;
  setAudioState(AudioState.PLAYING);
  return true;
}

// Called by stopAudioOnly: the service worker stops the voice itself (stopReading)
function forgetSystemSpeech() {
  systemSpeech = null;
  hideVoiceNote();
}

function handleSystemSpeech(msg) {
  if (msg.requestId !== activeReadId) return;   // an older read, or one that was stopped
  switch (msg.event) {
    case 'chosen':
      systemSpeech = { requestId: msg.requestId, text: msg.text || '', voiceName: msg.voiceName,
        startedAt: 0, pausedAt: 0, pausedFor: 0 };
      isStreamingMode = false;
      if (usingWordSync()) wordSync.beginStream(null);
      showVoiceNote(msg.natural);
      break;
    case 'start':
      if (!systemSpeech) return;
      systemSpeech.startedAt = performance.now();
      hideStatus();
      setAudioState(AudioState.PLAYING);
      break;
    case 'word':
      if (!systemSpeech) return;
      if (usingWordSync()) wordSync.speakingAt(systemSpeech.text, msg.charIndex);
      updateSystemSpeechProgress(msg.charIndex);
      break;
    case 'end':
      updateSystemSpeechProgress(systemSpeech ? systemSpeech.text.length : 0);
      systemSpeech = null;
      onChunkEnded();   // the next part of a long read, or done
      if (audioState === AudioState.STOPPED) hideVoiceNote();
      break;
    case 'interrupted':
    case 'cancelled':
      // Another tab started reading (the computer has one voice), or it was stopped
      if (!systemSpeech) return;
      systemSpeech = null;
      stopAudio();
      showStatus('Stopped: another tab started reading');
      setTimeout(hideStatus, 2500);
      break;
    case 'error':
      systemSpeech = null;
      _abortPlayback(`This computer's voice stopped${msg.error ? `: ${msg.error}` : ''}. Press play to try again.`);
      break;
  }
}

function updateSystemSpeechProgress(charIndex) {
  if (!systemSpeech || !systemSpeech.text.length || !systemSpeech.startedAt) return;
  const fraction = Math.max(0, Math.min(1, charIndex / systemSpeech.text.length));
  const elapsed = (performance.now() - systemSpeech.startedAt - systemSpeech.pausedFor) / 1000;
  // The length isn't known in advance: estimate it once enough has been read
  const estimate = fraction > 0.05 ? elapsed / fraction : null;
  updateProgressDisplay(fraction * 100, elapsed, estimate);
}

// ---- The note in the player: which voice is reading, and the natural voice's download ----

function voiceNoteElement() {
  if (!floatingWidget) return null;
  let note = floatingWidget.querySelector('.rb-voice-note');
  if (note) return note;
  const content = floatingWidget.querySelector('.widget-content');
  if (!content) return null;
  note = document.createElement('div');
  note.className = 'rb-voice-note';
  note.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.className = 'rb-voice-note-text';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rb-voice-note-switch';
  button.textContent = 'Switch';
  button.hidden = true;
  button.addEventListener('click', () => {
    if (systemSpeechActive()) restartWithNewSettings('Switching to the natural voice...');
  });
  note.append(text, button);
  content.prepend(note);
  return note;
}

function showVoiceNote(natural) {
  const note = voiceNoteElement();
  if (!note) return;
  const text = note.querySelector('.rb-voice-note-text');
  const button = note.querySelector('.rb-voice-note-switch');
  const state = natural && natural.state;
  if (state === 'ready') {
    text.textContent = 'The natural voice is ready.';
    button.hidden = false;
    return;
  }
  button.hidden = true;
  let progress = '';
  if (natural && natural.retryInSeconds) progress = ' (connection lost, resuming)';
  else if (state === 'downloading' && natural.total) progress = ` (${Math.floor(100 * natural.loaded / natural.total)}%)`;
  else if (state === 'starting') progress = ' (almost ready)';
  text.textContent = state === 'failed'
    ? "Reading with this computer's voice. The natural voice couldn't download; press play again later to retry."
    : `Reading with this computer's voice while the natural voice downloads${progress}.`;
}

function hideVoiceNote() {
  floatingWidget?.querySelector('.rb-voice-note')?.remove();
}

// 'naturalVoiceStatus' from the service worker
function handleNaturalVoiceStatus(msg) {
  if (msg.requestId !== activeReadId || !systemSpeechActive()) return;
  showVoiceNote(msg);
}
