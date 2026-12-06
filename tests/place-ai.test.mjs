import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeChoices, matchRequest, readMatch, fallbackItem, matchNext } from '../src/ai/place.js';
import { allow, pacificDay } from '../src/ai/budget.js';

const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const choices = placeChoices(catalog, 0);
const NOW = new Date(2026, 11, 10, 9);
const known = (id, extra = {}) => ({ id, head: id, sense: { text: `meaning of ${id}` }, level: 5, retired: false, due: '2026-12-20T09:00:00.000Z', savedAt: '2026-12-01T00:00:00.000Z', topic: null, ...extra });
const base = { words: {}, choices, now: () => NOW };

test('the choices are things small enough for a shelf, never furniture, the room, or the person', () => {
  assert.ok(choices.length >= 30);
  const fitsOf = (id) => catalog.items.find((item) => item.id === id).fits;
  assert.ok(choices.every((c) => ['top', 'wall'].includes(fitsOf(c.id))));
  assert.ok(!choices.some((c) => c.id === 'wall-shelf'));
  assert.ok(choices.every((c) => c.id !== 'room-shell' && c.id !== 'reader'));
  assert.deepEqual(Object.keys(choices[0]).sort(), ['id', 'name', 'topic']);
});

test('the request lists the word, its meaning, and every choice by id', () => {
  const request = matchRequest({ head: 'loggia', sense: { text: 'a covered gallery open on one side' } }, choices);
  assert.match(request.user, /loggia/);
  assert.match(request.user, /a covered gallery open on one side/);
  for (const choice of choices) assert.ok(request.user.includes(`- ${choice.id}: ${choice.name}`), choice.id);
  assert.deepEqual(request.schema.required, ['item']);
  assert.ok(!/—/.test(request.system + request.user));
});

test('an answer that names a drawing outside the list is refused', () => {
  assert.equal(readMatch({ item: 'dragon' }, choices), null);
  assert.equal(readMatch({}, choices), null);
  assert.equal(readMatch(null, choices), null);
  assert.equal(readMatch({ item: 'globe' }, choices), null, 'furniture is not a word picture');
  assert.equal(readMatch({ item: 'inkwell' }, choices), 'inkwell');
});

test('without Gemini, a word gets a drawing from its topic, the same one every time', () => {
  const entry = known('shanty', { topic: 'sea' });
  const id = fallbackItem(entry, choices);
  assert.equal(choices.find((c) => c.id === id).topic, 'sea');
  assert.equal(fallbackItem({ ...entry }, choices), id);
});

test('a word whose topic no drawing has still gets a drawing', () => {
  for (const entry of [known('cousin', { topic: 'people' }), known('whatnot', { topic: null })]) {
    assert.ok(choices.some((c) => c.id === fallbackItem(entry, choices)), entry.id);
  }
});

test('Gemini is asked when it can be, and its pick is used', async () => {
  let kind = null;
  const out = await matchNext({ ...base, entries: [known('loggia')], canAsk: () => true, ask: async (k) => { kind = k; return { item: 'temple-model' }; } });
  assert.equal(kind, 'place');
  assert.deepEqual(out, { entryId: 'loggia', item: 'temple-model', at: NOW.toISOString(), asked: true });
});

test('an answer Gemini gives outside the list falls back to the topic', async () => {
  const out = await matchNext({ ...base, entries: [known('shanty', { topic: 'sea' })], canAsk: () => true, ask: async () => ({ item: 'dragon' }) });
  assert.equal(choices.find((c) => c.id === out.item).topic, 'sea');
  assert.equal(out.asked, true);
});

test('a failed request matches nothing, so the word is tried again later', async () => {
  const out = await matchNext({ ...base, entries: [known('loggia')], canAsk: () => true, ask: async () => { throw new Error('timed out'); } });
  assert.deepEqual(out, { failed: true, entryId: 'loggia' });
});

test('Gemini is not asked when it cannot be asked, and the topic picks the drawing', async () => {
  let called = false;
  const out = await matchNext({ ...base, entries: [known('shanty', { topic: 'sea' })], canAsk: () => false, ask: async () => { called = true; } });
  assert.equal(called, false);
  assert.equal(out.asked, false);
  assert.equal(choices.find((c) => c.id === out.item).topic, 'sea');
});

test('a request refused because Gemini just became unavailable falls back to the topic', async () => {
  const out = await matchNext({ ...base, entries: [known('shanty', { topic: 'sea' })], canAsk: () => true, ask: async () => { throw Object.assign(new Error('Gemini is not available now.'), { unavailable: true }); } });
  assert.equal(out.asked, false);
  assert.equal(choices.find((c) => c.id === out.item).topic, 'sea');
});

test('with no known word waiting, there is nothing to match', async () => {
  const entries = [known('learning', { level: 3 }), known('done')];
  assert.equal(await matchNext({ ...base, entries, words: { done: { item: 'globe', at: NOW.toISOString() } }, canAsk: () => true, ask: async () => ({ item: 'globe' }) }), null);
});

test('place requests stop at half of the day\'s limit', () => {
  assert.equal(allow('place', { day: pacificDay(NOW), count: 249 }, 500, NOW), true);
  assert.equal(allow('place', { day: pacificDay(NOW), count: 250 }, 500, NOW), false);
});

test('a word Gemini has refused twice gets its topic picture, so the words after it are not held up', async () => {
  let called = false;
  const out = await matchNext({ ...base, tries: { shanty: 2 }, entries: [known('shanty', { topic: 'sea' })], canAsk: () => true, ask: async () => { called = true; return { item: 'globe' }; } });
  assert.equal(called, false);
  assert.equal(out.asked, false);
  assert.equal(choices.find((c) => c.id === out.item).topic, 'sea');
});
