import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, slug, SOURCES } from '../src/core/entry.js';

// The ten words the demo (and a test build) starts with: neutral rare words, made by the app's own lookup from
// the free sources (tools/make-seed.mjs). An app with a Firebase project starts empty.
const seed = JSON.parse(readFileSync(new URL('../src/data/demo-seed.json', import.meta.url), 'utf8'));
const HEADS = ['palimpsest', 'verdigris', 'filigree', 'crepuscular', 'halcyon', 'petrichor', 'orrery', 'fumarole', 'gnomon', 'gloaming'];
test('the demo starts with ten neutral words, saved in order', () => {
  assert.deepEqual(seed.map((e) => e.head), HEADS);
  const saved = seed.map((e) => e.savedAt);
  assert.deepEqual([...saved].sort(), saved);
});

for (const entry of seed) {
  test(`${entry.head}: is a well-formed entry from the free sources, with no AI`, () => {
    assert.deepEqual(validate(entry), []);
    assert.equal(entry.id, slug(entry.head));
    assert.equal(entry.level, 0);
    assert.equal(entry.card, null);
    assert.equal(entry.made.by, 'free');
    assert.ok(entry.sense && entry.sense.text);
    assert.ok(entry.origin && entry.origin.text);
    // Every text here is quoted from a source as it is (Wiktionary's quotations keep their dashes), so the
    // no-dash rule for text the app writes does not apply.
    const text = JSON.stringify(entry);
    const srcs = [...text.matchAll(/"(?:src|firstUseSrc|audioSrc)":"([^"]+)"/g)].map((m) => m[1]);
    for (const src of srcs) assert.ok(SOURCES.includes(src) && src !== 'ai', src);
  });

  test(`${entry.head}: has a credited picture from Wikimedia Commons`, () => {
    for (const key of ['thumb', 'alt', 'credit', 'license', 'page']) assert.ok(entry.picture[key], `picture ${key}`);
    assert.match(entry.picture.thumb, /^https:\/\/(thumb|upload)\.wikimedia\.org\//);
    assert.match(entry.picture.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  });
}
