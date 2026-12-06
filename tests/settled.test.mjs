import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSettled } from '../src/sync/settled.js';

const cloud = (o) => ({ configured: true, ready: true, known: true, user: null, sync: 'off', ...o });

test('with no cloud set up, background work may start at once', () => {
  assert.equal(isSettled({ configured: false }), true);
});

test('background work waits until the app has heard whether anyone is signed in', () => {
  assert.equal(isSettled(cloud({ ready: false, known: false })), false);
  assert.equal(isSettled(cloud({ known: false })), false);
  assert.equal(isSettled(cloud({ known: true })), true);
});

test('when he is signed in, background work waits for the first sync', () => {
  assert.equal(isSettled(cloud({ user: { uid: 'u' }, sync: 'starting' })), false);
  assert.equal(isSettled(cloud({ user: { uid: 'u' }, sync: 'sending' })), false);
  assert.equal(isSettled(cloud({ user: { uid: 'u' }, sync: 'synced' })), true);
  assert.equal(isSettled(cloud({ user: { uid: 'u' }, sync: 'denied' })), true);
});
