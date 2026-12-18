// The daily passage. It once read as five loose sentences forced together. Now Gemini chooses a few words that
// belong together from many, and a second request reads the result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passagePool, passageRequest, readPassage, passageReviewRequest, readPassageReview, writePassage } from '../src/ai/passage.js';

const entry = (head, meaning = `the meaning of ${head}`, extra = {}) => ({ id: head.replace(/ /g, '-'), head, asLooked: head, forms: [], sense: { text: meaning, src: 'ai' }, level: 1, ...extra });
const loggia = entry('loggia', 'a roofed gallery open on one side');
const koppie = entry('koppie', 'a small rocky hill on the South African plain');
const torii = entry('torii', 'the gate at the entrance to a Shinto shrine');
const adit = entry('adit', 'a level tunnel into a mine');
const pool = [loggia, koppie, torii, adit];
const filler = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const good = (words = ['loggia', 'koppies', 'adit']) => `From the [[${words[0]}]] she watched the two [[${words[1]}]] turn red, ${filler(45)} and then ${filler(45)} until they reached the [[${words[2]}]].`;

// ---------- which words are offered ----------

const log = (...ids) => ids.map((entryId, i) => ({ entryId, right: true, at: `2026-12-${String(10 + i).padStart(2, '0')}T18:00:00.000Z` }));

test('the words in today\'s session come first, then the ones answered most recently', () => {
  const entries = ['a', 'b', 'c', 'd', 'e'].map((id) => entry(id));
  assert.deepEqual(passagePool(entries, log('a', 'b', 'c'), { sessionIds: ['d'] }).map((e) => e.id), ['d', 'c', 'b', 'a']);
});

test('only words he has met and that have a meaning are offered, at most 24', () => {
  const entries = [entry('new', 'x', { level: 0 }), entry('empty', ''), ...Array.from({ length: 30 }, (_, i) => entry(`w${i}`))];
  const ids = passagePool(entries, log(...entries.map((e) => e.id)), { sessionIds: ['new', 'empty', 'gone'] }).map((e) => e.id);
  assert.equal(ids.length, 24);
  assert.ok(!ids.includes('new') && !ids.includes('empty'));
});

test('words from the last passages wait, unless too few others are left', () => {
  const entries = Array.from({ length: 12 }, (_, i) => entry(`w${i}`));
  const all = log(...entries.map((e) => e.id));
  assert.ok(!passagePool(entries, all, { used: ['w11', 'w10'] }).some((e) => ['w11', 'w10'].includes(e.id)));
  assert.equal(passagePool(entries.slice(0, 8), all, { used: ['w7'] }).length, 8);
  assert.deepEqual(passagePool(entries.slice(0, 2), all, {}), [], 'two words make no passage');
});

// ---------- the request and its answer ----------

test('the request lets Gemini choose three or four words that belong together, and asks for one connected piece', () => {
  const request = passageRequest(pool);
  for (const part of ['- loggia: a roofed gallery open on one side', '- adit: a level tunnel into a mine', 'three or four', '[[']) assert.ok(request.user.includes(part), part);
  assert.ok(!/short sentences/i.test(request.system + request.user));
  assert.equal(Object.keys(request.schema.properties)[0], 'plan', 'it plans before it writes');
});

test('a passage is split into text and gaps, and only the words it uses are listed', () => {
  const read = readPassage({ plan: 'x', passage: good() }, pool);
  assert.deepEqual(read.parts.filter((p) => typeof p !== 'string'), [{ answer: 'loggia', shown: 'loggia' }, { answer: 'koppie', shown: 'koppies' }, { answer: 'adit', shown: 'adit' }]);
  assert.deepEqual(read.words, ['adit', 'koppie', 'loggia']);
  assert.deepEqual(read.used, ['loggia', 'koppie', 'adit']);
});

test('a passage with two words or six, a repeat, an unknown word, or an answer in the text is refused', () => {
  const refuse = (passage, from = pool) => assert.equal(readPassage({ passage }, from), null, passage.slice(0, 60));
  refuse(good().replace('[[adit]]', 'mine'));
  refuse(good(['loggia', 'loggia', 'adit']));
  refuse(good(['loggia', 'veranda', 'adit']));
  refuse(`The loggia was cold. ${good()}`);
  const six = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((id) => entry(id));
  refuse(`${filler(90)} ${six.map((e) => `[[${e.head}]]`).join(' and ')}`, six);
  assert.equal(readPassage({ passage: 42 }, pool), null);
  assert.equal(readPassage(null, pool), null);
});

test('five short sentences are too short to be a passage', () => {
  assert.equal(readPassage({ passage: 'A [[loggia]] was there. A [[koppie]] was there. An [[adit]] was there.' }, pool), null);
});

// ---------- the second look ----------

test('the review reads the passage with its words in place and judges it as one piece', () => {
  const request = passageReviewRequest([loggia, koppie], 'From the loggia she saw two koppies.');
  assert.ok(request.user.includes('From the loggia she saw two koppies.'));
  assert.ok(request.user.includes('- koppie: a small rocky hill on the South African plain'));
  assert.deepEqual(readPassageReview({ onePiece: true, misused: ['Koppie', 'other'] }, [loggia, koppie]), { onePiece: true, misused: ['koppie'] });
  assert.equal(readPassageReview({ misused: [] }, [loggia]), null);
});

// ---------- the whole step ----------

function gemini({ passages, reviews = [{ onePiece: true, misused: [] }] }) {
  const asked = [];
  let p = 0;
  let r = 0;
  return {
    asked,
    ask: async (kind, request) => {
      asked.push({ kind, request });
      if (kind === 'review') return reviews[Math.min(r++, reviews.length - 1)];
      const passage = passages[Math.min(p++, passages.length - 1)];
      return passage && { plan: 'x', passage };
    },
  };
}

test('a passage that reads as one piece is used at once', async () => {
  const g = gemini({ passages: [good()] });
  const out = await writePassage(pool, g);
  assert.deepEqual(out.words, ['adit', 'koppie', 'loggia']);
  assert.deepEqual(g.asked.map((a) => a.kind), ['passage', 'review']);
});

test('a passage of loose sentences, or one that misuses a word, is written again with the reason', async () => {
  const g = gemini({ passages: [good()], reviews: [{ onePiece: false, misused: [] }, { onePiece: true, misused: ['koppie'] }, { onePiece: true, misused: [] }] });
  assert.ok(await writePassage(pool, g));
  assert.deepEqual(g.asked.map((a) => a.kind), ['passage', 'review', 'passage', 'review', 'passage', 'review']);
  assert.match(g.asked[2].request.user, /did not hold together/);
  assert.match(g.asked[4].request.user, /"koppie" was used with the wrong meaning/);
});

test('after three poor passages there is none that day', async () => {
  const g = gemini({ passages: [good()], reviews: [{ onePiece: false, misused: [] }] });
  assert.equal(await writePassage(pool, g), null);
  assert.equal(g.asked.filter((a) => a.kind === 'passage').length, 3);
});

test('an answer that cannot be used is asked for again, and a lost connection ends it', async () => {
  const g = gemini({ passages: ['[[loggia]] only.', good()] });
  assert.ok(await writePassage(pool, g));
  await assert.rejects(writePassage(pool, { ask: async () => { throw new Error('offline'); } }));
});
