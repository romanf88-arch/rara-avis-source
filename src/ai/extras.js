// The three smaller requests to Gemini: checking a sentence he wrote, two new facts, and the daily passage.
// Each has a request builder and a reader that refuses an answer it cannot use. No DOM, no Firebase.
import { formsOf } from '../core/entry.js';
import { normalize } from '../core/text.js';

const text = { type: 'string' };
const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const PLAIN = 'Write in plain, exact words and short sentences. Use no metaphors and no praise. Answer with the JSON object only.';

// ---------- his sentence ----------

export function checkRequest(entry, sentence) {
  return {
    system: `You check whether a sentence uses a word with the right meaning. Judge the meaning only. Ignore spelling, grammar, and style. ${PLAIN}`,
    user: [
      `Word: ${entry.head}`,
      `Meaning: ${entry.sense.text}`,
      `The reader's sentence: "${cut(sentence, 400)}"`,
      'fits: true if the sentence uses the word with this meaning in a way that makes sense.',
      'comment: one sentence. If it fits, say what in the sentence shows the meaning. If it does not, say what the word means that the sentence misses.',
    ].join('\n'),
    schema: { type: 'object', properties: { fits: { type: 'boolean' }, comment: text }, required: ['fits', 'comment'] },
  };
}

export function readCheck(out) {
  if (!out || typeof out.fits !== 'boolean') return null;
  return { fits: out.fits, comment: typeof out.comment === 'string' ? cut(out.comment, 240) : '' };
}

// ---------- new facts ----------

export function factsRequest(entry) {
  const have = (entry.facts || []).map((fact) => `- ${fact.text}`).join('\n');
  return {
    system: `You add facts to an entry in a personal dictionary. State only what you are confident is true. Never invent a quotation, a date, or a source. ${PLAIN}`,
    user: [
      `Word: ${entry.head}`,
      `Meaning: ${entry.sense.text}`,
      have ? `Facts the entry already has:\n${have}` : 'The entry has no facts yet.',
      'facts: two new short, specific, true facts about the word or the thing it names. Do not repeat a fact from the list. Give fewer than two if you are not sure.',
    ].join('\n'),
    schema: { type: 'object', properties: { facts: { type: 'array', items: text } }, required: ['facts'] },
  };
}

export function readFacts(out, entry) {
  const have = new Set((entry.facts || []).map((fact) => normalize(fact.text)));
  const fresh = [];
  for (const item of out && Array.isArray(out.facts) ? out.facts : []) {
    if (typeof item !== 'string') continue;
    const fact = cut(item, 400);
    if (!fact || have.has(normalize(fact))) continue;
    have.add(normalize(fact));
    fresh.push({ text: fact, src: 'ai' });
  }
  return fresh.slice(0, 2);
}

// ---------- the daily passage ----------

/** The words for today's passage: up to five he answered right today. Fewer than three gives none. */
export function pickPassageWords(entries, log, isToday) {
  const ids = [];
  for (const record of log) {
    if (record.right && isToday(record) && !ids.includes(record.entryId)) ids.push(record.entryId);
  }
  const picked = ids.map((id) => entries.find((entry) => entry.id === id)).filter((entry) => entry && entry.sense && entry.sense.text).slice(0, 5);
  return picked.length >= 3 ? picked : [];
}

export function passageRequest(entries) {
  return {
    system: `You write one short passage for a vocabulary learner. ${PLAIN}`,
    user: [
      'Write one paragraph of 60 to 100 words on a single subject of your choice.',
      'Use each of these words exactly once, in a way that shows its meaning:',
      ...entries.map((entry) => `- ${entry.head}: ${entry.sense.text}`),
      'Wrap each of those words in double square brackets, like [[loggia]]. You may inflect the word inside the brackets. Do not use any of the words outside brackets.',
    ].join('\n'),
    schema: { type: 'object', properties: { passage: text }, required: ['passage'] },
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
 * Split a passage into text and gaps. Returns { parts, words } or null.
 * It is refused unless every word is used in exactly one gap and no answer can be read in the text.
 */
export function readPassage(out, entries) {
  if (!out || typeof out.passage !== 'string') return null;
  const pieces = out.passage.replace(/\s+/g, ' ').trim().slice(0, 1500).split(/\[\[([^\[\]]{1,80})\]\]/);
  const parts = [];
  const used = [];
  for (let i = 0; i < pieces.length; i += 1) {
    if (i % 2 === 0) {
      if (pieces[i]) parts.push(pieces[i]);
      continue;
    }
    const entry = match(pieces[i], entries);
    if (!entry || used.includes(entry.id)) return null;
    used.push(entry.id);
    parts.push({ answer: entry.head, shown: pieces[i].trim() });
  }
  if (used.length !== entries.length) return null;
  const plain = normalize(parts.filter((part) => typeof part === 'string').join(' '));
  if (entries.some((entry) => plain.includes(normalize(entry.head)))) return null;
  // The word list is in alphabetical order, so its order says nothing about the gaps.
  return { parts, words: entries.map((entry) => entry.head).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })) };
}
