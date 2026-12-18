// The sentences for one word. Some once used a different meaning from the chosen one, and some only restated the
// definition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newEntry, validate, stateOf } from '../src/core/entry.js';
import {
  SENTENCES_VERSION, needsSentences, sentenceCandidates, sentencesRequest, readSentences, tellsMeaning,
  reviewRequest, readReview, writeSentences,
} from '../src/ai/sentences.js';

const now = new Date('2026-12-16T10:00:00.000Z');

const QUOTES = [
  { text: 'They ate under the loggia while the storm passed over the hills.', word: 'loggia', cite: 'D. Writer, Long Book, 2001', year: '2001' },
  { text: 'Mr Carrados was standing in the loggia of the Hotel Beverley when a not unfamiliar sound claimed his attention.', word: 'loggia', cite: 'Ernest Bramah, Max Carrados Mysteries, 1927', year: '1927' },
  { text: 'From loggia to loggia the two families shouted the news across the square.', word: 'loggia', cite: 'F. Writer, Two Houses, 1911', year: '1911' },
];

/** An entry whose meaning Gemini has written and whose sentences are still to come. */
function loggia(extra = {}) {
  const entry = newEntry({ head: 'loggia', asLooked: 'loggia', now });
  return {
    ...entry, forms: ['loggias', 'loggie'], pos: 'noun', savedAt: now.toISOString(),
    sense: { text: 'a roofed gallery that is open to the air on one side', src: 'ai' },
    quotes: QUOTES,
    examples: [{ text: 'The loggia overlooks the garden.', src: 'freedict' }, { text: 'My own sentence about a loggia.', src: 'you' }],
    drill: { wrongDefs: ['a', 'b', 'c'], wrongWords: ['logia', 'lodge', 'loge'], blanks: [], uses: [], models: [] },
    made: { by: 'ai', at: now.toISOString(), model: 'm', tries: 1 },
    ...extra,
  };
}

const answer = (extra = {}) => ({
  realFits: [1, 2],
  examples: ['She left her wet boots in the loggia and went up without a word.', 'Two waiters carried the long table out to the loggia before noon.', 'The tour ended in a loggia where swallows had nested since spring.'],
  gapSentences: ['The family took its coffee in the ____ until October.', 'Someone had strung laundry across the ____ again.', 'A cold wind came through the ____ and put out both lamps.'],
  uses: [
    { text: 'He swept the loggia before the guests came down.', ok: true, why: 'A gallery can be swept.' },
    { text: 'They rested in the shade of the loggia.', ok: true, why: 'A roofed gallery gives shade.' },
    { text: 'She poured the loggia into a glass.', ok: false, why: 'A gallery cannot be poured.' },
    { text: 'The loggia galloped across the field.', ok: false, why: 'A gallery does not move.' },
  ],
  ...extra,
});

/** A stand-in for Gemini: answers the writing requests from `written` in turn and approves every sentence. */
function tools({ written = [answer()], review, ...rest } = {}) {
  const asked = [];
  let n = 0;
  const approve = (request) => {
    const all = [...request.user.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }));
    const wrong = /poured the loggia|galloped/;
    return { rightSense: all.filter((s) => !wrong.test(s.text)).map((s) => s.n), givesMeaning: [], awkward: [] };
  };
  return {
    asked,
    now: () => now,
    ask: async (kind, request) => {
      asked.push({ kind, request });
      if (kind === 'review') return review ? review(request, approve(request)) : approve(request);
      const out = written[Math.min(n, written.length - 1)];
      n += 1;
      return out;
    },
    ...rest,
  };
}

// ---------- which words need them ----------

test('a word with a written meaning needs sentences until this version of them is in', () => {
  assert.equal(needsSentences(loggia()), true);
  assert.equal(needsSentences(loggia({ sentences: { v: SENTENCES_VERSION } })), false);
  assert.equal(needsSentences(loggia({ sentences: { v: SENTENCES_VERSION - 1 } })), true);
  assert.equal(needsSentences(loggia({ made: { by: 'seed', at: '' } })), true, 'the first ten words have older sentences');
  assert.equal(needsSentences(loggia({ made: { by: 'free', at: '' } })), false, 'its meaning comes first');
  assert.equal(needsSentences(loggia({ retired: true })), false);
  assert.equal(needsSentences(loggia({ sense: null })), false);
  assert.equal(needsSentences(loggia({ sentences: { v: 0, tries: 3 } })), false, 'it is left alone after three failed tries');
});

// ---------- the request ----------

test('the real sentences offered are the book quotations, then the dictionary examples, and never his own or AI ones', () => {
  const offered = sentenceCandidates(loggia());
  assert.deepEqual(offered.map((c) => c.src), ['wiktionary', 'wiktionary', 'wiktionary', 'freedict']);
  assert.equal(offered[0].cite, 'D. Writer, Long Book, 2001');
  assert.equal(offered[3].text, 'The loggia overlooks the garden.');
  assert.deepEqual(sentenceCandidates(newEntry({ head: 'x', now })), []);
});

test('a quotation already among the examples is offered again, once', () => {
  const kept = { text: QUOTES[0].text, src: 'wiktionary', cite: QUOTES[0].cite, year: '2001' };
  const older = { text: 'An older loggia stood by the river, shuttered.', src: 'wiktionary', cite: 'X, Y, 1900', year: '1900' };
  const offered = sentenceCandidates(loggia({ examples: [kept, older] }));
  assert.equal(offered.filter((c) => c.text === kept.text).length, 1);
  assert.ok(offered.some((c) => c.text === older.text && c.cite === 'X, Y, 1900'));
});

test('a dictionary example that does not use the word is not offered', () => {
  const entry = loggia({ quotes: [], examples: [
    { text: 'Typically refers to a covered gallery, e.g.: the upper floor of a palace.', src: 'freedict' },
    { text: 'Both loggias face the sea.', src: 'freedict' },
  ] });
  assert.deepEqual(sentenceCandidates(entry).map((c) => c.text), ['Both loggias face the sea.']);
});

test('the request fixes the meaning and the part of speech, and lists the real sentences by number', () => {
  const request = sentencesRequest(loggia(), sentenceCandidates(loggia()));
  assert.ok(request.user.includes('Part of speech: noun'));
  assert.ok(request.user.includes('Meaning: a roofed gallery that is open to the air on one side'));
  assert.ok(request.user.includes('1. "They ate under the loggia while the storm passed over the hills." (D. Writer, Long Book, 2001)'));
  assert.ok(request.user.includes('4. "The loggia overlooks the garden." (dictionary example)'));
  assert.ok(!request.user.includes('My own sentence'));
  assert.equal(request.schema.properties.realFits.items.type, 'integer');
});

test('a second request says what was wrong with the sentences refused the first time', () => {
  const request = sentencesRequest(loggia(), [], { refused: [{ text: 'A loggia is a roofed gallery.', why: 'it tells the reader the meaning' }] });
  assert.ok(request.user.includes('A loggia is a roofed gallery.'));
  assert.ok(request.user.includes('it tells the reader the meaning'));
});

// ---------- sentences that restate the definition ----------

test('a sentence that defines the word is found without asking Gemini', () => {
  const corymb = { head: 'corymb', forms: ['corymbs'], sense: { text: 'a flat-topped flower cluster whose outer flowers open first' } };
  for (const bad of [
    'A corymb is a kind of inflorescence.',
    'Corymbs are the clusters you see on a hawthorn.',
    'He drew a corymb, a cluster with a level top, on the board.',
    'The corymb, which is a cluster, opened in May.',
    'The plant has a flower cluster with a flat top, or corymb.',
    'The outer flowers of the corymb open before the rest of the cluster.',
  ]) assert.equal(tellsMeaning(bad, corymb), true, bad);
  for (const good of [
    'Bees worked over each white corymb until the light went.',
    'By June the corymbs had browned, and the hedge smelled of rain.',
    'The corymb was crushed when the gate swung back.',
  ]) assert.equal(tellsMeaning(good, corymb), false, good);
});

test('what Gemini wrote is cleaned: no gap shown twice, no word left in a gap sentence, no definitions', () => {
  const read = readSentences(answer({
    examples: ['A loggia is a roofed gallery.', 'She left her wet boots in the loggia.', 'A sentence without the word.', 7],
    gapSentences: ['A loggia is a ____.', 'No gap here.', 'Two ____ and ____.', 'We ate in the ___ all summer.'],
    uses: [{ text: 'He swept the loggia.', ok: 'yes', why: 'x' }, { text: 'He swept the loggia.', ok: true }, { text: 'She poured the loggia out.', ok: false, why: 'Because.' }],
  }), loggia());
  assert.deepEqual(read.examples, ['She left her wet boots in the loggia.']);
  assert.deepEqual(read.blanks, ['We ate in the ____ all summer.']);
  assert.deepEqual(read.uses, [{ text: 'She poured the loggia out.', ok: false, why: 'Because.' }]);
  assert.deepEqual(read.refused.map((r) => r.text), ['A loggia is a roofed gallery.']);
  assert.equal(readSentences(null, loggia()), null);
  assert.equal(readSentences('text', loggia()), null);
});

// ---------- the second look ----------

test('the review shows each sentence with the word in its gap and asks about this meaning only', () => {
  const request = reviewRequest(loggia(), ['We ate in the ____ all summer.', 'He swept the loggia.']);
  assert.ok(request.user.includes('1. We ate in the loggia all summer.'));
  assert.ok(request.user.includes('2. He swept the loggia.'));
  assert.ok(request.user.includes('a roofed gallery that is open to the air on one side'));
  assert.deepEqual(request.schema.required, ['rightSense', 'otherMeaning', 'givesMeaning', 'awkward']);
});

test('a review answer keeps only real sentence numbers, and a broken one is no review', () => {
  assert.deepEqual(readReview({ rightSense: [1, 2, 2, 9, 'x'], givesMeaning: [2], awkward: [] }, 3), { rightSense: [1, 2], otherMeaning: [], givesMeaning: [2], awkward: [] });
  assert.deepEqual(readReview({ rightSense: ['1', '3'], otherMeaning: ['2'] }, 3).rightSense, [1, 3], 'numbers written as text count');
  assert.equal(readReview({ givesMeaning: [1] }, 3), null);
  assert.equal(readReview(null, 3), null);
});

// ---------- the whole step ----------

test('his own sentence comes first, then accepted real ones with their credit, and written ones fill up to three', async () => {
  const t = tools();
  const { entry, done, failed } = await writeSentences(loggia(), t);
  assert.equal(done, true);
  assert.equal(failed, false);
  assert.deepEqual(entry.examples, [
    { text: 'My own sentence about a loggia.', src: 'you' },
    { text: QUOTES[0].text, src: 'wiktionary', cite: 'D. Writer, Long Book, 2001', year: '2001' },
    { text: QUOTES[1].text, src: 'wiktionary', cite: 'Ernest Bramah, Max Carrados Mysteries, 1927', year: '1927' },
    { text: answer().examples[0], src: 'ai' },
  ]);
  assert.equal(entry.drill.blanks[0], 'They ate under the ____ while the storm passed over the hills.');
  assert.equal(entry.drill.blanks.length, 4);
  assert.equal(entry.drill.models[0], QUOTES[0].text);
  assert.equal(entry.drill.uses.length, 4);
  assert.deepEqual(entry.drill.wrongDefs, ['a', 'b', 'c'], 'the wrong meanings stay');
  assert.equal(entry.sentences.v, SENTENCES_VERSION);
  assert.deepEqual(entry.quotes, []);
  assert.deepEqual(validate(entry), []);
  assert.equal(stateOf(entry), 'complete');
  assert.deepEqual(t.asked.map((a) => a.kind), ['sentences', 'review']);
});

test('the meaning he has been studying is not changed', async () => {
  const before = loggia();
  const { entry } = await writeSentences(before, tools());
  assert.deepEqual(entry.sense, before.sense);
  assert.equal(entry.pos, before.pos);
});

test('older sentences are replaced, and his own stay', async () => {
  const old = loggia({
    examples: [{ text: 'A loggia is a gallery.', src: 'ai' }, { text: 'Mine, about a loggia.', src: 'you' }],
    drill: { wrongDefs: ['a', 'b', 'c'], wrongWords: ['d', 'e', 'f'], blanks: ['A ____ is a gallery.'], uses: [{ text: 'Old.', ok: true, why: 'Old.' }], models: ['Old model.'] },
  });
  const { entry } = await writeSentences(old, tools());
  const text = JSON.stringify([entry.examples, entry.drill]);
  assert.ok(!text.includes('is a gallery') && !text.includes('Old'));
  assert.equal(entry.examples[0].text, 'Mine, about a loggia.');
});

test('a sentence the review finds in another sense, giving the meaning, or awkward is not used', async () => {
  const bad = { [QUOTES[1].text]: 'sense', [answer().examples[0]]: 'gives', 'Someone had strung laundry across the loggia again.': 'awkward' };
  const review = (request, all) => {
    const numberOf = (text) => Number((request.user.split('\n').find((line) => line.endsWith(`. ${text}`)) || '').split('.')[0]);
    const of = (why) => Object.keys(bad).filter((text) => bad[text] === why).map(numberOf).filter(Boolean);
    return { rightSense: all.rightSense.filter((n) => !of('sense').includes(n)), givesMeaning: of('gives'), awkward: of('awkward') };
  };
  const { entry } = await writeSentences(loggia(), tools({ review }));
  const text = JSON.stringify([entry.examples, entry.drill]);
  assert.ok(!text.includes('Carrados'));
  assert.ok(!text.includes('wet boots'));
  assert.ok(!text.includes('strung laundry'));
});

test('a use marked wrong that is in fact right is dropped, and so is one marked right that is wrong', async () => {
  const review = (request, all) => {
    const line = (part) => Number(request.user.split('\n').find((l) => l.includes(part)).split('.')[0]);
    return { ...all, rightSense: [...all.rightSense.filter((n) => n !== line('swept')), line('galloped')] };
  };
  const { entry } = await writeSentences(loggia(), tools({ review }));
  assert.deepEqual(entry.drill.uses.map((u) => u.text), ['They rested in the shade of the loggia.', 'She poured the loggia into a glass.']);
});

test('a use marked wrong that only uses another real meaning of the word is dropped', async () => {
  const review = (request, all) => ({ ...all, otherMeaning: [Number(request.user.split('\n').find((l) => l.includes('galloped')).split('.')[0])] });
  const { entry } = await writeSentences(loggia(), tools({ review }));
  assert.deepEqual(entry.drill.uses.filter((u) => !u.ok).map((u) => u.text), ['She poured the loggia into a glass.']);
});

test('real sentence numbers written as text count', () => {
  assert.deepEqual(readSentences(answer({ realFits: ['2', 1, 'x'] }), loggia()).realFits, [2, 1]);
});

test('when too few sentences pass, Gemini is asked once more and told what was wrong', async () => {
  const poor = answer({ realFits: [], examples: ['A loggia is a roofed gallery.'], gapSentences: [] });
  const t = tools({ written: [poor, answer({ realFits: [] })] });
  const { entry } = await writeSentences(loggia(), t);
  assert.deepEqual(t.asked.map((a) => a.kind), ['sentences', 'review', 'sentences', 'review']);
  assert.ok(t.asked[2].request.user.includes('A loggia is a roofed gallery.'));
  assert.equal(entry.examples.filter((e) => e.src === 'ai').length, 3);
  const still = tools({ written: [poor] });
  const out = await writeSentences(loggia(), still);
  assert.equal(still.asked.length, 4, 'no third round');
  assert.equal(out.done, true);
  assert.equal(out.entry.sentences.v, SENTENCES_VERSION);
  assert.deepEqual(out.entry.drill.blanks, [], 'no sentence is better than a bad one');
});

test('a request that does not get through changes nothing', async () => {
  for (const at of ['sentences', 'review']) {
    const t = tools();
    const ask = t.ask;
    t.ask = async (kind, request) => { if (kind === at) throw new Error('offline'); return ask(kind, request); };
    const before = loggia();
    const out = await writeSentences(before, t);
    assert.equal(out.failed, true);
    assert.deepEqual(out.entry, before);
  }
});

test('an unusable answer counts a try and leaves the sentences as they were', async () => {
  const out = await writeSentences(loggia(), tools({ written: ['nothing'] }));
  assert.equal(out.done, false);
  assert.equal(out.failed, false);
  assert.equal(out.entry.sentences.tries, 1);
  assert.deepEqual(out.entry.examples, loggia().examples);
});

test('quotations are fetched when the entry has none left, and a failed fetch stops nothing', async () => {
  const heads = [];
  const t = tools({ findQuotes: async (head) => { heads.push(head); return QUOTES; } });
  const { entry } = await writeSentences(loggia({ quotes: [], examples: [] }), t);
  assert.deepEqual(heads, ['loggia']);
  assert.equal(entry.examples[0].cite, QUOTES[0].cite);
  const offline = await writeSentences(loggia({ quotes: undefined, examples: [] }), tools({ findQuotes: async () => { throw new Error('offline'); } }));
  assert.equal(offline.done, true);
});

test('the sentences go into the newest copy of the entry, and a deleted entry stays deleted', async () => {
  const later = { ...loggia(), level: 3, reviews: 5, examples: [{ text: 'He added this about a loggia meanwhile.', src: 'you' }] };
  const { entry } = await writeSentences(loggia(), tools({ latest: async () => later }));
  assert.equal(entry.level, 3);
  assert.equal(entry.examples[0].text, 'He added this about a loggia meanwhile.');
  const gone = await writeSentences(loggia(), tools({ latest: async () => null }));
  assert.equal(gone.entry, null);
});

test('sentences written for a meaning he changed meanwhile are thrown away', async () => {
  const changed = { ...loggia(), sense: { text: 'a sign in logic', src: 'you' } };
  const out = await writeSentences(loggia(), tools({ latest: async () => changed }));
  assert.equal(out.done, false);
  assert.deepEqual(out.entry, changed);
});

test('a meaning he changes in the very same entry object, as the edit form does, is noticed', async () => {
  const entry = loggia();
  const t = tools({ latest: async () => entry });
  const ask = t.ask;
  t.ask = async (kind, request) => { entry.sense = { text: 'a sign in logic', src: 'you' }; return ask(kind, request); };
  const out = await writeSentences(entry, t);
  assert.equal(out.done, false);
  assert.equal(out.entry.sentences, undefined);
});

test('when nothing at all passes, the old sentences stay and a try is counted', async () => {
  const old = loggia({ drill: { wrongDefs: [], wrongWords: [], blanks: ['The ____ was cold.'], uses: [], models: [] } });
  const out = await writeSentences(old, tools({ review: () => ({ rightSense: [], givesMeaning: [], awkward: [] }), written: [answer({ uses: [] })] }));
  assert.equal(out.done, false);
  assert.equal(out.entry.sentences.tries, 1);
  assert.deepEqual(out.entry.drill.blanks, ['The ____ was cold.']);
  assert.deepEqual(out.entry.examples, old.examples);
});

test('all his own sentences are kept, however many there are', async () => {
  const mine = Array.from({ length: 12 }, (_, i) => ({ text: `My loggia sentence ${i}.`, src: 'you' }));
  const { entry } = await writeSentences(loggia({ examples: mine }), tools());
  assert.equal(entry.examples.filter((e) => e.src === 'you').length, 12);
  assert.equal(entry.examples.length, 15);
});
