import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '../src/data/store.js';
import { tracked as makeTracked } from '../src/sync/tracked.js';

// Tracking is off until a device has synced once. These tests turn it on, except where they test that.
const tracked = (inner, options = {}) => makeTracked(inner, { on: true, ...options });

/** A store whose every call takes a few milliseconds, as a real database does, so calls can overlap. */
function slow(store, ms = 5) {
  const out = {};
  for (const [name, value] of Object.entries(store)) {
    out[name] = typeof value !== 'function' ? value : async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      const result = await value(...args);
      await new Promise((resolve) => setTimeout(resolve, ms));
      return result;
    };
  }
  return out;
}

const clock = (start = '2026-12-05T10:00:00.000Z') => {
  let t = new Date(start).getTime();
  return () => new Date((t += 1000));
};
const entry = (id, extra = {}) => ({ id, head: id, level: 0, reviews: 0, updatedAt: '2026-12-05T09:00:00.000Z', ...extra });
const record = (entryId, at) => ({ entryId, at, grade: 'good', exercise: 'pickMeaning', right: true, ms: 4000 });

test('putEntry queues the id', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.putEntry(entry('loggia'));
  await store.putEntry(entry('loggia'));
  assert.deepEqual(store.outbox().entries, ['loggia']);
  assert.equal((await store.getEntry('loggia')).head, 'loggia');
});

test('deleteEntry queues a tombstone with the time', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.putEntry(entry('torii'));
  await store.deleteEntry('torii');
  const box = store.outbox();
  assert.deepEqual(box.entries, []);
  assert.equal(box.gone.torii, '2026-12-05T10:00:01.000Z');
  assert.equal(await store.getEntry('torii'), null);
});

test('saving an entry again after a delete drops the tombstone', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.deleteEntry('torii');
  await store.putEntry(entry('torii'));
  assert.deepEqual(store.outbox().gone, {});
  assert.deepEqual(store.outbox().entries, ['torii']);
});

test('applyAnswer queues the entry and the record in the same save', async () => {
  const inner = memoryStore();
  const store = await tracked(inner, { now: clock() });
  const saved = await store.applyAnswer({ entry: entry('koppie', { reviews: 1 }), record: record('koppie', '2026-12-05T10:00:00.000Z'), meta: { days: { '2026-12-05': { seconds: 9 } }, session: { at: 1 } } });
  assert.ok(saved.id);
  const box = store.outbox();
  assert.deepEqual(box.entries, ['koppie']);
  assert.deepEqual(box.log, [saved.id]);
  assert.equal(box.profile, true);
  // The marks were written by the same save as the answer, so a crash cannot separate them.
  assert.deepEqual((await inner.getMeta('sync:outbox')).log, [saved.id]);
  assert.ok(store.stamps().days);
  assert.equal(store.stamps().session, undefined);
});

test('setMeta on a synced key stamps it and marks the profile', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.setMeta('settings', { dailyMinutes: 15 });
  assert.equal(store.outbox().profile, true);
  assert.equal(store.stamps().settings, '2026-12-05T10:00:01.000Z');
});

test('setMeta on session queues nothing', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.setMeta('session', { at: 2 });
  await store.setMeta('recent', []);
  assert.deepEqual(store.outbox(), { entries: [], gone: {}, log: [], profile: false });
});

test('settle removes what was pushed', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.putEntry(entry('loggia'));
  const saved = await store.addLog(record('loggia', '2026-12-05T10:00:00.000Z'));
  await store.setMeta('pace', { judge: 9 });
  await store.deleteEntry('torii');
  const taken = store.take();
  assert.deepEqual(taken.log, [saved.id]);
  await store.settle(taken);
  assert.deepEqual(store.outbox(), { entries: [], gone: {}, log: [], profile: false });
});

test('settle keeps an entry that changed after the push began', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.putEntry(entry('loggia'));
  await store.putEntry(entry('nilotic'));
  await store.setMeta('settings', { dailyMinutes: 5 });
  const taken = store.take();
  await store.putEntry(entry('loggia', { head: 'Loggia' }));
  await store.setMeta('settings', { dailyMinutes: 20 });
  await store.settle(taken);
  assert.deepEqual(store.outbox().entries, ['loggia']);
  assert.equal(store.outbox().profile, true);
});

test('queueAll queues every entry, record, and the profile', async () => {
  const inner = memoryStore();
  await inner.putEntry(entry('a'));
  await inner.putEntry(entry('b'));
  const r = await inner.addLog(record('a', '2026-12-05T10:00:00.000Z'));
  const store = await tracked(inner, { now: clock() });
  assert.deepEqual(store.outbox().entries, []);
  await store.queueAll();
  assert.deepEqual(store.outbox().entries.sort(), ['a', 'b']);
  assert.deepEqual(store.outbox().log, [r.id]);
  assert.equal(store.outbox().profile, true);
});

test('the outbox survives a reopen', async () => {
  const inner = memoryStore();
  const first = await tracked(inner, { now: clock() });
  await first.putEntry(entry('loggia'));
  await first.deleteEntry('torii');
  const second = await tracked(inner, { now: clock() });
  assert.deepEqual(second.outbox().entries, ['loggia']);
  assert.ok(second.outbox().gone.torii);
});

test('a local change is announced, a raw write is not', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  let calls = 0;
  store.onLocalChange(() => { calls += 1; });
  await store.putEntry(entry('loggia'));
  await store.raw.putEntry(entry('nilotic'));
  assert.equal(calls, 1);
  assert.deepEqual(store.outbox().entries, ['loggia']);
});

test('logByIds returns the named records and allLog returns all', async () => {
  const inner = memoryStore();
  const a = await inner.addLog(record('a', '2026-12-05T10:00:00.000Z'));
  const b = await inner.addLog(record('b', '2026-12-05T10:01:00.000Z'));
  assert.deepEqual((await inner.logByIds([b.id, 'missing'])).map((r) => r.id), [b.id]);
  assert.deepEqual((await inner.allLog()).map((r) => r.id), [a.id, b.id]);
});

test('a save that overlaps a settle keeps its mark', async () => {
  const inner = slow(memoryStore());
  const store = await tracked(inner, { now: clock() });
  await store.putEntry(entry('a'));
  const taken = store.take();
  await Promise.all([store.settle(taken), store.putEntry(entry('b'))]);
  assert.deepEqual(store.outbox().entries, ['b']);
  assert.deepEqual((await inner.getMeta('sync:outbox')).entries, ['b']);
});

test('an answer that overlaps a settle keeps its marks in the database', async () => {
  const inner = slow(memoryStore());
  const store = await tracked(inner, { now: clock() });
  await store.putEntry(entry('a'));
  const taken = store.take();
  const [, saved] = await Promise.all([
    store.settle(taken),
    store.applyAnswer({ entry: entry('b', { reviews: 1 }), record: record('b', '2026-12-05T10:00:00.000Z'), meta: {} }),
  ]);
  const stored = await inner.getMeta('sync:outbox');
  assert.deepEqual(stored.entries, ['b']);
  assert.deepEqual(stored.log, [saved.id]);
  assert.deepEqual(store.outbox().log, [saved.id]);
});

test('many overlapping writes all keep their marks', async () => {
  const inner = slow(memoryStore(), 2);
  const store = await tracked(inner, { now: clock() });
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => store.putEntry(entry(id))));
  assert.deepEqual(store.outbox().entries.sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual((await inner.getMeta('sync:outbox')).entries.sort(), ['a', 'b', 'c', 'd', 'e']);
});

test('a merge step that runs while he saves does not lose the save or its mark', async () => {
  const store = await tracked(slow(memoryStore()), { now: clock() });
  await store.putEntry(entry('x'));
  const seen = [];
  // Sync reads the entry, finds it equal to the account's copy, and drops the mark. He saves meanwhile.
  const merge = store.exclusive(async (direct) => {
    seen.push((await store.raw.getEntry('x')).head);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await direct.unqueueEntry('x');
  });
  const edit = store.putEntry(entry('x', { head: 'X' }));
  await Promise.all([merge, edit]);
  assert.deepEqual(seen, ['x']);
  assert.deepEqual(store.outbox().entries, ['x']);
  assert.equal((await store.raw.getEntry('x')).head, 'X');
});

test('a step that fails does not block the steps after it', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await assert.rejects(store.exclusive(async () => { throw new Error('merge failed'); }));
  await store.putEntry(entry('a'));
  assert.deepEqual(store.outbox().entries, ['a']);
});

test('a delete made before the first sync is still remembered', async () => {
  const inner = memoryStore();
  const store = await makeTracked(inner, { now: clock() });
  await store.putEntry(entry('a'));
  await store.putEntry(entry('b'));
  await store.deleteEntry('a');
  assert.deepEqual(store.outbox().entries, []);
  assert.ok(store.outbox().gone.a);
  await store.queueAll();
  assert.deepEqual(store.outbox().entries, ['b']);
  assert.ok(store.outbox().gone.a);
});

test('before the first sync nothing is queued, and queueAll turns tracking on', async () => {
  const inner = memoryStore();
  const store = await makeTracked(inner, { now: clock() });
  await store.putEntry(entry('a'));
  await store.applyAnswer({ entry: entry('a', { reviews: 1 }), record: record('a', '2026-12-05T10:00:00.000Z'), meta: { days: {} } });
  await store.setMeta('settings', { dailyMinutes: 5 });
  assert.deepEqual(store.outbox(), { entries: [], gone: {}, log: [], profile: false });
  assert.equal(await inner.getMeta('sync:outbox', null), null);
  // The times of settings changes are still kept, because the first merge needs them.
  assert.ok(store.stamps().settings);
  await store.queueAll();
  assert.deepEqual(store.outbox().entries, ['a']);
  assert.equal(store.outbox().log.length, 1);
  await store.putEntry(entry('b'));
  assert.deepEqual(store.outbox().entries.sort(), ['a', 'b']);
});

test('a device that has synced before keeps tracking after a reopen', async () => {
  const inner = memoryStore();
  await inner.setMeta('sync:uid', 'u1');
  const store = await makeTracked(inner, { now: clock() });
  await store.putEntry(entry('a'));
  assert.deepEqual(store.outbox().entries, ['a']);
});

test('saving the place marks the profile for sending', async () => {
  const store = await tracked(memoryStore(), { now: clock() });
  await store.setMeta('place', { events: [], words: {} });
  assert.equal(store.outbox().profile, true);
  assert.ok(store.stamps().place);
});
