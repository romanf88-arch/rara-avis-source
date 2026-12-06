import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { STAGES, priceOf, restorePriceOf } from '../src/core/place.js';
import { shuffle, layoutHome, wordThings, knownWaiting, offerFor, placeSummary, earnedLine, fadedNote, roomForWords } from '../src/core/place-layout.js';

const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const NOW = new Date(2026, 11, 10, 9);
const LATER = '2026-12-20T09:00:00.000Z';
let n = 0;
const thing = (item, extra = {}) => {
  n += 1;
  return { id: `t${String(n).padStart(3, '0')}`, item, stage: 0, price: 50, at: `2026-12-01T10:00:${String(n % 60).padStart(2, '0')}.${String(n).padStart(3, '0')}Z`, worn: false, ...extra };
};
const word = (entryId, i) => ({ entryId, item: 'inkwell', at: `2026-12-02T00:00:${String(i).padStart(2, '0')}.000Z`, faded: false, why: null });
const replayOf = (things, extra = {}) => ({ balance: 100000, stage: 0, boughtInStage: things.length, things, today: 0, ...extra });
const entry = (id, extra = {}) => ({ id, head: id, level: 5, retired: false, due: LATER, savedAt: '2026-12-01T00:00:00.000Z', ...extra });
const ROOM = HOMES[0];
const spotOf = (layout, item) => layout.placed.find((p) => p.item === item);
const lay = (things, words = [], home = ROOM) => layoutHome({ things, wordThings: words, home, catalog });
const fits = (item) => catalog.items.find((i) => i.id === item).fits;

test('a seeded order is the same every time and holds every item', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f'];
  assert.deepEqual(shuffle(list, 7), shuffle([...list], 7));
  assert.deepEqual([...shuffle(list, 7)].sort(), list);
  assert.notDeepEqual(shuffle(list, 7), shuffle(list, 8));
});

// ---------- a home's layout ----------

test('a thing goes to a spot of its kind, in the home\'s order', () => {
  const layout = lay([thing('desk'), thing('rug'), thing('fern')]);
  assert.deepEqual(['desk', 'rug', 'fern'].map((item) => spotOf(layout, item).spot), ['desk-1', 'rug-1', 'small-1']);
});

test('a thing with no free spot is packed, not lost', () => {
  // The small room has one spot for a tall thing.
  const things = [thing('case-clock'), thing('cello')];
  const layout = lay(things);
  assert.equal(layout.placed.length, 1);
  assert.deepEqual(layout.packed, [things[1].id]);
});

test('his part 1 things lay out in the new room', () => {
  const layout = lay([thing('map'), thing('inkwell'), thing('cello')]);
  assert.deepEqual(['map', 'inkwell', 'cello'].map((item) => ROOM.spots.find((s) => s.id === spotOf(layout, item).spot).kind), ['wall', 'top', 'big']);
});

test('small things stand on the desk once there is a desk, even one bought later', () => {
  const layout = lay([thing('inkwell'), thing('hourglass'), thing('desk')]);
  const desk = spotOf(layout, 'desk');
  assert.equal(spotOf(layout, 'inkwell').holder, desk.key);
  assert.equal(spotOf(layout, 'hourglass').holder, desk.key);
  assert.equal(spotOf(layout, 'inkwell').spot, `${desk.key}#t1`);
});

test('words fill the windowsill, then wait until a bookshelf gives them room, oldest first', () => {
  const words = [0, 1, 2, 3, 4].map((i) => word(`w${i}`, i));
  const bare = lay([], words);
  assert.deepEqual(bare.placed.map((p) => p.entryId), ['w0', 'w1']);
  assert.deepEqual(bare.waiting, ['w2', 'w3', 'w4']);
  const shelved = lay([thing('bookshelf')], [...words].reverse());
  assert.deepEqual(shelved.placed.filter((p) => p.entryId).map((p) => p.entryId), ['w0', 'w1', 'w2', 'w3', 'w4']);
  assert.ok(shelved.placed.find((p) => p.entryId === 'w2').holder);
  assert.deepEqual(shelved.waiting, []);
});

test('without a chair the reader sits on the floor; with the chair there is no second reader', () => {
  assert.equal(lay([thing('desk')]).reader, 'floor');
  assert.equal(lay([thing('desk'), thing('chair')]).reader, 'chair');
});

test('the same purchases give the same layout on every device', () => {
  const things = [thing('desk'), thing('map'), thing('inkwell'), thing('globe')];
  assert.deepEqual(lay(things), lay(structuredClone(things)));
});

test('things bought in an earlier home are placed in the current one', () => {
  const things = [thing('desk'), thing('armchair'), thing('bed', { stage: 1 })];
  const layout = lay(things, [], HOMES[1]);
  assert.equal(layout.placed.length, 3);
  assert.deepEqual(layout.packed, []);
});

test('a worn thing keeps its look when it is placed', () => {
  assert.equal(spotOf(lay([thing('globe', { worn: true })]), 'globe').worn, true);
});

// ---------- things from words ----------

test('a word thing fades when the word drops below known or is due before today', () => {
  const entries = [entry('known'), entry('dropped', { level: 3 }), entry('due', { due: new Date(2026, 11, 9, 20).toISOString() })];
  const words = Object.fromEntries(entries.map((e, i) => [e.id, { item: 'inkwell', at: `2026-12-0${i + 1}T00:00:00.000Z` }]));
  assert.deepEqual(wordThings({ entries, words, now: NOW }).map((w) => [w.entryId, w.faded, w.why]), [['known', false, null], ['dropped', true, 'learning'], ['due', true, 'due']]);
});

test('a deleted word takes its thing with it', () => {
  const words = { kept: { item: 'inkwell', at: '2026-12-01T00:00:00.000Z' }, gone: { item: 'map', at: '2026-12-02T00:00:00.000Z' } };
  assert.deepEqual(wordThings({ entries: [entry('kept')], words, now: NOW }).map((w) => w.entryId), ['kept']);
});

test('a word marked "I know this" becomes a thing like a known word, oldest saved first', () => {
  const entries = [
    entry('late', { savedAt: '2026-12-05T00:00:00.000Z' }),
    entry('early', { level: 2, retired: true, savedAt: '2026-11-01T00:00:00.000Z' }),
    entry('learning', { level: 3 }),
    entry('matched'),
    entry('waiting', { from: 'list', pending: 'lookup' }),
  ];
  assert.deepEqual(knownWaiting(entries, { matched: { item: 'inkwell', at: '2026-12-01T00:00:00.000Z' } }).map((e) => e.id), ['early', 'late']);
});

// ---------- Build ----------

const offer = (things, extra = {}, home = ROOM) => offerFor({ replay: replayOf(things, extra), catalog, home, stagesReady: [0, 1, 2, 3] });

test('the bare room offers the desk, the chair, and the bookshelf first, then things at different prices', () => {
  const rows = offer([]).buy;
  assert.deepEqual(rows.slice(0, 3).map((r) => r.item), ['desk', 'chair', 'bookshelf']);
  assert.equal(rows.length, 6);
  assert.ok(new Set(rows.map((r) => r.price)).size >= 2, 'prices vary');
  for (const row of rows) assert.equal(row.price, priceOf(0, catalog.items.find((i) => i.id === row.item).cls, 0));
});

test('a thing whose kind has no free spot is not offered', () => {
  const rows = offer([thing('case-clock')]).buy;
  assert.ok(rows.every((r) => fits(r.item) !== 'big'));
});

test('when nothing more fits in the room, the move to the apartment is offered', () => {
  // Every spot of the small room, and the desk's two tops.
  const full = ['desk', 'chair', 'bookshelf', 'rug', 'case-clock', 'armchair', 'map', 'inkwell', 'hourglass', 'oil-lamp', 'book-stack'].map((item) => thing(item));
  const result = offer(full);
  assert.deepEqual(result.buy, []);
  assert.deepEqual(result.open, { stage: 1, price: STAGES[1].open, ready: true });
});

test('after the move, apartment things are offered at the apartment\'s prices', () => {
  const rows = offer([thing('desk'), thing('chair')], { stage: 1, boughtInStage: 0 }, HOMES[1]).buy;
  assert.ok(rows.length > 0);
  for (const row of rows) assert.equal(row.price, priceOf(1, catalog.items.find((i) => i.id === row.item).cls, 0));
  assert.ok(rows.some((r) => catalog.items.find((i) => i.id === r.item).from === 1), 'apartment things appear');
});

test('while anything is worn, Build offers only restoring, cheapest first', () => {
  const things = [thing('globe', { price: 200, worn: true }), thing('map', { price: 40, worn: true }), thing('fern', { price: 60 })];
  const result = offer(things);
  assert.deepEqual(result.restore.map((r) => [r.item, r.price]), [['map', restorePriceOf(40)], ['globe', restorePriceOf(200)]]);
  assert.deepEqual(result.buy, []);
  assert.equal(result.open, null);
});

// ---------- words on screen ----------

test('the summary says the room is empty and how to start', () => {
  assert.equal(placeSummary({ stageLabel: 'Your room', bought: [], wordCount: 0, worn: false }), 'Your room is empty. Build to add the first thing.');
});

test('the summary names up to three things, counts the rest, and counts the things from words', () => {
  assert.equal(placeSummary({ stageLabel: 'Your room', bought: ['an armchair', 'a globe', 'a fern', 'a map'], wordCount: 4, worn: false }), 'Your room has an armchair, a globe, a fern, one other thing, and four things from your words.');
  assert.equal(placeSummary({ stageLabel: 'Your room', bought: [], wordCount: 1, worn: false }), 'Your room has one thing from your words.');
});

test('the summary says when things are worn, without a number', () => {
  assert.equal(placeSummary({ stageLabel: 'Your room', bought: ['a map', 'a fern'], wordCount: 0, worn: true }), 'Your room has a map and a fern. Some things in your room are worn.');
});

test('the end-screen line says point or points', () => {
  assert.equal(earnedLine(1), 'You have earned 1 point today.');
  assert.equal(earnedLine(1240), 'You have earned 1,240 points today.');
});

test('a faded word thing says why it faded', () => {
  assert.equal(fadedNote('due'), 'Faded until you review it.');
  assert.equal(fadedNote('learning'), 'Faded until you know it again.');
  assert.equal(fadedNote(null), '');
});

test('waiting words name only holders he can buy in this home, does not own, and has a free spot for', () => {
  const all = new Set(['shelf', 'wall', 'big']);
  assert.equal(roomForWords({ catalog, stage: 0, owned: [], free: all }), 'More words wait for a place. A bookshelf for your words or a small wall shelf for your words would give them room.');
  assert.equal(roomForWords({ catalog, stage: 0, owned: ['bookshelf'], free: all }), 'More words wait for a place. A small wall shelf for your words would give them room.');
  assert.equal(roomForWords({ catalog, stage: 2, owned: ['bookshelf', 'wall-shelf'], free: all }), 'More words wait for a place. A glass cabinet for your words would give them room.');
  assert.equal(roomForWords({ catalog, stage: 1, owned: ['bookshelf', 'wall-shelf'], free: all }), 'More words wait for a place. A bigger home will have room for them.');
  // His part 1 bookcase takes the only shelf spot, so Build cannot offer the bookshelf.
  assert.equal(roomForWords({ catalog, stage: 0, owned: ['bookcase'], free: new Set(['wall']) }), 'More words wait for a place. A small wall shelf for your words would give them room.');
  assert.equal(roomForWords({ catalog, stage: 0, owned: ['bookcase', 'map'], free: new Set() }), 'More words wait for a place. A bigger home will have room for them.');
});
