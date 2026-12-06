import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, endOfDay, addStudy, isDone, streak, repairOffer, repair, setWords } from '../src/core/calendar.js';

const at = (d, h = 9, m = 0) => new Date(2026, 11, d, h, m); // December 2026, local time
const GOAL = 600;

test('the study day starts at 4 in the morning', () => {
  assert.equal(dayKey(at(4, 3, 59)), '2026-12-03');
  assert.equal(dayKey(at(4, 4, 0)), '2026-12-04');
  assert.equal(dayKey(at(4, 23, 58)), '2026-12-04');
  assert.equal(dayKey(at(5, 0, 5)), '2026-12-04');
});

test('the study day crosses a month and a year', () => {
  assert.equal(dayKey(new Date(2027, 0, 1, 2, 0)), '2026-12-31');
});

test('the day ends at the next 4 in the morning', () => {
  assert.equal(endOfDay(at(4, 9)).getTime(), at(5, 4).getTime());
  assert.equal(endOfDay(at(5, 1)).getTime(), at(5, 4).getTime());
});

test('study seconds add up within one day, across midnight', () => {
  let days = addStudy({}, at(4, 23, 58), 100, false);
  days = addStudy(days, at(5, 0, 5), 250, false);
  assert.deepEqual(days, { '2026-12-04': { seconds: 350, finished: false, repaired: false } });
});

test('a day is done at half the goal or when the queue was finished', () => {
  assert.equal(isDone({ seconds: 300, finished: false }, GOAL), true);
  assert.equal(isDone({ seconds: 299, finished: false }, GOAL), false);
  assert.equal(isDone({ seconds: 40, finished: true }, GOAL), true);
  assert.equal(isDone(undefined, GOAL), false);
});

const done = { seconds: 600, finished: true, repaired: false };

test('the run counts back from today when today is done', () => {
  const days = { '2026-12-02': done, '2026-12-03': done, '2026-12-04': done };
  assert.equal(streak(days, at(4), GOAL), 3);
});

test('the run still stands when today is not done yet', () => {
  const days = { '2026-12-01': done, '2026-12-02': done, '2026-12-03': done };
  assert.equal(streak(days, at(4), GOAL), 3);
});

test('a missed day ends the run', () => {
  const days = { '2026-12-01': done, '2026-12-03': done, '2026-12-04': done };
  assert.equal(streak(days, at(4), GOAL), 2);
  assert.equal(streak({}, at(4), GOAL), 0);
});

test('a repaired day keeps the run', () => {
  const days = { '2026-12-02': done, '2026-12-03': { seconds: 0, finished: false, repaired: true }, '2026-12-04': done };
  assert.equal(streak(days, at(4), GOAL), 3);
});

test('a repair is offered when yesterday was missed and the day before was done', () => {
  assert.equal(repairOffer({ '2026-12-02': done }, at(4), GOAL), '2026-12-03');
  assert.equal(repairOffer({ '2026-12-02': done, '2026-12-03': done }, at(4), GOAL), null);
  assert.equal(repairOffer({ '2026-12-01': done }, at(4), GOAL), null);
});

test('yesterday is repaired once today reaches half the goal plus 3 minutes', () => {
  const base = { '2026-12-02': done };
  const short = addStudy(base, at(4), 479, false);
  assert.equal(repair(short, at(4), GOAL)['2026-12-03'], undefined);
  const enough = addStudy(base, at(4), 480, false);
  assert.equal(repair(enough, at(4), GOAL)['2026-12-03'].repaired, true);
  assert.equal(streak(repair(enough, at(4), GOAL), at(4), GOAL), 3);
});

test('days recorded before a clock change do not break the run', () => {
  const days = { '2027-01-10': done, '2026-12-04': done };
  assert.equal(streak(days, at(4), GOAL), 1);
  assert.equal(repairOffer(days, at(4), GOAL), null);
});

test('a day record keeps its word points when more study is added', () => {
  const days = setWords(addStudy({}, at(5), 120), at(5), 40);
  const next = addStudy(days, at(5, 10), 60);
  assert.equal(next['2026-12-05'].words, 40);
  assert.equal(next['2026-12-05'].seconds, 180);
});

test('word points can be set before any study is stored that day', () => {
  assert.deepEqual(setWords({}, at(5), 12)['2026-12-05'], { seconds: 0, finished: false, repaired: false, words: 12 });
  assert.equal(setWords({}, at(5), 12, 900)['2026-12-05'].goal, 900);
});
