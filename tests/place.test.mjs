import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordPoints, studyPoints, runAt, multiplier, dayEarnings, priceOf, upkeepOf, restorePriceOf, replayPlace, dailyUpkeep, affordable, shortfall, RESERVE_DAYS, STAGES, RISE, UPKEEP_RATE, RESTORE_RATE } from '../src/core/place.js';

const NOW = new Date(2026, 11, 10, 9); // study day 2026-12-10
const LATER = '2026-12-20T09:00:00.000Z';
const w = (o) => ({ id: 'x', level: 0, retired: false, due: LATER, ...o });
const day = (seconds, extra = {}) => ({ seconds, finished: false, repaired: false, ...extra });

test('word points follow the level, and a known word earns 8', () => {
  assert.equal(wordPoints([1, 2, 3, 4, 5].map((level) => w({ level })), NOW), 1 + 2 + 3 + 5 + 8);
});

test('a word marked "I know this" earns 8 at any level', () => {
  assert.equal(wordPoints([w({ level: 2, retired: true, due: null })], NOW), 8);
});

test('a word due before today earns nothing until it is answered', () => {
  assert.equal(wordPoints([w({ level: 5, due: new Date(2026, 11, 9, 20).toISOString() })], NOW), 0);
  assert.equal(wordPoints([w({ level: 5, due: new Date(2026, 11, 10, 20).toISOString() })], NOW), 8);
});

test('a listed word he has not started earns nothing', () => {
  assert.equal(wordPoints([w({ from: 'list', level: 0, pending: 'lookup' }), w({ from: 'list', level: 0 })], NOW), 0);
});

test('study earns 10 points a minute, up to twice the daily minutes', () => {
  assert.equal(studyPoints(day(905), 10), 150);
  assert.equal(studyPoints(day(3000), 10), 200);
  assert.equal(studyPoints(undefined, 10), 0);
});

test('the run multiplier rises a tenth a day, up to double', () => {
  assert.deepEqual([0, 3, 10, 25].map(multiplier), [1, 1.3, 2, 2]);
});

test('a run counts repaired days and ends at the day asked about', () => {
  const days = { '2026-12-07': day(600), '2026-12-08': day(0, { repaired: true }), '2026-12-09': day(600) };
  assert.equal(runAt(days, '2026-12-09', 600), 3);
  assert.equal(runAt(days, '2026-12-10', 600), 0);
});

test('a done day earns study and word points times its run; a short day earns its minutes only; a repaired day earns nothing', () => {
  const days = { '2026-12-08': day(600, { words: 20 }), '2026-12-09': day(120, { words: 20 }), '2026-12-10': day(0, { repaired: true, words: 20 }) };
  assert.equal(dayEarnings(days, '2026-12-08', 10), Math.round((100 + 20) * 1.1));
  assert.equal(dayEarnings(days, '2026-12-09', 10), 20);
  assert.equal(dayEarnings(days, '2026-12-10', 10), 0);
});

test('prices rise for each thing already bought in the stage', () => {
  assert.equal(priceOf(0, 2, 0), STAGES[0].base * 2);
  assert.equal(priceOf(0, 2, 10), Math.round(STAGES[0].base * 2 * RISE ** 10));
});

test('upkeep and restoring are a share of the price paid, never less than 1', () => {
  assert.equal(upkeepOf(1000), Math.round(1000 * UPKEEP_RATE));
  assert.equal(restorePriceOf(1000), Math.round(1000 * RESTORE_RATE));
  assert.deepEqual([upkeepOf(40), restorePriceOf(2)], [1, 1]);
});

// ---------- the replay ----------

const buy = (id, at, price, item = id) => ({ id, kind: 'buy', at: at.toISOString(), price, item });
const d = (n, h = 10) => new Date(2026, 11, n, h);

test('the balance is the points earned minus the price paid and the upkeep of past days', () => {
  const days = { '2026-12-01': day(600, { words: 20 }), '2026-12-02': day(600, { words: 20 }) };
  const out = replayPlace({ days, events: [buy('lamp', d(1), 100)], dailyMinutes: 10, now: d(3, 9) });
  // 12-01: 132 - 100 - 1 = 31. 12-02: + 144 - 1 = 174. 12-03 is today: nothing yet.
  assert.equal(out.balance, 174);
  assert.equal(out.today, 0);
  assert.equal(out.things[0].worn, false);
});

test('a missed day earns nothing and still charges upkeep', () => {
  const days = { '2026-12-01': day(600, { words: 20 }), '2026-12-02': day(600, { words: 20 }) };
  assert.equal(replayPlace({ days, events: [buy('lamp', d(1), 100)], dailyMinutes: 10, now: d(4, 9) }).balance, 173);
});

test('when the balance cannot cover the upkeep, the newest thing wears out first and the balance stays at 0', () => {
  const days = { '2026-12-01': day(1200, { words: 1 }) }; // (200 + 1) * 1.1 = 221
  const events = [buy('a', d(1, 10), 100), buy('b', d(1, 11), 100)];
  // After 12-01: 19. 12-02 to 12-10 take 2 a day: 1 left. 12-11 cannot pay 2, so b wears out and a is paid.
  const out = replayPlace({ days, events, dailyMinutes: 10, now: d(12, 9) });
  assert.deepEqual(out.things.map((t) => t.worn), [false, true]);
  assert.equal(out.balance, 0);
});

test('a packed thing (no spot in the home) costs no upkeep and never wears', () => {
  const days = { '2026-12-01': day(1200, { words: 1 }) }; // 221
  const events = [buy('a', d(1, 10), 100), buy('b', d(1, 11), 100)];
  // b has no spot in the home, so only a pays upkeep: 20 after 12-01, then 1 a day for 12-02 to 12-11.
  const packedOf = (things) => new Set(things.filter((t) => t.id === 'b').map((t) => t.id));
  const out = replayPlace({ days, events, dailyMinutes: 10, now: d(12, 9), packedOf });
  assert.deepEqual(out.things.map((t) => [t.worn, Boolean(t.packed)]), [[false, false], [false, true]]);
  assert.equal(out.balance, 10);
  assert.equal(dailyUpkeep(out.things), 1);
});

test('restoring costs its price once, and a second restoring of the same thing costs nothing', () => {
  const days = { '2026-12-01': day(1200, { words: 1 }), '2026-12-12': day(600) };
  const restore = (id, at) => ({ id, kind: 'restore', at: at.toISOString(), price: 25, of: 'b' });
  const events = [buy('a', d(1, 10), 100), buy('b', d(1, 11), 100), restore('r1', d(12, 10)), restore('r2', d(12, 11))];
  const out = replayPlace({ days, events, dailyMinutes: 10, now: d(12, 12) });
  assert.equal(out.things[1].worn, false);
  assert.equal(out.balance, 110 - 25);
  assert.equal(out.today, 110);
});

test('a session after midnight belongs to the evening before', () => {
  const days = { '2026-12-01': day(600, { words: 20 }) };
  const out = replayPlace({ days, events: [buy('lamp', new Date(2026, 11, 2, 0, 30), 100)], dailyMinutes: 10, now: new Date(2026, 11, 2, 1) });
  assert.equal(out.balance, 132 - 100);
});

test('a purchase the balance did not cover stands, and the balance shows 0', () => {
  const days = { '2026-12-01': day(600) };
  const out = replayPlace({ days, events: [buy('a', d(1), 100), buy('b', d(1, 11), 100)], dailyMinutes: 10, now: d(1, 12) });
  assert.equal(out.things.length, 2);
  assert.equal(out.balance, 0);
});

test('opening a stage costs no upkeep and starts its own prices', () => {
  const days = { '2026-12-01': day(1200, { words: 500 }) };
  const events = [buy('a', d(1, 9), 100), { id: 'o1', kind: 'open', at: d(1).toISOString(), price: 600, stage: 1 }];
  const out = replayPlace({ days, events, dailyMinutes: 10, now: d(2, 9) });
  assert.equal(out.stage, 1);
  assert.equal(out.boughtInStage, 0);
  assert.equal(out.balance, Math.round(700 * 1.1) - 100 - 600 - 1);
  assert.equal(out.things[0].stage, 0);
});

test('after 60 days away everything bought is worn, and one session pays for a restoring', () => {
  const days = { '2026-10-01': day(1200, { words: 4000 }), '2026-12-01': day(600, { words: 0 }) };
  const events = [buy('a', new Date(2026, 9, 1, 10), 2000), buy('b', new Date(2026, 9, 1, 11), 2000)];
  const out = replayPlace({ days, events, dailyMinutes: 10, now: d(1, 12) });
  assert.ok(out.things.every((t) => t.worn));
  assert.ok(out.balance >= restorePriceOf(2000));
});

test('things bought in the stage count toward its rising prices', () => {
  const days = { '2026-12-01': day(1200, { words: 500 }) };
  const out = replayPlace({ days, events: [buy('a', d(1, 9), 50), buy('b', d(1, 10), 50)], dailyMinutes: 10, now: d(1, 12) });
  assert.equal(out.boughtInStage, 2);
  assert.equal(out.stage, 0);
});

test('a purchase must leave enough points for the next days of upkeep', () => {
  const things = [{ id: 'a', price: 3000, worn: false }, { id: 'b', price: 1000, worn: true }];
  const now = upkeepOf(3000); // the worn thing costs nothing
  const added = upkeepOf(1000);
  assert.equal(dailyUpkeep(things), now);
  assert.equal(affordable({ balance: 1000 + RESERVE_DAYS * (now + added), things }, 1000, added), true);
  assert.equal(affordable({ balance: 1000 + RESERVE_DAYS * (now + added) - 1, things }, 1000, added), false);
  assert.equal(shortfall({ balance: 1000, things }, 1000, added), RESERVE_DAYS * (now + added));
  assert.equal(shortfall({ balance: 100000, things }, 1000, added), 0);
});

test('changing the daily minutes does not change what past days earned', () => {
  const days = { '2026-12-01': day(600, { words: 20, goal: 600 }), '2026-12-02': day(400, { words: 20, goal: 600 }) };
  const at10 = replayPlace({ days, events: [], dailyMinutes: 10, now: d(3, 9) });
  const at30 = replayPlace({ days, events: [], dailyMinutes: 30, now: d(3, 9) });
  assert.equal(at30.balance, at10.balance);
  assert.ok(at10.balance > 0);
});

test('a day keeps the goal it was studied under when the run is counted', () => {
  const days = { '2026-12-01': day(400, { goal: 600 }), '2026-12-02': day(400, { goal: 600 }) };
  assert.equal(runAt(days, '2026-12-02', 1800), 2);
});

test('a dearer class costs more: 1, 2, 3, 5, and 8 times the base price', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((cls) => priceOf(0, cls, 0)), [1, 2, 3, 5, 8].map((f) => STAGES[0].base * f));
});

test('moving to the same home twice, from two devices, is charged once', () => {
  const days = { '2026-12-01': day(1200, { words: 5000 }) };
  const move = (id, h) => ({ id, kind: 'open', at: d(1, h).toISOString(), price: 600, stage: 1 });
  const out = replayPlace({ days, events: [move('o1', 10), move('o2', 11)], dailyMinutes: 10, now: d(1, 12) });
  assert.equal(out.stage, 1);
  assert.equal(out.balance, Math.round(5200 * 1.1) - 600);
});

test('the homes come first, then the street, town, and city', () => {
  assert.deepEqual(STAGES.map((s) => s.label), ['Your room', 'Your apartment', 'Your large apartment', 'Your house', 'Your street', 'Your town', 'Your city']);
});
