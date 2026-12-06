// Builds the list of exercises for one sitting, sized to the daily minutes. No DOM.
//
// The result never says how many words were left out. A session only knows what it will show.
import { hasMaterial } from './entry.js';
import { exerciseFor } from './levels.js';
import { recallNow } from './schedule.js';
import { endOfDay } from './calendar.js';

const usable = (entry) => !entry.retired && hasMaterial(entry, 'meet');
const isNew = (entry) => !(entry.level >= 1);

/** Other entries whose meanings and head words can serve as wrong choices. */
function poolSizeFor(entry, entries) {
  return entries.filter((other) => other.id !== entry.id && hasMaterial(other, 'meet')).length;
}

const byRecall = (now) => (a, b) => recallNow(a.card, now) - recallNow(b.card, now);
const bySaved = (a, b) => new Date(a.savedAt) - new Date(b.savedAt);
const listed = (entry) => entry.from === 'list';

/** New words in the order they come in: his own saved words, oldest first, then listed words by their order. */
export function newWordOrder(a, b) {
  if (listed(a) !== listed(b)) return listed(a) ? 1 : -1;
  return listed(a) ? (a.order ?? 1) - (b.order ?? 1) : bySaved(a, b);
}

const clash = (a, b) => (a.confusables || []).includes(b.id) || (b.confusables || []).includes(a.id);

/**
 * Fill `budgetSec` from `candidates`: due words (weakest first), then new words (see newWordOrder),
 * then, when `early` is set, words not due yet (weakest first).
 */
function fill({ candidates, entries, now, budgetSec, pace, adjust, early }) {
  const items = [];
  let estSec = 0;
  const full = () => estSec >= budgetSec;
  const add = (entry, exercise, extra = {}) => {
    const item = { entryId: entry.id, exercise, estSec: pace[exercise], ...extra };
    items.push(item);
    estSec += item.estSec;
  };
  const dayEnd = endOfDay(now);
  const studied = candidates.filter((entry) => !isNew(entry));
  const due = studied.filter((entry) => entry.due && new Date(entry.due) < dayEnd).sort(byRecall(now));

  for (const entry of due) {
    if (full()) break;
    add(entry, exerciseFor(entry, poolSizeFor(entry, entries)), { isNew: false });
  }

  // New words: each is met, then asked once. The question comes one item after the meeting where it can.
  const cap = Math.floor((budgetSec / 60 / 2) * adjust.newFactor);
  const chosen = [];
  for (const entry of candidates.filter(isNew).sort(newWordOrder)) {
    if (chosen.length >= cap) break;
    const first = exerciseFor({ ...entry, level: adjust.startLevel }, poolSizeFor(entry, entries));
    const cost = pace.meet + (first === 'meet' ? 0 : pace[first]);
    if (estSec + chosen.reduce((sum, c) => sum + c.cost, 0) >= budgetSec) break;
    if (chosen.some((c) => clash(c.entry, entry))) continue;
    chosen.push({ entry, first, cost });
  }
  let waiting = null;
  for (const pick of chosen) {
    add(pick.entry, 'meet', { isNew: true });
    if (waiting && waiting.first !== 'meet') add(waiting.entry, waiting.first, { isNew: true });
    waiting = pick;
  }
  if (waiting && waiting.first !== 'meet') add(waiting.entry, waiting.first, { isNew: true });

  if (early) {
    const notDue = studied.filter((entry) => !due.includes(entry)).sort(byRecall(now));
    for (const entry of notDue) {
      if (full()) break;
      add(entry, exerciseFor(entry, poolSizeFor(entry, entries)), { isNew: false, early: true });
    }
  }
  return { items, estSec };
}

/** The session for today: what is due, then new words, until the time is filled. */
export function buildSession({ entries, now, budgetSec, pace, adjust }) {
  return fill({ candidates: entries.filter(usable), entries, now, budgetSec, pace, adjust, early: false });
}

/** "5 more minutes": more of what is left, then early reviews. Words already shown or done are skipped. */
export function extendSession(session, { entries, now, addSec, pace, adjust, doneIds = [] }) {
  const skip = new Set([...doneIds, ...session.items.map((item) => item.entryId)]);
  const candidates = entries.filter((entry) => usable(entry) && !skip.has(entry.id));
  const more = fill({ candidates, entries, now, budgetSec: addSec, pace, adjust, early: true });
  return { items: [...session.items, ...more.items], estSec: session.estSec + more.estSec };
}

/** Put a missed item back three items later, or at the end of a short list. */
export function requeue(items, item, at) {
  const copy = [...items];
  copy.splice(Math.min(at + 4, copy.length), 0, { ...item, again: true });
  return copy;
}
