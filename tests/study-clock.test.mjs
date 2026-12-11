import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStudyClock } from '../src/core/study-clock.js';

// The time a study session counts: only while the app is on screen, from the end of one answer to the next.

test('the clock counts time on screen and starts again after each answer', () => {
  const clock = createStudyClock(1000);
  assert.equal(clock.elapsed(4000), 3000);
  assert.equal(clock.take(9000), 8000);
  assert.equal(clock.elapsed(9000), 0);
  assert.equal(clock.take(12000), 3000);
});

test('time while the app is hidden (phone locked, another app in front) is not counted', () => {
  const clock = createStudyClock(0);
  clock.hide(5000);
  assert.equal(clock.elapsed(60000), 5000);
  clock.show(65000);
  assert.equal(clock.elapsed(70000), 10000);
  assert.equal(clock.take(70000), 10000);
});

test('hiding or showing twice in a row changes nothing', () => {
  const clock = createStudyClock(0);
  clock.hide(1000);
  clock.hide(2000);
  clock.show(5000);
  clock.show(6000);
  assert.equal(clock.elapsed(7000), 3000);
});
