// Writes the full entry for a word that so far holds only dictionary text. No DOM, no Firebase.
// The screens pass in how to ask Gemini, how to search for pictures, and how to save.
import { needsAi, isUnmetListed } from '../core/entry.js';
import { newWordOrder } from '../core/session.js';
import { duplicateOf } from '../core/list.js';
import { entryRequest, applyAi, pictureQueries, sentenceCandidates } from './entry.js';

const keepsPicture = (entry) => Boolean(entry.picture && (entry.picture.picked || entry.picture.src === 'you'));
const usable = (out) => Boolean(out && typeof out === 'object' && out.known !== false && typeof out.meaning === 'string' && out.meaning.trim());

/**
 * Ask Gemini for one entry and put the answer in.
 * Returns { entry, done, failed }.
 *   failed: the request did not get through (offline, allowance used up, too slow). Nothing changed.
 *   done false, failed false: the answer could not be used, and the entry has one more try counted.
 *   entry null: the entry was deleted during the wait.
 * `latest(id)` returns the entry as it is after the waits, because he may have saved, studied, or edited
 * it meanwhile. It is read last, right before the answer is put in, so nothing he did is overwritten.
 */
export async function complete(entry, { ask, findPictures, findQuotes, latest, now = () => new Date(), model = '', context }) {
  const reading = context || (entry.seen ? { sentence: entry.seen.sentence, source: entry.seen.source } : {});
  // An entry saved before the app fetched book quotations has no list of them yet.
  let quotes = entry.quotes;
  if (quotes === undefined && findQuotes) {
    try {
      quotes = await findQuotes(entry.head);
    } catch {
      quotes = [];
    }
  }
  // The same list is used to ask and to read the answer, because the answer names sentences by number.
  const candidates = sentenceCandidates(entry, quotes || []);
  let out;
  try {
    out = await ask('entry', entryRequest(entry, { ...reading, candidates }));
  } catch {
    return { entry, done: false, failed: true };
  }

  // A plain search on a rare word often finds the wrong picture, so Gemini's search phrases are tried.
  // This wait comes before the entry is read again.
  let found = [];
  if (findPictures && usable(out) && !keepsPicture(entry)) {
    for (const phrase of pictureQueries(out)) {
      try {
        found = await findPictures(phrase);
      } catch {
        found = [];
      }
      if (found.length) break;
    }
  }

  const base = latest ? await latest(entry.id) : entry;
  if (!base) return { entry: null, done: false, failed: false };
  const next = applyAi(base, out, { now: now(), model: typeof model === 'function' ? model() : model, candidates });
  if (next.made.by !== 'ai') return { entry: next, done: false, failed: false };

  // A picture he chose or took himself stays.
  if (found.length && !keepsPicture(base)) {
    const alt = next.pictureHint && next.pictureHint.shows ? `A picture chosen to show ${next.pictureHint.shows}` : `A picture for ${next.head}`;
    // `hinted` marks a picture found with Gemini's phrase, so the entry can show Gemini's sentence about it.
    const fresh = found.slice(0, 6).map((picture) => ({ ...picture, alt, hinted: true }));
    const old = (base.pictureChoices || []).filter((picture) => !fresh.some((other) => other.page === picture.page));
    next.pictureChoices = [...fresh, ...old].slice(0, 8);
    next.picture = fresh[0];
  }
  return { entry: next, done: true, failed: false };
}

/**
 * Complete one saved entry that still needs it: his own words first, the one saved longest ago, then
 * words from an added list in their order. A listed word asks under the smaller 'list' share of the day.
 * Returns the result of complete(), or null when there is nothing to do or asking is not allowed now.
 */
export async function fillNext({ entries, canAsk, ask, findPictures, findQuotes, latest, save, remove, now, model }) {
  const shareOf = (item) => (item.from === 'list' ? 'list' : 'entry');
  const entry = entries.filter(needsAi).sort(newWordOrder).find((item) => canAsk(shareOf(item)));
  if (!entry) return null;
  const result = await complete(entry, { ask, findPictures, findQuotes, latest, now, model });
  // Gemini gives the base form as the head ("abjured" becomes "abjure"). A listed word he has not met
  // that turns out to be another saved word is removed, so the same word is never studied twice.
  if (remove && result.done && isUnmetListed(result.entry) && duplicateOf(result.entry, entries)) {
    await remove(result.entry.id);
    return { ...result, entry: null };
  }
  if (result.entry && result.entry !== entry) await save(result.entry);
  return result;
}
