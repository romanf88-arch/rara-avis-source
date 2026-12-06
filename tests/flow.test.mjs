import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadScheduler } from '../src/core/schedule.js';
import { startFlow, currentItem, answer, extendFlow, nextReward } from '../src/core/flow.js';

const NOW = new Date(2026, 11, 4, 9, 0);
const later = (sec) => new Date(NOW.getTime() + sec * 1000);
const NORMAL = { startLevel: 1, hints: true, newFactor: 1, needTwo: false };
const OPTS = { adjust: NORMAL, retention: 0.9, medianMs: 10000 };
const item = (entryId, exercise = 'typeWord', extra = {}) => ({ entryId, exercise, estSec: 20, isNew: false, ...extra });
const entry = (id, over = {}) => ({ id, head: id, level: 3, card: null, due: null, reviews: 0, upStreak: 0, seenRewards: [], ...over });
const RIGHT = { right: true, hint: false, slip: false, ms: 8000 };
const WRONG = { right: false, hint: false, slip: false, ms: 8000 };

before(async () => { await loadScheduler(0.9); });

test('a new flow starts at the first item of today’s session', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  assert.equal(flow.day, '2026-12-04');
  assert.equal(currentItem(flow).entryId, 'a');
  assert.equal(flow.seconds, 0);
  assert.equal(flow.finishedAt, null);
});

test('a right first answer is graded, scheduled, and moves the word up', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const out = answer(flow, entry('a'), RIGHT, later(8), OPTS);
  assert.equal(out.record.grade, 'good');
  assert.equal(out.record.level, 3);
  assert.equal(out.record.exercise, 'typeWord');
  assert.equal(out.entry.level, 4);
  assert.equal(out.entry.reviews, 1);
  assert.ok(new Date(out.entry.due) > later(8));
  assert.equal(currentItem(out.flow).entryId, 'b');
  assert.equal(out.flow.seconds, 8);
  assert.equal(out.addSec, 8);
});

test('a wrong answer is graded again, moves the word down, and brings the item back', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const out = answer(flow, entry('a'), WRONG, later(8), OPTS);
  assert.equal(out.record.grade, 'again');
  assert.equal(out.entry.level, 2);
  assert.deepEqual(out.flow.items.map((i) => i.entryId), ['a', 'b', 'a']);
  assert.equal(out.flow.items[2].again, true);
  assert.equal(out.flow.finishedAt, null);
});

test('the answer on a second showing writes no record and changes no schedule', () => {
  let flow = startFlow({ items: [item('a')], estSec: 20 }, NOW, 600);
  const first = answer(flow, entry('a'), WRONG, later(8), OPTS);
  flow = first.flow;
  const second = answer(flow, first.entry, RIGHT, later(20), OPTS);
  assert.equal(second.record, null);
  assert.equal(second.entry.level, first.entry.level);
  assert.equal(second.entry.due, first.entry.due);
  assert.equal(second.entry.reviews, 1);
  assert.ok(second.flow.finishedAt);
});

test('a word missed twice keeps coming back until it is right', () => {
  let flow = startFlow({ items: [item('a')], estSec: 20 }, NOW, 600);
  let e = entry('a');
  ({ flow, entry: e } = answer(flow, e, WRONG, later(5), OPTS));
  ({ flow, entry: e } = answer(flow, e, WRONG, later(10), OPTS));
  assert.equal(flow.finishedAt, null);
  assert.equal(currentItem(flow).entryId, 'a');
  ({ flow } = answer(flow, e, RIGHT, later(15), OPTS));
  assert.ok(flow.finishedAt);
});

test('meeting a new word sets its start level and writes no record', () => {
  const flow = startFlow({ items: [item('n', 'meet', { isNew: true }), item('n', 'pickMeaning', { isNew: true })], estSec: 30 }, NOW, 600);
  const met = answer(flow, entry('n', { level: 0 }), { met: true, ms: 15000 }, later(15), OPTS);
  assert.equal(met.record, null);
  assert.equal(met.entry.level, 1);
  assert.equal(met.entry.card, null);
  const asked = answer(met.flow, met.entry, RIGHT, later(25), OPTS);
  assert.equal(asked.record.grade, 'good');
  assert.equal(asked.entry.level, 2);
  assert.ok(asked.entry.card);
});

test('one item never counts more than two minutes of study', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const out = answer(flow, entry('a'), { ...RIGHT, ms: 30 * 60 * 1000 }, later(1800), OPTS);
  assert.equal(out.flow.seconds, 120);
});

test('a flow restored from storage carries on without counting anything twice', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const first = answer(flow, entry('a'), RIGHT, later(8), OPTS);
  const restored = JSON.parse(JSON.stringify(first.flow));
  assert.deepEqual(restored, first.flow);
  const second = answer(restored, entry('b'), RIGHT, later(20), OPTS);
  assert.equal(second.flow.seconds, 16);
  assert.equal(second.addSec, 8);
  assert.equal(second.record.entryId, 'b');
  assert.ok(second.flow.finishedAt);
});

test('finishing the queue records which words moved', () => {
  let flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  ({ flow } = answer(flow, entry('a'), RIGHT, later(8), OPTS));
  ({ flow } = answer(flow, entry('b'), WRONG, later(16), OPTS));
  assert.deepEqual(flow.moved, [{ entryId: 'a', from: 3, to: 4 }, { entryId: 'b', from: 3, to: 2 }]);
  assert.deepEqual(flow.missed, ['b']);
});

test('five more minutes adds items and reopens a finished flow', () => {
  let flow = startFlow({ items: [item('a')], estSec: 20 }, NOW, 600);
  ({ flow } = answer(flow, entry('a'), RIGHT, later(8), OPTS));
  assert.ok(flow.finishedAt);
  const more = extendFlow(flow, [item('c'), item('d')]);
  assert.equal(more.finishedAt, null);
  assert.equal(currentItem(more).entryId, 'c');
  assert.deepEqual(more.doneIds, ['a']);
});

test('rewards come in turn and start over when all have been seen', () => {
  const e = entry('a', {
    facts: [{ text: 'f0', src: 'ai' }, { text: 'f1', src: 'ai' }],
    origin: { text: 'o', src: 'wiktionary' },
    related: [{ word: 'r', gloss: 'g' }],
    picture: { thumb: 't', caption: 'c' },
  });
  const keys = [];
  let current = e;
  for (let i = 0; i < 6; i++) {
    const reward = nextReward(current);
    keys.push(reward.key);
    current = { ...current, seenRewards: reward.seen };
  }
  assert.deepEqual(keys, ['fact:0', 'origin', 'fact:1', 'related:0', 'picture', 'fact:0']);
});

test('an entry with nothing to show has no reward', () => {
  assert.equal(nextReward(entry('a', { facts: [], origin: null, related: [], picture: null })), null);
});

test('a missed word is due no earlier than the next study day', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const out = answer(flow, entry('a'), WRONG, later(8), OPTS);
  const nextDay = new Date(2026, 11, 5, 4, 0);
  assert.ok(new Date(out.entry.due) >= nextDay, out.entry.due);
});

test('no answered word is due again before the next study day', () => {
  const flow = startFlow({ items: [item('a'), item('b')], estSec: 40 }, NOW, 600);
  const slip = { right: true, hint: false, slip: true, ms: 8000 };
  const out = answer(flow, entry('a'), slip, later(8), OPTS);
  assert.equal(out.record.grade, 'hard');
  assert.ok(new Date(out.entry.due) >= new Date(2026, 11, 5, 4, 0), out.entry.due);
});

test('a new word that has been met is due at once, so leaving before its question cannot strand it', () => {
  const flow = startFlow({ items: [item('n', 'meet', { isNew: true }), item('n', 'pickMeaning', { isNew: true })], estSec: 30 }, NOW, 600);
  const met = answer(flow, entry('n', { level: 0 }), { met: true, ms: 15000 }, later(15), OPTS);
  assert.ok(met.entry.due, 'due date is set');
  assert.ok(new Date(met.entry.due) <= later(15));
});

test('an item shown as "read it again" is not graded and does not come back', () => {
  const flow = startFlow({ items: [item('a', 'typeWord'), item('b')], estSec: 40 }, NOW, 600);
  const out = answer(flow, entry('a', { due: null }), { met: true, ms: 9000 }, later(9), OPTS);
  assert.equal(out.record, null);
  assert.equal(out.flow.items.length, 2);
  assert.equal(currentItem(out.flow).entryId, 'b');
  assert.equal(out.entry.level, 3);
  assert.ok(out.entry.due, 'it gets a due date so it is seen again');
});
