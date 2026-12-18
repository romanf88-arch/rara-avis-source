// The request that asks Gemini for a full entry, and the code that checks its answer. No DOM, no Firebase.
//
// This request writes the meaning and what is known about the word. Its sentences (sentences.js) and its picture
// (pictures.js) are asked for afterward, because both have to fit the meaning this one settles.
// Gemini's answer is treated as untrusted text: each part is checked, and a part that fails is left out.
// Labels are set here, by code: what Gemini wrote is 'ai', and a Wiktionary origin it reworded is 'wiktionary+ai'.
import { TOPICS, LANGS, formsOf, validate } from '../core/entry.js';
import { normalize } from '../core/text.js';

const text = { type: 'string' };
const list = (items) => ({ type: 'array', items });

/** What a picture should show, how to find one, and the encyclopedia article whose picture may be the right one. */
export const PICTURE_PART = { type: 'object', properties: { shows: text, searches: list(text), article: text }, required: ['shows', 'searches', 'article'] };
export const PICTURE_RULES = 'shows says what one photograph or drawing should show to help the reader remember the word in this meaning (the thing itself; for a quality, something that plainly has it; for an abstract word, a scene or object that stands for it). searches gives three short search phrases that would find such a picture on Wikimedia Commons. Each names the thing in ordinary or scientific words ("rose arbor garden", "Ptilonorhynchus bower"), because the word alone often finds places and people with that name. article is the title of the English Wikipedia article about the thing itself in this meaning, or empty.';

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
    picture: PICTURE_PART,
    wrongMeanings: list(text),
    wrongWords: list(text),
    confusables: list(text),
  },
  required: [
    'known', 'head', 'forms', 'pos', 'lang', 'topic', 'meaning', 'literal', 'respell', 'ipa', 'origin', 'root', 'related',
    'facts', 'picture', 'wrongMeanings', 'wrongWords', 'confusables',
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

/** The request for one looked-up entry. `entry` is what the dictionaries returned. */
export function entryRequest(entry, { sentence, source } = {}) {
  const senses = [entry.sense && { pos: entry.pos, text: entry.sense.text, src: entry.sense.src }, ...(entry.otherSenses || [])]
    .filter((sense) => sense && sense.text && sense.src !== 'ai')
    .slice(0, 12)
    .map((sense) => `- ${sense.pos ? `(${sense.pos}) ` : ''}${cut(sense.text, 300)}`);
  const etymology = entry.origin && entry.origin.src === 'wiktionary' ? cut(entry.origin.text, 900) : '';
  const picked = Boolean(entry.sensePicked && entry.sense && entry.sense.text);
  const lines = [
    `Looked up: "${cut(entry.asLooked || entry.head, 80)}"`,
    sentence ? `The sentence where the reader met it: "${cut(sentence, 500)}"` : 'The reader gave no sentence.',
    source ? `Where the reader was reading: ${cut(source, 120)}` : '',
    '',
    senses.length ? `Senses found in free dictionaries (they may be incomplete or list another sense first):\n${senses.join('\n')}` : 'The free dictionaries had no meaning for it.',
    picked ? `The reader picked this sense as the one they read: ${cut(entry.sense.text, 300)}. Describe this sense.` : '',
    etymology ? `Etymology text from Wiktionary:\n${etymology}` : 'No etymology text was found.',
    entry.say && entry.say.ipa ? `IPA from a dictionary: ${entry.say.ipa}` : '',
    '',
    'Write these parts:',
    '- known: false only if you do not know this word or phrase and the dictionary text gives no meaning. Then leave the other parts empty.',
    '- head: the dictionary form. If the looked-up form is a plural or another inflected form, give the base form (rarae aves gives rara avis). Lower case unless it is a proper name.',
    '- forms: other spellings and inflected forms, including the looked-up form when it differs from head.',
    '- pos: the part of speech of the sense you describe.',
    `- meaning: ${picked ? 'the sense the reader picked' : 'the sense used in the reader\'s sentence, or the main sense when there is no sentence'}. One sentence of plain words, under 30 words. Do not use the word itself.`,
    '- literal: for a foreign phrase, the word-by-word translation. Otherwise empty.',
    '- respell: the pronunciation in plain respelling with the stressed syllable in capitals, like shuh-TOY-un-see. ipa: the pronunciation in IPA between slashes.',
    '- origin: one to three sentences on where the word comes from. If etymology text is given above, restate only what it says, in plain words. If none is given, write what you are sure of or leave it empty.',
    '- root: the source language and root word, like "Latin rete". related: up to three English words from the same root, each with a short gloss.',
    '- facts: three short, specific, true facts about the word or the thing it names.',
    `- picture: ${PICTURE_RULES}`,
    '- wrongMeanings: four believable but wrong meanings, in the same style and length as meaning. None of them is another real meaning of the word.',
    '- wrongWords: four real words or phrases that look or sound similar, or belong to the same field, and mean something else.',
    '- lang: the language English took the word from. topic: the one topic that fits best. Both come from the given lists.',
    '- confusables: English words often confused with this one. The list may be empty.',
  ];
  return { system: SYSTEM, user: lines.filter((line, i) => line !== '' || lines[i - 1] !== '').join('\n').slice(0, 10000), schema: ENTRY_SCHEMA };
}

const strings = (value, most, max) =>
  (Array.isArray(value) ? value : []).filter((item) => typeof item === 'string').map((item) => cut(item, max)).filter(Boolean).slice(0, most);
const unique = (items) => items.filter((item, i) => items.findIndex((other) => normalize(other) === normalize(item)) === i);

/** Gemini's picture part, cleaned: { shows, searches, article, src }, or null when it says nothing. Searches are short, at most three. */
export function readPictureHint(part) {
  if (!part || typeof part !== 'object') return null;
  const shows = typeof part.shows === 'string' ? cut(part.shows, 200) : '';
  const searches = (Array.isArray(part.searches) ? part.searches : [])
    .filter((phrase) => typeof phrase === 'string' && phrase.trim() && phrase.trim().length < 60).map((phrase) => phrase.trim()).slice(0, 3);
  const article = typeof part.article === 'string' ? cut(part.article, 80) : '';
  return shows || searches.length ? { shows, searches, article, src: 'ai' } : null;
}

/**
 * Put Gemini's answer into an entry. Returns a new entry.
 * A broken answer, an unknown word, or an empty meaning changes nothing except the count of tries.
 * What he wrote himself (src 'you') is never replaced.
 */
export function applyAi(entry, out, { now = new Date(), model = '' } = {}) {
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
    // Going back and forth between meanings must not list the same one twice, or the chosen one under "Other senses".
    next.otherSenses = [...old, ...(entry.otherSenses || [])]
      .filter((sense, i, all) => normalize(sense.text) !== normalize(meaning) && all.findIndex((other) => normalize(other.text) === normalize(sense.text)) === i);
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

  next.lang = LANGS.includes(out.lang) ? out.lang : LANGS.includes(entry.lang) ? entry.lang : null;
  next.topic = TOPICS.includes(out.topic) ? out.topic : TOPICS.includes(entry.topic) ? entry.topic : null;
  next.confusables = strings(out.confusables, 5, 40);

  // Wrong choices for study. Each list is used only where the entry has none of its own.
  const forms = formsOf(next).map(normalize);
  const drill = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [], ...(entry.drill || {}) };
  const fill = (key, items) => {
    if (!drill[key].length) drill[key] = items;
  };
  // A choice given twice would show as two identical buttons, so repeats are dropped.
  fill('wrongDefs', unique(strings(out.wrongMeanings, 6, 300)).filter((item) => normalize(item) !== normalize(next.sense.text)));
  fill('wrongWords', unique(strings(out.wrongWords, 6, 40)).filter((item) => !forms.includes(normalize(item))));
  next.drill = drill;

  const hint = readPictureHint(out.picture);
  if (hint) next.pictureHint = hint;

  next.made = { by: 'ai', at: now.toISOString(), model, tries };
  // A last check with the same rules the starting entries had to pass. An entry that fails is not used.
  return validate(next).length ? failed : next;
}
