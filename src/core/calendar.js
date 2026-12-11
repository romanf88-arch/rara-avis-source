// Study days, the run of days studied, and repairing one missed day. No DOM.
// A study day starts at 04:00 local time, so a session after midnight belongs to the evening before.

const DAY_START_HOUR = 4;
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shifted = (date) => new Date(date.getTime() - DAY_START_HOUR * 3600000);

/** The study day a moment belongs to, as YYYY-MM-DD. */
export function dayKey(date) {
  return keyOf(shifted(date));
}

/** The moment the current study day ends: the next 04:00. */
export function endOfDay(date) {
  const s = shifted(date);
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1, DAY_START_HOUR, 0, 0, 0);
}

/** The key of the day before a key. */
export function dayBefore(key) {
  const [y, m, d] = key.split('-').map(Number);
  return keyOf(new Date(y, m - 1, d - 1));
}

/** Add study time to today. `finished` is true when the session ended: its queue was emptied, or he stopped after its minutes. */
export function addStudy(days, now, seconds, finished = false) {
  const key = dayKey(now);
  const prev = days[key] || { seconds: 0, finished: false, repaired: false };
  return {
    ...days,
    // Other fields of the day (the day's word points) are kept.
    [key]: { ...prev, seconds: prev.seconds + seconds, finished: prev.finished || finished, repaired: Boolean(prev.repaired) },
  };
}

/**
 * Store today's word points (the place game's points for the words, worked out after each answer) and the
 * daily goal in seconds they were studied under, so a later change of the daily minutes never changes what
 * the day earned.
 */
export function setWords(days, now, points, goalSec) {
  const key = dayKey(now);
  const prev = days[key] || { seconds: 0, finished: false, repaired: false };
  return { ...days, [key]: { ...prev, words: points, ...(goalSec ? { goal: goalSec } : {}) } };
}

/** A day counts when the queue was finished or at least half the daily time was studied. */
export function isDone(day, goalSec) {
  return Boolean(day) && (Boolean(day.finished) || day.seconds >= goalSec / 2);
}

const counts = (day, goalSec) => isDone(day, goalSec) || Boolean(day && day.repaired);

/** Days in a row that count, ending today, or yesterday when today is not done yet. */
export function streak(days, now, goalSec) {
  let key = dayKey(now);
  if (!counts(days[key], goalSec)) key = dayBefore(key);
  let run = 0;
  while (counts(days[key], goalSec)) {
    run += 1;
    key = dayBefore(key);
  }
  return run;
}

/** The key of yesterday when it was missed and the day before it counts. Otherwise null. */
export function repairOffer(days, now, goalSec) {
  const yesterday = dayBefore(dayKey(now));
  if (counts(days[yesterday], goalSec)) return null;
  return counts(days[dayBefore(yesterday)], goalSec) ? yesterday : null;
}

/** Mark yesterday repaired once today's study reaches half the goal plus three minutes. */
export function repair(days, now, goalSec) {
  const missed = repairOffer(days, now, goalSec);
  const today = days[dayKey(now)];
  if (!missed || !today || today.seconds < goalSec / 2 + 180) return days;
  const prev = days[missed] || { seconds: 0, finished: false };
  return { ...days, [missed]: { ...prev, repaired: true } };
}
