import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFreeDict } from '../src/sources/freedict.js';
import { parseWiktionary, parseSuggestion } from '../src/sources/wiktionary.js';
import { parseCommons } from '../src/sources/commons.js';
import { cleanQuery, lookup, saveEntry } from '../src/sources/lookup.js';
import { memoryStore } from '../src/data/store.js';
import { stateOf, validate, shownExamples } from '../src/core/entry.js';
import { listedEntry } from '../src/core/list.js';

const fixture = (path) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8'));
const seed = JSON.parse(readFileSync(new URL('./fixtures/saved-entries.json', import.meta.url), 'utf8'));
const FUZZY = { query: { search: [{ title: 'chatoyance' }, { title: 'chatoyancy' }, { title: 'chatoyancies' }] } };
const NOW = new Date('2026-12-04T17:00:00.000Z');

/** A fake network. `plan` maps a service name to a response, an Error to throw, or 'hang'. */
function network(plan) {
  const calls = [];
  const urls = [];
  const fetchJson = (url) => {
    const service = url.includes('dictionaryapi.dev') ? 'freedict'
      : url.includes('commons.wikimedia.org') ? 'commons'
      : url.includes('action=parse') ? 'quotes'
      : url.includes('generator=images') ? 'recordings'
      : url.includes('list=search') ? 'suggest' : 'wiktionary';
    calls.push(service);
    urls.push(url);
    const answer = plan[service];
    if (answer === 'hang') return new Promise(() => {});
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(answer ?? { status: 404, json: null });
  };
  return { fetchJson, calls, urls };
}
const LOGGIA = {
  freedict: { status: 404, json: fixture('freedict/chatoyancy.json') },
  wiktionary: { status: 200, json: fixture('wiktionary/loggia.json') },
  commons: { status: 200, json: fixture('commons/loggia.json') },
};
async function storeWithSeed() {
  const store = memoryStore();
  for (const entry of seed) await store.putEntry(entry);
  let puts = 0;
  const put = store.putEntry;
  store.putEntry = (entry) => { puts += 1; return put(entry); };
  store.puts = () => puts;
  return store;
}

test('a query is trimmed and loses punctuation at its ends', () => {
  assert.deepEqual(cleanQuery('  Rarae   Aves. '), { ok: true, word: 'Rarae Aves' });
  assert.deepEqual(cleanQuery('"chatoyancy,"'), { ok: true, word: 'chatoyancy' });
});

test('an empty query and a very long one are refused', () => {
  assert.deepEqual(cleanQuery('   '), { ok: false, reason: 'empty' });
  assert.deepEqual(cleanQuery('...'), { ok: false, reason: 'empty' });
  assert.deepEqual(cleanQuery('word '.repeat(60)), { ok: false, reason: 'too-long' });
});

test('the free dictionary answer for flocculent gives senses, pronunciation, and audio', () => {
  const got = parseFreeDict(fixture('freedict/flocculent.json'));
  assert.equal(got.head, 'flocculent');
  assert.equal(got.senses.length, 4);
  assert.ok(got.senses.every((s) => s.src === 'freedict' && s.text && s.pos));
  assert.match(got.ipa, /^\/.+\/$/);
  assert.match(got.audio, /flocculent-us\.mp3$/);
});

test('the free dictionary "not found" answer parses to nothing', () => {
  assert.equal(parseFreeDict(fixture('freedict/chatoyancy.json')), null);
  assert.equal(parseFreeDict(null), null);
});

test('the Wiktionary page for loggia gives origin, language, pronunciation, meaning, and plurals', () => {
  const got = parseWiktionary(fixture('wiktionary/loggia.json'));
  assert.equal(got.title, 'loggia');
  assert.match(got.origin, /^Borrowed from Italian loggia, from Old French loge/);
  assert.equal(got.lang, 'Italian');
  assert.match(got.ipa, /^\/.+\/$/);
  assert.equal(got.senses[0].pos, 'noun');
  assert.match(got.senses[0].text, /roofed, open gallery/);
  assert.ok(got.forms.includes('loggias') && got.forms.includes('loggie'));
});

test('of two titles asked at once, the one that exists is used', () => {
  const got = parseWiktionary(fixture('wiktionary/pair-nilotic.json'));
  assert.equal(got.title, 'Nilotic');
  assert.match(got.origin, /Latin/);
});

test('a page with no English section still gives its first language', () => {
  const got = parseWiktionary(fixture('wiktionary/primus-inter-pares.json'));
  assert.equal(got.title, 'primus inter pares');
  assert.ok(got.senses.length >= 1);
});

test('a missing Wiktionary page parses to nothing', () => {
  assert.equal(parseWiktionary({ query: { pages: { '-1': { title: 'zzz', missing: '' } } } }), null);
  assert.equal(parseWiktionary(null), null);
});

test('the closest title is suggested for a misspelling', () => {
  assert.equal(parseSuggestion(FUZZY, 'chatoyency'), 'chatoyancy');
  assert.equal(parseSuggestion({ query: { search: [] } }, 'asdfgh'), null);
  assert.equal(parseSuggestion(FUZZY, 'chatoyancy'), null);
});

test('picture candidates carry an address, a credit, a license, and their page', () => {
  const got = parseCommons(fixture('commons/loggia.json'));
  assert.ok(got.length >= 5);
  for (const picture of got) {
    assert.match(picture.thumb, /^https:\/\//);
    assert.match(picture.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.ok(picture.license);
    assert.equal(picture.src, 'commons');
    assert.ok(!/<|>/.test(picture.credit));
  }
});

test('a word already saved is found by any of its forms, with no request made', async () => {
  const store = await storeWithSeed();
  const net = network({});
  const got = await lookup('  Rarae Aves. ', {}, { fetchJson: net.fetchJson, store, now: NOW });
  assert.equal(got.saved, true);
  assert.equal(got.entry.id, 'rara-avis');
  assert.deepEqual(net.calls, []);
});

test('a listed word still waiting for its lookup is looked up as new, and saving it makes it his own word', async () => {
  const store = memoryStore();
  await store.putEntry(listedEntry({ head: 'loggia', now: NOW, order: 0.3 }));
  const net = network(LOGGIA);
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store, now: NOW });
  assert.equal(got.saved, false);
  assert.ok(got.entry.sense.text);
  const saved = await saveEntry(got.entry, store, NOW);
  assert.equal(saved.id, 'loggia');
  const all = await store.allEntries();
  assert.equal(all.length, 1);
  assert.equal(all[0].from, undefined);
  assert.equal(all[0].pending, undefined);
});

test('an empty or very long lookup makes no request and gives the reason', async () => {
  const store = await storeWithSeed();
  const net = network({});
  assert.equal((await lookup('', {}, { fetchJson: net.fetchJson, store, now: NOW })).error, 'empty');
  assert.equal((await lookup('x'.repeat(300), {}, { fetchJson: net.fetchJson, store, now: NOW })).error, 'too-long');
  assert.deepEqual(net.calls, []);
});

test('a new word is built from the sources and nothing is saved', async () => {
  const store = memoryStore();
  let puts = 0;
  store.putEntry = async () => { puts += 1; };
  const net = network(LOGGIA);
  const got = await lookup('Loggia', { sentence: 'They sat in the loggia.', source: 'A Book' }, { fetchJson: net.fetchJson, store, now: NOW });
  assert.equal(got.saved, false);
  assert.deepEqual(got.missing, []);
  assert.equal(got.entry.head, 'loggia');
  assert.equal(got.entry.asLooked, 'Loggia');
  assert.equal(got.entry.id, 'loggia');
  assert.equal(got.entry.sense.src, 'wiktionary');
  assert.equal(got.entry.origin.src, 'wiktionary');
  assert.equal(got.entry.lang, 'Italian');
  assert.equal(got.entry.picture.src, 'commons');
  assert.ok(got.entry.pictureChoices.length >= 2);
  assert.deepEqual(got.entry.seen, { sentence: 'They sat in the loggia.', source: 'A Book' });
  assert.equal(got.entry.made.by, 'free');
  assert.equal(stateOf(got.entry), 'partial');
  assert.deepEqual(validate(got.entry), []);
  assert.equal(puts, 0);
});

test('one source refusing still gives an entry and names what is missing', async () => {
  const net = network({ ...LOGGIA, commons: { status: 429, json: null } });
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.deepEqual(got.missing, ['commons']);
  assert.equal(got.entry.picture, null);
  assert.ok(got.entry.sense.text);
});

test('a source that throws is named as missing', async () => {
  const net = network({ ...LOGGIA, wiktionary: new Error('network down'), freedict: { status: 200, json: fixture('freedict/flocculent.json') } });
  const got = await lookup('flocculent', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.deepEqual(got.missing, ['wiktionary']);
  assert.equal(got.entry.sense.src, 'freedict');
  assert.equal(got.entry.origin, null);
});

test('all sources failing gives a waiting entry with three missing', async () => {
  const down = new Error('offline');
  const net = network({ freedict: down, wiktionary: down, commons: down, suggest: down });
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.deepEqual([...got.missing].sort(), ['commons', 'freedict', 'wiktionary']);
  assert.equal(stateOf(got.entry), 'waiting');
  assert.equal(got.suggestion, null);
});

test('a source that never answers is cut off', async () => {
  const net = network({ ...LOGGIA, commons: 'hang' });
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW, timeoutMs: 30 });
  assert.deepEqual(got.missing, ['commons']);
  assert.ok(got.entry.sense.text);
});

test('a word no source knows gets a spelling suggestion', async () => {
  const net = network({
    freedict: { status: 404, json: fixture('freedict/chatoyancy.json') },
    wiktionary: { status: 200, json: { query: { pages: { '-1': { title: 'chatoyency', missing: '' } } } } },
    commons: { status: 200, json: { batchcomplete: '' } },
    suggest: { status: 200, json: FUZZY },
  });
  const got = await lookup('chatoyency', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(got.suggestion, 'chatoyancy');
  assert.equal(stateOf(got.entry), 'waiting');
  assert.deepEqual(got.missing, []);
});

test('saving stores the entry as a new word with the time it was saved', async () => {
  const store = memoryStore();
  const net = network(LOGGIA);
  const { entry } = await lookup('loggia', {}, { fetchJson: net.fetchJson, store, now: NOW });
  const saved = await saveEntry(entry, store, NOW);
  assert.equal(saved.savedAt, NOW.toISOString());
  assert.equal(saved.level, 0);
  assert.equal((await store.getEntry('loggia')).head, 'loggia');
});

test('a word with many senses keeps 16 of them so the right one can be chosen', async () => {
  const definitions = Array.from({ length: 20 }, (_, i) => ({ definition: `sense number ${i + 1}` }));
  const many = [{ word: 'sanguine', phonetics: [], meanings: [{ partOfSpeech: 'adjective', definitions }] }];
  const net = network({ freedict: { status: 200, json: many }, wiktionary: { status: 404, json: null }, commons: { status: 404, json: null } });
  const got = await lookup('sanguine', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(got.entry.otherSenses.length, 15);
  assert.equal(got.entry.otherSenses[14].text, 'sense number 16');
});

test('a far-off title is not offered as a suggestion', () => {
  const far = { query: { search: [{ title: 'asúigh' }] } };
  assert.equal(parseSuggestion(far, 'asdfgh'), null);
  assert.equal(parseSuggestion({ query: { search: [{ title: 'koppie' }] } }, 'kopie'), 'koppie');
});

test('a word with no meaning gets no picture, even when the picture search returns some', async () => {
  const net = network({
    freedict: { status: 404, json: null },
    wiktionary: { status: 200, json: { query: { pages: { '-1': { title: 'asdfgh', missing: '' } } } } },
    commons: { status: 200, json: fixture('commons/loggia.json') },
    suggest: { status: 200, json: { query: { search: [] } } },
  });
  const got = await lookup('asdfgh', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(got.entry.picture, null);
  assert.deepEqual(got.entry.pictureChoices, []);
});

import { slug } from '../src/core/entry.js';

test('head words in other alphabets get ids of their own', () => {
  assert.notEqual(slug('λόγος'), '');
  assert.notEqual(slug('λόγος'), slug('слово'));
  assert.equal(slug('Rara Avis'), 'rara-avis');
  assert.equal(slug('!!!'), '');
});

test('saving a word whose id is taken by a different word keeps both', async () => {
  const store = memoryStore();
  const first = await saveEntry({ id: 'a-priori', head: 'a priori', level: 2, savedAt: null }, store, NOW);
  const second = await saveEntry({ id: 'a-priori', head: 'a-priori', level: 0, savedAt: null }, store, NOW);
  assert.equal(first.id, 'a-priori');
  assert.equal(second.id, 'a-priori-2');
  assert.equal((await store.getEntry('a-priori')).level, 2);
  assert.equal((await store.allEntries()).length, 2);
});

test('saving the same word twice does not make a second copy', async () => {
  const store = memoryStore();
  await saveEntry({ id: 'torii', head: 'torii', level: 0, savedAt: null }, store, NOW);
  const again = await saveEntry({ id: 'torii', head: 'torii', level: 0, savedAt: null }, store, NOW);
  assert.equal(again.id, 'torii');
  assert.equal((await store.allEntries()).length, 1);
});

test('a word with no letters or digits still gets an id', async () => {
  const store = memoryStore();
  const saved = await saveEntry({ id: '', head: '***', level: 0, savedAt: null }, store, NOW);
  assert.ok(saved.id.length > 0);
  assert.equal((await store.getEntry(saved.id)).head, '***');
});

test('the free dictionary\u2019s audio address is not used, because its server refuses the files', async () => {
  const net = network({ freedict: { status: 200, json: fixture('freedict/flocculent.json') }, wiktionary: { status: 404, json: null }, commons: { status: 404, json: null } });
  const got = await lookup('flocculent', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(got.entry.say.audio, null);
  assert.equal(got.entry.say.audioSrc, null);
  assert.ok(got.entry.say.ipa);
});

test('no starting entry points at an audio file that cannot be played', () => {
  for (const entry of seed) assert.equal(entry.say.audio, null, entry.head);
});

test('book quotations are fetched under the title Wiktionary has, and come first among the examples', async () => {
  const net = network({ ...LOGGIA, quotes: { status: 200, json: fixture('wiktionary/loggia-parse.json') } });
  const { entry } = await lookup('Loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(net.calls.filter((call) => call === 'quotes').length, 1);
  assert.ok(net.urls.find((url) => url.includes('action=parse')).includes('page=loggia'));
  assert.equal(entry.quotes.length, 1);
  assert.deepEqual(entry.examples[0], {
    text: 'Mr Carrados was standing in the loggia of the Hotel Beverley when a not unfamiliar sound claimed his attention.',
    src: 'wiktionary', cite: 'Ernest Bramah, Max Carrados Mysteries, 1927', year: '1927',
  });
  assert.deepEqual(validate(entry), []);
});

test('only the newest three quotations are shown before Gemini has chosen, and all are kept for the choice', async () => {
  const net = network({ ...LOGGIA, quotes: { status: 200, json: fixture('wiktionary/rara-avis-parse.json') } });
  const { entry } = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(entry.quotes.length, 8);
  assert.deepEqual(entry.examples.filter((example) => example.cite).map((example) => example.year), ['2017', '2008', '2001']);
});

test('a failed quotation request is not reported as a missing source, and a word no dictionary has asks for none', async () => {
  const failed = network({ ...LOGGIA, quotes: new Error('offline') });
  const result = await lookup('loggia', {}, { fetchJson: failed.fetchJson, store: memoryStore(), now: NOW });
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.entry.quotes, []);
  const none = network({});
  const empty = await lookup('zzzqqq', {}, { fetchJson: none.fetchJson, store: memoryStore(), now: NOW });
  assert.ok(!none.calls.includes('quotes'));
  assert.deepEqual(empty.entry.quotes, []);
});

test('a dictionary example that does not use the word is a note, and is left out', async () => {
  const definitions = [
    { definition: 'A manuscript scraped clean for reuse.', example: 'Typically refers to a multi-layered work, e.g.: new ads covering old on a roadside sign.' },
    { definition: 'Something bearing the traces of an earlier form.', example: 'The old town is a palimpsest of five centuries.' },
    { definition: 'Memory that has been erased and re-written.', example: 'Scholars read two palimpsests that week.' },
  ];
  const json = [{ word: 'palimpsest', phonetics: [], meanings: [{ partOfSpeech: 'noun', definitions }] }];
  const net = network({ freedict: { status: 200, json }, wiktionary: { status: 404, json: null }, commons: { status: 404, json: null } });
  const { entry } = await lookup('palimpsest', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.deepEqual(entry.examples.map((example) => example.text), ['The old town is a palimpsest of five centuries.', 'Scholars read two palimpsests that week.']);
});

test('a recording from Wiktionary is put on the entry with its credit', async () => {
  const net = network({ ...LOGGIA, recordings: { status: 200, json: fixture('recordings/loggia.json') } });
  const { entry, missing } = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(entry.say.audio, 'https://upload.wikimedia.org/wikipedia/commons/transcoded/9/9a/LL-Q1860_%28eng%29-Vealhurl-loggia.wav/LL-Q1860_%28eng%29-Vealhurl-loggia.wav.mp3');
  assert.equal(entry.say.audioSrc, 'commons');
  assert.equal(entry.say.audioCredit, 'Vealhurl');
  assert.equal(entry.say.audioLicense, 'CC BY-SA 4.0');
  assert.equal(entry.say.audioChecked, NOW.toISOString());
  assert.deepEqual(missing, []);
  assert.equal(net.calls.filter((call) => call === 'recordings').length, 1);
});

test('a word with no recording is marked as checked, so it is not asked for again', async () => {
  const net = network({ ...LOGGIA, recordings: { status: 200, json: fixture('recordings/chatoyancy.json') } });
  const { entry } = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(entry.say.audio, null);
  assert.equal(entry.say.audioChecked, NOW.toISOString());
});

test('when the recording request fails, the entry is left to be checked later and no source is reported missing', async () => {
  const net = network({ ...LOGGIA, recordings: new Error('network down') });
  const { entry, missing } = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW });
  assert.equal(entry.say.audio, null);
  assert.equal(entry.say.audioChecked, undefined);
  assert.deepEqual(missing, []);
});

test('a light lookup, for a word from a list, asks only for the entry and the pictures', async () => {
  const net = network({ ...LOGGIA, quotes: { status: 200, json: { parse: { text: '' } } }, recordings: { status: 200, json: {} } });
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW, light: true });
  assert.deepEqual([...net.calls].sort(), ['commons', 'freedict', 'wiktionary']);
  assert.ok(got.entry.sense);
  assert.equal('quotes' in got.entry, false, 'quotations are left for later, when Gemini writes the entry');
});

test('a refusal for too many requests is reported, apart from other failures', async () => {
  const net = network({ ...LOGGIA, wiktionary: { status: 429, json: null }, commons: { status: 500, json: null } });
  const got = await lookup('loggia', {}, { fetchJson: net.fetchJson, store: memoryStore(), now: NOW, light: true });
  assert.deepEqual(got.missing, ['wiktionary', 'commons']);
  assert.deepEqual(got.limited, ['wiktionary']);
});

// ---------- which meaning an example belongs to (examples once used a different meaning) ----------

test('each Free Dictionary example remembers its definition, and only those of the shown meaning are shown', () => {
  const free = parseFreeDict([{ word: 'sanguine', meanings: [
    { partOfSpeech: 'noun', definitions: [{ definition: 'Blood colour; red.' }] },
    { partOfSpeech: 'adjective', definitions: [{ definition: 'Optimistic.', example: "I'm sanguine about the project." }, { definition: 'Having a ruddy face.', example: 'a sanguine innkeeper' }] },
  ] }]);
  assert.deepEqual(free.examples.map((e) => e.of), ['Optimistic.', 'Having a ruddy face.']);
  const entry = { sense: { text: 'Blood colour; red.' }, examples: [...free.examples, { text: 'Mine is sanguine.', src: 'you' }] };
  assert.deepEqual(shownExamples(entry).map((e) => e.text), ['Mine is sanguine.']);
  assert.deepEqual(shownExamples({ ...entry, sense: { text: 'Optimistic.' } }).map((e) => e.text), ['Mine is sanguine.', "I'm sanguine about the project."]);
});
