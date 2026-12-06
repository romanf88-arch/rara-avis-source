// Text helpers shared by lookup, grading, and exercises. No DOM.

/** Lower case, no accents, single spaces, no punctuation at either end. */
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Levenshtein distance: the number of single-letter edits between two strings. */
export function distance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = row;
  }
  return prev[b.length];
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replace the first whole-word occurrence of any form with a gap.
 * Returns null when no form is in the sentence.
 */
export function blank(sentence, forms) {
  for (const form of forms) {
    if (!form) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(form)}(?![\\p{L}\\p{N}])`, 'iu');
    if (re.test(sentence)) return sentence.replace(re, '____');
  }
  return null;
}

/**
 * Does the sentence use one of the forms? A form counts when a word in the sentence starts with it,
 * so "palimpsests" counts for "palimpsest". A form of five letters or more that ends in e or y is
 * matched without that letter, so "sanguinely" counts for "sanguine". Dictionaries sometimes list a
 * note about a word where an example sentence belongs, and this tells the two apart.
 */
export function usesWord(sentence, forms) {
  const text = normalize(sentence);
  if (!text) return false;
  return (forms || []).some((form) => {
    const plain = normalize(form);
    if (!plain) return false;
    const stem = plain.length >= 5 && /[ey]$/.test(plain) ? plain.slice(0, -1) : plain;
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(stem)}`, 'u').test(text);
  });
}
