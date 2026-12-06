import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeToReload, versionOf } from '../src/core/update.js';

test('the page may load a new version while he reads a list, an entry, or settings', () => {
  for (const route of ['today', 'library', 'entry', 'progress', 'settings']) {
    assert.equal(safeToReload({ route, typing: false, busy: false }), true, route);
  }
});

test('the page waits while a study session, an edit form, or a lookup is open', () => {
  for (const route of ['study', 'edit', 'lookup']) {
    assert.equal(safeToReload({ route, typing: false, busy: false }), false, route);
  }
});

test('the page waits while he is typing or while something is being saved', () => {
  assert.equal(safeToReload({ route: 'today', typing: true, busy: false }), false);
  assert.equal(safeToReload({ route: 'entry', typing: false, busy: true }), false);
});

test('the version is read from the address of the app script', () => {
  assert.equal(versionOf('https://example.github.io/rara-avis/app.js?v=05dbad70aa'), '05dbad70aa');
  assert.equal(versionOf('http://localhost:8833/app.js'), '');
  assert.equal(versionOf(''), '');
  assert.equal(versionOf(null), '');
});
