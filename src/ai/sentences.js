// The sentences for one word: examples, gap sentences, and uses to judge. No DOM, no Firebase.
//
// They are asked for after the meaning is settled, so every sentence is written for that meaning and that part
// of speech. Before, some sentences used another meaning, and some only restated the definition, so a reader
// could not tell how the word is used, or even whether it is a noun. Three things guard that:
//   the request gives the meaning and the part of speech as fixed, and forbids definitions;
//   tellsMeaning() refuses a sentence that defines the word, without asking anyone;
//   a second request reads every sentence again and names the ones in another sense, the ones that give the
//   meaning away, and the awkward ones.
// Too few left: Gemini is asked once more and told what was wrong. After that, fewer good ones are kept.
import { formsOf, isLeftAlone } from '../core/entry.js';
import { normalize, blank, usesWord } from '../core/text.js';

/** Raise this when the rules change, and every word's sentences are written again (needsSentences). */
export const SENTENCES_VERSION = 2;
const MAX_TRIES = 3;
const ROUNDS = 2;

const text = { type: 'string' };
const list = (items) => ({ type: 'array', items });
const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Does this word still need sentences written by these rules? Its meaning has to be written first. */
export function needsSentences(entry) {
  if (!entry || !entry.made || entry.made.by === 'free' || isLeftAlone(entry)) return false;
  if (!(entry.sense && entry.sense.text)) return false;
  const mark = entry.sentences || {};
  return (mark.v || 0) < SENTENCES_VERSION && (mark.tries || 0) < MAX_TRIES;
}

// ---------- real sentences ----------

/**
 * The real sentences offered to Gemini: book quotations first (at most 6), then the dictionary's own
 * example sentences (at most 4). Gemini does not write or change them. It only says which ones use the
 * word in the sense being learned. His own sentences and AI sentences are never offered.
 */
export function sentenceCandidates(entry, quotes = entry.quotes) {
  const examples = (entry.examples || []).filter((example) => example && example.text && example.src !== 'you' && example.src !== 'ai');
  const books = [...(Array.isArray(quotes) ? quotes : []), ...examples.filter((example) => example.cite)]
    .filter((quote) => quote && typeof quote.text === 'string' && quote.text)
    .filter((quote, i, all) => all.findIndex((other) => other.text === quote.text) === i)
    .slice(0, 6)
    .map((quote) => ({ text: quote.text, src: 'wiktionary', cite: quote.cite || '', year: quote.year || null, word: quote.word || '' }));
  const dictionary = examples
    .filter((example) => !example.cite)
    // A note about the word that does not use it is not a sentence to study.
    .filter((example) => usesWord(example.text, formsOf(entry)))
    .filter((example) => !books.some((book) => book.text === example.text))
    .slice(0, 4)
    .map((example) => ({ text: example.text, src: example.src }));
  return [...books, ...dictionary];
}

// ---------- the request ----------

const SCHEMA = {
  type: 'object',
  properties: {
    realFits: list({ type: 'integer' }),
    examples: list(text),
    gapSentences: list(text),
    uses: list({ type: 'object', properties: { text, ok: { type: 'boolean' }, why: text }, required: ['text', 'ok', 'why'] }),
  },
  required: ['realFits', 'examples', 'gapSentences', 'uses'],
};

const SYSTEM = [
  'You write sentences that show a well-read adult how a rare word is used.',
  'Each sentence could stand in a published novel, newspaper, memoir, or field guide.',
  'Answer with the JSON object only.',
].join(' ');

/** The word, its part of speech, and its meaning, the same in both requests. */
const about = (entry) => [
  `Word: ${entry.head}`,
  entry.pos ? `Part of speech: ${entry.pos}` : '',
  `Meaning: ${cut(entry.sense.text, 400)}`,
].filter(Boolean);

/** `refused` holds sentences from the first round that could not be used: [{ text, why }]. */
export function sentencesRequest(entry, candidates, { refused = [] } = {}) {
  const other = (entry.otherSenses || []).map((sense) => cut(sense.text, 160)).filter((item) => item && normalize(item) !== normalize(entry.sense.text)).slice(0, 6);
  const user = [
    ...about(entry),
    'The meaning above is fixed. Every sentence uses the word with this meaning and this part of speech.',
    other.length ? `The word also has other meanings. Do not use any of these:\n${other.map((item) => `- ${item}`).join('\n')}` : '',
    '',
    candidates.length
      ? `Real sentences found in books and dictionaries:\n${candidates.map((item, i) => `${i + 1}. "${cut(item.text, 300)}" (${item.cite || 'dictionary example'})`).join('\n')}`
      : 'No real sentences were found.',
    '',
    'Rules for every sentence you write:',
    '- Something happens in it, or someone does or notices something. The word is in it because it is the right word for that, not because the sentence is about the word.',
    '- Do not define the word, explain it, or put its meaning next to it in other words. "A corymb is a flat-topped cluster" and "the corymb, a flat-topped cluster," are both wrong. "Bees worked over each white corymb until the light went" is right.',
    '- The grammar shows the part of speech. A noun is the subject or the object, with "a", "the", or "her" before it, and never stands as a label in front of another noun. An adjective stands before a noun or after a verb such as "was". A verb has someone doing it.',
    '- Use 10 to 25 words. Use concrete people, places, and things. Each sentence has a different setting.',
    '- Do not open a sentence with "The botanist", "The professor", or another expert in the subject.',
    '',
    'Write these parts:',
    '- realFits: the numbers of the real sentences above that use the word with the meaning above and that a reader can follow without more context. Give an empty list when none do. Do not copy or change them.',
    '- examples: four sentences that use the word.',
    '- gapSentences: four more sentences, with the word replaced by ____ (four underscores). The details around the gap let a reader who knows the word work out that it belongs there. Do not show the word or any form of it.',
    '- uses: four more sentences that use the word, two correctly and two wrongly. In a wrong one the word is mistaken for something else, such as a word that sounds like it, so a reader who knows the word sees the mistake. Never use another real meaning of the word for a wrong one, because that would be correct English. For each give ok (true or false) and why, in one sentence.',
    refused.length ? `\nThese sentences were refused, so do not write anything like them:\n${refused.slice(0, 8).map((item) => `- "${cut(item.text, 200)}" Reason: ${item.why}.`).join('\n')}` : '',
  ];
  return { system: SYSTEM, user: user.filter((line, i) => line !== '' || user[i - 1] !== '').join('\n').slice(0, 9000), schema: SCHEMA };
}

// ---------- checks made by code ----------

const COMMON = new Set(('that with from this their which when have into used especially person people thing things something someone '
  + 'kind such very often usually made make makes more most other than them they where whose what been being does like over under '
  + 'upon also only some same after before about between through without within having each both many much part place').split(' '));
const stem = (word) => word.replace(/(?:ing|ed|es|s|ly)$/, '').slice(0, 6);
const stems = (value) => new Set((normalize(value).match(/\p{L}+/gu) || []).filter((word) => word.length >= 4 && !COMMON.has(word)).map(stem));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Does the sentence tell the reader what the word means? True when it defines the word ("A corymb is a..."),
 * renames it ("the corymb, a cluster", "a cluster, or corymb"), or repeats most of the meaning's own words.
 */
export function tellsMeaning(sentence, entry) {
  const plain = normalize(sentence);
  const forms = formsOf(entry).map(normalize).filter(Boolean);
  const any = `(?:${forms.map(escapeRe).join('|')})`;
  const edge = '(?![\\p{L}\\p{N}])';
  const defines = new RegExp(`^(?:an? |the )?${any}${edge},? (?:is|are|means|refers to|describes|denotes) (?:an?|the|any|one|when|what)\\b`, 'u');
  const renames = new RegExp(`(?<![\\p{L}\\p{N}])${any}${edge}, (?:an?|or|meaning|that is|which (?:is|are|means) (?:an?|the))\\b`, 'u');
  const renamed = new RegExp(`(?:, or|called|known as|termed) (?:an? |the )?${any}${edge}`, 'u');
  if (defines.test(plain) || renames.test(plain) || renamed.test(plain)) return true;
  const own = new Set(forms.flatMap((form) => [...stems(form)]));
  const meaning = [...stems(entry.sense && entry.sense.text)].filter((word) => !own.has(word));
  if (!meaning.length) return false;
  const said = stems(sentence);
  const shared = meaning.filter((word) => said.has(word)).length;
  return shared >= Math.min(3, Math.max(1, meaning.length - 1));
}

// A list of sentence numbers. Gemini sometimes writes a number as text.
const numbersIn = (value) => (Array.isArray(value) ? value : []).map((n) => (typeof n === 'string' && /^\d+$/.test(n) ? Number(n) : n)).filter(Number.isInteger);
const strings = (value, max) => (Array.isArray(value) ? value : []).filter((item) => typeof item === 'string').map((item) => cut(item, max)).filter(Boolean);
const unique = (items, of = (item) => item) => items.filter((item, i) => items.findIndex((other) => normalize(of(other)) === normalize(of(item))) === i);
const TELLS = 'it tells the reader what the word means';

/**
 * Gemini's sentences after the checks code can make: { realFits, examples, blanks, uses, refused }, or null for an
 * answer that cannot be read. Markup is kept as text; the screens only ever show text.
 */
export function readSentences(out, entry) {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return null;
  const forms = formsOf(entry);
  const shown = forms.map(normalize);
  const refused = [];
  const plain = (sentence, filled = sentence) => {
    if (!tellsMeaning(filled, entry)) return true;
    refused.push({ text: filled, why: TELLS });
    return false;
  };
  const usableGap = (sentence) => sentence.split('____').length === 2 && !shown.some((form) => normalize(sentence).includes(form));
  return {
    realFits: numbersIn(out.realFits),
    examples: unique(strings(out.examples, 300)).filter((item) => usesWord(item, forms)).filter((item) => plain(item)).slice(0, 5),
    blanks: unique(strings(out.gapSentences, 300).map((item) => item.replace(/_{3,}/g, '____')))
      .filter(usableGap).filter((item) => plain(item, item.replace('____', entry.head))).slice(0, 5),
    uses: unique((Array.isArray(out.uses) ? out.uses : [])
      .filter((use) => use && typeof use.text === 'string' && typeof use.ok === 'boolean' && typeof use.why === 'string')
      .map((use) => ({ text: cut(use.text, 300), ok: use.ok, why: cut(use.why, 300) }))
      .filter((use) => use.why && usesWord(use.text, forms)), (use) => use.text).slice(0, 6),
    refused,
  };
}

// ---------- the second look ----------

const REVIEW_LISTS = ['rightSense', 'otherMeaning', 'givesMeaning', 'awkward'];

/** `sentences` are texts with the word in them or a gap where it goes. */
export function reviewRequest(entry, sentences) {
  return {
    system: 'You are a strict dictionary editor. You check sentences for one word and one meaning. Answer with the JSON object only.',
    user: [
      ...about(entry),
      '',
      'Sentences:',
      ...sentences.map((sentence, i) => `${i + 1}. ${cut(sentence, 300).replace('____', entry.head)}`),
      '',
      'rightSense: the numbers of the sentences that use the word correctly, with exactly the meaning above and that part of speech. Leave out a sentence that uses any other meaning of the word, or that makes no sense with this meaning.',
      'otherMeaning: the numbers of the sentences that use the word correctly with a different real meaning of it, including an old or technical one.',
      'givesMeaning: the numbers of the sentences that tell the reader what the word means, by defining it, explaining it, or repeating its meaning in other words beside it.',
      'awkward: the numbers of the sentences where a careful writer would not use the word this way, or where the grammar does not show whether it is a noun, a verb, or an adjective.',
    ].join('\n').slice(0, 9000),
    schema: { type: 'object', properties: Object.fromEntries(REVIEW_LISTS.map((name) => [name, list({ type: 'integer' })])), required: REVIEW_LISTS },
  };
}

/** The lists of sentence numbers, or null when the answer does not say which sentences are right. */
export function readReview(out, count) {
  if (!out || !Array.isArray(out.rightSense)) return null;
  const numbers = (value) => [...new Set(numbersIn(value).filter((n) => n >= 1 && n <= count))];
  return { rightSense: numbers(out.rightSense), otherMeaning: numbers(out.otherMeaning), givesMeaning: numbers(out.givesMeaning), awkward: numbers(out.awkward) };
}

/** One round's sentences after the review: the same lists, with the refused ones moved to `refused`. */
function keepReviewed(real, read, review) {
  const refused = [...read.refused];
  let n = 0;
  const check = (sentence, { ok = true, written = true } = {}) => {
    n += 1;
    const right = review.rightSense.includes(n);
    // A use marked wrong has to be wrong for every meaning of the word ("cleave the log" is correct English),
    // and then nothing else about it matters.
    if (!ok) return !right && !review.otherMeaning.includes(n);
    const why = !right ? 'it does not use the word with this meaning'
      : review.givesMeaning.includes(n) ? TELLS
        : written && review.awkward.includes(n) ? 'a careful writer would not use the word this way' : '';
    if (why && written) refused.push({ text: sentence, why });
    return !why;
  };
  return {
    real: real.filter((item) => check(item.text, { written: false })),
    examples: read.examples.filter((item) => check(item)),
    blanks: read.blanks.filter((item) => check(item)),
    uses: read.uses.filter((use) => check(use.text, { ok: use.ok })),
    refused,
  };
}

// ---------- putting them in ----------

/** Gaps made from real sentences. The gap is put at the form the sentence itself uses ("loggias"). */
function realGaps(real, entry) {
  const shown = formsOf(entry).map(normalize);
  return real.filter((item) => item.text.length <= 220)
    .map((item) => blank(item.text, [item.word, ...formsOf(entry)].filter(Boolean)))
    .filter((gap) => gap && gap.split('____').length === 2 && !shown.some((form) => normalize(gap).includes(form)))
    .slice(0, 2);
}

const enough = (kept, entry) => Math.min(3, kept.real.length) + kept.examples.length >= 3
  && realGaps(kept.real, entry).length + kept.blanks.length >= 3
  // Wrong uses are not waited for: when none is safe, the study screen borrows one (src/core/uses.js).
  && kept.uses.some((use) => use.ok);

/** The entry with its sentences replaced by the kept ones. His own sentences stay first. */
function withSentences(entry, kept, now) {
  const own = (entry.examples || []).filter((example) => example.src === 'you');
  const real = kept.real.slice(0, 3);
  // Real sentences come before sentences Gemini wrote, which only fill the list up to three.
  const written = kept.examples.slice(0, Math.max(0, 3 - real.length)).map((item) => ({ text: item, src: 'ai' }));
  const short = real.filter((item) => item.text.length <= 220).map((item) => item.text);
  return {
    ...entry,
    examples: [
      ...own,
      ...real.map((item) => (item.cite ? { text: item.text, src: item.src, cite: item.cite, year: item.year || null } : { text: item.text, src: item.src })),
      ...written,
    ],
    quotes: [],
    drill: {
      wrongDefs: [], wrongWords: [], ...(entry.drill || {}),
      blanks: [...realGaps(real, entry), ...kept.blanks].slice(0, 4),
      uses: kept.uses,
      models: [...short.slice(0, 2), ...kept.examples].slice(0, 3),
    },
    sentences: { v: SENTENCES_VERSION, at: now.toISOString() },
  };
}

/**
 * Write the sentences for one entry and put them in. Returns { entry, done, failed }, as complete() in fill.js does.
 * `ask(kind, request)` sends a request, `findQuotes(head)` fetches book quotations, and `latest(id)` reads the entry
 * again after the waits, because he may have studied or edited it meanwhile.
 */
export async function writeSentences(entry, { ask, findQuotes, latest, now = () => new Date() }) {
  // Kept as text: the edit form changes the saved entry itself, so `entry` may have his new meaning by the end.
  const meaning = entry.sense.text;
  let quotes = entry.quotes;
  if (!(quotes && quotes.length) && findQuotes) {
    try {
      quotes = await findQuotes(entry.head);
    } catch {
      quotes = [];
    }
  }
  const candidates = sentenceCandidates(entry, quotes || []);
  let kept = null;
  let refused = [];
  try {
    for (let round = 0; round < ROUNDS; round += 1) {
      const read = readSentences(await ask('sentences', sentencesRequest(entry, candidates, { refused })), entry);
      if (!read) break;
      // The real ones are settled in the first round. The second is only for more written ones.
      const real = round ? [] : [...new Set(read.realFits)].sort((a, b) => a - b).map((n) => candidates[n - 1]).filter(Boolean);
      const texts = [...real.map((item) => item.text), ...read.examples, ...read.blanks, ...read.uses.map((use) => use.text)];
      const review = texts.length
        ? readReview(await ask('review', reviewRequest(entry, texts)), texts.length)
        : { rightSense: [], otherMeaning: [], givesMeaning: [], awkward: [] };
      if (!review) break;
      const passed = keepReviewed(real, read, review);
      refused = passed.refused;
      kept = !kept ? passed : {
        real: kept.real,
        examples: unique([...kept.examples, ...passed.examples]),
        blanks: unique([...kept.blanks, ...passed.blanks]),
        uses: unique([...kept.uses, ...passed.uses], (use) => use.text).slice(0, 6),
      };
      if (enough(kept, entry)) break;
    }
  } catch {
    return { entry, done: false, failed: true };
  }
  const base = latest ? await latest(entry.id) : entry;
  if (!base) return { entry: null, done: false, failed: false };
  // He changed the meaning while these were being written, so they belong to the old one.
  if (!base.sense || base.sense.text !== meaning) return { entry: base, done: false, failed: false };
  // Nothing passed, or no answer could be read. The old sentences stay, and it is tried again another time.
  if (!kept || !(kept.real.length || kept.examples.length || kept.blanks.length || kept.uses.length)) {
    const mark = base.sentences || {};
    return { entry: { ...base, sentences: { ...mark, v: mark.v || 0, tries: (mark.tries || 0) + 1 } }, done: false, failed: false };
  }
  return { entry: withSentences(base, kept, now()), done: true, failed: false };
}
