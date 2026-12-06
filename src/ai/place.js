// Matching a word he has come to know to a drawing in his place. No DOM, no Firebase.
// Gemini picks from a fixed list of drawings. Without Gemini, the word's topic picks one.
import { knownWaiting } from '../core/place-layout.js';

const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// In the homes a word becomes a small thing, because it stands on a shelf or a windowsill: tabletop things
// and wall things. Furniture is never a word's picture (the chair would bring a second reader, and the wall
// shelf holds words). From the street on, a word becomes a street-sized thing (`monument`) that stands at the
// foot of a building, because a tabletop thing would be too small to see there (design Revision 3).
const WORD_KINDS = ['top', 'wall'];
const STREET = 4;

/** The drawings a word can become in this stage. */
export function placeChoices(catalog, stage) {
  const fits = stage >= STREET ? ['monument'] : WORD_KINDS;
  return catalog.items
    .filter((item) => item.kind === 'thing' && fits.includes(item.fits) && !(item.holds || []).length && (item.from ?? 0) <= stage)
    .map((item) => ({ id: item.id, name: item.name, topic: item.topic }));
}

export function matchRequest(entry, choices) {
  return {
    system: 'You pick the picture that best shows a word, from a fixed list of pictures. Write in plain, exact words. Answer with the JSON object only.',
    user: [
      `Word: ${entry.head}`,
      `Meaning: ${cut(entry.sense && entry.sense.text, 400)}`,
      'Pictures:',
      ...choices.map((choice) => `- ${choice.id}: ${choice.name}`),
      'item: the id of the one picture from the list that shows the word or its meaning best. If none shows it, pick the closest.',
    ].join('\n'),
    schema: { type: 'object', properties: { item: { type: 'string' } }, required: ['item'] },
  };
}

/** The picture Gemini picked, or null when its answer names nothing on the list. */
export function readMatch(out, choices) {
  if (!out || typeof out.item !== 'string') return null;
  const id = out.item.trim();
  return choices.some((choice) => choice.id === id) ? id : null;
}

const hash = (text) => {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
};

/** A picture with the word's topic, the same one every time; any picture when no picture has the topic. */
export function fallbackItem(entry, choices) {
  const same = choices.filter((choice) => entry.topic && choice.topic === entry.topic);
  const pool = same.length ? same : choices;
  return pool[hash(entry.id) % pool.length].id;
}

// After this many failed requests for one word, its topic picks the picture, so one word Gemini always
// refuses cannot hold up the words after it.
const MAX_TRIES = 2;

/**
 * Give the oldest known word that has no thing yet its picture. Gemini picks it when it can be asked;
 * otherwise the topic does. A request that fails returns { failed: true, entryId } and matches nothing, so
 * the word is tried again later; `tries` counts those failures by entry id.
 * Returns null when no known word waits.
 */
export async function matchNext({ entries, words, choices, canAsk, ask, now, tries = {} }) {
  const entry = knownWaiting(entries, words)[0];
  if (!entry || !choices.length) return null;
  const at = now().toISOString();
  if (!canAsk('place') || (tries[entry.id] || 0) >= MAX_TRIES) return { entryId: entry.id, item: fallbackItem(entry, choices), at, asked: false };
  let out;
  try {
    out = await ask('place', matchRequest(entry, choices));
  } catch (error) {
    if (error && error.unavailable) return { entryId: entry.id, item: fallbackItem(entry, choices), at, asked: false };
    return { failed: true, entryId: entry.id };
  }
  return { entryId: entry.id, item: readMatch(out, choices) || fallbackItem(entry, choices), at, asked: true };
}
