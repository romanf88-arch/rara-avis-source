// Which exercise a word gets, and how its level moves. No DOM.
import { hasMaterial } from './entry.js';

const BY_LEVEL = { 1: 'pickMeaning', 2: 'pickWord', 3: 'typeWord', 4: 'judge' };
const AT_LEVEL_5 = ['typeWord', 'judge', 'write'];
// When an entry lacks material, step down to the first easier exercise it can build.
const EASIER = ['typeWord', 'pickWord', 'pickMeaning'];

/** The exercise for this entry's level, or an easier one it has material for. */
export function exerciseFor(entry, poolSize = 0) {
  if (!(entry.level >= 1)) return 'meet';
  const wanted = entry.level >= 5 ? AT_LEVEL_5[(entry.reviews || 0) % AT_LEVEL_5.length] : BY_LEVEL[entry.level];
  if (hasMaterial(entry, wanted, poolSize)) return wanted;
  const from = EASIER.indexOf(wanted) + 1; // judge and write are not in the list, so they start at typeWord
  for (const exercise of EASIER.slice(from)) {
    if (hasMaterial(entry, exercise, poolSize)) return exercise;
  }
  return 'meet';
}

/**
 * The level after one first-try answer.
 * A new word (level 0) goes to the start level once it has been met.
 * Right: up one, or with adjust.needTwo only after two right answers in a row. Wrong: down one.
 */
export function nextLevel(entry, firstTryRight, adjust) {
  if (!(entry.level >= 1)) return { level: adjust.startLevel, upStreak: 0 };
  if (!firstTryRight) return { level: Math.max(1, entry.level - 1), upStreak: 0 };
  const streak = (entry.upStreak || 0) + 1;
  if (adjust.needTwo && streak < 2) return { level: entry.level, upStreak: streak };
  return { level: Math.min(5, entry.level + 1), upStreak: 0 };
}
