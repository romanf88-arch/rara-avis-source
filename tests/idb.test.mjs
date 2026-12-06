import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idbStore, memoryStore } from '../src/data/store.js';

const entry = (over = {}) => ({ id: 'loggia', head: 'loggia', level: 3, reviews: 0, ...over });
const record = { entryId: 'loggia', at: '2026-12-04T17:00:00.000Z', grade: 'good', right: true };

for (const [name, make] of [['the browser store', idbStore], ['the memory store', async () => memoryStore()]]) {
  test(`${name} saves one answer as a whole: entry, record, and settings together`, async () => {
    const store = await make();
    await store.putEntry(entry());
    const saved = await store.applyAnswer({
      entry: entry({ level: 4, reviews: 1 }),
      record,
      meta: { days: { '2026-12-04': { seconds: 8 } }, session: { at: 1 }, pace: { typeWord: 12 } },
    });
    assert.ok(saved.id);
    assert.equal((await store.getEntry('loggia')).level, 4);
    assert.equal((await store.logFor('loggia')).length, 1);
    assert.deepEqual(await store.getMeta('session', null), { at: 1 });
    assert.deepEqual(await store.getMeta('days', null), { '2026-12-04': { seconds: 8 } });
    assert.deepEqual(await store.getMeta('pace', null), { typeWord: 12 });
  });

  test(`${name} saves an answer with no record, for a word that was only met`, async () => {
    const store = await make();
    const saved = await store.applyAnswer({ entry: entry({ id: 'torii', head: 'torii' }), record: null, meta: { session: { at: 2 } } });
    assert.equal(saved, null);
    assert.equal((await store.getEntry('torii')).head, 'torii');
    assert.deepEqual(await store.getMeta('session', null), { at: 2 });
  });
}

test('the browser store is a real store here, not the temporary one', async () => {
  const store = await idbStore();
  assert.equal(store.temporary, false);
});

test('if any part of an answer cannot be saved, the browser store saves none of it', async () => {
  const store = await idbStore();
  await store.putEntry(entry({ id: 'koppie', head: 'koppie', level: 2 }));
  await store.setMeta('session', { at: 0 });
  const bad = { session: { at: 1, broken: () => {} } }; // a function cannot be stored
  await assert.rejects(store.applyAnswer({ entry: entry({ id: 'koppie', head: 'koppie', level: 3 }), record: { ...record, entryId: 'koppie' }, meta: bad }));
  assert.equal((await store.getEntry('koppie')).level, 2);
  assert.equal((await store.logFor('koppie')).length, 0);
  assert.deepEqual(await store.getMeta('session', null), { at: 0 });
});
