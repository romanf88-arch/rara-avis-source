import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordnikExamplesUrl, parseWordnikExamples, wordnikProblem } from '../src/sources/wordnik.js';

// The shape below follows Wordnik's published interface description (ExampleSearchResults).
// It is not a recorded answer, because recording one needs a key.
const ANSWER = {
  examples: [
    { text: ' They took breakfast in the loggia. ', title: 'A Villa in Tuscany', url: 'https://example.org/book', year: 1904, word: 'loggia', provider: { id: 711, name: 'gutenberg' } },
    { text: 'They took breakfast in the loggia.', title: 'A duplicate', url: 'https://example.org/dup', year: 1905 },
    { text: 'The loggia faces the square.', title: 'No link here', url: 'javascript:alert(1)' },
    { text: '', title: 'Empty' },
    { title: 'No text at all' },
  ],
  facets: [],
};

test('the request names the word, asks for 5 examples, and carries the key', () => {
  const url = wordnikExamplesUrl('primus inter pares', 'abc 123');
  assert.match(url, /^https:\/\/api\.wordnik\.com\/v4\/word\.json\/primus%20inter%20pares\/examples\?/);
  assert.match(url, /limit=5/);
  assert.match(url, /api_key=abc%20123$/);
});

test('examples keep their text, title, year, and a web link', () => {
  const got = parseWordnikExamples(ANSWER);
  assert.deepEqual(got[0], { text: 'They took breakfast in the loggia.', title: 'A Villa in Tuscany', url: 'https://example.org/book', year: 1904 });
});

test('duplicates and empty examples are dropped, and a link that is not a web address is removed', () => {
  const got = parseWordnikExamples(ANSWER);
  assert.equal(got.length, 2);
  assert.equal(got[1].text, 'The loggia faces the square.');
  assert.equal(got[1].url, null);
});

test('an answer with no examples parses to an empty list', () => {
  assert.deepEqual(parseWordnikExamples({ examples: [] }), []);
  assert.deepEqual(parseWordnikExamples(null), []);
  assert.deepEqual(parseWordnikExamples({ message: 'Invalid authentication credentials' }), []);
});

test('each kind of failure has its own plain message', () => {
  assert.match(wordnikProblem(401), /key/);
  assert.match(wordnikProblem(403), /key/);
  assert.match(wordnikProblem(429), /limit/);
  assert.match(wordnikProblem(500), /did not answer/);
  assert.equal(wordnikProblem(200), null);
  assert.equal(wordnikProblem(404), null);
});
