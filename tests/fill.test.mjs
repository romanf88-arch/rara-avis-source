import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complete, fillNext } from '../src/ai/fill.js';
import { newEntry } from '../src/core/entry.js';

const now = () => new Date('2026-12-05T10:00:00.000Z');

function saved(head, savedAt, extra = {}) {
  const entry = newEntry({ head, asLooked: head, now: now() });
  entry.sense = { text: `dictionary meaning of ${head}`, src: 'wiktionary' };
  return { ...entry, savedAt, ...extra };
}

const answer = (head) => ({
  known: true, head, forms: [], pos: 'noun', lang: 'Latin', topic: 'nature',
  meaning: `the plain meaning written for this test`, literal: '', respell: 'TEST', ipa: '/test/', origin: '', root: '', related: [],
  facts: ['One fact.', 'Two facts.', 'Three facts.'], examples: ['An example.'],
  picture: { shows: 'a heron', searches: ['no results phrase', 'grey heron'], link: 'A heron stands still.' },
  wrongMeanings: ['wrong one', 'wrong two', 'wrong three'], wrongWords: ['alpha', 'beta', 'gamma'],
  gapSentences: ['It was a ____ day.'], uses: [{ text: 'A use.', ok: true, why: 'It fits.' }], models: ['A model.'], confusables: [],
});

const picture = (name) => ({ thumb: `https://upload.wikimedia.org/${name}.jpg`, alt: '', caption: '', credit: 'A', license: 'CC0', page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, src: 'commons' });

function tools(overrides = {}) {
  const calls = { asked: [], searched: [], saved: [] };
  return {
    calls,
    canAsk: () => true,
    ask: async (kind, request) => { calls.asked.push({ kind, request }); return answer('heronry'); },
    findPictures: async (phrase) => { calls.searched.push(phrase); return phrase === 'grey heron' ? [picture('heron1'), picture('heron2')] : []; },
    save: async (entry) => { calls.saved.push(entry); },
    now,
    model: 'm',
    ...overrides,
  };
}

test('it completes the oldest entry that needs it and saves it', async () => {
  const t = tools();
  const entries = [saved('newer', '2026-12-04T10:00:00.000Z'), saved('older', '2026-12-03T10:00:00.000Z'), saved('seeded', '2026-12-01T10:00:00.000Z', { made: { by: 'seed', at: '' } })];
  const result = await fillNext({ entries, ...t });
  assert.equal(result.done, true);
  assert.equal(t.calls.asked.length, 1);
  assert.equal(t.calls.asked[0].kind, 'entry');
  assert.ok(t.calls.asked[0].request.user.includes('"older"'));
  assert.equal(t.calls.saved.length, 1);
  assert.equal(t.calls.saved[0].id, 'older');
  assert.equal(t.calls.saved[0].made.by, 'ai');
  assert.equal(t.calls.saved[0].sense.src, 'ai');
});

test('his own word is written before a listed word, even one saved earlier', async () => {
  const t = tools();
  const entries = [saved('listed', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1 }), saved('mine', '2026-12-04T10:00:00.000Z')];
  await fillNext({ entries, ...t });
  assert.equal(t.calls.saved[0].id, 'mine');
});

test('a listed word is not written when its share of the day is used', async () => {
  const t = tools({ canAsk: (kind) => kind !== 'list' });
  const entries = [saved('listed', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1 })];
  assert.equal(await fillNext({ entries, ...t }), null);
  assert.equal(t.calls.asked.length, 0);
});

test('a listed word is written when the list may still ask', async () => {
  const asked = [];
  const t = tools({ canAsk: (kind) => { asked.push(kind); return true; } });
  const entries = [saved('listed', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1 })];
  const result = await fillNext({ entries, ...t });
  assert.equal(result.done, true);
  assert.ok(asked.includes('list'));
});

test('a listed word that Gemini writes as another saved word is removed, not saved', async () => {
  const removed = [];
  const t = tools({ remove: async (id) => { removed.push(id); } });
  const listed = saved('heronries', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1 });
  const mine = saved('heronry', '2026-12-02T10:00:00.000Z', { made: { by: 'ai', at: '' } });
  const result = await fillNext({ entries: [listed, mine], ...t, latest: async (id) => (id === listed.id ? listed : mine) });
  assert.deepEqual(removed, [listed.id]);
  assert.deepEqual(t.calls.saved, []);
  assert.equal(result.entry, null);
});

test('his own word is saved even when Gemini writes it as another saved word', async () => {
  const removed = [];
  const t = tools({ remove: async (id) => { removed.push(id); } });
  const word = saved('heronries', '2026-12-01T10:00:00.000Z');
  const other = saved('heronry', '2026-12-02T10:00:00.000Z', { made: { by: 'ai', at: '' } });
  await fillNext({ entries: [word, other], ...t, latest: async (id) => (id === word.id ? word : other) });
  assert.deepEqual(removed, []);
  assert.equal(t.calls.saved.length, 1);
});

test('the picture comes from the first search that finds one', async () => {
  const t = tools();
  const result = await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { picture: picture('old'), pictureChoices: [picture('old')] }), t);
  assert.deepEqual(t.calls.searched, ['no results phrase', 'grey heron']);
  assert.equal(result.entry.picture.page, 'https://commons.wikimedia.org/wiki/File:heron1.jpg');
  assert.equal(result.entry.picture.alt, 'A picture chosen to show a heron');
  assert.deepEqual(result.entry.pictureChoices.map((p) => p.page.split(':').pop()), ['heron1.jpg', 'heron2.jpg', 'old.jpg']);
});

test('a picture he picked or took himself is kept and nothing is searched', async () => {
  for (const mine of [{ ...picture('mine'), picked: true }, { ...picture('photo'), src: 'you' }]) {
    const t = tools();
    const result = await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { picture: mine }), t);
    assert.deepEqual(t.calls.searched, []);
    assert.deepEqual(result.entry.picture, mine);
    assert.equal(result.entry.made.by, 'ai');
  }
});

test('a failed request changes nothing and counts no try', async () => {
  const t = tools({ ask: async () => { throw Object.assign(new Error('offline'), { unavailable: true }); } });
  const entries = [saved('heronry', '2026-12-03T10:00:00.000Z')];
  const result = await fillNext({ entries, ...t });
  assert.equal(result.done, false);
  assert.deepEqual(t.calls.saved, []);
  assert.equal(result.entry.made.tries, undefined);
});

test('an unusable answer counts a try, and after three the entry is left alone', async () => {
  const t = tools({ ask: async () => ({ known: false }) });
  let entries = [saved('heronry', '2026-12-03T10:00:00.000Z')];
  for (let i = 1; i <= 3; i += 1) {
    const result = await fillNext({ entries, ...t });
    assert.equal(result.entry.made.tries, i);
    entries = [result.entry];
  }
  assert.equal(await fillNext({ entries, ...t }), null);
  assert.equal(t.calls.saved.length, 3);
});

test('it does nothing when asking is not allowed', async () => {
  const t = tools({ canAsk: () => false });
  assert.equal(await fillNext({ entries: [saved('heronry', '2026-12-03T10:00:00.000Z')], ...t }), null);
  assert.deepEqual(t.calls.asked, []);
});

test('the answer is applied to the latest copy of the entry, and a deleted entry is dropped', async () => {
  const first = saved('heronry', '2026-12-03T10:00:00.000Z');
  const studied = { ...first, level: 2, reviews: 3 };
  const t = tools({ latest: async () => studied });
  const result = await complete(first, t);
  assert.equal(result.entry.level, 2);
  assert.equal(result.entry.reviews, 3);
  assert.equal(result.entry.made.by, 'ai');
  const gone = await complete(first, tools({ latest: async () => null }));
  assert.equal(gone.entry, null);
  assert.equal(gone.done, false);
});

test('the sentence he saved with the word goes into the request', async () => {
  const t = tools();
  await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { seen: { sentence: 'The heronry was loud at dusk.', source: 'A field guide' } }), t);
  assert.ok(t.calls.asked[0].request.user.includes('The heronry was loud at dusk.'));
  assert.ok(t.calls.asked[0].request.user.includes('A field guide'));
});

test('the latest copy is read after the picture search, because he may save the word during it', async () => {
  const order = [];
  const first = saved('heronry', null);
  const stored = { ...first, id: 'heronry-2', savedAt: '2026-12-05T10:00:05.000Z', level: 0 };
  const t = tools({
    findPictures: async (phrase) => { order.push(`search ${phrase}`); return phrase === 'grey heron' ? [picture('heron1')] : []; },
    latest: async () => { order.push('latest'); return stored; },
  });
  const result = await complete(first, t);
  assert.deepEqual(order, ['search no results phrase', 'search grey heron', 'latest']);
  assert.equal(result.entry.id, 'heronry-2');
  assert.equal(result.entry.savedAt, '2026-12-05T10:00:05.000Z');
  assert.equal(result.entry.picture.page, 'https://commons.wikimedia.org/wiki/File:heron1.jpg');
});

test('a failed request is reported as failed, and an unusable answer is not', async () => {
  const offline = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), tools({ ask: async () => { throw new Error('offline'); } }));
  assert.equal(offline.failed, true);
  const unusable = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), tools({ ask: async () => ({ known: false }) }));
  assert.equal(unusable.failed, false);
  assert.equal(unusable.done, false);
  const fine = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), tools());
  assert.equal(fine.failed, false);
});

test('quotations are fetched for an entry saved before real sentences existed, and offered to Gemini', async () => {
  const asked = [];
  const t = tools({ findQuotes: async (head) => { asked.push(head); return [{ text: 'The heronry was loud at dusk and louder at dawn.', word: 'heronry', cite: 'A. Writer, Birds, 1950', year: '1950' }]; } });
  const result = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), t);
  assert.deepEqual(asked, ['heronry']);
  assert.ok(t.calls.asked[0].request.user.includes('1. "The heronry was loud at dusk and louder at dawn." (A. Writer, Birds, 1950)'));
  assert.deepEqual(result.entry.quotes, []);
});

test('quotations are not fetched again for an entry that already has its list', async () => {
  const asked = [];
  const t = tools({ findQuotes: async (head) => { asked.push(head); return []; } });
  await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { quotes: [] }), t);
  assert.deepEqual(asked, []);
});

test('a failed quotation search does not stop the entry from being written', async () => {
  const t = tools({ findQuotes: async () => { throw new Error('offline'); } });
  const result = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), t);
  assert.equal(result.done, true);
});

test('an accepted real sentence fetched for an old entry is kept as an example', async () => {
  const quote = { text: 'The heronry was loud at dusk and louder at dawn.', word: 'heronry', cite: 'A. Writer, Birds, 1950', year: '1950' };
  const t = tools({ findQuotes: async () => [quote], ask: async () => ({ ...answer('heronry'), realFits: [1] }) });
  const result = await complete(saved('heronry', '2026-12-03T10:00:00.000Z'), t);
  assert.deepEqual(result.entry.examples[0], { text: quote.text, src: 'wiktionary', cite: quote.cite, year: '1950' });
  assert.equal(result.entry.drill.blanks[0], 'The ____ was loud at dusk and louder at dawn.');
});
