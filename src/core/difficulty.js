// Keeps study at about 80 to 90 percent right on the first try. No DOM.

/** Share of first-try answers that were right over the last n records. Null under 10 records. */
export function accuracy(records, n = 40) {
  if (records.length < 10) return null;
  const recent = records.slice(-n);
  return recent.filter((record) => record.right).length / recent.length;
}

/**
 * Settings for the next session.
 * Above 90%: new words start at level 2 and hints are hidden.
 * Below 80%: half as many new words, and a word needs two right answers to move up.
 */
export function adjust(acc) {
  if (acc != null && acc > 0.9) return { startLevel: 2, hints: false, newFactor: 1, needTwo: false };
  if (acc != null && acc < 0.8) return { startLevel: 1, hints: true, newFactor: 0.5, needTwo: true };
  return { startLevel: 1, hints: true, newFactor: 1, needTwo: false };
}
