import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseFor, nextLevel } from '../src/core/levels.js';
import { accuracy, adjust } from '../src/core/difficulty.js';
import { hasMaterial, isKnown, slug, validate, stateOf } from '../src/core/entry.js';

const full = (over = {}) => ({
  id: 'loggia', head: 'loggia', asLooked: 'loggia', forms: [], kind: 'word', lang: 'Italian', topic: 'architecture', pos: 'noun',
  sense: { text: 'a roofed gallery open on one side', src: 'ai' },
  drill: {
    wrongDefs: ['a', 'b', 'c'], wrongWords: ['x', 'y', 'z'],
    blanks: ['A shaded ____ ran along it.'],
    uses: [{ text: 'They sat in the loggia.', ok: true, why: 'w' }, { text: 'He drank a loggia.', ok: false, why: 'w' }],
    models: ['The loggia faced the square.'],
  },
  made: { by: 'seed', at: '2026-12-04T00:00:00Z' },
  level: 0, reviews: 0, upStreak: 0,
  ...over,
});
const NORMAL = { startLevel: 1, hints: true, newFactor: 1, needTwo: false };

test('each level has its exercise', () => {
  assert.equal(exerciseFor(full({ level: 0 })), 'meet');
  assert.equal(exerciseFor(full({ level: 1 })), 'pickMeaning');
  assert.equal(exerciseFor(full({ level: 2 })), 'pickWord');
  assert.equal(exerciseFor(full({ level: 3 })), 'typeWord');
  assert.equal(exerciseFor(full({ level: 4 })), 'judge');
});

test('level 5 rotates through typing, judging, and writing', () => {
  assert.equal(exerciseFor(full({ level: 5, reviews: 6 })), 'typeWord');
  assert.equal(exerciseFor(full({ level: 5, reviews: 7 })), 'judge');
  assert.equal(exerciseFor(full({ level: 5, reviews: 8 })), 'write');
});

test('an entry with no gap sentences at level 3 gets pick the word', () => {
  const e = full({ level: 3 });
  e.drill.blanks = [];
  assert.equal(exerciseFor(e), 'pickWord');
});

test('an entry with no usage sentences at level 4 gets type the word', () => {
  const e = full({ level: 4 });
  e.drill.uses = [];
  assert.equal(exerciseFor(e), 'typeWord');
});

test('an entry with no wrong choices of its own uses other entries when there are 3', () => {
  const e = full({ level: 1 });
  e.drill = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] };
  assert.equal(hasMaterial(e, 'pickMeaning', 0), false);
  assert.equal(hasMaterial(e, 'pickMeaning', 3), true);
  assert.equal(exerciseFor(e, 3), 'pickMeaning');
  assert.equal(exerciseFor(e, 0), 'meet');
});

test('a partial entry at level 5 never gets an exercise it cannot build', () => {
  const e = full({ level: 5, reviews: 2 });
  e.drill = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] };
  assert.equal(exerciseFor(e, 5), 'pickWord');
});

test('a right answer moves up one level and a wrong one moves down one', () => {
  assert.deepEqual(nextLevel(full({ level: 2 }), true, NORMAL), { level: 3, upStreak: 0 });
  assert.deepEqual(nextLevel(full({ level: 3 }), false, NORMAL), { level: 2, upStreak: 0 });
});

test('levels stop at 1 and at 5', () => {
  assert.equal(nextLevel(full({ level: 1 }), false, NORMAL).level, 1);
  assert.equal(nextLevel(full({ level: 5 }), true, NORMAL).level, 5);
});

test('a new word starts at the start level after it is met', () => {
  assert.equal(nextLevel(full({ level: 0 }), true, NORMAL).level, 1);
  assert.equal(nextLevel(full({ level: 0 }), true, { ...NORMAL, startLevel: 2 }).level, 2);
});

test('when two right answers are needed, the first only counts', () => {
  const hard = { ...NORMAL, needTwo: true };
  assert.deepEqual(nextLevel(full({ level: 2, upStreak: 0 }), true, hard), { level: 2, upStreak: 1 });
  assert.deepEqual(nextLevel(full({ level: 2, upStreak: 1 }), true, hard), { level: 3, upStreak: 0 });
  assert.deepEqual(nextLevel(full({ level: 2, upStreak: 1 }), false, hard), { level: 1, upStreak: 0 });
});

test('accuracy is the share right over the last answers, or null under 10', () => {
  const recs = (rights) => rights.map((right) => ({ right }));
  assert.equal(accuracy(recs([true, true, false])), null);
  assert.equal(accuracy(recs([true, true, true, true, true, true, true, true, false, false])), 0.8);
  const fifty = recs([...Array(10).fill(false), ...Array(40).fill(true)]);
  assert.equal(accuracy(fifty), 1);
});

test('difficulty settings follow accuracy', () => {
  assert.deepEqual(adjust(0.95), { startLevel: 2, hints: false, newFactor: 1, needTwo: false });
  assert.deepEqual(adjust(0.7), { startLevel: 1, hints: true, newFactor: 0.5, needTwo: true });
  assert.deepEqual(adjust(0.85), NORMAL);
  assert.deepEqual(adjust(null), NORMAL);
});

test('a word is known at level 5', () => {
  assert.equal(isKnown(full({ level: 5 })), true);
  assert.equal(isKnown(full({ level: 4 })), false);
});

test('slug makes a plain id', () => {
  assert.equal(slug('Rara Avis'), 'rara-avis');
  assert.equal(slug('café  crème!'), 'cafe-creme');
});

test('a full entry is complete and valid', () => {
  assert.deepEqual(validate(full()), []);
  assert.equal(stateOf(full()), 'complete');
});

test('an entry with a meaning but no exercise material is partial', () => {
  const e = full();
  e.drill = { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] };
  assert.equal(stateOf(e), 'partial');
});

test('an entry with no meaning is waiting', () => {
  const e = full();
  e.sense = null;
  assert.equal(stateOf(e), 'waiting');
});

test('validate names what is wrong', () => {
  const e = full();
  e.sense.src = 'somewhere';
  e.drill.blanks = ['The loggia has no gap.'];
  const problems = validate(e);
  assert.ok(problems.some((p) => p.includes('src')));
  assert.ok(problems.some((p) => p.includes('blank')));
});

import { chooseSense } from '../src/core/entry.js';

test('choosing another sense makes it the meaning and keeps the old one in the list', () => {
  const e = full();
  e.sense = { text: 'blood red', src: 'freedict' };
  e.pos = 'noun';
  e.otherSenses = [{ pos: 'verb', text: 'to stain with blood', src: 'freedict' }, { pos: 'adjective', text: 'optimistic', src: 'freedict' }];
  const next = chooseSense(e, 1);
  assert.deepEqual(next.sense, { text: 'optimistic', src: 'freedict' });
  assert.equal(next.pos, 'adjective');
  assert.deepEqual(next.otherSenses.map((s) => s.text), ['blood red', 'to stain with blood']);
  assert.equal(next.otherSenses[0].pos, 'noun');
  assert.equal(e.sense.text, 'blood red');
});

test('choosing a sense that is not there changes nothing', () => {
  const e = full();
  assert.equal(chooseSense(e, 4), e);
});
