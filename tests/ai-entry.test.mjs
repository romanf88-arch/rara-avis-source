import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryRequest, applyAi, ENTRY_SCHEMA } from '../src/ai/entry.js';
import { needsSentences } from '../src/ai/sentences.js';
import { needsPicture } from '../src/ai/pictures.js';
import { newEntry, validate, needsAi, hasMaterial, orderExamples, startOver, editLines, TOPICS, LANGS } from '../src/core/entry.js';

const now = new Date('2026-12-05T10:00:00.000Z');

/** A looked-up entry as stage 1 builds it: dictionary text only. */
function found(head = 'rarae aves', extra = {}) {
  const entry = newEntry({ head, asLooked: head, now });
  entry.sense = { text: 'plural of rara avis', src: 'wiktionary' };
  entry.pos = 'noun';
  entry.otherSenses = [{ pos: 'noun', text: 'A rare or unique person or thing.', src: 'wiktionary' }];
  entry.origin = { text: 'Borrowed from Latin rara avis ("rare bird"), from Juvenal.', src: 'wiktionary', firstUse: null, firstUseSrc: null };
  entry.say.ipa = '/ˌrɛərə ˈeɪvɪs/';
  entry.examples = [{ text: 'A dictionary example.', src: 'freedict' }];
  return { ...entry, ...extra };
}

const good = () => ({
  known: true,
  head: 'rara avis',
  forms: ['rarae aves', 'rara avises'],
  pos: 'noun phrase',
  lang: 'Latin',
  topic: 'language',
  meaning: 'a person or thing of a kind that is very seldom met',
  literal: 'rare bird',
  respell: 'RAIR-uh AY-vis',
  ipa: '/ˌrɛːrə ˈeɪvɪs/',
  origin: 'It is Latin for "rare bird". The Roman poet Juvenal used it for something almost never seen.',
  root: 'Latin rarus',
  related: [{ word: 'rarity', gloss: 'the state of being rare' }, { word: 'rara avis', gloss: 'itself' }],
  facts: ['Juvenal compared his rare bird to a black swan.', 'The plural is rarae aves.', 'Writers use it mostly for people.'],
  picture: { shows: 'a black swan on water', searches: ['black swan Cygnus atratus', 'black swan swimming', 'x'.repeat(80)], article: 'Black swan' },
  wrongMeanings: ['a bird kept for its song', 'a person who travels alone', 'a mistake repeated from habit', 'a thing sold below its worth'],
  wrongWords: ['terra firma', 'rara terra', 'avis fidelis', 'vox populi'],
  confusables: [],
});

test('the request carries the word, the sentence, and the dictionary text and no account data', () => {
  const request = entryRequest(found(), { sentence: 'Such men are rarae aves.', source: 'Trollope' });
  assert.ok(request.system.length > 50);
  for (const part of ['rarae aves', 'Such men are rarae aves.', 'Trollope', 'A rare or unique person or thing.', 'from Juvenal', '/ˌrɛərə ˈeɪvɪs/']) {
    assert.ok(request.user.includes(part), `the request should include: ${part}`);
  }
  assert.equal(request.schema, ENTRY_SCHEMA);
  assert.deepEqual(request.schema.properties.topic.enum, TOPICS);
  assert.deepEqual(request.schema.properties.lang.enum, LANGS);
  assert.deepEqual(Object.keys(request).sort(), ['schema', 'system', 'user']);
});

test('a request with no sentence says so and still asks', () => {
  const request = entryRequest(found(), {});
  assert.ok(request.user.includes('gave no sentence'));
});

test('a sense he picked is named as his choice', () => {
  const picked = entryRequest({ ...found(), sensePicked: true }, {});
  assert.ok(picked.user.includes('The reader picked this sense as the one they read: plural of rara avis'));
  assert.ok(!entryRequest(found(), {}).user.includes('The reader picked'));
  // The line about "the main sense" must not compete with his choice.
  assert.ok(picked.user.includes('- meaning: the sense the reader picked.'));
  assert.ok(!picked.user.includes('the main sense'));
  assert.ok(entryRequest(found(), {}).user.includes('the main sense'));
});

test('a very long sentence is cut before it is sent', () => {
  const request = entryRequest(found(), { sentence: 'word '.repeat(400) });
  assert.ok(request.user.includes('word word word'));
  assert.ok(!request.user.includes('word '.repeat(120)), 'no more than 500 characters of the sentence are sent');
});

test('a corrected head keeps the looked-up form', () => {
  const out = applyAi(found(), good(), { now, model: 'm' });
  assert.equal(out.head, 'rara avis');
  assert.equal(out.asLooked, 'rarae aves');
  assert.ok(out.forms.includes('rarae aves'));
  assert.ok(!out.forms.includes('rara avis'));
  assert.equal(out.kind, 'phrase');
});

test('the AI meaning becomes the meaning and dictionary senses move to other senses', () => {
  const out = applyAi(found(), good(), { now, model: 'm' });
  assert.deepEqual(out.sense, { text: 'a person or thing of a kind that is very seldom met', src: 'ai' });
  assert.deepEqual(out.otherSenses.map((s) => s.text), ['plural of rara avis', 'A rare or unique person or thing.']);
  assert.equal(out.otherSenses[0].src, 'wiktionary');
  assert.equal(out.pos, 'noun phrase');
  assert.deepEqual(out.literal, { text: 'rare bird', src: 'ai' });
  assert.deepEqual(out.made, { by: 'ai', at: now.toISOString(), model: 'm', tries: 1 });
});

test('a reworded Wiktionary origin is labeled wiktionary+ai', () => {
  const out = applyAi(found(), good(), { now });
  assert.equal(out.origin.src, 'wiktionary+ai');
  assert.ok(out.origin.text.startsWith('It is Latin'));
});

test('an origin with no fetched text is labeled ai, and an empty one leaves the fetched text', () => {
  const none = applyAi(found('rarae aves', { origin: null }), good(), { now });
  assert.equal(none.origin.src, 'ai');
  const kept = applyAi(found(), { ...good(), origin: '' }, { now });
  assert.deepEqual(kept.origin, found().origin);
});

test('dictionary pronunciation is kept and AI pronunciation is marked', () => {
  const out = applyAi(found(), good(), { now });
  assert.equal(out.say.ipa, '/ˌrɛərə ˈeɪvɪs/');
  assert.equal(out.say.respell, 'RAIR-uh AY-vis');
  assert.equal(out.say.src, 'ai');
});

test('facts are labeled ai, and the dictionary sentences wait as they are for the sentence step', () => {
  const entry = found('rarae aves', { examples: [{ text: 'Such rarae aves are seldom seen twice.', src: 'freedict' }] });
  const out = applyAi(entry, good(), { now });
  assert.equal(out.facts.length, 3);
  assert.ok(out.facts.every((fact) => fact.src === 'ai'));
  assert.deepEqual(out.examples, entry.examples);
  assert.equal(out.root, 'Latin rarus');
  assert.deepEqual(out.related, [{ word: 'rarity', gloss: 'the state of being rare' }]);
  assert.equal(out.lang, 'Latin');
  assert.equal(out.topic, 'language');
});

test('the applied entry passes validate and can be studied before its sentences come', () => {
  const out = applyAi(found(), good(), { now });
  assert.deepEqual(validate(out), []);
  for (const exercise of ['meet', 'pickMeaning', 'pickWord']) assert.equal(hasMaterial(out, exercise), true);
  assert.deepEqual(out.drill.blanks, []);
  assert.equal(needsAi(out), false);
});

test('a wrong meaning equal to the meaning and a wrong word equal to the word are dropped', () => {
  const answer = good();
  answer.wrongMeanings = ['A person or thing of a kind that is very seldom met.', 'a bird kept for its song', 7, null, ''];
  answer.wrongWords = ['Rara Avis', 'rarae aves', 'terra firma'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.wrongDefs, ['a bird kept for its song']);
  assert.deepEqual(out.drill.wrongWords, ['terra firma']);
});

test('a wrong choice given twice is kept once', () => {
  const answer = good();
  answer.wrongMeanings = ['a bird kept for its song', 'A bird kept for its song.', 'a person who travels alone', 'a thing sold below its worth'];
  answer.wrongWords = ['terra firma', 'Terra Firma', 'vox populi', 'avis fidelis'];
  const out = applyAi(found(), answer, { now });
  assert.deepEqual(out.drill.wrongDefs, ['a bird kept for its song', 'a person who travels alone', 'a thing sold below its worth']);
  assert.deepEqual(out.drill.wrongWords, ['terra firma', 'vox populi', 'avis fidelis']);
});

test('a topic or language outside the list is not used', () => {
  const out = applyAi(found(), { ...good(), topic: 'ornithology', lang: 'Klingon' }, { now });
  assert.equal(out.topic, null);
  assert.equal(out.lang, null);
});

test('markup in a text is kept as text and long texts are cut', () => {
  const out = applyAi(found(), { ...good(), meaning: '<img src=x onerror=alert(1)> a rare thing', facts: ['x'.repeat(2000)] }, { now });
  assert.equal(out.sense.text, '<img src=x onerror=alert(1)> a rare thing');
  assert.ok(out.facts[0].text.length <= 400);
});

test('his own meaning and his own origin are kept', () => {
  const mine = found('rarae aves', { sense: { text: 'my wording', src: 'you' }, origin: { text: 'my note', src: 'you', firstUse: null, firstUseSrc: null } });
  const out = applyAi(mine, good(), { now });
  assert.equal(out.sense.text, 'my wording');
  assert.equal(out.origin.text, 'my note');
  assert.equal(out.made.by, 'ai');
});

test('an unknown word, an empty meaning, and a broken answer each count a try and change nothing else', () => {
  const entry = found();
  for (const answer of [{ ...good(), known: false }, { ...good(), meaning: '   ' }, null, 'text', []]) {
    const out = applyAi(entry, answer, { now });
    assert.equal(out.made.by, 'free');
    assert.equal(out.made.tries, 1);
    assert.deepEqual(out.sense, entry.sense);
  }
  const third = applyAi({ ...entry, made: { ...entry.made, tries: 2 } }, null, { now });
  assert.equal(needsAi(third), false);
});

test('needsAi is true for a saved dictionary-only entry and false for a retired or seed entry', () => {
  assert.equal(needsAi(found()), true);
  assert.equal(needsAi({ ...found(), retired: true }), false);
  assert.equal(needsAi({ ...found(), made: { by: 'seed', at: '' } }), false);
});

test('what the picture should show is kept: short searches, at most three, and the encyclopedia article', () => {
  const out = applyAi(found(), good(), { now });
  assert.deepEqual(out.pictureHint, { shows: 'a black swan on water', searches: ['black swan Cygnus atratus', 'black swan swimming'], article: 'Black swan', src: 'ai' });
  const bare = applyAi(found(), { ...good(), picture: { shows: 'a swan', searches: 'swan' } }, { now });
  assert.deepEqual(bare.pictureHint, { shows: 'a swan', searches: [], article: '', src: 'ai' });
});

test('the entry request does not ask for sentences, which are written after the meaning is settled', () => {
  const request = entryRequest(found(), {});
  for (const part of ['examples', 'gapSentences', 'uses', 'models', 'realFits']) {
    assert.ok(!(part in request.schema.properties), part);
    assert.ok(!request.user.includes(`- ${part}:`), part);
  }
});

// ---------- picking another meaning ----------

const written = () => ({
  ...applyAi(found(), good(), { now }), id: 'rara-avis', savedAt: '2026-12-01T10:00:00.000Z', level: 2, reviews: 4, due: '2026-12-20T10:00:00.000Z',
  examples: [{ text: 'My rara avis sentence.', src: 'you' }, { text: 'A written rara avis sentence.', src: 'ai' }, { text: 'A quoted rara avis.', src: 'wiktionary', cite: 'A, B, 1900', year: '1900' }],
  facts: [{ text: 'A fact.', src: 'ai' }, { text: 'My note.', src: 'you' }],
  drill: { wrongDefs: ['a', 'b', 'c'], wrongWords: ['d', 'e', 'f'], blanks: ['A ____ here.'], uses: [{ text: 'x', ok: true, why: 'y' }], models: ['m'] },
  picture: { thumb: 'https://example.org/swan.jpg', src: 'commons' }, pictureChoices: [{ thumb: 'https://example.org/swan.jpg', src: 'commons' }],
  sentences: { v: 2 }, looked: { v: 1 }, quotes: [],
});

test('picking another meaning clears what was made for the old one and has the entry written again', () => {
  const before = written();
  const at = before.otherSenses.findIndex((s) => s.text === 'A rare or unique person or thing.');
  const out = startOver(before, at);
  assert.equal(out.sense.text, 'A rare or unique person or thing.');
  assert.equal(out.sensePicked, true);
  assert.equal(needsAi(out), true);
  assert.deepEqual(out.examples, [{ text: 'My rara avis sentence.', src: 'you' }]);
  assert.deepEqual(out.facts, [{ text: 'My note.', src: 'you' }]);
  assert.deepEqual(out.drill, { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] });
  assert.equal(out.picture, null);
  assert.equal(out.sentences, undefined);
  assert.equal(out.looked, undefined);
  assert.equal(out.quotes, undefined, 'the quotations are fetched again');
  assert.equal(out.level, 2);
  assert.equal(out.reviews, 4);
  assert.equal(out.due, before.due);
  assert.deepEqual(validate(out), []);
});

test('picking another meaning keeps a picture he chose or took himself', () => {
  for (const mine of [{ thumb: 'x', src: 'commons', picked: true }, { thumb: 'data:', src: 'you' }]) {
    assert.deepEqual(startOver({ ...written(), picture: mine }, 0).picture, mine);
  }
});

test('in an entry that holds only dictionary text, picking a meaning changes the meaning and nothing else', () => {
  const entry = found('rarae aves', { picture: { thumb: 'x', src: 'commons' } });
  const out = startOver(entry, 0);
  assert.equal(out.sense.text, 'A rare or unique person or thing.');
  assert.equal(out.sensePicked, true);
  assert.deepEqual(out.examples, entry.examples);
  assert.deepEqual(out.picture, entry.picture);
});

test('a word he marked as known is written again when he picks another meaning for it', () => {
  const at = written().otherSenses.findIndex((s) => s.text === 'A rare or unique person or thing.');
  const out = startOver({ ...written(), retired: true }, at);
  assert.equal(needsAi(out), true);
  const next = { ...applyAi(out, good(), { now }) };
  assert.equal(needsSentences(next), true);
  assert.equal(needsPicture(next), true);
  assert.equal(needsSentences({ ...next, sensePicked: undefined }), false, 'a known word is otherwise left alone');
});

// ---------- the edit form ----------

test('lines he leaves alone keep their source, and new or changed lines become his', () => {
  const before = [{ text: 'One.', src: 'ai' }, { text: 'Two.', src: 'wiktionary', cite: 'A, B, 1900' }];
  assert.deepEqual(editLines('Two.\nThree.\n', before, before), [before[1], { text: 'Three.', src: 'you' }]);
  assert.deepEqual(editLines('One.\nTwo.', before, before), before);
});

test('sentences that arrive while the form is open are kept, and only his own changes are made to them', () => {
  const before = [{ text: 'Old one.', src: 'ai' }, { text: 'Old two.', src: 'ai' }];
  const arrived = [{ text: 'New one.', src: 'ai' }, { text: 'Old two.', src: 'ai' }];
  assert.deepEqual(editLines('Old one.\nOld two.\nMine.', before, arrived), [...arrived, { text: 'Mine.', src: 'you' }]);
  assert.deepEqual(editLines('Old one.', before, arrived), [arrived[0]], 'a line he removed is removed from the new list too');
});

test('a meaning is not listed twice under other senses after he goes back and forth', () => {
  let entry = written();
  for (let i = 0; i < 3; i += 1) {
    entry = applyAi(startOver(entry, entry.otherSenses.findIndex((s) => s.text === 'A rare or unique person or thing.')), good(), { now });
  }
  const texts = entry.otherSenses.map((s) => s.text);
  assert.equal(new Set(texts).size, texts.length);
  assert.ok(!texts.includes(entry.sense.text));
});

test('examples are shown in order: his own, real with a credit, dictionary, AI', () => {
  const list = [{ text: 'a', src: 'ai' }, { text: 'b', src: 'freedict' }, { text: 'c', src: 'wiktionary', cite: 'X, Y, 1900' }, { text: 'd', src: 'you' }, { text: 'e', src: 'ai' }];
  assert.deepEqual(orderExamples(list).map((e) => e.text), ['d', 'c', 'b', 'a', 'e']);
  assert.deepEqual(orderExamples(undefined), []);
});

