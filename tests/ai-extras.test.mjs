import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, readCheck, factsRequest, readFacts } from '../src/ai/extras.js';
import { pacificDay, allow, spend, exhaust, rest } from '../src/ai/budget.js';
import { inBatches } from '../src/sync/batches.js';

const entry = (head, meaning, extra = {}) => ({ id: head.replace(/ /g, '-'), head, asLooked: head, forms: [], sense: { text: meaning, src: 'ai' }, facts: [], ...extra });
const loggia = entry('loggia', 'a roofed gallery open on one side', { facts: [{ text: 'Italian towns built them on squares.', src: 'ai' }] });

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

test('improving words he already has stops at 40% of the day on each device, so it never takes what a new word needs', () => {
  const now = new Date('2026-12-16T20:00:00.000Z');
  let use = null;
  for (let i = 0; i < 39; i += 1) use = spend(use, now);
  assert.equal(allow('redo', use, 100, now), true);
  use = spend(use, now);
  assert.equal(allow('redo', use, 100, now), false);
  for (const kind of ['sentences', 'review', 'picture', 'entry']) assert.equal(allow(kind, use, 100, now), true);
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
