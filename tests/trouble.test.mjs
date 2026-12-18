// What the background work does after a request fails (review of 2026-12-16: one word that always failed was first in
// line every time, so it blocked the others and used up the day's requests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTrouble } from '../src/ai/trouble.js';

const MIN = 60000;

test('a word that failed waits ten minutes, and the others go on', () => {
  const t = createTrouble();
  t.failed('a', 0);
  assert.equal(t.has('a', 1), true);
  assert.equal(t.has('b', 1), false);
  assert.equal(t.resting(1), false);
  assert.equal(t.has('a', 10 * MIN + 1), false);
});

test('two failures in a row rest the whole queue for five minutes, and a success in between does not', () => {
  const t = createTrouble();
  t.failed('a', 0);
  t.worked();
  t.failed('b', 10);
  assert.equal(t.resting(11), false);
  t.failed('c', 20);
  assert.equal(t.resting(21), true);
  assert.equal(t.resting(5 * MIN + 21), false);
});

test('opening a word gives it another try', () => {
  const t = createTrouble();
  t.failed('a', 0);
  t.failed('b', 1);
  t.forgive('a');
  assert.equal(t.has('a', 2), false);
  assert.equal(t.has('b', 2), true);
});
