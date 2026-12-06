import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadScheduler } from '../src/core/schedule.js';
import { simulate } from './place-sim.mjs';

// The pace the design asks for at 10 minutes a day (docs/superpowers/specs/2026-12-05-rara-avis-place-game-design.md):
// "the room full in about a week; the house in about three weeks; the street in about two months; the town
// in about five months; the city in about a year". Each is the day that stage's places are all bought.
let daily;
before(async () => {
  await loadScheduler(0.9);
  daily = simulate({ days: 600 });
});

// The pace from the design's revision: the small room full in about a week, the apartment in about three
// weeks, the large apartment in about six, the house in about three months, then the street, town, and city,
// the city within about a year and a half.
test('with 10 minutes every day, the place grows at the pace the design asks for', () => {
  const full = daily.fullByDay;
  assert.ok(daily.boughtByDay[0] >= 1, 'something to buy after the first session');
  assert.ok(full[0] >= 5 && full[0] <= 10, `room full on day ${full[0]}`);
  assert.ok(full[1] >= 14 && full[1] <= 28, `apartment full on day ${full[1]}`);
  assert.ok(full[2] >= 35 && full[2] <= 55, `large apartment full on day ${full[2]}`);
  assert.ok(full[3] >= 75 && full[3] <= 110, `house full on day ${full[3]}`);
  // The street fills about two months after the house (design Revision 3).
  assert.ok(full[4] - full[3] >= 45 && full[4] - full[3] <= 70, `street ${full[4]}, house ${full[3]}`);
  assert.ok(full[5] > full[4], `street ${full[4]}, town ${full[5]}`);
  assert.ok(full[6] !== undefined && full[6] <= 600, `city full on day ${full[6]}`);
  const firstYear = daily.boughtByDay.slice(0, 365).filter((n) => n > 0).length;
  // "Most sessions" (the design). The four homes put several purchases on some early days, and the street has
  // 18 dearer things instead of 50 (ledger rulings), so this is just over half of the days.
  assert.ok(firstYear / 365 >= 0.5, `something to buy on ${firstYear} of 365 days`);
  assert.deepEqual(daily.restoreSpans, [], 'nothing wears out when he studies every day');
});

test('with one missed day a week, the place still grows, more slowly, and nothing wears out', () => {
  const run = simulate({ missed: (i) => i % 7 === 6, days: 365 });
  assert.ok(run.fullByDay[3] > daily.fullByDay[3], `house full on day ${run.fullByDay[3]}`);
  assert.ok(run.fullByDay[3] <= 160, `house full on day ${run.fullByDay[3]}`);
  assert.deepEqual(run.restoreSpans, []);
});

test('after a missed week every two months, something is restored on the first day back and everything within a week', () => {
  // Ruling (Task 6): the design's "two or three days" cannot hold late in the year, because overdue words
  // earn nothing until he catches up on them, and by then the upkeep takes most of his daily points.
  const run = simulate({ missed: (i) => i % 60 >= 53 });
  assert.ok(run.restoreSpans.length > 0);
  assert.ok(run.firstRestore.every((n) => n === 1), `first restoring on study day ${run.firstRestore.join(', ')}`);
  assert.ok(Math.max(...run.restoreSpans) <= 7, `restoring took ${run.restoreSpans.join(', ')} study days`);
});
