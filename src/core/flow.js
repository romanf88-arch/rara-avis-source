// A study session in progress, as plain data. Each answer returns a new flow, so the flow can be
// stored after every answer and picked up again after a reload without counting anything twice.
import { gradeAnswer } from './grading.js';
import { nextLevel } from './levels.js';
import { firstCard, review } from './schedule.js';
import { requeue } from './session.js';
import { dayKey, endOfDay } from './calendar.js';

const MAX_ITEM_SECONDS = 120; // a phone left on the table must not count as study

export function startFlow(session, now, budgetSec) {
  return {
    day: dayKey(now), startedAt: now.toISOString(), budgetSec,
    items: session.items, at: 0, seconds: 0,
    moved: [], missed: [], doneIds: [], finishedAt: null,
  };
}

export const currentItem = (flow) => flow.items[flow.at] || null;

/** The most one answer adds to the day's study time, in seconds. */
export const ITEM_CAP_SECONDS = MAX_ITEM_SECONDS;

/**
 * Apply one answer to the current item.
 * result: { right, hint, slip, ms } for a question, or { met: true, ms } after meeting a new word.
 * Only the first answer to a word in a session is graded and scheduled. A missed word comes back
 * until it is answered right, and those later answers change nothing but the queue.
 * Returns { flow, entry, record, addSec }: the new flow, the updated entry, the answer record
 * to store (or null), and the seconds of study this answer added.
 */
export function answer(flow, entry, result, now, { adjust, retention = 0.9, medianMs }) {
  const item = flow.items[flow.at];
  // The study time is result.studyMs: the time on screen since the last answer, so reading its feedback counts
  // (src/core/study-clock.js). result.ms, the time to answer, still sets the grade.
  const addSec = Math.min(MAX_ITEM_SECONDS, Math.max(0, Math.round((result.studyMs ?? result.ms ?? 0) / 1000)));
  const next = {
    ...flow,
    at: flow.at + 1,
    seconds: flow.seconds + addSec,
    moved: [...flow.moved],
    missed: [...flow.missed],
    doneIds: flow.doneIds.includes(entry.id) ? flow.doneIds : [...flow.doneIds, entry.id],
  };
  let updated = entry;
  let record = null;

  if (item.exercise === 'meet' || result.met) {
    // Shown and read, not asked. This covers a new word and a word whose exercise had no material.
    const wasNew = !(entry.level >= 1);
    if (wasNew) updated = { ...entry, ...nextLevel(entry, true, adjust) };
    // It must have a due date, or no later session would pick it up. A new word is due at once,
    // so its question still comes tomorrow if he leaves now. A word read again is done for today.
    if (wasNew && !updated.due) updated = { ...updated, due: now.toISOString() };
    if (!wasNew) updated = { ...updated, due: endOfDay(now).toISOString() };
  } else {
    if (!item.again) {
      const grade = gradeAnswer({ ...result, medianMs, level: entry.level });
      const scheduled = review(entry.card || firstCard(now), grade, now, retention);
      const level = nextLevel(entry, Boolean(result.right), adjust);
      // The study day is the unit. A missed word is repeated inside this session, and a word answered
      // with a hint or a slip is done for today, so no review is due before the next study day.
      const nextDay = endOfDay(now);
      const due = scheduled.due < nextDay ? nextDay : scheduled.due;
      updated = { ...entry, card: scheduled.card, due: due.toISOString(), reviews: (entry.reviews || 0) + 1, level: level.level, upStreak: level.upStreak };
      record = {
        entryId: entry.id, at: now.toISOString(), level: entry.level, exercise: item.exercise,
        right: Boolean(result.right), hint: Boolean(result.hint), slip: Boolean(result.slip), ms: result.ms || 0, grade,
      };
      if (level.level !== entry.level) next.moved.push({ entryId: entry.id, from: entry.level, to: level.level });
      if (!result.right && !next.missed.includes(entry.id)) next.missed.push(entry.id);
    }
    if (!result.right) next.items = requeue(flow.items, item, flow.at);
  }
  // The session ends by itself only when its words run out. When its minutes are studied, timeUp() asks him
  // whether to keep going or stop.
  if (next.at >= next.items.length) next.finishedAt = now.toISOString();
  return { flow: next, entry: updated, record, addSec };
}

/**
 * True when the session's minutes are studied and words are left, and he has not yet chosen to keep going for
 * these minutes. Seconds grow only with answers, so this turns true right after the answer that reaches them.
 */
export function timeUp(flow) {
  return Boolean(flow.budgetSec) && !flow.finishedAt && flow.at < flow.items.length
    && flow.seconds >= flow.budgetSec && flow.keptGoingAt !== flow.budgetSec;
}

/** He chose to keep going: no question again until the session has more minutes ("5 more minutes"). */
export const keepGoing = (flow) => ({ ...flow, keptGoingAt: flow.budgetSec });

/**
 * He chose to stop. The words not reached stay in the session, and stay due. `studyMs` is the time on screen
 * since the last answer (reading its feedback), counted like an answer's. Returns { flow, addSec }.
 */
export function stopFlow(flow, now, studyMs = 0) {
  const addSec = Math.min(MAX_ITEM_SECONDS, Math.max(0, Math.round(studyMs / 1000)));
  return { flow: { ...flow, seconds: flow.seconds + addSec, finishedAt: now.toISOString() }, addSec };
}

/** "5 more minutes": add items to the end and reopen the flow, which then goes on from the words not reached. */
export function extendFlow(flow, items) {
  const open = items.length > 0 || flow.at < flow.items.length;
  return { ...flow, items: [...flow.items, ...items], finishedAt: open ? null : flow.finishedAt };
}

/**
 * The next part of an entry to show after a right answer, so each review gives something new.
 * Facts alternate with the origin, related words, and the picture. When all have been shown, it starts over.
 * Returns { key, kind, index, seen } or null when the entry has nothing to show.
 */
export function nextReward(entry) {
  const facts = (entry.facts || []).map((_, index) => ({ key: `fact:${index}`, kind: 'fact', index }));
  const others = [];
  if (entry.origin && entry.origin.text) others.push({ key: 'origin', kind: 'origin', index: 0 });
  const related = (entry.related || []).map((_, index) => ({ key: `related:${index}`, kind: 'related', index }));
  if (related.length) others.push(related[0]);
  if (entry.picture) others.push({ key: 'picture', kind: 'picture', index: 0 });
  others.push(...related.slice(1));

  const order = [];
  for (let i = 0; i < Math.max(facts.length, others.length); i++) {
    if (facts[i]) order.push(facts[i]);
    if (others[i]) order.push(others[i]);
  }
  if (!order.length) return null;
  const seen = entry.seenRewards || [];
  const fresh = order.find((reward) => !seen.includes(reward.key));
  const reward = fresh || order[0];
  return { ...reward, seen: fresh ? [...seen, reward.key] : [reward.key] };
}
