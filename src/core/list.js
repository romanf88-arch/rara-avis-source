// A list of words added in Settings: reading the list, the entries it makes, and their lookups. No DOM.
//
// A listed word is saved at once with only its head word. The app looks it up later, one word at a time,
// so a list of a thousand words does not ask the free sources for a thousand pages at once.
import { normalize } from './text.js';
import { formsOf, newEntry, isListedWaiting, isUnmetListed, isKnown } from './entry.js';
import { cleanQuery } from '../sources/lookup.js';

export { isListedWaiting };

/**
 * The new words in a pasted or opened list, one per line.
 * Blank lines and lines starting with # are skipped. A repeat in the list is skipped without a count.
 * `already` counts the lines that match a form of a saved word, including listed words still waiting.
 */
export function parseList(text, entries) {
  const saved = new Set(entries.flatMap((entry) => formsOf(entry).map(normalize)));
  const seen = new Set();
  const words = [];
  let already = 0;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const query = cleanQuery(line);
    if (!query.ok) continue;
    const key = normalize(query.word);
    if (seen.has(key)) continue;
    seen.add(key);
    if (saved.has(key)) already += 1;
    else words.push(query.word);
  }
  return { words, already };
}

/** A listed word as it is first saved: a new word with only its head, waiting for its lookup. */
export function listedEntry({ head, now, order }) {
  return { ...newEntry({ head, asLooked: head, now }), from: 'list', pending: 'lookup', order, savedAt: now.toISOString() };
}

// What a listed word keeps when its lookup comes in: who it is, where it is in the list, and any study.
const KEEP = ['id', 'from', 'order', 'savedAt', 'level', 'card', 'due', 'reviews', 'upStreak', 'seenRewards', 'retired'];

/** The looked-up text put into a listed word. The result no longer waits. */
export function mergeLookup(listed, looked) {
  const merged = { ...looked };
  for (const key of KEEP) if (key in listed) merged[key] = listed[key];
  delete merged.pending;
  delete merged.lookupTries;
  return merged;
}

const notStarted = (entry) => entry.from === 'list' && !(entry.level >= 1) && !entry.retired;

/**
 * The counts on the Progress screen. A listed word he has not started is left out, so a list of a
 * thousand words does not show as a thousand new words.
 */
export function progressCounts(entries) {
  const counted = entries.filter((entry) => !notStarted(entry));
  const known = counted.filter((entry) => entry.retired || isKnown(entry)).length;
  const fresh = counted.filter((entry) => !entry.retired && !(entry.level >= 1)).length;
  return { known, learning: counted.length - known - fresh, fresh };
}

/**
 * He looked up a word that waits in an added list and that he has not met yet. It becomes his own word:
 * it comes before the listed words, counts as saved today, and keeps the sentence he typed.
 * Returns the new copy, or null when the word is his own already or he has started it.
 */
export function claim(entry, { sentence, source } = {}, now) {
  if (!isUnmetListed(entry)) return null;
  const { from, order, pending, lookupTries, ...rest } = entry;
  return { ...rest, savedAt: now.toISOString(), seen: sentence ? { sentence, source: source || '' } : entry.seen };
}

/**
 * Should a change made in the background redraw the screen? Only where it shows, because a redraw
 * closes what he has open and drops what he is typing on the Today screen.
 * `view` is { route, shownId }: the screen, and the entry on screen when the route is 'entry'.
 */
export function redrawAfter(entry, { route, shownId } = {}) {
  if (route === 'library') return true;
  if (!entry) return false;
  // On an entry's screen, a redraw for another word would clear a sentence he has typed there.
  if (route === 'entry') return shownId === entry.id;
  return entry.from !== 'list';
}

/** Another saved entry that has this entry's head word among its forms, or null. */
export function duplicateOf(entry, entries) {
  const key = normalize(entry.head);
  return entries.find((other) => other.id !== entry.id && formsOf(other).map(normalize).includes(key)) || null;
}

/** The words he saved himself, for the list of recent saves. Words from an added list are left out. */
export function ownSaved(entries) {
  return entries.filter((entry) => entry.from !== 'list');
}

/**
 * The last words he saved or looked up, newest first, for the opening screen: { entry, at } for a saved word and
 * { word, at } for a lookup he did not save. A lookup of a word he has saved is left out.
 */
export function latestWords(entries, recent, n = 5) {
  const saved = ownSaved(entries).filter((entry) => entry.savedAt).map((entry) => ({ entry, at: entry.savedAt }));
  const heads = new Set(saved.map(({ entry }) => normalize(entry.head)));
  const looked = (recent || []).filter((item) => !heads.has(normalize(item.word))).map((item) => ({ word: item.word, at: item.at }));
  return [...saved, ...looked].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, n);
}

/**
 * The background run: look up one listed word, let Gemini write what waits, pause, and repeat.
 * After the last lookup it goes on while Gemini still writes something, so the last listed words and
 * those left at the day's 60% are written too. `fillSome()` says whether it wrote anything or is busy.
 * After a failed lookup it waits (`wait(ms)`: a minute, doubling up to ten) and goes on.
 * Returns why it ended: 'done', 'error', or 'stopped' (keepGoing false).
 */
const WAITS = [60000, 120000, 240000, 480000, 600000];

export async function workThroughList({ lookNext, fillSome, keepGoing, rest, wait = rest }) {
  let failedInRow = 0;
  while (keepGoing()) {
    let result;
    try {
      result = await lookNext();
    } catch {
      return 'error';
    }
    // Wikimedia refuses quick runs of requests, so a failure means waiting, not giving up.
    if (result && result.failed) {
      await wait(WAITS[Math.min(failedInRow, WAITS.length - 1)]);
      failedInRow += 1;
      continue;
    }
    failedInRow = 0;
    const wrote = await fillSome();
    if (!result && !wrote) return 'done';
    await rest();
  }
  return 'stopped';
}

const byOrder = (a, b) => (a.order ?? 1) - (b.order ?? 1);

/**
 * Look up the waiting listed word with the lowest order and save what was found.
 * `lookup(head)` resolves to lookup()'s result; listed words still waiting never count as saved there.
 * `latest(id)` reads the entry again after the wait, because it may have been deleted or saved by hand.
 * Returns null when no listed word waits, otherwise { entry, failed }:
 *   failed: Wiktionary did not answer (offline, down, or refusing quick runs). The word keeps waiting and
 *     moves behind the others, and the run should stop. After three failed tries it is saved with what
 *     the other dictionary found, so one word that always fails cannot hold up the list.
 *   entry null: the word was deleted during the wait, or it was another form of a saved word and is removed.
 */
export async function lookUpNext({ entries, lookup, latest, save, remove }) {
  const listed = entries.filter(isListedWaiting).sort(byOrder)[0];
  if (!listed) return null;
  const result = await lookup(listed.head);
  const missing = result.missing || [];
  const base = await latest(listed.id);
  if (!base) return { entry: null, failed: false };
  // He looked the word up and saved it himself while this lookup ran. His copy stays as it is.
  if (!isListedWaiting(base)) return { entry: base, failed: false };
  // Wiktionary refused for too many requests: nothing is wrong with the word, so it keeps its place and no
  // try is counted. The run waits before the next lookup (workThroughList).
  if ((result.limited || []).includes('wiktionary')) return { entry: base, failed: true, limited: true };
  // Wiktionary gives the forms, the origin, the book quotations, and the recording, so a word looked up
  // without it would lose them for good.
  const tries = (base.lookupTries || 0) + 1;
  if (missing.includes('wiktionary') && tries < 3) {
    // Orders start below 1, so adding 1 puts the word behind every word not yet tried.
    const later = { ...base, lookupTries: tries, order: (base.order ?? 0) + 1 };
    await save(later);
    return { entry: later, failed: true };
  }
  // The list held another spelling of a word he has saved ("rarae aves" when "rara avis" is saved).
  if (result.saved) {
    await remove(base.id);
    return { entry: null, failed: false };
  }
  const merged = mergeLookup(base, result.entry || newEntry({ head: base.head, asLooked: base.head, now: new Date() }));
  await save(merged);
  return { entry: merged, failed: false };
}
