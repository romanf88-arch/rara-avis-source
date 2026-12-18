// Looks a word up: first among saved entries, then in the free sources, all at once.
// Stage 1 has no AI, so a new entry holds only what the sources returned and is "partial".
import { normalize, usesWord } from '../core/text.js';
import { formsOf, newEntry, slug, isListedWaiting } from '../core/entry.js';
import { freedictUrl, parseFreeDict } from './freedict.js';
import { wiktionaryUrl, suggestUrl, titleVariants, parseWiktionary, parseSuggestion } from './wiktionary.js';
import { commonsUrl, parseCommons } from './commons.js';
import { quotesUrl, parseQuotes } from './quotes.js';
import { recordingsUrl, parseRecordings, withRecording } from './recordings.js';

/** Trim a typed or pasted query. Refuses nothing-but-punctuation and anything over 80 characters. */
export function cleanQuery(raw) {
  const word = String(raw ?? '').replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!word) return { ok: false, reason: 'empty' };
  if (word.length > 80) return { ok: false, reason: 'too-long' };
  return { ok: true, word };
}

function withTimeout(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * Look a word up. Saves nothing.
 * Returns { entry, missing, limited, suggestion, saved, error }.
 *   saved: true when the entry is already in the library.
 *   missing: the sources that failed or timed out (not the ones that simply lack the word).
 *   limited: the sources among those that refused for too many requests (HTTP 429).
 * light: for a word from an added list, only the entry and the pictures are asked for. Wikimedia refuses
 *   quick runs of requests, and the quotations and the recording are fetched later by their own helpers.
 *   suggestion: a close spelling, when no source had the word.
 *   error: 'empty' or 'too-long' when the query was refused.
 * fetchJson(url) must resolve to { status, json }.
 */
export async function lookup(raw, { sentence, source } = {}, { fetchJson, store, now, timeoutMs = 8000, light = false }) {
  const query = cleanQuery(raw);
  if (!query.ok) return { entry: null, missing: [], suggestion: null, saved: false, error: query.reason };
  const { word } = query;
  const typed = normalize(word);

  // A word from an added list that has not been looked up yet holds only its head, so it is looked up as new.
  // Saving it then replaces the listed copy (saveEntry keeps the id of an entry with the same head).
  const saved = (await store.allEntries()).find((entry) => !isListedWaiting(entry) && formsOf(entry).map(normalize).includes(typed));
  if (saved) return { entry: saved, missing: [], suggestion: null, saved: true };

  const missing = [];
  const limited = [];
  // A 404 is an answer ("we do not have it"), not a failure.
  const ask = async (name, url, parse) => {
    try {
      const res = await withTimeout(fetchJson(url), timeoutMs);
      if (res.status === 404) return null;
      if (res.status === 429) limited.push(name);
      if (res.status !== 200) throw new Error(`status ${res.status}`);
      return parse(res.json);
    } catch {
      missing.push(name);
      return null;
    }
  };
  const [free, wikt, pictures] = await Promise.all([
    ask('freedict', freedictUrl(word.toLowerCase()), parseFreeDict),
    ask('wiktionary', wiktionaryUrl(titleVariants(word)), parseWiktionary),
    ask('commons', commonsUrl(word), parseCommons),
  ]);
  missing.sort((a, b) => ['freedict', 'wiktionary', 'commons'].indexOf(a) - ['freedict', 'wiktionary', 'commons'].indexOf(b));

  const head = (free && free.head) || (wikt && wikt.title) || word;
  const entry = newEntry({ head, asLooked: word, now });
  // Up to 16 senses are kept: with no AI to pick the one he read, he has to be able to find it.
  const senses = (free && free.senses.length ? free.senses : wikt ? wikt.senses : []).slice(0, 16);
  if (senses.length) {
    entry.sense = { text: senses[0].text, src: senses[0].src };
    entry.pos = senses[0].pos;
    entry.otherSenses = senses.slice(1);
  }
  entry.say.ipa = (free && free.ipa) || (wikt && wikt.ipa) || '';
  // The Free Dictionary's audio files are not used: its server answered 403 to every request for one
  // on 2026-12-04, from a browser as well. Until another source is added, audio is the device's voice.
  if (wikt) {
    entry.forms = wikt.forms;
    entry.lang = wikt.lang;
    if (wikt.origin) entry.origin = { text: wikt.origin, src: 'wiktionary', firstUse: null, firstUseSrc: null };
  }
  // Dated quotations from books, asked for under the title Wiktionary has. They are real sentences, so
  // they are listed before the dictionary's own examples and before anything AI writes. A failure here is
  // not reported as a missing source, because the entry is usable without them. The wait is kept short.
  if (!light) entry.quotes = [];
  // A recording of the word, from the files on the same Wiktionary page. It is asked for while the
  // quotations are, so it adds no waiting. A failed request leaves the entry unmarked, and the app asks
  // again later (needsRecording). A word with no Wiktionary page has no recording there.
  const recording = light ? Promise.resolve(null) : !wikt
    ? Promise.resolve(missing.includes('wiktionary') ? null : { found: null })
    : withTimeout(fetchJson(recordingsUrl([wikt.title])), Math.min(timeoutMs, 4000))
      .then((res) => (res.status === 200 ? { found: parseRecordings(res.json, formsOf(entry)) } : res.status === 404 ? { found: null } : null))
      .catch(() => null);
  if (wikt && !light) {
    try {
      const res = await withTimeout(fetchJson(quotesUrl(wikt.title)), Math.min(timeoutMs, 4000));
      if (res.status === 200) entry.quotes = parseQuotes(res.json);
    } catch {
      entry.quotes = [];
    }
  }
  const heard = await recording;
  if (heard) entry.say = withRecording(entry, heard.found, now).say;
  // Until Gemini has chosen the ones that fit the sense, the newest three are shown as they are.
  const real = (entry.quotes || []).slice(0, 3).map((quote) => ({ text: quote.text, src: 'wiktionary', cite: quote.cite, year: quote.year }));
  // The Free Dictionary sometimes gives a note about the word where an example belongs. Only sentences
  // that use the word are kept.
  const dictionary = free ? free.examples.filter((example) => usesWord(example.text, formsOf(entry))).slice(0, 4) : [];
  entry.examples = [...real, ...dictionary];
  // A picture search on a word no dictionary knows returns unrelated pictures, so it gets none.
  if (entry.sense && pictures && pictures.length) {
    // `unseen`: the search found it by its name, and nothing has looked at what it shows (src/ai/pictures.js does).
    entry.pictureChoices = pictures.slice(0, 6).map((picture) => ({ ...picture, alt: `A picture for ${head}`, unseen: true }));
    entry.picture = entry.pictureChoices[0];
  }
  if (sentence) entry.seen = { sentence, source: source || '' };

  let suggestion = null;
  if (!entry.sense && !missing.includes('wiktionary') && !light) {
    try {
      const res = await withTimeout(fetchJson(suggestUrl(word)), timeoutMs);
      if (res.status === 200) suggestion = parseSuggestion(res.json, word);
    } catch {
      suggestion = null;
    }
  }
  return { entry, missing, limited, suggestion, saved: false };
}

/**
 * Put a looked-up entry in the library as a new word.
 * If its id belongs to a different word ("a priori" and "a-priori" share one), it gets the next free id,
 * so one word can never overwrite another and its study history.
 */
export async function saveEntry(entry, store, now) {
  const at = now.toISOString();
  const base = entry.id || slug(entry.head) || `entry-${now.getTime()}`;
  const sameWord = (other) => normalize(other.head) === normalize(entry.head);
  let id = base;
  for (let n = 2; ; n += 1) {
    const taken = await store.getEntry(id);
    if (!taken || sameWord(taken)) break;
    id = `${base}-${n}`;
  }
  const saved = { ...entry, id, level: entry.level || 0, savedAt: entry.savedAt || at, updatedAt: at, editedAt: at };
  await store.putEntry(saved);
  return saved;
}
