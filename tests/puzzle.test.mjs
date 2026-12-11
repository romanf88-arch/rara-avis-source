// The daily puzzle on the opening screen, built from his own saved words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskWord, originClue, puzzleFor } from '../src/core/puzzle.js';

const DAY = new Date(2026, 11, 10, 9, 0);
const word = (head, extra = {}) => ({
  id: head, head, level: 1, savedAt: '2026-12-01T10:00:00.000Z', sense: { text: `the meaning of ${head}` }, ...extra,
});
const withOrigin = (head, text, extra = {}) => word(head, { origin: { text, src: 'wiktionary' }, ...extra });
const withPicture = (head, extra = {}) => word(head, { picture: { thumb: `https://example.org/${head}.jpg`, alt: `A picture for ${head}` }, ...extra });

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

const pool = () => [
  withOrigin('halcyon', 'Latin halcyon (“kingfisher”)'),
  withOrigin('petrichor', 'From petr(o)- + ichor.'),
  withOrigin('gloaming', 'From Old English glōmung, from glōm (“twilight”).'),
  withPicture('orrery'),
  withPicture('filigree'),
  word('loggia'),
];

test('the same day always gives the same puzzle: four different words of his, one of them the answer', () => {
  const one = puzzleFor(pool(), DAY);
  assert.deepEqual(puzzleFor(pool(), new Date(2026, 11, 10, 22, 0)), one);
  assert.equal(one.day, '2026-12-10');
  assert.equal(one.optionIds.length, 4);
  assert.equal(new Set(one.optionIds).size, 4);
  assert.ok(one.optionIds.includes(one.answerId));
  const ids = pool().map((e) => e.id);
  assert.ok(one.optionIds.every((id) => ids.includes(id)));
  if (one.kind === 'origin') assert.ok(!one.clue.toLowerCase().includes(one.answerId));
});

test('over a month both kinds of puzzle come up, and the answer changes from day to day', () => {
  const kinds = new Set();
  const answers = new Set();
  for (let d = 1; d <= 30; d += 1) {
    const p = puzzleFor(pool(), new Date(2026, 10, d, 9, 0));
    kinds.add(p.kind);
    answers.add(p.answerId);
  }
  assert.deepEqual([...kinds].sort(), ['origin', 'picture']);
  assert.ok(answers.size >= 4);
});

test('with pictures turned off, every puzzle is an origin puzzle', () => {
  for (let d = 1; d <= 10; d += 1) assert.equal(puzzleFor(pool(), new Date(2026, 10, d), { pictures: false }).kind, 'origin');
});

test('the word shown above it on the same screen is not the answer', () => {
  for (let d = 1; d <= 20; d += 1) {
    const when = new Date(2026, 10, d);
    const plain = puzzleFor(pool(), when);
    assert.notEqual(puzzleFor(pool(), when, { avoid: plain.answerId }).answerId, plain.answerId);
  }
});

test('only words he has met count: no puzzle with fewer than four', () => {
  const unmet = (head) => withOrigin(head, `From Latin ${head}us, “a thing”, and more words here.`, { from: 'list', level: 0 });
  const few = [withOrigin('halcyon', 'Latin halcyon (“kingfisher”)'), word('loggia'), word('koppie'), unmet('a1'), unmet('b2'), unmet('c3')];
  assert.equal(puzzleFor(few, DAY), null);
  const waiting = { id: 'w', head: 'w', from: 'list', pending: true };
  assert.equal(puzzleFor([...few.slice(0, 3), waiting], DAY), null);
  assert.ok(puzzleFor([...few, word('orrery')], DAY));
});

test('no puzzle when none of his words has an origin or a picture', () => {
  assert.equal(puzzleFor([word('a1'), word('b2'), word('c3'), word('d4')], DAY), null);
});
