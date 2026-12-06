import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadScheduler, firstCard, review } from '../src/core/schedule.js';
import { buildSession, extendSession, requeue } from '../src/core/session.js';

const NOW = new Date(2026, 11, 4, 9, 0); // 4 December 2026, 09:00 local
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000);
const PACE = { meet: 20, pickMeaning: 10, pickWord: 10, typeWord: 20, judge: 8, write: 50 };
const NORMAL = { startLevel: 1, hints: true, newFactor: 1, needTwo: false };
const DRILL = {
  wrongDefs: ['a', 'b', 'c'], wrongWords: ['x', 'y', 'z'], blanks: ['A ____ here.'],
  uses: [{ text: 't', ok: true, why: 'w' }], models: ['m'],
};

before(async () => { await loadScheduler(0.9); });

let n = 0;
function entry(over = {}) {
  n += 1;
  return {
    id: `w${n}`, head: `word${n}`, asLooked: `word${n}`, forms: [], sense: { text: `meaning ${n}`, src: 'ai' },
    drill: structuredClone(DRILL), confusables: [], level: 0, card: null, due: null, reviews: 0, retired: false,
    savedAt: daysAgo(1).toISOString(), ...over,
  };
}
/** An entry reviewed `ago` days back and now due. */
function dueEntry(ago, over = {}) {
  const at = daysAgo(ago);
  const { card } = review(firstCard(at), 'good', at);
  return entry({ level: 3, card, due: daysAgo(ago - 4).toISOString(), reviews: 1, ...over });
}

test('the session stops adding once the estimated time reaches the daily minutes', () => {
  const entries = Array.from({ length: 60 }, (_, i) => dueEntry(10 + i));
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.length, 30); // 30 typing items at 20 seconds
  assert.ok(s.estSec >= 600 && s.estSec < 620);
});

test('the result carries no count of what was left out', () => {
  const entries = Array.from({ length: 60 }, (_, i) => dueEntry(10 + i));
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.deepEqual(Object.keys(s).sort(), ['estSec', 'items']);
});

test('the words most likely to be forgotten come first', () => {
  const fresh = dueEntry(5);
  const stale = dueEntry(40);
  const s = buildSession({ entries: [fresh, stale], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.deepEqual(s.items.map((i) => i.entryId), [stale.id, fresh.id]);
});

test('no new words come in when due words fill the time', () => {
  const entries = [...Array.from({ length: 40 }, (_, i) => dueEntry(10 + i)), entry(), entry()];
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.filter((i) => i.isNew).length, 0);
});

test('at 10 minutes at most 5 new words come in, each met and then asked', () => {
  const entries = Array.from({ length: 9 }, () => entry());
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.filter((i) => i.exercise === 'meet').length, 5);
  assert.equal(s.items.filter((i) => i.exercise === 'pickMeaning').length, 5);
  assert.equal(s.estSec, 5 * (PACE.meet + PACE.pickMeaning));
});

test('a new word is asked only after it has been met', () => {
  const entries = Array.from({ length: 3 }, () => entry());
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  for (const e of entries) {
    const met = s.items.findIndex((i) => i.entryId === e.id && i.exercise === 'meet');
    const asked = s.items.findIndex((i) => i.entryId === e.id && i.exercise !== 'meet');
    assert.ok(met >= 0 && asked > met);
  }
});

test('when accuracy is low, half as many new words come in', () => {
  const entries = Array.from({ length: 9 }, () => entry());
  const hard = { ...NORMAL, newFactor: 0.5, needTwo: true };
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: hard });
  assert.equal(s.items.filter((i) => i.exercise === 'meet').length, 2);
});

test('when accuracy is high, new words start with pick the word', () => {
  const s = buildSession({ entries: [entry()], now: NOW, budgetSec: 600, pace: PACE, adjust: { ...NORMAL, startLevel: 2 } });
  assert.deepEqual(s.items.map((i) => i.exercise), ['meet', 'pickWord']);
});

test('the oldest saved new words come first', () => {
  const late = entry({ savedAt: daysAgo(1).toISOString() });
  const early = entry({ savedAt: daysAgo(9).toISOString() });
  const s = buildSession({ entries: [late, early], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items[0].entryId, early.id);
});

test('his own saved words come before listed words, and listed words follow their order', () => {
  const listed = (order) => entry({ from: 'list', order, savedAt: daysAgo(9).toISOString() });
  const late = listed(0.9);
  const first = listed(0.1);
  const middle = listed(0.5);
  const mine = entry({ savedAt: daysAgo(1).toISOString() });
  const s = buildSession({ entries: [late, first, middle, mine], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.deepEqual(s.items.filter((i) => i.exercise === 'meet').map((i) => i.entryId), [mine.id, first.id, middle.id, late.id]);
});

test('two similar-meaning words are not both introduced in one session', () => {
  const a = entry();
  const b = entry();
  a.confusables = [b.id];
  const s = buildSession({ entries: [a, b], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.deepEqual([...new Set(s.items.map((i) => i.entryId))], [a.id]);
});

test('retired words and words with no meaning are left out', () => {
  const s = buildSession({
    entries: [entry({ retired: true }), entry({ sense: null }), dueEntry(20, { retired: true })],
    now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL,
  });
  assert.equal(s.items.length, 0);
});

test('a word due tomorrow is not in today’s session', () => {
  const tomorrow = new Date(NOW.getTime() + 30 * 3600000).toISOString();
  const s = buildSession({ entries: [dueEntry(3, { due: tomorrow })], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.length, 0);
});

test('a partial entry only gets an exercise it has material for', () => {
  const bare = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] };
  const partial = dueEntry(20, { level: 4, drill: bare });
  const others = [dueEntry(21), dueEntry(22), dueEntry(23)];
  const s = buildSession({ entries: [partial, ...others], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.find((i) => i.entryId === partial.id).exercise, 'pickWord');
  const alone = buildSession({ entries: [partial], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(alone.items[0].exercise, 'meet');
});

test('five more minutes adds words that are not done and not already in the session', () => {
  const entries = Array.from({ length: 60 }, (_, i) => dueEntry(10 + i));
  const s = buildSession({ entries, now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  const doneIds = s.items.map((i) => i.entryId);
  const more = extendSession(s, { entries, now: NOW, addSec: 300, pace: PACE, adjust: NORMAL, doneIds });
  const added = more.items.slice(s.items.length);
  assert.equal(added.length, 15);
  assert.ok(added.every((i) => !doneIds.includes(i.entryId)));
  assert.equal(more.estSec, s.estSec + 300);
});

test('five more minutes falls back to early reviews, weakest first', () => {
  const soon = new Date(NOW.getTime() + 5 * 86400000).toISOString();
  const a = dueEntry(3, { due: soon });
  const b = dueEntry(30, { due: soon });
  const empty = buildSession({ entries: [a, b], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  const more = extendSession(empty, { entries: [a, b], now: NOW, addSec: 300, pace: PACE, adjust: NORMAL, doneIds: [] });
  assert.deepEqual(more.items.map((i) => i.entryId), [b.id, a.id]);
});

test('a missed item returns three items later, or at the end of a short list', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f'].map((entryId) => ({ entryId, exercise: 'typeWord', estSec: 20 }));
  const again = requeue(items, items[0], 0);
  assert.equal(again.length, 7);
  assert.equal(again[4].entryId, 'a');
  assert.equal(again[4].again, true);
  const short = requeue(items.slice(0, 2), items[1], 1);
  assert.equal(short[2].entryId, 'b');
});

test('a word due exactly when the study day ends belongs to tomorrow', () => {
  const dayEnd = new Date(2026, 11, 5, 4, 0).toISOString();
  const s = buildSession({ entries: [dueEntry(3, { due: dayEnd })], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items.length, 0);
});

test('a word that was met yesterday but never asked comes back as a review', () => {
  const met = entry({ level: 1, card: null, due: daysAgo(1).toISOString() });
  const s = buildSession({ entries: [met, entry(), entry(), entry()], now: NOW, budgetSec: 600, pace: PACE, adjust: NORMAL });
  assert.equal(s.items[0].entryId, met.id);
  assert.equal(s.items[0].exercise, 'pickMeaning');
});
