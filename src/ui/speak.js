// Plays a word: a recording when the entry has one, then a file spoken by Gemini when this device has
// one, and otherwise the device's computer voice. An iPhone in silent mode plays the first two and
// mutes the third.
import { spokenUrl } from './spoken.js';

let playing = null;

function voice(text) {
  if (!('speechSynthesis' in window)) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.9;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return 'voice';
}

/**
 * Say the head word. Call from a click or key handler, because browsers block sound otherwise.
 * Returns 'file' when a sound file plays, 'voice' for the computer voice, or false when neither can play.
 */
export function speak(entry) {
  const recording = (entry.say && entry.say.audio) || spokenUrl(entry);
  if (!recording) return voice(entry.head);
  try {
    if (playing) playing.pause();
    playing = new Audio(recording);
    playing.play().catch(() => voice(entry.head));
    return 'file';
  } catch {
    return voice(entry.head);
  }
}

export const canSpeak = () => 'speechSynthesis' in window || typeof Audio !== 'undefined';
