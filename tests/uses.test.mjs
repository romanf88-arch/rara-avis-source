// The question "Is this word used correctly?" needs wrong sentences as well as right ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useToJudge } from '../src/core/uses.js';

const word = (head, pos, blanks, uses = []) => ({ id: head, head, pos, forms: [], sense: { text: `the meaning of ${head}` }, drill: { blanks, uses, wrongDefs: [], wrongWords: [], models: [] } });
const right = { text: 'She felt sanguine about the crossing.', ok: true, why: 'She is hopeful.' };
const wrong = { text: 'He drank the sanguine.', ok: false, why: 'It is not a drink.' };
const sanguine = (uses) => word('sanguine', 'adjective', ['He was ____ about the vote.'], uses);
const loggia = word('loggia', 'noun', ['We ate in the ____ all summer.']);
const crepuscular = word('crepuscular', 'adjective', ['A ____ glow lay over the harbor.']);

test('with right and wrong sentences of its own, one of them is picked', () => {
  const entry = sanguine([right, wrong]);
  assert.deepEqual(useToJudge(entry, [entry, loggia], () => 0), right);
  assert.deepEqual(useToJudge(entry, [entry, loggia], () => 0.99), wrong);
});

test('with only right sentences, half the time the word is put into a sentence written for another word', () => {
  const entry = sanguine([right]);
  assert.deepEqual(useToJudge(entry, [entry, loggia, crepuscular], () => 0.2), right);
  const borrowed = useToJudge(entry, [entry, loggia, crepuscular], () => 0.8);
  assert.equal(borrowed.text, 'A sanguine glow lay over the harbor.', 'the other word has the same part of speech');
  assert.equal(borrowed.ok, false);
  assert.equal(borrowed.why, 'This sentence was written for crepuscular: the meaning of crepuscular');
});

test('an article before the gap follows the word put in', () => {
  const adit = word('adit', 'noun', ['They timbered the ____.'], [{ text: 'They timbered the adit.', ok: true, why: 'x' }]);
  const gable = word('gable', 'noun', ['Moss grew on a ____ by the road.']);
  assert.equal(useToJudge(adit, [adit, gable], () => 0.9).text, 'Moss grew on an adit by the road.');
});

test('with no other word of the same part of speech, its own right sentence is used', () => {
  const entry = sanguine([right]);
  assert.deepEqual(useToJudge(entry, [entry, loggia], () => 0.9), right);
});

test('a word easily confused with it, or one with no meaning or gap sentence, lends nothing', () => {
  const entry = { ...sanguine([right]), confusables: ['crepuscular'] };
  const empty = word('halcyon', 'adjective', []);
  assert.deepEqual(useToJudge(entry, [entry, crepuscular, empty, { id: 'w', head: 'w', pending: 'lookup' }], () => 0.9), right);
});
