// The parts every puzzle uses. The crossword has its own tests (crossword.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskWord, originClue, seeded, shuffled } from '../src/core/puzzle.js';

const word = (head, extra = {}) => ({
  id: head, head, level: 1, savedAt: '2026-12-01T10:00:00.000Z', sense: { text: `the meaning of ${head}` }, ...extra,
});
const withOrigin = (head, text, extra = {}) => word(head, { origin: { text, src: 'wiktionary' }, ...extra });

test('the word and its forms are blanked out of a clue, and the rest is left as it was', () => {
  assert.equal(maskWord('Latin halcyon (“kingfisher”)', 'halcyon'), 'Latin ____ (“kingfisher”)');
  assert.equal(maskWord('From Latin Halcyon.', 'halcyon'), 'From Latin ____.');
  assert.equal(maskWord('Ultimately from Ancient Greek παλίμψηστος (palímpsēstos).', 'palimpsest'), 'Ultimately from Ancient Greek παλίμψηστος (____).');
  assert.equal(maskWord('From French filigrane, from Italian filigrana, from Latin fīlum (“thread”).', 'filigree'),
    'From French ____, from Italian ____, from Latin fīlum (“thread”).');
  assert.equal(maskWord('From petr(o)- + ichor.', 'petrichor'), 'From petr(o)- + ichor.', 'its parts are the clue');
  assert.equal(maskWord('The Galen Syriac Palimpsest', 'palimpsest'), 'The Galen Syriac ____');
});

test('an origin is a clue only when enough of it is left after the blanks', () => {
  assert.equal(originClue(withOrigin('fumarole', 'Borrowed from Italian fumarole.')), null);
  assert.equal(originClue(withOrigin('halcyon', 'Latin halcyon (“kingfisher”)')), 'Latin ____ (“kingfisher”)');
  assert.equal(originClue(word('plain')), null);
  const long = withOrigin('gnomon', `From Latin gnomon, ${'from a long chain of older words, '.repeat(12)}and so on.`);
  assert.ok(originClue(long).length <= 280, 'a long origin is cut');
  assert.ok(originClue(long).endsWith('...'));
});

test('chance is the same for the same text, and a shuffle keeps every item', () => {
  const [a, b, c] = ['2026-12-16', '2026-12-16', '2026-12-17'].map((text) => seeded(text)()).map(Number);
  assert.equal(a, b);
  assert.notEqual(a, c);
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  const mixed = shuffled(list, seeded('x'));
  assert.deepEqual([...mixed].sort(), list);
  assert.deepEqual(list, [1, 2, 3, 4, 5, 6, 7, 8], 'the list itself is left alone');
});
