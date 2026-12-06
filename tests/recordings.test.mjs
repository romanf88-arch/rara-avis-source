import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordingsUrl, parseRecordings, needsRecording, withRecording } from '../src/sources/recordings.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/recordings/${name}.json`, import.meta.url), 'utf8'));
const NOW = new Date('2026-12-04T22:00:00.000Z');
const plainEntry = (head) => ({ id: head, head, say: { respell: '', ipa: '', audio: null, audioSrc: null } });

test('the request asks Wiktionary for the files used on the pages of the given titles', () => {
  const url = recordingsUrl(['rara avis', 'Rara avis']);
  assert.ok(url.startsWith('https://en.wiktionary.org/w/api.php?'));
  assert.ok(url.includes(`titles=${encodeURIComponent('rara avis|Rara avis')}`));
  assert.ok(url.includes('generator=images'));
  assert.ok(url.includes('origin=*'));
});

test('the United States recording is chosen first, in the mp3 form that every phone can play', () => {
  assert.deepEqual(parseRecordings(fixture('happy'), ['happy']), {
    url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/6/6d/En-us-happy.ogg/En-us-happy.ogg.mp3',
    credit: 'Dvortygirl',
    license: 'CC BY-SA 3.0',
    page: 'https://commons.wikimedia.org/wiki/File:En-us-happy.ogg',
  });
});

test('with no United States recording, an English one from Lingua Libre is used, and the plain file comes before numbered ones', () => {
  assert.deepEqual(parseRecordings(fixture('loggia'), ['loggia']), {
    url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/9/9a/LL-Q1860_%28eng%29-Vealhurl-loggia.wav/LL-Q1860_%28eng%29-Vealhurl-loggia.wav.mp3',
    credit: 'Vealhurl',
    license: 'CC BY-SA 4.0',
    page: 'https://commons.wikimedia.org/wiki/File:LL-Q1860_(eng)-Vealhurl-loggia.wav',
  });
});

test('recordings in other languages on the same page are left out', () => {
  // The page for "koppie" has a Dutch and an Afrikaans recording as well as the English one.
  const got = parseRecordings(fixture('koppie'), ['koppie']);
  assert.equal(got.url, 'https://upload.wikimedia.org/wikipedia/commons/transcoded/3/30/LL-Q1860_%28eng%29-Vealhurl-koppie.wav/LL-Q1860_%28eng%29-Vealhurl-koppie.wav.mp3');
});

test('a phrase is found by its whole name, under any of its forms', () => {
  const got = parseRecordings(fixture('rara-avis'), ['rarae aves', 'rara avis']);
  assert.equal(got.url, 'https://upload.wikimedia.org/wikipedia/commons/transcoded/1/13/En-us-rara_avis.oga/En-us-rara_avis.oga.mp3');
  assert.equal(got.credit, 'Paul2520');
});

test('a recording of another word is not used', () => {
  assert.equal(parseRecordings(fixture('happy'), ['unhappy']), null);
  assert.equal(parseRecordings(fixture('happy'), ['hap']), null);
});

test('a page with no audio file, or no answer at all, gives null', () => {
  assert.equal(parseRecordings(fixture('chatoyancy'), ['chatoyancy']), null);
  assert.equal(parseRecordings(null, ['x']), null);
  assert.equal(parseRecordings({ query: { pages: [] } }, ['x']), null);
});

test('a file with no mp3 form is used only when it is itself an mp3 or a wav', () => {
  const page = (title, mime, derivatives) => ({
    title,
    videoinfo: [{ url: `https://upload.wikimedia.org/x/${encodeURIComponent(title.slice(5))}?utm_source=x`, mime, derivatives, descriptionurl: 'https://commons.wikimedia.org/wiki/x', extmetadata: {} }],
  });
  const ogg = { query: { pages: [page('File:en-us-torii.ogg', 'application/ogg', [])] } };
  assert.equal(parseRecordings(ogg, ['torii']), null);
  const wav = { query: { pages: [page('File:en-us-torii.wav', 'audio/wav', [])] } };
  assert.deepEqual(parseRecordings(wav, ['torii']), {
    url: 'https://upload.wikimedia.org/x/en-us-torii.wav', credit: 'Unknown author', license: 'See the file page', page: 'https://commons.wikimedia.org/wiki/x',
  });
});

test('an entry is checked for a recording once, whether one was found or not', () => {
  const entry = plainEntry('happy');
  assert.equal(needsRecording(entry), true);
  const found = parseRecordings(fixture('happy'), ['happy']);
  const withOne = withRecording(entry, found, NOW);
  assert.deepEqual(withOne.say, {
    respell: '', ipa: '', audio: found.url, audioSrc: 'commons', audioCredit: 'Dvortygirl', audioLicense: 'CC BY-SA 3.0', audioPage: found.page, audioChecked: NOW.toISOString(),
  });
  assert.equal(needsRecording(withOne), false);
  const withNone = withRecording(entry, null, NOW);
  assert.equal(withNone.say.audio, null);
  assert.equal(withNone.say.audioChecked, NOW.toISOString());
  assert.equal(needsRecording(withNone), false);
  assert.equal(entry.say.audioChecked, undefined, 'the entry passed in is not changed');
});

test('an entry that already has a recording is not checked again', () => {
  const entry = plainEntry('happy');
  entry.say.audio = 'https://example.org/happy.mp3';
  assert.equal(needsRecording(entry), false);
  assert.equal(needsRecording({ head: 'x' }), true);
});
