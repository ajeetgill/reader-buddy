// read-timeline.js — Progress and time for a whole read, using only exact numbers.
//
// Audio is generated while it plays, so its total length isn't known until the
// server has finished. Rather than show a guess that keeps changing:
//   - the progress bar follows the text: words read / words selected (exact,
//     known from the start, from the word highlighting)
//   - the left time counts up from the start of the read
//   - the total time appears once all the audio exists, and never changes after
//
// One timeline covers the whole selection, including long selections played in
// several parts and reads restarted after a speed/voice change or a jump.

class ReadTimeline {
  // totalWords: words in the whole selection
  // wordsBefore: words before where this read starts (when resuming mid-way)
  // carriedSeconds: time already shown before this read started (resuming)
  // parts: how many parts the read is played in
  constructor({ totalWords = 0, wordsBefore = 0, carriedSeconds = 0, parts = 1 } = {}) {
    this.totalWords = totalWords;
    this.wordsBefore = wordsBefore;
    this.carriedSeconds = carriedSeconds;
    this.parts = parts;
    this.partIndex = 0;
    this.donePartsSeconds = 0;  // exact length of parts already played
    this.partComplete = false;  // server finished generating the current part
    this.lastWord = -1;         // last word index seen (within this read)
  }

  static countWords(text) {
    return ((text || '').match(/\S+/g) || []).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  }

  startPart(index) {
    this.partIndex = index;
    this.partComplete = false;
  }

  completePart() { this.partComplete = true; }

  // The current part finished playing; `playedSeconds` = its exact length
  endPart(playedSeconds) {
    this.donePartsSeconds += playedSeconds;
    this.partIndex += 1;
    this.partComplete = this.partIndex >= this.parts;
  }

  // Time before the current part's audio starts
  offset() {
    return this.carriedSeconds + this.donePartsSeconds;
  }

  // After a jump within the generated audio
  jumpedToWord(wordIndex) {
    this.lastWord = wordIndex;
  }

  // streamPosition / streamDuration: within the current part's audio
  // wordIndex: word being spoken (within this read), or null without word sync
  // Returns { position, total (null until known), fraction (0..1) }
  snapshot({ streamPosition = 0, streamDuration = 0, wordIndex = null } = {}) {
    const position = this.offset() + Math.max(0, streamPosition);
    const lastPart = this.partIndex >= this.parts - 1;
    const total = this.partComplete && lastPart ? this.offset() + streamDuration : null;

    let fraction;
    if (wordIndex !== null && this.totalWords > 0) {
      // Between streams the highlighter briefly has no word: keep the last one
      if (wordIndex >= 0) this.lastWord = wordIndex;
      fraction = (this.wordsBefore + Math.max(0, this.lastWord)) / this.totalWords;
    } else if (total) {
      fraction = position / total;
    } else {
      fraction = streamDuration > 0 ? streamPosition / streamDuration : 0;
    }
    if (total !== null && position >= total - 0.05) fraction = 1;
    return { position, total, fraction: Math.max(0, Math.min(1, fraction)) };
  }
}

window.ReadTimeline = ReadTimeline;
