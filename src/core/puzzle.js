// What a puzzle needs: a text with the word blanked out, a word's origin as a clue, and chance that is the same all
// day. No DOM. The puzzle itself is the crossword (crossword.js).

import { normalize } from './text.js';

const BLANK = '____';
const MAX_CLUE = 280;
// Words that say nothing about where a word came from.
const FILLER = new Set(['from', 'borrowed', 'borrowing', 'learned', 'ultimately', 'directly', 'or', 'and', 'the', 'of',
  'its', 'etymon', 'via', 'in', 'a', 'an', 'through', 'with', 'literally', 'compare', 'see', 'related', 'to', 'probably']);

/**
 * Blank out the word and its forms in a text: "Latin halcyon" becomes "Latin ____". A form is any word that
 * starts like it, accents ignored, so "filigrana" goes for "filigree". Words in other scripts are left alone.
 */
export function maskWord(text, head) {
  const stems = normalize(head).split(' ').filter((part) => part.length >= 3)
    .map((part) => (part.length >= 6 ? part.slice(0, Math.max(5, part.length - 3)) : part));
  if (!stems.length) return String(text || '');
  return String(text || '').replace(/[\p{L}\p{M}]+/gu, (token) => (stems.some((stem) => normalize(token).startsWith(stem)) ? BLANK : token));
}

/** The word's origin with the word blanked out, cut to a few lines, or null when too little is left to go on. */
export function originClue(entry) {
  const text = entry && entry.origin && entry.origin.text;
  if (!text) return null;
  let clue = maskWord(text, entry.head).replace(/\s+/g, ' ').trim();
  // "Borrowed from Italian ____." says too little to go on; "Latin ____ (kingfisher)" is enough.
  const telling = (clue.replaceAll(BLANK, ' ').match(/[\p{L}\p{M}]+/gu) || []).filter((w) => !FILLER.has(normalize(w)));
  if (telling.join('').length < 10) return null;
  if (clue.length > MAX_CLUE) clue = `${clue.slice(0, MAX_CLUE - 3).replace(/[\s,;:(]+\S*$/, '')}...`;
  return clue;
}

/** A small random number maker, the same every time for the same text. */
export function seeded(text) {
  let a = [...text].reduce((sum, ch) => Math.imul(sum, 31) + ch.charCodeAt(0), 7) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(list, rand) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
