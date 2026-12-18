import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complete, fillNext, nextStep } from '../src/ai/fill.js';
import { SENTENCES_VERSION } from '../src/ai/sentences.js';
import { PICTURES_VERSION } from '../src/ai/pictures.js';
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
  facts: ['One fact.', 'Two facts.', 'Three facts.'],
  picture: { shows: 'a heron', searches: ['no results phrase', 'grey heron'], article: '' },
  wrongMeanings: ['wrong one', 'wrong two', 'wrong three'], wrongWords: ['alpha', 'beta', 'gamma'],
  confusables: [],
});

const sentences = {
  realFits: [], examples: ['Rooks mobbed the heronry at noon.', 'They closed the path by the heronry.', 'Fog hid the heronry from the road.'],
  gapSentences: ['The ____ fell silent after the shot.', 'We counted nests in the ____.', 'The old ____ stood empty that spring.'],
  uses: [{ text: 'A fox circled the heronry.', ok: true, why: 'It fits.' }],
};
const picture = (name) => ({ thumb: `https://upload.wikimedia.org/${name}.jpg`, alt: '', caption: '', credit: 'A', license: 'CC0', page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, src: 'commons' });

const finished = { made: { by: 'ai', at: '' }, sentences: { v: SENTENCES_VERSION }, looked: { v: PICTURES_VERSION } };

function tools(overrides = {}) {
  const calls = { asked: [], searched: [], saved: [] };
  return {
    calls,
    canAsk: () => true,
    ask: async (kind, request) => {
      calls.asked.push({ kind, request });
      if (kind === 'sentences') return sentences;
      if (kind === 'review') return { rightSense: [1, 2, 3, 4, 5, 6, 7, 8, 9], otherMeaning: [], givesMeaning: [], awkward: [] };
      if (kind === 'picture') return { best: 1, others: [], seen: 'A heron.', link: 'It is a heron.', x: 50, y: 50 };
      return answer('heronry');
    },
    loadImage: async () => ({ mimeType: 'image/jpeg', data: 'AAAA' }),
    findPictures: async (phrase) => { calls.searched.push(phrase); return phrase === 'grey heron' ? [picture('heron1'), picture('heron2')] : []; },
    save: async (entry) => { calls.saved.push(entry); },
    now,
    model: 'm',
    ...overrides,
  };
}

test('it completes the oldest entry that needs it and saves it', async () => {
  const t = tools();
  const entries = [saved('newer', '2026-12-04T10:00:00.000Z'), saved('older', '2026-12-03T10:00:00.000Z'), saved('seeded', '2026-12-01T10:00:00.000Z', finished)];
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
  const mine = saved('heronry', '2026-12-02T10:00:00.000Z', finished);
  const result = await fillNext({ entries: [listed, mine], ...t, latest: async (id) => (id === listed.id ? listed : mine) });
  assert.deepEqual(removed, [listed.id]);
  assert.deepEqual(t.calls.saved, []);
  assert.equal(result.entry, null);
});

test('his own word is saved even when Gemini writes it as another saved word', async () => {
  const removed = [];
  const t = tools({ remove: async (id) => { removed.push(id); } });
  const word = saved('heronries', '2026-12-01T10:00:00.000Z');
  const other = saved('heronry', '2026-12-02T10:00:00.000Z', finished);
  await fillNext({ entries: [word, other], ...t, latest: async (id) => (id === word.id ? word : other) });
  assert.deepEqual(removed, []);
  assert.equal(t.calls.saved.length, 1);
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

test('an answer about a meaning he has changed meanwhile is thrown away, and the entry still needs writing', async () => {
  const first = saved('heronry', '2026-12-03T10:00:00.000Z');
  const picked = { ...first, sense: { text: 'another meaning of heronry', src: 'wiktionary' }, sensePicked: true };
  const result = await complete(first, tools({ latest: async () => picked }));
  assert.equal(result.done, false);
  assert.equal(result.stale, true);
  assert.deepEqual(result.entry, picked);
  assert.deepEqual(nextStep([result.entry], () => true), { entry: picked, step: 'entry' });
});

test('a meaning he changes in the very same entry object is noticed', async () => {
  const entry = saved('heronry', '2026-12-03T10:00:00.000Z');
  const t = tools({ latest: async () => entry });
  const ask = t.ask;
  const result = await complete(entry, { ...t, ask: async (kind, request) => { entry.sense = { text: 'mine', src: 'you' }; return ask(kind, request); } });
  assert.equal(result.stale, true);
  assert.equal(result.entry.sense.text, 'mine');
});

test('the sentence he saved with the word goes into the request', async () => {
  const t = tools();
  await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { seen: { sentence: 'The heronry was loud at dusk.', source: 'A field guide' } }), t);
  assert.ok(t.calls.asked[0].request.user.includes('The heronry was loud at dusk.'));
  assert.ok(t.calls.asked[0].request.user.includes('A field guide'));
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

test('writing the entry asks for the meaning only: one request, no searches', async () => {
  const t = tools();
  const { entry } = await complete(saved('heronry', '2026-12-03T10:00:00.000Z', { picture: picture('old') }), t);
  assert.deepEqual(t.calls.asked.map((a) => a.kind), ['entry']);
  assert.deepEqual(t.calls.searched, []);
  assert.equal(entry.picture.page, picture('old').page);
  assert.deepEqual(entry.pictureHint.searches, ['no results phrase', 'grey heron']);
});

// ---------- meaning, then sentences, then the picture ----------

test('a word goes through its three steps in order, and then nothing is left to do', async () => {
  const t = tools();
  let entries = [saved('heronry', '2026-12-03T10:00:00.000Z')];
  const steps = [];
  for (let i = 0; i < 4; i += 1) {
    const result = await fillNext({ entries, ...t });
    if (!result) break;
    steps.push(result.step);
    entries = [result.entry];
  }
  assert.deepEqual(steps, ['entry', 'sentences', 'picture']);
  assert.equal(entries[0].drill.blanks.length, 3);
  assert.equal(entries[0].picture.page, picture('heron1').page);
  assert.equal(t.calls.saved.length, 3);
});

const stepOf = (entries, canAsk = () => true) => {
  const job = nextStep(entries, canAsk);
  return job && [job.entry.id, job.step];
};

test('a new word of his comes first, then the words he is studying by their due date, then the list', () => {
  const studied = (head, due) => saved(head, '2026-11-01T10:00:00.000Z', { made: { by: 'ai', at: '' }, level: 2, reviews: 3, due });
  const list = [
    saved('listed-b', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.2 }),
    saved('listed-a', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1, made: { by: 'ai', at: '' } }),
    studied('later', '2026-12-30T10:00:00.000Z'),
    studied('sooner', '2026-12-17T10:00:00.000Z'),
    saved('fresh', '2026-12-16T09:00:00.000Z'),
  ];
  const order = [];
  let left = list;
  while (left.length) {
    const [id, step] = stepOf(left);
    order.push([id, step]);
    left = left.filter((e) => e.id !== id);
  }
  assert.deepEqual(order, [['fresh', 'entry'], ['sooner', 'sentences'], ['later', 'sentences'], ['listed-a', 'sentences'], ['listed-b', 'entry']]);
});

test('a listed word is finished before the next one is started', () => {
  const first = saved('listed-a', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.1, made: { by: 'ai', at: '' }, sentences: { v: SENTENCES_VERSION } });
  const second = saved('listed-b', '2026-12-01T10:00:00.000Z', { from: 'list', order: 0.2 });
  assert.deepEqual(stepOf([second, first]), ['listed-a', 'picture']);
});

test('words he studies that only need redoing stop at their share, and a new word of his does not', () => {
  const old = saved('old', '2026-11-01T10:00:00.000Z', { made: { by: 'ai', at: '' }, level: 2, reviews: 3, due: '2026-12-17T10:00:00.000Z' });
  const fresh = saved('fresh', '2026-12-16T09:00:00.000Z', { made: { by: 'ai', at: '' } });
  const noRedo = (kind) => kind === 'entry';
  assert.deepEqual(stepOf([old, fresh], noRedo), ['fresh', 'sentences']);
  assert.equal(stepOf([old], noRedo), null);
  assert.deepEqual(stepOf([old], (kind) => kind === 'redo'), ['old', 'sentences']);
});

test('a word whose meaning he just changed is finished before the others, though he has studied it', () => {
  const due = (head, extra) => saved(head, '2026-11-01T10:00:00.000Z', { made: { by: 'ai', at: '' }, level: 2, reviews: 3, due: '2026-12-17T10:00:00.000Z', ...extra });
  assert.deepEqual(stepOf([due('old'), due('changed', { sensePicked: true, due: '2026-12-30T10:00:00.000Z' })]), ['changed', 'sentences']);
});

test('the word on screen goes before all others, with the share of a new word, until it has nothing left to do', () => {
  const old = saved('old', '2026-11-01T10:00:00.000Z', { made: { by: 'ai', at: '' }, level: 2, reviews: 3, due: '2026-12-30T10:00:00.000Z' });
  const fresh = saved('fresh', '2026-12-16T09:00:00.000Z');
  assert.deepEqual(nextStep([fresh, old], () => true, 'old'), { entry: old, step: 'sentences' });
  assert.deepEqual(nextStep([fresh, old], (kind) => kind === 'entry', 'old'), { entry: old, step: 'sentences' });
  assert.equal(nextStep([fresh, old], () => false, 'old'), null);
  assert.equal(nextStep([fresh, { ...old, ...finished }], () => true, 'old').entry.id, 'fresh');
  assert.equal(nextStep([fresh], () => true, 'gone').entry.id, 'fresh');
});

test('a step that does not get through changes nothing and is reported', async () => {
  const t = tools({ findPictures: async () => { throw new Error('429'); } });
  const entries = [saved('heronry', '2026-12-03T10:00:00.000Z', { made: { by: 'ai', at: '' }, sentences: { v: SENTENCES_VERSION }, pictureHint: { shows: 'x', searches: ['grey heron'], article: '' } })];
  const result = await fillNext({ entries, ...t });
  assert.equal(result.failed, true);
  assert.equal(result.step, 'picture');
  assert.deepEqual(t.calls.saved, []);
});
