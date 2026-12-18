// The daily passage: one connected piece of writing that uses a few of his words. No DOM, no Firebase.
//
// It used to take the first five words he got right that day and fit them into 60 to 100 words, whatever they were,
// which gave five loose sentences. Now Gemini gets up to 24 of his words and chooses the three
// or four that belong in one scene, plans it first, and has room to write it. A second request reads the result as
// an editor would. A piece that does not hold together is written again, at most twice, and after that there is no
// passage that day.
import { formsOf } from '../core/entry.js';
import { normalize } from '../core/text.js';

const POOL = 24;
const FEWEST = 3;
const MOST = 5;
const ROUNDS = 3;
const text = { type: 'string' };
const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * The words Gemini may choose from: the ones in today's session, then the ones he answered most recently. Each has
 * been met and has a meaning. `used` are ids from the last passages, left out while enough others are there.
 */
export function passagePool(entries, log, { sessionIds = [], used = [] } = {}) {
  const recent = [...log].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).map((record) => record.entryId);
  const words = [...new Set([...sessionIds, ...recent])]
    .map((id) => entries.find((entry) => entry.id === id))
    .filter((entry) => entry && entry.level >= 1 && entry.sense && entry.sense.text);
  const fresh = words.filter((entry) => !used.includes(entry.id));
  const pool = (fresh.length >= 8 ? fresh : words).slice(0, POOL);
  return pool.length >= FEWEST ? pool : [];
}

/** `problem` says what was wrong with the last try. */
export function passageRequest(pool, { problem = '' } = {}) {
  return {
    system: 'You write short pieces that a well-read adult enjoys for their own sake, in the manner of a good magazine essay, memoir, or novel. Answer with the JSON object only.',
    user: [
      'A reader is learning these words:',
      ...pool.map((entry) => `- ${entry.head}: ${cut(entry.sense.text, 300)}`),
      '',
      'Choose three or four of them that could naturally turn up in the same scene, account, or argument. Leave the rest out. If a word would have to be forced in, choose another.',
      'plan: one or two sentences that say who or what the piece is about, what happens or is explained from start to end, and where each chosen word belongs.',
      'passage: the piece itself, one paragraph of 120 to 180 words.',
      '- It has one subject and one place or situation. Something happens, or something is explained, and the end answers the beginning.',
      '- Each sentence follows from the one before it. If two sentences could trade places without harm, write them again.',
      '- The sentences have different lengths. Use concrete details.',
      '- Use each chosen word once, with exactly the meaning given, at a point where a writer would really reach for it. Do not define it or put its meaning beside it.',
      '- Wrap each chosen word in double square brackets, like [[loggia]]. You may inflect the word inside the brackets. Do not use any of the chosen words outside brackets.',
      problem ? `\nYour last piece could not be used. ${problem} Write a different one.` : '',
    ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n').slice(0, 9000),
    schema: { type: 'object', properties: { plan: text, passage: text }, required: ['plan', 'passage'] },
  };
}

/** Which of the entries a bracketed word stands for. An inflected form counts ("koppies" for koppie). */
function match(shown, entries) {
  const word = normalize(shown);
  return entries.find((entry) => formsOf(entry).map(normalize).includes(word))
    || entries.find((entry) => {
      const head = normalize(entry.head);
      return head.length >= 5 && word.startsWith(head.slice(0, head.length - 2));
    })
    || null;
}

/**
 * Split a passage into text and gaps. Returns { parts, words, used } or null.
 * It is refused unless it uses three to five of the words, each in one gap, no answer can be read in the text,
 * and it is long enough to be more than a row of sentences.
 */
export function readPassage(out, pool) {
  if (!out || typeof out.passage !== 'string') return null;
  const whole = out.passage.replace(/\s+/g, ' ').trim().slice(0, 2400);
  const length = whole.split(' ').length;
  if (length < 80 || length > 300) return null;
  const pieces = whole.split(/\[\[([^\[\]]{1,80})\]\]/);
  const parts = [];
  const used = [];
  for (let i = 0; i < pieces.length; i += 1) {
    if (i % 2 === 0) {
      if (pieces[i]) parts.push(pieces[i]);
      continue;
    }
    const entry = match(pieces[i], pool);
    if (!entry || used.includes(entry)) return null;
    used.push(entry);
    parts.push({ answer: entry.head, shown: pieces[i].trim() });
  }
  if (used.length < FEWEST || used.length > MOST) return null;
  const plain = normalize(parts.filter((part) => typeof part === 'string').join(' '));
  if (used.some((entry) => plain.includes(normalize(entry.head)))) return null;
  // The word list is in alphabetical order, so its order says nothing about the gaps.
  return {
    parts,
    words: used.map((entry) => entry.head).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    used: used.map((entry) => entry.id),
  };
}

export function passageReviewRequest(used, passage) {
  return {
    system: 'You are a strict editor. Answer with the JSON object only.',
    user: [
      'Read this piece:',
      passage,
      '',
      'It uses these words:',
      ...used.map((entry) => `- ${entry.head}: ${cut(entry.sense.text, 300)}`),
      '',
      'onePiece: true if it reads as one connected piece about one subject, where each sentence follows from the one before. False if it is a list of separate observations, if it jumps between subjects, or if a sentence is there only to fit a word in.',
      'misused: the words from the list that are used with another meaning than the one given, or in a way a careful writer would not use them. The list may be empty.',
    ].join('\n'),
    schema: { type: 'object', properties: { onePiece: { type: 'boolean' }, misused: { type: 'array', items: text } }, required: ['onePiece', 'misused'] },
  };
}

export function readPassageReview(out, used) {
  if (!out || typeof out.onePiece !== 'boolean') return null;
  const named = (Array.isArray(out.misused) ? out.misused : []).map(normalize);
  return { onePiece: out.onePiece, misused: used.map((entry) => entry.head).filter((head) => named.includes(normalize(head))) };
}

/**
 * Have a passage written and read. Resolves to { parts, words, used }, or null when three tries gave none that
 * holds together. Rejects when a request does not get through.
 */
export async function writePassage(pool, { ask }) {
  let problem = '';
  for (let round = 0; round < ROUNDS; round += 1) {
    const read = readPassage(await ask('passage', passageRequest(pool, { problem })), pool);
    if (!read) {
      problem = 'It has to be 120 to 180 words long and use three or four of the words, each once and in double square brackets, and nowhere else.';
      continue;
    }
    const used = read.used.map((id) => pool.find((entry) => entry.id === id));
    const review = readPassageReview(await ask('review', passageReviewRequest(used, read.parts.map((part) => (typeof part === 'string' ? part : part.shown)).join(''))), used);
    if (review && review.onePiece && !review.misused.length) return read;
    problem = !review || !review.onePiece
      ? 'It did not hold together as one piece.'
      : `${review.misused.map((word) => `"${word}"`).join(' and ')} was used with the wrong meaning.`;
  }
  return null;
}
