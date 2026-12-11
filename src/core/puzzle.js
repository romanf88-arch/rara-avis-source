// The daily puzzle on the opening screen: one question a day from his own saved words. No DOM.
//
// Two kinds: a word's origin with the word blanked out, and a word's picture. He picks the word from four of his
// own. It does not count toward study and changes nothing in the schedule.

import { normalize } from './text.js';
import { dayKey } from './calendar.js';
import { isListedWaiting, isUnmetListed } from './entry.js';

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

/** A word that can be in a puzzle: one he saved, or one from his list that he has met in a session. */
const eligible = (entry) => Boolean(entry && entry.head && entry.sense && entry.sense.text)
  && !isListedWaiting(entry) && !isUnmetListed(entry);

/** A small random number maker, the same every time for the same seed. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, rand) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Today's puzzle: { day, kind, answerId, optionIds, clue }, or null when he has fewer than four words to use or
 * none has an origin or a picture. `kind` is 'origin' (clue: the blanked origin) or 'picture' (clue: null; the
 * screen shows the answer's picture). The same day gives the same puzzle. `pictures`: false when he turned
 * pictures off. `avoid`: the id of a word shown elsewhere on the screen, so it is not the answer.
 */
export function puzzleFor(entries, now, { pictures = true, avoid = null } = {}) {
  const seen = new Set();
  const pool = entries.filter(eligible).filter((entry) => {
    const head = normalize(entry.head);
    if (seen.has(head)) return false;
    seen.add(head);
    return true;
  }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (pool.length < 4) return null;
  const day = dayKey(now);
  const dayNumber = Math.floor(Date.parse(`${day}T12:00:00Z`) / 86400000);
  const rand = seeded([...`${day}:puzzle`].reduce((sum, ch) => Math.imul(sum, 31) + ch.charCodeAt(0), 7));
  const byKind = {
    origin: pool.filter((entry) => originClue(entry)),
    picture: pictures ? pool.filter((entry) => entry.picture && entry.picture.thumb) : [],
  };
  const kinds = ['origin', 'picture'].filter((kind) => byKind[kind].length);
  if (!kinds.length) return null;
  const kind = kinds[dayNumber % kinds.length];
  const choices = byKind[kind].filter((entry) => entry.id !== avoid);
  const from = choices.length ? choices : byKind[kind];
  const answer = from[Math.floor(rand() * from.length)];
  const others = shuffled(pool.filter((entry) => entry.id !== answer.id), rand).slice(0, 3);
  return {
    day, kind, answerId: answer.id,
    optionIds: shuffled([answer, ...others], rand).map((entry) => entry.id),
    clue: kind === 'origin' ? originClue(answer) : null,
  };
}
