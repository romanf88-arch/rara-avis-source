// The request that asks Gemini for a full entry, and the code that checks its answer. No DOM, no Firebase.
//
// One request per word returns everything study needs, so study works with no connection afterward.
// Gemini's answer is treated as untrusted text: each part is checked, and a part that fails is left out.
// Labels are set here, by code: what Gemini wrote is 'ai', and a Wiktionary origin it reworded is 'wiktionary+ai'.
import { TOPICS, LANGS, formsOf, validate } from '../core/entry.js';
import { normalize, blank, usesWord } from '../core/text.js';

const text = { type: 'string' };
const list = (items) => ({ type: 'array', items });

export const ENTRY_SCHEMA = {
  type: 'object',
  properties: {
    known: { type: 'boolean' },
    head: text,
    forms: list(text),
    pos: text,
    lang: { type: 'string', enum: LANGS },
    topic: { type: 'string', enum: TOPICS },
    meaning: text,
    literal: text,
    respell: text,
    ipa: text,
    origin: text,
    root: text,
    related: list({ type: 'object', properties: { word: text, gloss: text }, required: ['word', 'gloss'] }),
    facts: list(text),
    examples: list(text),
    picture: { type: 'object', properties: { shows: text, searches: list(text), link: text }, required: ['shows', 'searches', 'link'] },
    wrongMeanings: list(text),
    wrongWords: list(text),
    gapSentences: list(text),
    uses: list({ type: 'object', properties: { text, ok: { type: 'boolean' }, why: text }, required: ['text', 'ok', 'why'] }),
    models: list(text),
    confusables: list(text),
    realFits: list({ type: 'integer' }),
  },
  required: [
    'known', 'head', 'forms', 'pos', 'lang', 'topic', 'meaning', 'literal', 'respell', 'ipa', 'origin', 'root', 'related',
    'facts', 'examples', 'picture', 'wrongMeanings', 'wrongWords', 'gapSentences', 'uses', 'models', 'confusables', 'realFits',
  ],
};

const SYSTEM = [
  'You write entries for one reader\'s personal dictionary and vocabulary study app.',
  'The reader is a well-read adult who looks up rare English words, borrowed words, and Latin phrases met while reading.',
  'Write in plain, exact words and short sentences. Use no metaphors, no praise, and no filler.',
  'State only what you are confident is true. Leave a text empty or a list short when you are not sure. Never invent a quotation, a date, or a source.',
  'Answer with the JSON object only.',
].join(' ');

const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * The real sentences offered to Gemini: book quotations first (at most 6), then the dictionary's own
 * example sentences (at most 4). Gemini does not write or change them. It only says which ones use the
 * word in the sense being learned. His own sentences and AI sentences are never offered.
 */
export function sentenceCandidates(entry, quotes = entry.quotes) {
  const books = (Array.isArray(quotes) ? quotes : [])
    .filter((quote) => quote && typeof quote.text === 'string' && quote.text)
    .slice(0, 6)
    .map((quote) => ({ text: quote.text, src: 'wiktionary', cite: quote.cite || '', year: quote.year || null, word: quote.word || '' }));
  const dictionary = (entry.examples || [])
    .filter((example) => example && example.text && example.src !== 'you' && example.src !== 'ai' && !example.cite)
    // A note about the word that does not use it is not a sentence to study.
    .filter((example) => usesWord(example.text, formsOf(entry)))
    .filter((example) => !books.some((book) => book.text === example.text))
    .slice(0, 4)
    .map((example) => ({ text: example.text, src: example.src }));
  return [...books, ...dictionary];
}

/** The request for one looked-up entry. `entry` is what the dictionaries returned. */
export function entryRequest(entry, { sentence, source, candidates = sentenceCandidates(entry) } = {}) {
  const senses = [entry.sense && { pos: entry.pos, text: entry.sense.text, src: entry.sense.src }, ...(entry.otherSenses || [])]
    .filter((sense) => sense && sense.text && sense.src !== 'ai')
    .slice(0, 12)
    .map((sense) => `- ${sense.pos ? `(${sense.pos}) ` : ''}${cut(sense.text, 300)}`);
  const etymology = entry.origin && entry.origin.src === 'wiktionary' ? cut(entry.origin.text, 900) : '';
  const lines = [
    `Looked up: "${cut(entry.asLooked || entry.head, 80)}"`,
    sentence ? `The sentence where the reader met it: "${cut(sentence, 500)}"` : 'The reader gave no sentence.',
    source ? `Where the reader was reading: ${cut(source, 120)}` : '',
    '',
    senses.length ? `Senses found in free dictionaries (they may be incomplete or list another sense first):\n${senses.join('\n')}` : 'The free dictionaries had no meaning for it.',
    entry.sensePicked && entry.sense && entry.sense.text ? `The reader picked this sense as the one they read: ${cut(entry.sense.text, 300)}. Describe this sense.` : '',
    etymology ? `Etymology text from Wiktionary:\n${etymology}` : 'No etymology text was found.',
    entry.say && entry.say.ipa ? `IPA from a dictionary: ${entry.say.ipa}` : '',
    candidates.length
      ? `Real sentences found in books and dictionaries:\n${candidates.map((item, i) => `${i + 1}. "${cut(item.text, 300)}" (${item.cite || 'dictionary example'})`).join('\n')}`
      : 'No real sentences were found.',
    '',
    'Write these parts:',
    '- known: false only if you do not know this word or phrase and the dictionary text gives no meaning. Then leave the other parts empty.',
    '- head: the dictionary form. If the looked-up form is a plural or another inflected form, give the base form (rarae aves gives rara avis). Lower case unless it is a proper name.',
    '- forms: other spellings and inflected forms, including the looked-up form when it differs from head.',
    '- pos: the part of speech of the sense you describe.',
    '- meaning: the sense used in the reader\'s sentence, or the main sense when there is no sentence. One sentence of plain words, under 30 words. Do not use the word itself.',
    '- literal: for a foreign phrase, the word-by-word translation. Otherwise empty.',
    '- respell: the pronunciation in plain respelling with the stressed syllable in capitals, like shuh-TOY-un-see. ipa: the pronunciation in IPA between slashes.',
    '- origin: one to three sentences on where the word comes from. If etymology text is given above, restate only what it says, in plain words. If none is given, write what you are sure of or leave it empty.',
    '- root: the source language and root word, like "Latin rete". related: up to three English words from the same root, each with a short gloss.',
    '- facts: three short, specific, true facts about the word or the thing it names.',
    '- examples: three sentences that use the word naturally, in three different settings.',
    '- picture: shows says what one photograph or drawing should show to help the reader remember the word (the thing itself; for a quality, something that has it; for an abstract phrase, a concrete symbol). searches gives two or three short search phrases that would find such a picture on Wikimedia Commons. link is one sentence that states how the picture connects to the word.',
    '- wrongMeanings: four believable but wrong meanings, in the same style and length as meaning.',
    '- wrongWords: four real words or phrases that look or sound similar, or belong to the same field, and mean something else.',
    '- gapSentences: three sentences where the word fits, with the word replaced by ____ (four underscores). Do not show the word or any form of it.',
    '- uses: four sentences that use the word, two correctly and two with the wrong meaning. For each give ok (true or false) and why in one sentence.',
    '- models: two model sentences that use the word correctly.',
    '- lang: the language English took the word from. topic: the one topic that fits best. Both come from the given lists.',
    '- confusables: English words often confused with this one. The list may be empty.',
    '- realFits: the numbers of the real sentences above that use the word in the sense you give in meaning, and that a reader can understand without more context. Give an empty list when none do or none were found. Do not copy or change the sentences.',
  ];
  return { system: SYSTEM, user: lines.filter((line, i) => line !== '' || lines[i - 1] !== '').join('\n').slice(0, 10000), schema: ENTRY_SCHEMA };
}

const strings = (value, most, max) =>
  (Array.isArray(value) ? value : []).filter((item) => typeof item === 'string').map((item) => cut(item, max)).filter(Boolean).slice(0, most);
const unique = (items) => items.filter((item, i) => items.findIndex((other) => normalize(other) === normalize(item)) === i);

/** The search phrases Gemini suggested for the picture: at most three, each under 60 characters. */
export function pictureQueries(out) {
  const searches = out && out.picture && Array.isArray(out.picture.searches) ? out.picture.searches : [];
  return searches.filter((phrase) => typeof phrase === 'string' && phrase.trim() && phrase.trim().length < 60).map((phrase) => phrase.trim()).slice(0, 3);
}

/**
 * Put Gemini's answer into an entry. Returns a new entry.
 * A broken answer, an unknown word, or an empty meaning changes nothing except the count of tries.
 * What he wrote himself (src 'you') is never replaced.
 */
export function applyAi(entry, out, { now = new Date(), model = '', candidates } = {}) {
  const tries = ((entry.made && entry.made.tries) || 0) + 1;
  const failed = { ...entry, made: { ...entry.made, tries } };
  if (!out || typeof out !== 'object' || Array.isArray(out) || out.known === false) return failed;
  const meaning = typeof out.meaning === 'string' ? cut(out.meaning, 400) : '';
  if (!meaning) return failed;

  const next = structuredClone(entry);
  const head = (typeof out.head === 'string' && cut(out.head, 80)) || entry.head;
  next.head = head;
  next.kind = /\s/.test(head) ? 'phrase' : 'word';
  next.forms = unique([...(entry.forms || []), entry.head, ...strings(out.forms, 8, 80)]).filter((form) => normalize(form) !== normalize(head));

  const mine = (part) => Boolean(part && part.src === 'you');
  if (!mine(entry.sense)) {
    const old = entry.sense && entry.sense.text ? [{ pos: entry.pos || '', text: entry.sense.text, src: entry.sense.src }] : [];
    next.sense = { text: meaning, src: 'ai' };
    next.otherSenses = [...old, ...(entry.otherSenses || [])];
    if (typeof out.pos === 'string' && cut(out.pos, 30)) next.pos = cut(out.pos, 30);
  }
  const literal = typeof out.literal === 'string' ? cut(out.literal, 200) : '';
  if (literal && !mine(entry.literal)) next.literal = { text: literal, src: 'ai' };

  const say = { ...(entry.say || {}) };
  const respell = typeof out.respell === 'string' ? cut(out.respell, 60) : '';
  const ipa = typeof out.ipa === 'string' ? cut(out.ipa, 60) : '';
  if (!say.respell && respell) {
    say.respell = respell;
    say.src = 'ai';
  }
  if (!say.ipa && ipa) {
    say.ipa = ipa;
    say.src = 'ai';
  }
  next.say = say;

  const origin = typeof out.origin === 'string' ? cut(out.origin, 600) : '';
  if (origin && !mine(entry.origin)) {
    // "From Wiktionary" is claimed only when the app fetched that text and handed it to Gemini to reword.
    const fetched = entry.origin && entry.origin.src === 'wiktionary' && entry.origin.text;
    next.origin = { firstUse: null, firstUseSrc: null, ...(entry.origin || {}), text: origin, src: fetched ? 'wiktionary+ai' : 'ai' };
  }
  const root = typeof out.root === 'string' ? cut(out.root, 60) : '';
  if (root) next.root = root;
  const related = (Array.isArray(out.related) ? out.related : [])
    .filter((item) => item && typeof item.word === 'string' && typeof item.gloss === 'string')
    .map((item) => ({ word: cut(item.word, 60), gloss: cut(item.gloss, 160) }))
    .filter((item) => item.word && item.gloss && normalize(item.word) !== normalize(head))
    .slice(0, 4);
  if (related.length) next.related = related;

  const label = (items) => items.map((item) => ({ text: item, src: 'ai' }));
  next.facts = [...(entry.facts || []), ...label(strings(out.facts, 5, 400))];

  // Real sentences come before sentences Gemini wrote. Gemini named the real ones that fit by number,
  // and each text is taken from the app's own list, so a real sentence is never reworded.
  const offered = candidates || sentenceCandidates(entry);
  const own = (entry.examples || []).filter((example) => example.src === 'you');
  let real;
  if (Array.isArray(out.realFits)) {
    const numbers = [...new Set(out.realFits.filter((n) => Number.isInteger(n) && n >= 1 && n <= offered.length))].sort((a, b) => a - b);
    real = numbers.map((n) => offered[n - 1]).slice(0, 3);
  } else {
    // No selection came back, so the real sentences stay as they were.
    real = (entry.examples || []).filter((example) => example.src !== 'you' && example.src !== 'ai');
  }
  const realExamples = real.map((item) => (item.cite ? { text: item.text, src: item.src, cite: item.cite, year: item.year || null } : { text: item.text, src: item.src }));
  // Gemini's own sentences only fill the list up to three.
  const written = label(strings(out.examples, 3, 300)).slice(0, Math.max(0, 3 - realExamples.length));
  next.examples = [...own, ...realExamples, ...written].slice(0, 10);
  next.quotes = [];
  next.lang = LANGS.includes(out.lang) ? out.lang : LANGS.includes(entry.lang) ? entry.lang : null;
  next.topic = TOPICS.includes(out.topic) ? out.topic : TOPICS.includes(entry.topic) ? entry.topic : null;
  next.confusables = strings(out.confusables, 5, 40);

  // Study material. Each list is used only where the entry has none of its own.
  const forms = formsOf(next).map(normalize);
  const drill = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [], ...(entry.drill || {}) };
  const fill = (key, items) => {
    if (!drill[key].length) drill[key] = items;
  };
  // A choice given twice would show as two identical buttons, so repeats are dropped.
  fill('wrongDefs', unique(strings(out.wrongMeanings, 6, 300)).filter((item) => normalize(item) !== normalize(next.sense.text)));
  fill('wrongWords', unique(strings(out.wrongWords, 6, 40)).filter((item) => !forms.includes(normalize(item))));
  const usableGap = (sentence) => Boolean(sentence) && sentence.split('____').length === 2 && !forms.some((form) => normalize(sentence).includes(form));
  // A real sentence becomes a gap sentence when it is short and has the word once. The gap is put at the
  // form the sentence itself uses ("loggias").
  const short = real.filter((item) => item.text.length <= 220);
  const realGaps = short.map((item) => blank(item.text, [item.word, ...formsOf(next)].filter(Boolean))).filter(usableGap).slice(0, 2);
  const writtenGaps = strings(out.gapSentences, 5, 300).map((sentence) => sentence.replace(/_{3,}/g, '____')).filter(usableGap);
  fill('blanks', [...realGaps, ...writtenGaps].slice(0, 4));
  fill('uses', (Array.isArray(out.uses) ? out.uses : [])
    .filter((use) => use && typeof use.text === 'string' && typeof use.ok === 'boolean' && typeof use.why === 'string')
    .map((use) => ({ text: cut(use.text, 300), ok: use.ok, why: cut(use.why, 300) }))
    .filter((use) => use.text && use.why)
    .slice(0, 6));
  fill('models', [...short.map((item) => item.text).slice(0, 2), ...strings(out.models, 3, 300)].slice(0, 3));
  next.drill = drill;

  const shows = out.picture && typeof out.picture.shows === 'string' ? cut(out.picture.shows, 200) : '';
  const link = out.picture && typeof out.picture.link === 'string' ? cut(out.picture.link, 240) : '';
  if (shows || link) next.pictureHint = { shows, link, src: 'ai' };

  next.made = { by: 'ai', at: now.toISOString(), model, tries };
  // A last check with the same rules the starting entries had to pass. An entry that fails is not used.
  return validate(next).length ? failed : next;
}
