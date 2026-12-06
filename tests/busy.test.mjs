import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLock } from '../src/core/busy.js';

test('a second call while the first is still running is ignored', async () => {
  const lock = createLock();
  let runs = 0;
  let release;
  const slow = () => lock.run(async () => { runs += 1; await new Promise((r) => { release = r; }); return 'done'; });
  const first = slow();
  const second = slow();
  assert.equal(await second, undefined);
  assert.equal(lock.busy, true);
  release();
  assert.equal(await first, 'done');
  assert.equal(runs, 1);
  assert.equal(lock.busy, false);
});

test('it runs again once the first call has finished', async () => {
  const lock = createLock();
  let runs = 0;
  await lock.run(async () => { runs += 1; });
  await lock.run(async () => { runs += 1; });
  assert.equal(runs, 2);
});

test('it is free again after a failure, and the failure is passed on', async () => {
  const lock = createLock();
  await assert.rejects(lock.run(async () => { throw new Error('disk full'); }), /disk full/);
  assert.equal(lock.busy, false);
  assert.equal(await lock.run(async () => 'ok'), 'ok');
});
