import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadScheduler, firstCard, review, recallNow, replay } from '../src/core/schedule.js';

const T0 = new Date('2026-01-01T10:00:00Z');
const days = (n, from = T0) => new Date(from.getTime() + n * 86400000);

before(async () => {
  await loadScheduler(0.9);
  await loadScheduler(0.85);
});

test('a card is plain data that survives JSON', () => {
  const card = firstCard(T0);
  assert.deepEqual(JSON.parse(JSON.stringify(card)), card);
});

test('three good answers give later and later due dates', () => {
  let r = review(firstCard(T0), 'good', T0);
  const d1 = r.due;
  r = review(r.card, 'good', d1);
  const d2 = r.due;
  r = review(r.card, 'good', d2);
  assert.ok(d1 > T0);
  assert.ok(d2 - d1 > d1 - T0);
  assert.ok(r.due - d2 > d2 - d1);
});

test('again comes back sooner than good', () => {
  const first = review(firstCard(T0), 'good', T0);
  const good = review(first.card, 'good', first.due);
  const again = review(first.card, 'again', first.due);
  assert.ok(again.due < good.due);
});

test('a lower remember rate spaces reviews further apart', () => {
  const at90 = review(firstCard(T0), 'good', T0, 0.9);
  const at85 = review(firstCard(T0), 'good', T0, 0.85);
  assert.ok(at85.due > at90.due);
});

test('a clock that moved back does not throw and the due date is not before now', () => {
  const first = review(firstCard(T0), 'good', T0);
  const earlier = days(-30);
  const r = review(first.card, 'good', earlier);
  assert.ok(r.due >= earlier);
  assert.ok(!Number.isNaN(r.due.getTime()));
});

test('a card stored as JSON can be reviewed again', () => {
  const first = review(firstCard(T0), 'good', T0);
  const stored = JSON.parse(JSON.stringify(first.card));
  const r = review(stored, 'good', first.due);
  assert.ok(r.due > first.due);
});

test('recall is 0 for a card never reviewed and falls with time after a review', () => {
  assert.equal(recallNow(firstCard(T0), T0), 0);
  const first = review(firstCard(T0), 'good', T0);
  const soon = recallNow(first.card, days(1));
  const late = recallNow(first.card, days(30));
  assert.ok(soon > late);
  assert.ok(soon <= 1 && late >= 0);
});

test('recall at the due date is about the remember rate', () => {
  const first = review(firstCard(T0), 'good', T0);
  assert.ok(Math.abs(recallNow(first.card, first.due) - 0.9) < 0.02);
});

test('replay of the records equals the same reviews made one by one', () => {
  let r = review(firstCard(T0), 'good', T0);
  const t1 = r.due;
  r = review(r.card, 'again', t1);
  const t2 = days(1, t1);
  r = review(r.card, 'hard', t2);
  const records = [
    { at: T0.toISOString(), grade: 'good' },
    { at: t2.toISOString(), grade: 'hard' },
    { at: t1.toISOString(), grade: 'again' },
  ];
  const again = replay(records, 0.9);
  assert.equal(again.reviews, 3);
  assert.equal(again.due.getTime(), r.due.getTime());
  assert.equal(again.card.stability, r.card.stability);
});

test('replay of no records gives no card', () => {
  assert.deepEqual(replay([], 0.9), { card: null, due: null, reviews: 0 });
});
