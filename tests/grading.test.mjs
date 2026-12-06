import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTyped, gradeAnswer } from '../src/core/grading.js';

const e = (head, forms = [], asLooked = head) => ({ head, asLooked, forms });

test('an exact answer is right, whatever the capitals', () => {
  assert.deepEqual(checkTyped('Torii', e('torii')), { right: true, slip: false, expected: 'torii' });
});

test('a word of 5 letters or fewer must match exactly', () => {
  assert.equal(checkTyped('tori', e('torii')).right, false);
});

test('a word of 6 to 9 letters may be one letter off', () => {
  assert.deepEqual(checkTyped('kopie', e('koppie')), { right: true, slip: true, expected: 'koppie' });
  assert.equal(checkTyped('kopi', e('koppie')).right, false);
});

test('a word of 10 letters or more may be two letters off', () => {
  assert.equal(checkTyped('chatoyency', e('chatoyancy')).slip, true);
  assert.equal(checkTyped('chatoiensy', e('chatoyancy')).right, false);
});

test('the looked-up form and listed forms are accepted without a slip', () => {
  const entry = { head: 'rara avis', asLooked: 'rarae aves', forms: ['rarae aves'] };
  assert.deepEqual(checkTyped('rarae aves', entry), { right: true, slip: false, expected: 'rara avis' });
});

test('accents are ignored', () => {
  assert.deepEqual(checkTyped('cafe', e('café')), { right: true, slip: false, expected: 'café' });
});

test('an empty answer is wrong', () => {
  assert.equal(checkTyped('  ', e('loggia')).right, false);
});

test('a wrong answer grades again', () => {
  assert.equal(gradeAnswer({ right: false }), 'again');
});

test('a right answer with a hint grades hard', () => {
  assert.equal(gradeAnswer({ right: true, hint: true, ms: 5000, medianMs: 10000, level: 3 }), 'hard');
});

test('a right answer with a spelling slip grades hard', () => {
  assert.equal(gradeAnswer({ right: true, slip: true, ms: 5000, medianMs: 10000, level: 3 }), 'hard');
});

test('a right answer slower than twice the median grades hard', () => {
  assert.equal(gradeAnswer({ right: true, ms: 21000, medianMs: 10000, level: 3 }), 'hard');
});

test('a fast right answer at level 3 or above grades easy', () => {
  assert.equal(gradeAnswer({ right: true, ms: 5000, medianMs: 10000, level: 3 }), 'easy');
});

test('a fast right answer below level 3 grades good', () => {
  assert.equal(gradeAnswer({ right: true, ms: 5000, medianMs: 10000, level: 2 }), 'good');
});

test('an ordinary right answer grades good', () => {
  assert.equal(gradeAnswer({ right: true, ms: 9000, medianMs: 10000, level: 4 }), 'good');
});

test('a right answer with no timing grades good', () => {
  assert.equal(gradeAnswer({ right: true, level: 5 }), 'good');
});
