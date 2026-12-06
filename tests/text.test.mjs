import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, distance, blank, usesWord } from '../src/core/text.js';

test('usesWord finds the word, an inflected form, and a listed form', () => {
  assert.equal(usesWord('The monk scraped the palimpsest clean.', ['palimpsest']), true);
  assert.equal(usesWord('Two palimpsests lay on the desk.', ['palimpsest']), true);
  assert.equal(usesWord('She spoke sanguinely of the harvest.', ['sanguine']), true);
  assert.equal(usesWord('The mice ran under the door.', ['mouse', 'mice']), true);
  assert.equal(usesWord('He was called a RARA AVIS in the press.', ['rara avis']), true);
  assert.equal(usesWord('A café table stood empty.', ['cafe']), true);
});

test('usesWord is false for a note about the word that does not use it', () => {
  assert.equal(usesWord('Typically refers to a multi-layered work, e.g.: new ads covering old on a roadside sign.', ['palimpsest']), false);
  assert.equal(usesWord('The mice ran under the door.', ['mouse']), false);
  assert.equal(usesWord('A decade passed.', ['cad']), false);
  assert.equal(usesWord('', ['palimpsest']), false);
  assert.equal(usesWord('Any sentence.', []), false);
});

test('normalize lowers case, trims, collapses spaces, drops end punctuation', () => {
  assert.equal(normalize('  Rarae   Aves. '), 'rarae aves');
});

test('normalize removes accents', () => {
  assert.equal(normalize('Café'), 'cafe');
});

test('normalize keeps hyphens and apostrophes inside a word', () => {
  assert.equal(normalize("Cat's-eye!"), "cat's-eye");
});

test('normalize of nothing is an empty string', () => {
  assert.equal(normalize('   '), '');
  assert.equal(normalize(undefined), '');
});

test('distance counts single-letter edits', () => {
  assert.equal(distance('chatoyency', 'chatoyancy'), 1);
  assert.equal(distance('kopie', 'koppie'), 1);
  assert.equal(distance('torii', 'torii'), 0);
  assert.equal(distance('', 'abc'), 3);
});

test('blank replaces the word with a gap', () => {
  assert.equal(blank('A shaded loggia ran along it.', ['loggia']), 'A shaded ____ ran along it.');
});

test('blank ignores case and matches whole words only', () => {
  assert.equal(blank('Loggia after loggia.', ['loggia']), '____ after loggia.');
  assert.equal(blank('The loggias were full.', ['loggia']), null);
});

test('blank tries each listed form', () => {
  assert.equal(blank('They were rarae aves indeed.', ['rara avis', 'rarae aves']), 'They were ____ indeed.');
});

test('blank returns null when no form is in the sentence', () => {
  assert.equal(blank('No match here.', ['torii']), null);
});
