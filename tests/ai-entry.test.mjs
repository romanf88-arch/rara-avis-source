import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryRequest, applyAi, pictureQueries, sentenceCandidates, ENTRY_SCHEMA } from '../src/ai/entry.js';
import { newEntry, validate, needsAi, stateOf, orderExamples, TOPICS, LANGS } from '../src/core/entry.js';

const now = new Date('2026-12-05T10:00:00.000Z');

/** A looked-up entry as stage 1 builds it: dictionary text only. */
function found(head = 'rarae aves', extra = {}) {
  const entry = newEntry({ head, asLooked: head, now });
  entry.sense = { text: 'plural of rara avis', src: 'wiktionary' };
  entry.pos = 'noun';
  entry.otherSenses = [{ pos: 'noun', text: 'A rare or unique person or thing.', src: 'wiktionary' }];
  entry.origin = { text: 'Borrowed from Latin rara avis ("rare bird"), from Juvenal.', src: 'wiktionary', firstUse: null, firstUseSrc: null };
  entry.say.ipa = '/ˌrɛərə ˈeɪvɪs/';
  entry.examples = [{ text: 'A dictionary example.', src: 'freedict' }];
  return { ...entry, ...extra };
}

const good = () => ({
  known: true,
  head: 'rara avis',
  forms: ['rarae aves', 'rara avises'],
  pos: 'noun phrase',
  lang: 'Latin',
  topic: 'language',
  meaning: 'a person or thing of a kind that is very seldom met',
  literal: 'rare bird',
  respell: 'RAIR-uh AY-vis',
  ipa: '/ˌrɛːrə ˈeɪvɪs/',
  origin: 'It is Latin for "rare bird". The Roman poet Juvenal used it for something almost never seen.',
  root: 'Latin rarus',
  related: [{ word: 'rarity', gloss: 'the state of being rare' }, { word: 'rara avis', gloss: 'itself' }],
  facts: ['Juvenal compared his rare bird to a black swan.', 'The plural is rarae aves.', 'Writers use it mostly for people.'],
  examples: ['An honest broker is a rara avis in that trade.', 'The shop was a rara avis: it sold only maps.', 'She was that rara avis, a critic who liked being wrong.'],
  picture: { shows: 'a black swan on water', searches: ['black swan Cygnus atratus', 'black swan swimming', 'x'.repeat(80)], link: 'Juvenal compared his rare bird to a black swan.' },
  wrongMeanings: ['a bird kept for its song', 'a person who travels alone', 'a mistake repeated from habit', 'a thing sold below its worth'],
  wrongWords: ['terra firma', 'rara terra', 'avis fidelis', 'vox populi'],
  gapSentences: ['A dentist who tells jokes well is a ____.', 'In that office a quiet afternoon was a ____.', 'He was a ____ among generals: he read poetry.'],
  uses: [
    { text: 'A plumber who arrives early is a rara avis.', ok: true, why: 'Such a plumber is seldom met.' },
    { text: 'The park was full of every rara avis you see daily.', ok: false, why: 'Something seen daily is not rare.' },
    { text: 'That bookshop is a rara avis.', ok: true, why: 'A shop of a seldom-met kind fits.' },
    { text: 'He paid the rara avis at the counter.', ok: false, why: 'It is not a fee.' },
  ],
  models: ['A quiet neighbor is a rara avis on this street.', 'The film is a rara avis, a sequel better than the first.'],
  confusables: [],
  realFits: [1],
});

test('the request carries the word, the sentence, and the dictionary text and no account data', () => {
  const request = entryRequest(found(), { sentence: 'Such men are rarae aves.', source: 'Trollope' });
  assert.ok(request.system.length > 50);
  for (const part of ['rarae aves', 'Such men are rarae aves.', 'Trollope', 'A rare or unique person or thing.', 'from Juvenal', '/ˌrɛərə ˈeɪvɪs/']) {
    assert.ok(request.user.includes(part), `the request should include: ${part}`);
  }
  assert.equal(request.schema, ENTRY_SCHEMA);
  assert.deepEqual(request.schema.properties.topic.enum, TOPICS);
  assert.deepEqual(request.schema.properties.lang.enum, LANGS);
  assert.deepEqual(Object.keys(request).sort(), ['schema', 'system', 'user']);
});

test('a request with no sentence says so and still asks', () => {
  const request = entryRequest(found(), {});
  assert.ok(request.user.includes('gave no sentence'));
});

test('a sense he picked is named as his choice', () => {
  const picked = entryRequest({ ...found(), sensePicked: true }, {});
  assert.ok(picked.user.includes('The reader picked this sense as the one they read: plural of rara avis'));
  assert.ok(!entryRequest(found(), {}).user.includes('The reader picked'));
});

test('a very long sentence is cut before it is sent', () => {
  const request = entryRequest(found(), { sentence: 'word '.repeat(400) });
  assert.ok(request.user.includes('word word word'));
  assert.ok(!request.user.includes('word '.repeat(120)), 'no more than 500 characters of the sentence are sent');
});

test('a corrected head keeps the looked-up form', () => {
  const out = applyAi(found(), good(), { now, model: 'm' });
  assert.equal(out.head, 'rara avis');
  assert.equal(out.asLooked, 'rarae aves');
  assert.ok(out.forms.includes('rarae aves'));
  assert.ok(!out.forms.includes('rara avis'));
  assert.equal(out.kind, 'phrase');
});

test('the AI meaning becomes the meaning and dictionary senses move to other senses', () => {
  const out = applyAi(found(), good(), { now, model: 'm' });
  assert.deepEqual(out.sense, { text: 'a person or thing of a kind that is very seldom met', src: 'ai' });
  assert.deepEqual(out.otherSenses.map((s) => s.text), ['plural of rara avis', 'A rare or unique person or thing.']);
  assert.equal(out.otherSenses[0].src, 'wiktionary');
  assert.equal(out.pos, 'noun phrase');
  assert.deepEqual(out.literal, { text: 'rare bird', src: 'ai' });
  assert.deepEqual(out.made, { by: 'ai', at: now.toISOString(), model: 'm', tries: 1 });
});

test('a reworded Wiktionary origin is labeled wiktionary+ai', () => {
  const out = applyAi(found(), good(), { now });
  assert.equal(out.origin.src, 'wiktionary+ai');
  assert.ok(out.origin.text.startsWith('It is Latin'));
});

test('an origin with no fetched text is labeled ai, and an empty one leaves the fetched text', () => {
  const none = applyAi(found('rarae aves', { origin: null }), good(), { now });
  assert.equal(none.origin.src, 'ai');
  const kept = applyAi(found(), { ...good(), origin: '' }, { now });
  assert.deepEqual(kept.origin, found().origin);
});

test('dictionary pronunciation is kept and AI pronunciation is marked', () => {
  const out = applyAi(found(), good(), { now });
  assert.equal(out.say.ipa, '/ˌrɛərə ˈeɪvɪs/');
  assert.equal(out.say.respell, 'RAIR-uh AY-vis');
  assert.equal(out.say.src, 'ai');
});

test('facts and examples are labeled ai and dictionary examples stay', () => {
  const entry = found('rarae aves', { examples: [{ text: 'Such rarae aves are seldom seen twice.', src: 'freedict' }] });
  const out = applyAi(entry, good(), { now });
  assert.equal(out.facts.length, 3);
  assert.ok(out.facts.every((fact) => fact.src === 'ai'));
  assert.deepEqual(out.examples.map((e) => e.src), ['freedict', 'ai', 'ai']);
  assert.equal(out.root, 'Latin rarus');
  assert.deepEqual(out.related, [{ word: 'rarity', gloss: 'the state of being rare' }]);
  assert.equal(out.lang, 'Latin');
  assert.equal(out.topic, 'language');
});

test('the applied entry passes validate and every exercise can be built', () => {
  const out = applyAi(found(), good(), { now });
  assert.deepEqual(validate(out), []);
  assert.equal(stateOf(out), 'complete');
  assert.equal(needsAi(out), false);
});

test('a gap sentence that shows the word, has no gap, or has two gaps is dropped', () => {
  const answer = good();
  answer.gapSentences = ['A rara avis is a ____.', 'No gap here.', 'Two ____ and ____.', 'She is a ___ at court.', 'A good one is a __________.'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.blanks, ['She is a ____ at court.', 'A good one is a ____.']);
  assert.deepEqual(validate(out), []);
});

test('a wrong meaning equal to the meaning and a wrong word equal to the word are dropped', () => {
  const answer = good();
  answer.wrongMeanings = ['A person or thing of a kind that is very seldom met.', 'a bird kept for its song', 7, null, ''];
  answer.wrongWords = ['Rara Avis', 'rarae aves', 'terra firma'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.wrongDefs, ['a bird kept for its song']);
  assert.deepEqual(out.drill.wrongWords, ['terra firma']);
});

test('a wrong choice given twice is kept once', () => {
  const answer = good();
  answer.wrongMeanings = ['a bird kept for its song', 'A bird kept for its song.', 'a person who travels alone', 'a thing sold below its worth'];
  answer.wrongWords = ['terra firma', 'Terra Firma', 'vox populi', 'avis fidelis'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.wrongDefs, ['a bird kept for its song', 'a person who travels alone', 'a thing sold below its worth']);
  assert.deepEqual(out.drill.wrongWords, ['terra firma', 'vox populi', 'avis fidelis']);
});

test('a use without a reason or a true-false mark is dropped', () => {
  const answer = good();
  answer.uses = [{ text: 'Fine.', ok: 'yes', why: 'x' }, { text: 'Fine.', ok: true }, { text: 'Kept.', ok: false, why: 'Because.' }, 'text'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.uses, [{ text: 'Kept.', ok: false, why: 'Because.' }]);
});

test('a topic or language outside the list is not used', () => {
  const out = applyAi(found(), { ...good(), topic: 'ornithology', lang: 'Klingon' }, { now });
  assert.equal(out.topic, null);
  assert.equal(out.lang, null);
});

test('markup in a text is kept as text and long texts are cut', () => {
  const out = applyAi(found(), { ...good(), meaning: '<img src=x onerror=alert(1)> a rare thing', facts: ['x'.repeat(2000)] }, { now });
  assert.equal(out.sense.text, '<img src=x onerror=alert(1)> a rare thing');
  assert.ok(out.facts[0].text.length <= 400);
});

test('his own meaning and his own origin are kept', () => {
  const mine = found('rarae aves', { sense: { text: 'my wording', src: 'you' }, origin: { text: 'my note', src: 'you', firstUse: null, firstUseSrc: null } });
  const out = applyAi(mine, good(), { now });
  assert.equal(out.sense.text, 'my wording');
  assert.equal(out.origin.text, 'my note');
  assert.equal(out.made.by, 'ai');
});

test('an unknown word, an empty meaning, and a broken answer each count a try and change nothing else', () => {
  const entry = found();
  for (const answer of [{ ...good(), known: false }, { ...good(), meaning: '   ' }, null, 'text', []]) {
    const out = applyAi(entry, answer, { now });
    assert.equal(out.made.by, 'free');
    assert.equal(out.made.tries, 1);
    assert.deepEqual(out.sense, entry.sense);
  }
  const third = applyAi({ ...entry, made: { ...entry.made, tries: 2 } }, null, { now });
  assert.equal(needsAi(third), false);
});

test('needsAi is true for a saved dictionary-only entry and false for a retired or seed entry', () => {
  assert.equal(needsAi(found()), true);
  assert.equal(needsAi({ ...found(), retired: true }), false);
  assert.equal(needsAi({ ...found(), made: { by: 'seed', at: '' } }), false);
});

test('picture searches are short, at most three, and never the over-long one', () => {
  assert.deepEqual(pictureQueries(good()), ['black swan Cygnus atratus', 'black swan swimming']);
  assert.deepEqual(pictureQueries({ picture: { searches: 'swan' } }), []);
  assert.deepEqual(pictureQueries(null), []);
  const out = applyAi(found(), good(), { now });
  assert.deepEqual(out.pictureHint, { shows: 'a black swan on water', link: 'Juvenal compared his rare bird to a black swan.', src: 'ai' });
});

// ---------- real sentences first ----------

const QUOTES = [
  { text: 'They ate under the loggia while the storm passed over the hills.', word: 'loggia', cite: 'D. Writer, Long Book, 2001', year: '2001' },
  { text: 'Mr Carrados was standing in the loggia of the Hotel Beverley when a not unfamiliar sound claimed his attention.', word: 'loggia', cite: 'Ernest Bramah, Max Carrados Mysteries, 1927', year: '1927' },
  { text: 'From loggia to loggia the two families shouted the news across the square.', word: 'loggia', cite: 'F. Writer, Two Houses, 1911', year: '1911' },
];
function loggia(extra = {}) {
  const entry = newEntry({ head: 'loggia', asLooked: 'loggia', now });
  entry.sense = { text: 'A roofed, open gallery, usually on an upper level.', src: 'wiktionary' };
  entry.quotes = QUOTES;
  entry.examples = [
    ...QUOTES.map((q) => ({ text: q.text, src: 'wiktionary', cite: q.cite, year: q.year })),
    { text: 'The loggia overlooks the garden.', src: 'freedict' },
    { text: 'My own sentence about a loggia.', src: 'you' },
  ];
  return { ...entry, ...extra };
}
const loggiaAnswer = (extra = {}) => ({
  ...good(), head: 'loggia', forms: ['loggias', 'loggie'], literal: '', meaning: 'a roofed gallery that is open to the air on one side',
  wrongWords: ['logia', 'lodge', 'loge', 'log'],
  gapSentences: ['The family ate on the ____ in summer.', 'A ____ ran along the upper floor.', 'Pigeons nested in the old ____.'],
  examples: ['An AI example one.', 'An AI example two.', 'An AI example three.'],
  models: ['An AI model one.', 'An AI model two.'],
  related: [], ...extra,
});

test('the real sentences offered to Gemini are the book quotations, then the dictionary examples', () => {
  const offered = sentenceCandidates(loggia());
  assert.deepEqual(offered.map((c) => c.src), ['wiktionary', 'wiktionary', 'wiktionary', 'freedict']);
  assert.equal(offered[0].cite, 'D. Writer, Long Book, 2001');
  assert.equal(offered[3].text, 'The loggia overlooks the garden.');
  assert.ok(!offered.some((c) => c.text.startsWith('My own')));
  assert.deepEqual(sentenceCandidates(newEntry({ head: 'x', now })), []);
});

test('the request lists the real sentences with numbers and credits, and asks which fit', () => {
  const request = entryRequest(loggia(), {});
  assert.ok(request.user.includes('1. "They ate under the loggia while the storm passed over the hills." (D. Writer, Long Book, 2001)'));
  assert.ok(request.user.includes('4. "The loggia overlooks the garden." (dictionary example)'));
  assert.ok(!request.user.includes('My own sentence'));
  assert.ok(request.user.includes('realFits'));
  assert.equal(request.schema.properties.realFits.items.type, 'integer');
  assert.ok(entryRequest(newEntry({ head: 'x', now }), {}).user.includes('No real sentences were found.'));
});

test('his own sentence comes first, then accepted real sentences with their credit, and Gemini fills up to three', () => {
  const out = applyAi(loggia(), loggiaAnswer({ realFits: [2, 1] }), { now });
  assert.deepEqual(out.examples, [
    { text: 'My own sentence about a loggia.', src: 'you' },
    { text: QUOTES[0].text, src: 'wiktionary', cite: 'D. Writer, Long Book, 2001', year: '2001' },
    { text: QUOTES[1].text, src: 'wiktionary', cite: 'Ernest Bramah, Max Carrados Mysteries, 1927', year: '1927' },
    { text: 'An AI example one.', src: 'ai' },
  ]);
  assert.deepEqual(validate(out), []);
  assert.deepEqual(out.quotes, []);
});

test('a real sentence that Gemini did not accept is dropped, and a number outside the list is ignored', () => {
  const out = applyAi(loggia(), loggiaAnswer({ realFits: [4, 9, 0, 'x', 4, 2.5] }), { now });
  assert.deepEqual(out.examples.map((e) => e.text), ['My own sentence about a loggia.', 'The loggia overlooks the garden.', 'An AI example one.', 'An AI example two.']);
  assert.deepEqual(out.examples[1], { text: 'The loggia overlooks the garden.', src: 'freedict' });
});

test('with three accepted real sentences no AI example is kept, and with none Gemini writes all three', () => {
  const three = applyAi(loggia(), loggiaAnswer({ realFits: [1, 2, 3, 4] }), { now });
  assert.deepEqual(three.examples.map((e) => e.src), ['you', 'wiktionary', 'wiktionary', 'wiktionary']);
  const none = applyAi(loggia(), loggiaAnswer({ realFits: [] }), { now });
  assert.deepEqual(none.examples.map((e) => e.src), ['you', 'ai', 'ai', 'ai']);
});

test('gap sentences and model sentences take accepted real sentences first', () => {
  const out = applyAi(loggia(), loggiaAnswer({ realFits: [1, 2, 3] }), { now });
  assert.equal(out.drill.blanks[0], 'They ate under the ____ while the storm passed over the hills.');
  assert.equal(out.drill.blanks[1], 'Mr Carrados was standing in the ____ of the Hotel Beverley when a not unfamiliar sound claimed his attention.');
  // The third real sentence has the word twice, so it cannot be a gap sentence.
  assert.equal(out.drill.blanks[2], 'The family ate on the ____ in summer.');
  assert.equal(out.drill.blanks.length, 4);
  assert.deepEqual(out.drill.models, [QUOTES[0].text, QUOTES[1].text, 'An AI model one.']);
  assert.deepEqual(validate(out), []);
});

test('a real sentence with an inflected form gets its gap at that form', () => {
  const entry = loggia({ quotes: [{ text: 'Both loggias were shuttered against the afternoon heat.', word: 'loggias', cite: 'G. Writer, Heat, 1990', year: '1990' }], examples: [] });
  const out = applyAi(entry, loggiaAnswer({ realFits: [1] }), { now });
  assert.equal(out.drill.blanks[0], 'Both ____ were shuttered against the afternoon heat.');
});

test('when the answer has no list of fitting sentences, the real sentences stay as they were', () => {
  const answer = loggiaAnswer();
  delete answer.realFits;
  const out = applyAi(loggia(), answer, { now });
  assert.deepEqual(out.examples.map((e) => e.src), ['you', 'wiktionary', 'wiktionary', 'wiktionary', 'freedict']);
  assert.equal(out.examples[1].cite, 'D. Writer, Long Book, 2001');
});

test('candidates passed in are used for the entry as it is after the wait', () => {
  const before = loggia();
  const offered = sentenceCandidates(before);
  const after = { ...before, quotes: undefined, examples: [...before.examples, { text: 'A sentence he added while Gemini was writing.', src: 'you' }] };
  const out = applyAi(after, loggiaAnswer({ realFits: [2] }), { now, candidates: offered });
  assert.deepEqual(out.examples.map((e) => e.text), ['My own sentence about a loggia.', 'A sentence he added while Gemini was writing.', QUOTES[1].text, 'An AI example one.', 'An AI example two.']);
});

test('examples are shown in order: his own, real with a credit, dictionary, AI', () => {
  const list = [{ text: 'a', src: 'ai' }, { text: 'b', src: 'freedict' }, { text: 'c', src: 'wiktionary', cite: 'X, Y, 1900' }, { text: 'd', src: 'you' }, { text: 'e', src: 'ai' }];
  assert.deepEqual(orderExamples(list).map((e) => e.text), ['d', 'c', 'b', 'a', 'e']);
  assert.deepEqual(orderExamples(undefined), []);
});

test('a dictionary example that does not use the word is not offered as a real sentence', () => {
  const entry = loggia({ quotes: [], forms: ['loggias'] });
  entry.examples = [
    { text: 'Typically refers to a covered gallery, e.g.: the upper floor of a palace.', src: 'freedict' },
    { text: 'Both loggias face the sea.', src: 'freedict' },
    { text: 'The loggia overlooks the garden.', src: 'freedict' },
  ];
  assert.deepEqual(sentenceCandidates(entry).map((c) => c.text), ['Both loggias face the sea.', 'The loggia overlooks the garden.']);
});
