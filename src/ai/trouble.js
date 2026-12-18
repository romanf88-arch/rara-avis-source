// What the background work does after a request fails. No DOM, no Firebase.
//
// A failed request counts no try, because the word is not at fault when the connection or Gemini is. So without
// this, the same word would be first in line every time, hold up the others, and use up the day's requests. A word
// that failed waits ten minutes, and after two failures in a row everything waits five.

export function createTrouble({ wordMs = 600000, restMs = 300000, inRow = 2 } = {}) {
  const until = new Map();
  let restUntil = 0;
  let row = 0;
  return {
    failed(id, now) {
      until.set(id, now + wordMs);
      row += 1;
      if (row >= inRow) {
        restUntil = now + restMs;
        row = 0;
      }
    },
    worked() { row = 0; },
    /** Did this word fail a short while ago? Its screen then shows what it has instead of "Choosing...". */
    has: (id, now = Date.now()) => (until.get(id) || 0) > now,
    resting: (now = Date.now()) => restUntil > now,
    /** He opened the word, which is a new try for it. */
    forgive(id) { until.delete(id); },
  };
}
