// Spaced-repetition scheduling. A thin layer over ts-fsrs (version 6 interface). No DOM.
//
// Cards are stored as plain data with ISO date strings so they survive JSON, IndexedDB,
// and later Firestore. ts-fsrs wants Date objects, so each call revives them first.
import { DefaultScheduler, Rating } from 'ts-fsrs';

const schedulers = new Map();
const key = (retention) => Number(retention).toFixed(2);
const RATING = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

/** Build the scheduler for one remember rate. Call once before any other function here. */
export async function loadScheduler(retention = 0.9) {
  const k = key(retention);
  if (!schedulers.has(k)) {
    // Short learning steps are off because the study session repeats a missed word itself.
    schedulers.set(k, await DefaultScheduler({ desiredRetention: Number(k), enableShortTerm: false, enableFuzz: false }));
  }
  return schedulers.get(k);
}

function get(retention) {
  const found = retention == null ? schedulers.values().next().value : schedulers.get(key(retention));
  if (!found) throw new Error(`loadScheduler(${retention ?? ''}) must finish before scheduling.`);
  return found;
}

const toDate = (v) => (v == null ? null : v instanceof Date ? v : new Date(v));
const revive = (card) => ({ ...card, dueAt: toDate(card.dueAt), lastReviewAt: toDate(card.lastReviewAt) });
const plain = (card) => ({
  ...card,
  dueAt: card.dueAt ? card.dueAt.toISOString() : null,
  lastReviewAt: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
});

/** A card for a word that has never been reviewed. */
export function firstCard(now) {
  return plain(get().newCard({ now }));
}

/**
 * Apply one graded answer. Returns the new card and the date it is due.
 * If the device clock moved back, the review is counted at the last review time.
 */
export function review(card, grade, now, retention = 0.9) {
  const current = revive(card);
  const at = current.lastReviewAt && now < current.lastReviewAt ? current.lastReviewAt : now;
  const result = get(retention).review({ card: current, grade: RATING[grade], now: at });
  return { card: plain(result.card), due: new Date(result.card.dueAt) };
}

/** Estimated chance, 0 to 1, that the word is remembered at `now`. 0 before any review. */
export function recallNow(card, now) {
  if (!card || !card.lastReviewAt) return 0;
  const scheduler = get();
  const current = revive(card);
  const elapsedDays = Math.max(0, scheduler.chrono.difference(current.lastReviewAt, now));
  return Math.min(1, Math.max(0, scheduler.model.forgettingCurve(current, elapsedDays)));
}

/** Rebuild a card from its answer records, oldest first. Used when two devices both studied a word. */
export function replay(records, retention = 0.9) {
  if (!records.length) return { card: null, due: null, reviews: 0 };
  const ordered = [...records].sort((a, b) => new Date(a.at) - new Date(b.at));
  let card = firstCard(new Date(ordered[0].at));
  let due = null;
  for (const record of ordered) {
    ({ card, due } = review(card, record.grade, new Date(record.at), retention));
  }
  return { card, due, reviews: ordered.length };
}
