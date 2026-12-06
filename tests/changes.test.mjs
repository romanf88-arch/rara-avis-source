import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serialChanges } from '../src/core/changes.js';

// A store whose reads and writes take a little time, like IndexedDB.
function slowStore(value) {
  let stored = value;
  const wait = () => new Promise((r) => setTimeout(r, 5));
  return {
    read: async () => { await wait(); return structuredClone(stored); },
    write: async (next) => { await wait(); stored = structuredClone(next); },
    now: () => stored,
  };
}

test('two changes started at the same moment are both kept', async () => {
  const store = slowStore({ events: [], words: {} });
  const changes = serialChanges(store);
  await Promise.all([
    changes.change((p) => ({ ...p, events: [...p.events, 'chess-set'] })),
    changes.change((p) => ({ ...p, words: { ...p.words, torii: 'map' } })),
  ]);
  assert.deepEqual(store.now(), { events: ['chess-set'], words: { torii: 'map' } });
});

test('each change sees the copy the change before it wrote, and gets back what it wrote', async () => {
  const store = slowStore({ n: 0 });
  const changes = serialChanges(store);
  const seen = [];
  const results = await Promise.all([1, 2, 3].map(() => changes.change((p) => { seen.push(p.n); return { n: p.n + 1 }; })));
  assert.deepEqual(seen, [0, 1, 2]);
  assert.deepEqual(results.map((r) => r.n), [1, 2, 3]);
});

test('a change that fails does not stop the ones after it', async () => {
  const store = slowStore({ n: 0 });
  const changes = serialChanges(store);
  const failed = changes.change(() => { throw new Error('no'); });
  const next = changes.change((p) => ({ n: p.n + 1 }));
  await assert.rejects(failed);
  assert.equal((await next).n, 1);
});
