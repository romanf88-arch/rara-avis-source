// Decides whether a typed answer is right and what grade the scheduler gets. No DOM.
import { normalize, distance } from './text.js';

/** Letters a typed answer may be off by, from the length of the expected word. */
function tolerance(word) {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, '').length;
  if (letters <= 5) return 0;
  if (letters <= 9) return 1;
  return 2;
}

/**
 * Compare a typed answer with an entry's head word, looked-up form, and listed forms.
 * A slip is an answer accepted only because of the spelling tolerance.
 */
export function checkTyped(input, entry) {
  const typed = normalize(input);
  const expected = entry.head;
  if (!typed) return { right: false, slip: false, expected };
  const accepted = [...new Set([entry.head, entry.asLooked, ...(entry.forms || [])].filter(Boolean).map(normalize))];
  if (accepted.includes(typed)) return { right: true, slip: false, expected };
  const close = accepted.some((form) => distance(typed, form) <= tolerance(form));
  return { right: close, slip: close, expected };
}

/**
 * The scheduler grade for one answer. The person never picks a grade.
 * wrong: again. Right with a hint, a slip, or slower than twice the median: hard.
 * Right and faster than 0.6 of the median at level 3 or above: easy. Otherwise good.
 */
export function gradeAnswer({ right, hint = false, slip = false, ms, medianMs, level = 0 }) {
  if (!right) return 'again';
  if (hint || slip) return 'hard';
  if (ms > 0 && medianMs > 0) {
    if (ms > 2 * medianMs) return 'hard';
    if (ms < 0.6 * medianMs && level >= 3) return 'easy';
  }
  return 'good';
}
