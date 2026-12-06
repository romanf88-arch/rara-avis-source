import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, readCheck, factsRequest, readFacts, passageRequest, readPassage, pickPassageWords } from '../src/ai/extras.js';
import { pacificDay, allow, spend, exhaust, rest } from '../src/ai/budget.js';
import { inBatches } from '../src/sync/batches.js';

const entry = (head, meaning, extra = {}) => ({ id: head.replace(/ /g, '-'), head, asLooked: head, forms: [], sense: { text: meaning, src: 'ai' }, facts: [], ...extra });
const loggia = entry('loggia', 'a roofed gallery open on one side', { facts: [{ text: 'Italian towns built them on squares.', src: 'ai' }] });
const koppie = entry('koppie', 'a small rocky hill on the South African plain');
const torii = entry('torii', 'the gate at the entrance to a Shinto shrine');

test('the sentence check sends the word, its meaning, and his sentence', () => {
  const request = checkRequest(loggia, 'We ate under the loggia.  ');
  assert.ok(request.user.includes('loggia'));
  assert.ok(request.user.includes('a roofed gallery open on one side'));
  assert.ok(request.user.includes('We ate under the loggia.'));
  assert.deepEqual(request.schema.required, ['fits', 'comment']);
});

test('a sentence check answer is read, and a broken one gives null', () => {
  assert.deepEqual(readCheck({ fits: true, comment: '  A gallery you can eat under fits.  ' }), { fits: true, comment: 'A gallery you can eat under fits.' });
  assert.deepEqual(readCheck({ fits: false, comment: '' }), { fits: false, comment: '' });
  assert.equal(readCheck({ fits: 'yes', comment: 'x' }), null);
  assert.equal(readCheck(null), null);
});

test('new facts leave out repeats and stop at two', () => {
  const request = factsRequest(loggia);
  assert.ok(request.user.includes('Italian towns built them on squares.'));
  const facts = readFacts({ facts: ['Italian towns built them on squares.', 'The Loggia dei Lanzi is in Florence.', 'Villas use them for shade.', 'A third.'] }, loggia);
  assert.deepEqual(facts, [{ text: 'The Loggia dei Lanzi is in Florence.', src: 'ai' }, { text: 'Villas use them for shade.', src: 'ai' }]);
  assert.deepEqual(readFacts({ facts: 'none' }, loggia), []);
});

test('the passage request names each word with its meaning', () => {
  const request = passageRequest([loggia, koppie, torii]);
  for (const part of ['loggia', 'koppie', 'torii', 'a small rocky hill', '[[']) assert.ok(request.user.includes(part));
});

test('a passage is split into text and gaps, and an inflected word still counts', () => {
  const read = readPassage({ passage: 'From the [[loggia]] she saw two [[koppies]]. A [[torii]] stood between them.' }, [loggia, koppie, torii]);
  assert.deepEqual(read.parts, [
    'From the ', { answer: 'loggia', shown: 'loggia' }, ' she saw two ', { answer: 'koppie', shown: 'koppies' }, '. A ', { answer: 'torii', shown: 'torii' }, ' stood between them.',
  ]);
  assert.deepEqual(read.words, ['koppie', 'loggia', 'torii']);
});

test('a passage that skips a word, repeats one, uses an unknown one, or shows an answer in the text is refused', () => {
  const words = [loggia, koppie, torii];
  assert.equal(readPassage({ passage: 'A [[loggia]] and a [[koppie]].' }, words), null);
  assert.equal(readPassage({ passage: 'A [[loggia]], a [[loggia]], a [[koppie]], a [[torii]].' }, words), null);
  assert.equal(readPassage({ passage: 'A [[loggia]], a [[koppie]], a [[torii]], a [[veranda]].' }, words), null);
  assert.equal(readPassage({ passage: 'The loggia: a [[loggia]], a [[koppie]], a [[torii]].' }, words), null);
  assert.equal(readPassage({ passage: 42 }, words), null);
});

test('passage words are the ones answered right today, three to five, or none', () => {
  const entries = [loggia, koppie, torii, entry('nilotic', 'of the Nile'), entry('flocculent', 'like tufts of wool'), entry('chatoyancy', 'a moving band of light')];
  const log = entries.map((e, i) => ({ entryId: e.id, right: i !== 1, at: '2026-12-05T18:00:00.000Z' }));
  const picked = pickPassageWords(entries, log, (record) => record.at.startsWith('2026-12-05'));
  assert.equal(picked.length, 5);
  assert.ok(!picked.some((e) => e.id === 'koppie'));
  assert.deepEqual(pickPassageWords(entries, log.slice(0, 2), () => true), []);
});

test('the Gemini day turns over at midnight Pacific time', () => {
  assert.equal(pacificDay(new Date('2026-12-05T07:59:00.000Z')), '2026-12-04');
  assert.equal(pacificDay(new Date('2026-12-05T08:01:00.000Z')), '2026-12-05');
});

test('entries may use the whole allowance and facts stop first', () => {
  const now = new Date('2026-12-05T20:00:00.000Z');
  let use = null;
  for (let i = 0; i < 70; i += 1) use = spend(use, now);
  assert.equal(use.count, 70);
  assert.equal(allow('facts', use, 100, now), false);
  assert.equal(allow('passage', use, 100, now), true);
  for (let i = 0; i < 20; i += 1) use = spend(use, now);
  assert.equal(allow('check', use, 100, now), false);
  assert.equal(allow('entry', use, 100, now), true);
  for (let i = 0; i < 10; i += 1) use = spend(use, now);
  assert.equal(allow('entry', use, 100, now), false);
  assert.equal(allow('facts', use, null, now), true);
});

test('a used-up allowance blocks everything until the next Pacific day', () => {
  const now = new Date('2026-12-05T20:00:00.000Z');
  const use = exhaust(spend(null, now), now);
  assert.equal(allow('entry', use, null, now), false);
  assert.equal(allow('entry', use, null, new Date('2026-12-06T09:00:00.000Z')), true);
  assert.equal(spend(use, new Date('2026-12-06T09:00:00.000Z')).count, 1);
});

test('a short limit stops requests for two minutes, not for the day', () => {
  const now = new Date('2026-12-05T20:00:00.000Z');
  const use = rest(spend(null, now), now);
  assert.equal(allow('entry', use, null, now), false);
  assert.equal(allow('entry', use, null, new Date('2026-12-05T20:01:59.000Z')), false);
  assert.equal(allow('entry', use, null, new Date('2026-12-05T20:02:01.000Z')), true);
  assert.equal(use.exhausted, false);
  assert.equal(use.count, 1);
});

test('uploads are cut into batches by count and by size', () => {
  const size = (item) => item.bytes;
  const items = [{ bytes: 10 }, { bytes: 10 }, { bytes: 10 }, { bytes: 10 }, { bytes: 10 }];
  assert.deepEqual(inBatches(items, { count: 2, bytes: 1000, size }).map((b) => b.length), [2, 2, 1]);
  assert.deepEqual(inBatches(items, { count: 10, bytes: 25, size }).map((b) => b.length), [2, 2, 1]);
  // One item larger than the limit still goes, alone.
  assert.deepEqual(inBatches([{ bytes: 5 }, { bytes: 500 }, { bytes: 5 }], { count: 10, bytes: 100, size }).map((b) => b.length), [1, 1, 1]);
  assert.deepEqual(inBatches([], { count: 10, bytes: 100, size }), []);
});
