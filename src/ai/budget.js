// How the day's free Gemini requests are spent. No DOM, no Firebase.
//
// The free allowance is per day and resets at midnight Pacific time. When a limit is known, the kinds of
// request stop in this order as the day's count rises: new facts first, then the daily passage, then
// sentence checks. Picking the picture for a word that became known (the place game) stops at half.
// Entries for new words may use all of it. Entries for words from an added list stop at
// 30% on each device, so a long list never takes the requests his own words need.
// New sentences and a new picture for words he already studies ('redo') stop at 40% on each device, so his
// phone and his computer together leave a fifth of the day for new words.
// `use` is { day, count, exhausted } and is kept per device, but Google's allowance is for the whole
// project. With the list running on his phone and his computer, 30% each keeps the list under 60% in all.

export const KINDS = ['entry', 'sentences', 'review', 'picture', 'check', 'passage', 'facts', 'speech', 'list', 'redo', 'place'];
// Speech uses other models with their own, much smaller allowance, so it is counted in a `use` of its own.
const SHARE = { entry: 1, sentences: 1, review: 1, picture: 1, redo: 0.4, check: 0.9, passage: 0.8, facts: 0.7, speech: 1, list: 0.3, place: 0.5 };

const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The date in California, as YYYY-MM-DD. */
export function pacificDay(now) {
  return PACIFIC.format(now);
}

const REST_MS = 120000;

const today = (use, now) => {
  const day = pacificDay(now);
  return use && use.day === day ? use : { day, count: 0, exhausted: false };
};

/** May a request of this kind be sent now? `limit` is the day's allowance, or null when it is not known. */
export function allow(kind, use, limit, now) {
  const current = today(use, now);
  if (current.exhausted) return false;
  if (current.restUntil && now.getTime() < current.restUntil) return false;
  if (!limit) return true;
  return current.count < Math.floor(limit * SHARE[kind]);
}

/** Count one request. */
export function spend(use, now) {
  const current = today(use, now);
  return { ...current, count: current.count + 1 };
}

/** Google refused a request for sending too many in a short time. Nothing is sent for two minutes. */
export function rest(use, now) {
  return { ...today(use, now), restUntil: now.getTime() + REST_MS };
}

/** Google said the day's allowance is used up. Nothing more is sent until the next Pacific day. */
export function exhaust(use, now) {
  return { ...today(use, now), exhausted: true };
}
