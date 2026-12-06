import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '../src/data/store.js';
import { tracked } from '../src/sync/tracked.js';
import { createSync } from '../src/sync/engine.js';
import { loadScheduler } from '../src/core/schedule.js';
import { fakeRemote } from './helpers/fake-remote.mjs';

await loadScheduler(0.9);

const entry = (id, extra = {}) => ({
  id, head: id, sense: { text: `meaning of ${id}`, src: 'wiktionary' },
  level: 0, card: null, due: null, reviews: 0, upStreak: 0, seenRewards: [], retired: false,
  savedAt: '2026-12-03T18:00:00.000Z', updatedAt: '2026-12-03T18:00:00.000Z', ...extra,
});
const record = (id, entryId, at, grade = 'good') => ({ id, entryId, at, grade, exercise: 'pickMeaning', level: 1, right: grade !== 'again', hint: false, slip: false, ms: 4000 });

async function device(remote, { uid = 'u1', seed = async () => {}, retryMs = 30000 } = {}) {
  const inner = memoryStore();
  await seed(inner);
  const store = await tracked(inner);
  const applied = [];
  const statuses = [];
  const sync = createSync({ store, remote, uid, retention: () => 0.9, onApplied: (c) => applied.push(c), onStatus: (s) => statuses.push(s), delayMs: 0, retryMs });
  return { inner, store, sync, applied, statuses };
}

test('first sign-in uploads local words and downloads remote words', async () => {
  const remote = fakeRemote();
  remote.write({ entries: [entry('torii')], log: [record('r9', 'torii', '2026-12-04T10:00:00.000Z')] });
  const d = await device(remote, { seed: async (s) => {
    await s.putEntry(entry('loggia'));
    await s.addLog(record('r1', 'loggia', '2026-12-04T09:00:00.000Z'));
    await s.setMeta('settings', { dailyMinutes: 15 });
  } });
  await d.sync.start();
  await d.sync.idle();
  assert.equal((await d.inner.getEntry('torii')).head, 'torii');
  assert.equal(remote.entry('loggia').head, 'loggia');
  assert.deepEqual(remote.logIds().sort(), ['r1', 'r9']);
  assert.deepEqual((await d.inner.allLog()).map((r) => r.id).sort(), ['r1', 'r9']);
  assert.equal(remote.profile().settings.dailyMinutes, 15);
  assert.deepEqual(d.store.outbox(), { entries: [], gone: {}, log: [], profile: false });
  assert.equal(d.sync.status(), 'synced');
  assert.equal(await d.inner.getMeta('sync:uid'), 'u1');
});

const fourAnswers = ['2026-11-20', '2026-11-22', '2026-11-27', '2026-12-04'].map((day, i) => record(`r-acct-${i}`, 'loggia', `${day}T10:00:00.000Z`));

test('a word studied only on the other device keeps that schedule, and a text edit made here survives', async () => {
  const remote = fakeRemote();
  remote.write({
    entries: [entry('loggia', { reviews: 4, level: 3, due: '2026-12-20T12:00:00.000Z', card: { stability: 9 }, updatedAt: '2026-12-04T10:00:00.000Z' })],
    log: fourAnswers,
  });
  const d = await device(remote, { seed: async (s) => {
    await s.putEntry(entry('loggia', { sense: { text: 'my own wording', src: 'you' }, editedAt: '2026-12-05T09:00:00.000Z', updatedAt: '2026-12-05T09:00:00.000Z' }));
  } });
  await d.sync.start();
  await d.sync.idle();
  const local = await d.inner.getEntry('loggia');
  assert.equal(local.reviews, 4);
  assert.equal(local.level, 3);
  assert.deepEqual(local.card, { stability: 9 });
  assert.equal(local.due, '2026-12-20T12:00:00.000Z');
  assert.equal(local.sense.text, 'my own wording');
  assert.deepEqual(remote.entry('loggia'), local);
  assert.equal((await d.inner.logFor('loggia')).length, 4);
});

test('a word studied on both devices gets a schedule built from all the answers', async () => {
  for (const split of [false, true]) {
    const remote = fakeRemote();
    remote.split = split;
    remote.write({
      entries: [entry('loggia', { reviews: 4, level: 3, due: '2026-12-20T12:00:00.000Z', card: { stability: 9 }, updatedAt: '2026-12-04T10:00:00.000Z' })],
      log: fourAnswers,
    });
    const d = await device(remote, { seed: async (s) => {
      await s.putEntry(entry('loggia', { reviews: 1, level: 1, sense: { text: 'my own wording', src: 'you' }, editedAt: '2026-12-05T09:00:00.000Z', updatedAt: '2026-12-05T09:00:00.000Z' }));
      await s.addLog(record('r-here', 'loggia', '2026-12-05T09:30:00.000Z'));
    } });
    await d.sync.start();
    await d.sync.idle();
    const local = await d.inner.getEntry('loggia');
    assert.equal(local.reviews, 5, `split ${split}`);
    assert.equal(local.level, 3, 'the level comes from the copy with more reviews');
    assert.equal(local.card.lastReviewAt, '2026-12-05T09:30:00.000Z');
    assert.equal(local.sense.text, 'my own wording');
    assert.deepEqual(remote.entry('loggia'), local);
    assert.equal(remote.logIds().length, 5);
    assert.deepEqual(d.store.outbox(), { entries: [], gone: {}, log: [], profile: false });
  }
});

test('answers from two devices are both kept and the card is rebuilt', async () => {
  const remote = fakeRemote();
  // The other device answered once and sent its copy.
  remote.write({ entries: [entry('koppie', { reviews: 1, level: 2, updatedAt: '2026-12-05T10:00:00.000Z' })], log: [record('r-b', 'koppie', '2026-12-05T10:00:00.000Z')] });
  const d = await device(remote, { seed: async (s) => {
    await s.putEntry(entry('koppie', { reviews: 1, level: 2, updatedAt: '2026-12-04T10:00:00.000Z' }));
    await s.addLog(record('r-a', 'koppie', '2026-12-04T10:00:00.000Z'));
  } });
  await d.sync.start();
  await d.sync.idle();
  const local = await d.inner.getEntry('koppie');
  assert.equal(local.reviews, 2);
  assert.ok(local.card && local.card.lastReviewAt === '2026-12-05T10:00:00.000Z');
  assert.ok(new Date(local.due) > new Date('2026-12-05T10:00:00.000Z'));
  assert.deepEqual((await d.inner.logFor('koppie')).map((r) => r.id), ['r-a', 'r-b']);
  assert.deepEqual(remote.logIds().sort(), ['r-a', 'r-b']);
  assert.equal(remote.entry('koppie').reviews, 2);
  assert.ok(d.applied.some((c) => c.entries.includes('koppie')));
});

test('a change made during a push stays queued and is sent next', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('nilotic')); } });
  let open;
  remote.gate = new Promise((resolve) => { open = resolve; });
  await d.sync.start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(remote.pushes.length, 1);
  await d.store.putEntry(entry('nilotic', { head: 'Nilotic', editedAt: '2026-12-06T09:00:00.000Z', updatedAt: '2026-12-06T09:00:00.000Z' }));
  remote.gate = null;
  open();
  await d.sync.idle();
  assert.equal(remote.entry('nilotic').head, 'Nilotic');
  assert.equal((await d.inner.getEntry('nilotic')).head, 'Nilotic');
  assert.deepEqual(d.store.outbox().entries, []);
});

test('a remote tombstone removes the local entry, and a local delete is sent as a tombstone', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('torii')); await s.putEntry(entry('loggia')); } });
  await d.sync.start();
  await d.sync.idle();
  remote.write({ entries: [{ id: 'torii', gone: true, editedAt: '2026-12-06T09:00:00.000Z' }] });
  await d.sync.idle();
  assert.equal(await d.inner.getEntry('torii'), null);
  await d.store.deleteEntry('loggia');
  await d.sync.flushNow();
  await d.sync.idle();
  assert.equal(remote.entry('loggia').gone, true);
  assert.deepEqual(d.store.outbox().gone, {});
});

test('a remote change to a clean entry replaces it and queues nothing', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('loggia')); } });
  await d.sync.start();
  await d.sync.idle();
  const before = remote.pushes.length;
  remote.write({ entries: [entry('loggia', { head: 'Loggia', editedAt: '2026-12-06T09:00:00.000Z', updatedAt: '2026-12-06T09:00:00.000Z' })] });
  await d.sync.idle();
  assert.equal((await d.inner.getEntry('loggia')).head, 'Loggia');
  assert.equal(remote.pushes.length, before);
  assert.deepEqual(d.store.outbox().entries, []);
});

test('a remote profile replaces older local settings and merges the calendar', async () => {
  const remote = fakeRemote();
  remote.write({ profile: { settings: { dailyMinutes: 20 }, pace: {}, keys: { wordnik: 'k' }, days: { '2026-12-04': { seconds: 600, finished: true } }, stamps: { settings: '2026-12-05T00:00:00.000Z', keys: '2026-12-05T00:00:00.000Z' } } });
  const d = await device(remote, { seed: async (s) => { await s.setMeta('days', { '2026-12-05': { seconds: 300 } }); } });
  await d.sync.start();
  await d.sync.idle();
  assert.equal((await d.inner.getMeta('settings')).dailyMinutes, 20);
  assert.equal((await d.inner.getMeta('keys')).wordnik, 'k');
  assert.deepEqual(Object.keys(await d.inner.getMeta('days')), ['2026-12-04', '2026-12-05']);
  assert.deepEqual(Object.keys(remote.profile().days), ['2026-12-04', '2026-12-05']);
  assert.equal(d.store.stamps().settings, '2026-12-05T00:00:00.000Z');
  assert.ok(d.applied.some((c) => c.profile));
});

test('the cursor is saved and reused', async () => {
  const remote = fakeRemote();
  remote.write({ entries: [entry('torii')] });
  const d = await device(remote);
  await d.sync.start();
  await d.sync.idle();
  assert.equal(remote.lastCursor, null);
  d.sync.stop();
  const again = createSync({ store: d.store, remote, uid: 'u1', delayMs: 0 });
  await again.start();
  await again.idle();
  assert.ok(remote.lastCursor && remote.lastCursor.n >= 1);
});

test('a different account queues everything again and starts from no cursor', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('loggia')); } });
  await d.sync.start();
  await d.sync.idle();
  d.sync.stop();
  const other = fakeRemote();
  const second = createSync({ store: d.store, remote: other, uid: 'u2', delayMs: 0 });
  await second.start();
  await second.idle();
  assert.equal(other.lastCursor, null);
  assert.equal(other.entry('loggia').head, 'loggia');
  assert.equal(await d.inner.getMeta('sync:uid'), 'u2');
});

test('a denied listener reports denied and pushes nothing', async () => {
  const remote = fakeRemote();
  remote.denied = true;
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('loggia')); } });
  await d.sync.start();
  await d.sync.idle();
  await d.sync.flushNow();
  assert.equal(d.sync.status(), 'denied');
  assert.equal(remote.pushes.length, 0);
  assert.deepEqual(d.store.outbox().entries, ['loggia']);
});

test('a failed push reports an error and keeps the outbox', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { seed: async (s) => { await s.putEntry(entry('loggia')); } });
  remote.push = async () => { throw new Error('unavailable'); };
  await d.sync.start();
  await d.sync.idle();
  assert.equal(d.sync.status(), 'error');
  assert.deepEqual(d.store.outbox().entries, ['loggia']);
  d.sync.stop();
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a failed merge does not move the cursor, and the batch is fetched again', async () => {
  const remote = fakeRemote();
  const d = await device(remote, { retryMs: 400 });
  await d.sync.start();
  await d.sync.idle();
  const before = await d.inner.getMeta('sync:cursor');
  const putEntry = d.inner.putEntry;
  let failures = 1;
  d.inner.putEntry = async (...args) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('The disk is full.');
    }
    return putEntry(...args);
  };
  remote.write({ entries: [entry('torii')] });
  await pause(40);
  assert.equal(d.sync.status(), 'error');
  assert.deepEqual(await d.inner.getMeta('sync:cursor'), before);
  // A later write must not move the cursor past the failed batch either.
  remote.write({ entries: [entry('koppie')] });
  await pause(40);
  assert.deepEqual(await d.inner.getMeta('sync:cursor'), before);
  assert.equal(await d.inner.getEntry('koppie'), null);
  await d.sync.idle();
  assert.equal((await d.inner.getEntry('torii')).head, 'torii');
  assert.equal((await d.inner.getEntry('koppie')).head, 'koppie');
  assert.equal(d.sync.status(), 'synced');
  d.sync.stop();
});

test('a listener that fails is started again', async () => {
  const remote = fakeRemote();
  remote.write({ entries: [entry('torii')] });
  remote.failListens = 1;
  const d = await device(remote, { retryMs: 400 });
  await d.sync.start();
  await pause(40);
  assert.equal(d.sync.status(), 'error');
  assert.equal(remote.listens, 1);
  await d.sync.idle();
  assert.equal(remote.listens, 2);
  assert.equal((await d.inner.getEntry('torii')).head, 'torii');
  assert.equal(d.sync.status(), 'synced');
  d.sync.stop();
});

test('a record that cannot be replayed does not stop sync', async () => {
  const remote = fakeRemote();
  remote.write({
    entries: [entry('koppie', { reviews: 1, level: 2 })],
    log: [record('r1', 'koppie', '2026-12-04T10:00:00.000Z'), { id: 'r2', entryId: 'koppie', at: 'not a date', grade: 'splendid' }],
  });
  const d = await device(remote);
  await d.sync.start();
  await d.sync.idle();
  assert.equal(d.sync.status(), 'synced');
  assert.equal((await d.inner.getEntry('koppie')).reviews, 1);
  assert.equal((await d.inner.allLog()).length, 2);
});

test('this device\'s own profile coming back from the account causes no second upload', async () => {
  const remote = fakeRemote();
  const d = await device(remote);
  await d.sync.start();
  await d.sync.idle();
  const before = remote.pushes.length;
  await d.store.applyAnswer({ entry: entry('loggia', { reviews: 1 }), record: record('r1', 'loggia', '2026-12-05T10:00:00.000Z'), meta: { days: { '2026-12-05': { seconds: 12, finished: false, repaired: false } }, pace: { judge: 9 } } });
  await d.sync.flushNow();
  await d.sync.idle();
  assert.equal(remote.pushes.length, before + 1);
  assert.equal(d.store.outbox().profile, false);
});

test('the place travels with the profile and is merged on this device', async () => {
  const remote = fakeRemote();
  const there = { id: 'e1', kind: 'buy', at: '2026-12-05T10:00:00.000Z', price: 30, item: 'globe' };
  const here = { id: 'e2', kind: 'buy', at: '2026-12-05T11:00:00.000Z', price: 31, item: 'map' };
  remote.write({ profile: { settings: {}, pace: {}, keys: {}, days: {}, place: { events: [there], words: {} }, stamps: { place: '2026-12-05T10:00:00.000Z' } } });
  const d = await device(remote, { seed: async (s) => { await s.setMeta('place', { events: [here], words: {} }); } });
  await d.sync.start();
  await d.sync.idle();
  assert.deepEqual((await d.inner.getMeta('place')).events.map((e) => e.id), ['e1', 'e2']);
  assert.deepEqual(remote.profile().place.events.map((e) => e.id), ['e1', 'e2']);
});

test('a device on an old build that drops the place does not start a push loop', async () => {
  const remote = fakeRemote();
  const ev = { id: 'e1', kind: 'buy', at: '2026-12-05T10:00:00.000Z', price: 30, item: 'globe' };
  const d = await device(remote, { seed: async (s) => { await s.setMeta('place', { events: [ev], words: {} }); } });
  // The old build keeps its own copy of the profile, without the place, and writes it back after each push.
  let echoes = 0;
  const push = remote.push.bind(remote);
  remote.push = async (data) => {
    await push(data);
    if (data.profile && data.profile.place && echoes < 20) {
      echoes += 1;
      const { place, ...old } = data.profile;
      queueMicrotask(() => remote.write({ profile: { ...old, stamps: { ...old.stamps, settings: new Date(Date.now() + echoes).toISOString() } } }));
    }
  };
  await d.sync.start();
  await pause(500);
  const profilePushes = remote.pushes.filter((p) => p.profile).length;
  assert.ok(profilePushes <= 4, `${profilePushes} profile pushes in half a second`);
  assert.deepEqual((await d.inner.getMeta('place')).events.map((e) => e.id), ['e1']);
  d.sync.stop();
});
