import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseList, listedEntry, isListedWaiting, mergeLookup, lookUpNext, progressCounts, ownSaved, latestWords, workThroughList, claim, redrawAfter, duplicateOf } from '../src/core/list.js';
import { needsRecording } from '../src/sources/recordings.js';
import { needsSpeech } from '../src/ai/speech.js';
import { newEntry, needsAi, validate } from '../src/core/entry.js';
import { allow, pacificDay } from '../src/ai/budget.js';

const now = new Date('2026-12-05T10:00:00.000Z');

function own(head, extra = {}) {
  return { ...newEntry({ head, asLooked: head, now }), savedAt: now.toISOString(), ...extra };
}

test('a list keeps one line per new word and skips headings, blank lines, and repeats', () => {
  assert.deepEqual(parseList('# check\nseriatim\n\n  Demotic \nseriatim\n', []), { words: ['seriatim', 'Demotic'], already: 0 });
});

test('a repeat in another case or with accents is still a repeat', () => {
  assert.deepEqual(parseList('café\nCafe\nCAFÉ\n', []), { words: ['café'], already: 0 });
});

test('a line that matches any form of a saved word counts as already saved', () => {
  const saved = [own('rara avis', { forms: ['rarae aves'] }), own('loggia')];
  assert.deepEqual(parseList('Rarae Aves\nloggia\nseriatim\nloggia\n', saved), { words: ['seriatim'], already: 2 });
});

test('the same list added twice reports every line as already saved the second time', () => {
  const text = 'seriatim\nDemotic\n';
  const first = parseList(text, []);
  const entries = first.words.map((head, i) => listedEntry({ head, now, order: i / 10 }));
  assert.deepEqual(parseList(text, entries), { words: [], already: 2 });
});

test('a line of punctuation only or over 80 characters is dropped', () => {
  const long = 'a'.repeat(81);
  assert.deepEqual(parseList(`...\n${long}\n"seriatim,"\n`, []), { words: ['seriatim'], already: 0 });
});

test('Windows line ends are read as line ends', () => {
  assert.deepEqual(parseList('seriatim\r\nDemotic\r\n', []), { words: ['seriatim', 'Demotic'], already: 0 });
});

test('a listed entry starts new, waits for its lookup, and is well formed', () => {
  const entry = listedEntry({ head: 'seriatim', now, order: 0.42 });
  assert.equal(entry.head, 'seriatim');
  assert.equal(entry.id, 'seriatim');
  assert.equal(entry.from, 'list');
  assert.equal(entry.pending, 'lookup');
  assert.equal(entry.order, 0.42);
  assert.equal(entry.level, 0);
  assert.equal(entry.savedAt, now.toISOString());
  assert.deepEqual(validate(entry), []);
  assert.equal(isListedWaiting(entry), true);
});

test('Gemini waits until the lookup is done', () => {
  const entry = listedEntry({ head: 'seriatim', now, order: 0.42 });
  assert.equal(needsAi(entry), false);
  delete entry.pending;
  assert.equal(needsAi(entry), true);
  assert.equal(isListedWaiting(entry), false);
});

test('a word he saved himself is never a listed word waiting', () => {
  assert.equal(isListedWaiting(own('loggia')), false);
});

function looked(head, extra = {}) {
  const entry = newEntry({ head, asLooked: head, now });
  entry.sense = { text: `meaning of ${head}`, src: 'wiktionary' };
  entry.say.ipa = '/x/';
  entry.examples = [{ text: `A ${head} here.`, src: 'freedict' }];
  entry.quotes = [];
  entry.pictureChoices = [{ page: 'p', src: 'commons' }];
  return { ...entry, ...extra };
}

/** Tools for lookUpNext. `answer(head)` gives the lookup result; `stored` is what latest() reads. */
function lookTools(entries, answer) {
  const calls = { looked: [], saved: [], removed: [] };
  const stored = new Map(entries.map((entry) => [entry.id, entry]));
  return {
    calls,
    stored,
    entries,
    lookup: async (head) => { calls.looked.push(head); return answer(head); },
    latest: async (id) => stored.get(id) || null,
    save: async (entry) => { calls.saved.push(entry); },
    remove: async (id) => { calls.removed.push(id); },
  };
}

test('a lookup is merged in, and the listed word keeps its id, order, and study fields', () => {
  const listed = { ...listedEntry({ head: 'seriatim', now, order: 0.42 }), id: 'seriatim-2' };
  const merged = mergeLookup(listed, looked('seriatim'));
  assert.equal(merged.id, 'seriatim-2');
  assert.equal(merged.order, 0.42);
  assert.equal(merged.from, 'list');
  assert.equal(merged.savedAt, now.toISOString());
  assert.equal(merged.level, 0);
  assert.equal(merged.sense.text, 'meaning of seriatim');
  assert.equal(merged.say.ipa, '/x/');
  assert.equal(merged.examples.length, 1);
  assert.deepEqual(merged.quotes, []);
  assert.equal(merged.pictureChoices.length, 1);
  assert.equal('pending' in merged, false);
});

test('the waiting listed word with the lowest order is looked up first', async () => {
  const a = listedEntry({ head: 'alpha', now, order: 0.7 });
  const b = listedEntry({ head: 'beta', now, order: 0.2 });
  const done = { ...listedEntry({ head: 'gamma', now, order: 0.1 }) };
  delete done.pending;
  const t = lookTools([a, b, done, own('loggia')], (head) => ({ entry: looked(head), missing: [], saved: false }));
  const result = await lookUpNext(t);
  assert.deepEqual(t.calls.looked, ['beta']);
  assert.equal(result.failed, false);
  assert.equal(t.calls.saved[0].id, 'beta');
  assert.equal(t.calls.saved[0].sense.text, 'meaning of beta');
});

test('when both dictionaries fail, the word keeps waiting and the run stops', async () => {
  const t = lookTools([listedEntry({ head: 'alpha', now, order: 0.7 })], (head) => ({ entry: newEntry({ head, now }), missing: ['freedict', 'wiktionary', 'commons'], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, true);
  assert.equal(t.calls.saved[0].pending, 'lookup');
  assert.equal(t.calls.saved[0].sense, null);
});

test('when only the Free Dictionary fails, the word is looked up with Wiktionary', async () => {
  const t = lookTools([listedEntry({ head: 'alpha', now, order: 0.7 })], (head) => ({ entry: looked(head), missing: ['freedict'], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, false);
  assert.equal('pending' in t.calls.saved[0], false);
});

test('a word no source knows stops waiting and is saved for Gemini to try', async () => {
  const t = lookTools([listedEntry({ head: 'zzyzx', now, order: 0.7 })], (head) => ({ entry: newEntry({ head, now }), missing: [], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, false);
  assert.equal(t.calls.saved.length, 1);
  assert.equal('pending' in t.calls.saved[0], false);
  assert.equal(needsAi(t.calls.saved[0]), true);
});

test('a listed word deleted during the lookup is not saved again', async () => {
  const t = lookTools([listedEntry({ head: 'alpha', now, order: 0.7 })], (head) => ({ entry: looked(head), missing: [], saved: false }));
  t.stored.clear();
  const result = await lookUpNext(t);
  assert.equal(result.entry, null);
  assert.deepEqual(t.calls.saved, []);
});

test('a listed word he saved himself during the lookup is left as he saved it', async () => {
  const listed = listedEntry({ head: 'alpha', now, order: 0.7 });
  const t = lookTools([listed], (head) => ({ entry: looked(head), missing: [], saved: false }));
  t.stored.set('alpha', looked('alpha', { sense: { text: 'his own pick', src: 'wiktionary' } }));
  await lookUpNext(t);
  assert.deepEqual(t.calls.saved, []);
});

test('a listed word that turns out to be another form of a saved word is removed', async () => {
  const listed = listedEntry({ head: 'rarae aves', now, order: 0.7 });
  const t = lookTools([listed], () => ({ entry: looked('rara avis'), missing: [], saved: true }));
  const result = await lookUpNext(t);
  assert.deepEqual(t.calls.removed, [listed.id]);
  assert.deepEqual(t.calls.saved, []);
  assert.equal(result.failed, false);
});

test('with no listed word waiting, nothing is looked up', async () => {
  const t = lookTools([own('loggia')], () => { throw new Error('should not look up'); });
  assert.equal(await lookUpNext(t), null);
});

test('Progress counts leave out listed words he has not started', () => {
  const entries = [
    own('one'), own('two'),
    listedEntry({ head: 'three', now, order: 0.1 }),
    { ...listedEntry({ head: 'four', now, order: 0.2 }), pending: undefined, level: 2 },
    own('five', { level: 5 }),
  ];
  assert.deepEqual(progressCounts(entries), { known: 1, learning: 1, fresh: 2 });
});

test('a listed word he marked as known counts as known', () => {
  assert.deepEqual(progressCounts([{ ...listedEntry({ head: 'six', now, order: 0.3 }), retired: true }]), { known: 1, learning: 0, fresh: 0 });
});

test('only words he saved himself count as recently saved', () => {
  const mine = own('mine');
  assert.deepEqual(ownSaved([listedEntry({ head: 'three', now, order: 0.1 }), mine]), [mine]);
});

/** Steps for workThroughList: `looks` are lookUpNext results in turn, `fills` are fillWaiting results in turn. */
function steps({ looks, fills, open = () => true }) {
  const done = [];
  return {
    done,
    keepGoing: open,
    lookNext: async () => { done.push('look'); return looks.length ? looks.shift() : null; },
    fillSome: async () => { done.push('fill'); return fills.length ? fills.shift() : false; },
    rest: async () => { done.push('rest'); },
    wait: async (ms) => { done.push(`wait ${ms}`); },
  };
}

test('the list is looked up word by word, and Gemini keeps writing after the last lookup', async () => {
  const s = steps({ looks: [{ failed: false }, { failed: false }], fills: [true, true, true, false] });
  assert.equal(await workThroughList(s), 'done');
  assert.deepEqual(s.done, ['look', 'fill', 'rest', 'look', 'fill', 'rest', 'look', 'fill', 'rest', 'look', 'fill']);
});

test('when a lookup fails, the run waits a minute and goes on, waiting longer each time in a row', async () => {
  const s = steps({ looks: [{ failed: true }, { failed: true }, { failed: false }, { failed: true }], fills: [false, false] });
  assert.equal(await workThroughList(s), 'done');
  assert.deepEqual(s.done, ['look', 'wait 60000', 'look', 'wait 120000', 'look', 'fill', 'rest', 'look', 'wait 60000', 'look', 'fill']);
});

test('the waits stop growing at ten minutes', async () => {
  const s = steps({ looks: Array.from({ length: 7 }, () => ({ failed: true })), fills: [] });
  await workThroughList(s);
  assert.deepEqual(s.done.filter((step) => step.startsWith('wait')).slice(-3), ['wait 600000', 'wait 600000', 'wait 600000']);
});

test('the run stops when the app leaves the screen', async () => {
  let open = 2;
  const s = steps({ looks: [{ failed: false }, { failed: false }, { failed: false }], fills: [], open: () => open-- > 0 });
  assert.equal(await workThroughList(s), 'stopped');
  assert.deepEqual(s.done, ['look', 'fill', 'rest', 'look', 'fill', 'rest']);
});

test('a lookup that throws ends the run', async () => {
  const s = steps({ looks: [], fills: [] });
  s.lookNext = async () => { throw new Error('store closed'); };
  assert.equal(await workThroughList(s), 'error');
});

test('listed words may use Gemini only under 30 percent of the day on each device', () => {
  const day = pacificDay(now);
  assert.equal(allow('list', { day, count: 149 }, 500, now), true);
  assert.equal(allow('list', { day, count: 150 }, 500, now), false);
  assert.equal(allow('entry', { day, count: 300 }, 500, now), true);
});

// Review fixes, 2026-12-05.

test('a listed word he has not met becomes his own word when he looks it up', () => {
  const later = new Date('2026-12-20T09:00:00.000Z');
  const listed = { ...listedEntry({ head: 'anfractuous', now, order: 0.9 }), pending: undefined, sense: { text: 'winding', src: 'freedict' } };
  delete listed.pending;
  const mine = claim(listed, { sentence: 'The anfractuous path.', source: 'A Book' }, later);
  assert.equal('from' in mine, false);
  assert.equal('order' in mine, false);
  assert.equal(mine.savedAt, later.toISOString());
  assert.deepEqual(mine.seen, { sentence: 'The anfractuous path.', source: 'A Book' });
  assert.equal(mine.sense.text, 'winding');
  assert.equal(mine.id, listed.id);
});

test('claiming keeps an earlier sentence when none was typed, and leaves started or own words alone', () => {
  const listed = { ...listedEntry({ head: 'adit', now, order: 0.2 }), seen: { sentence: 'Old one.', source: '' } };
  delete listed.pending;
  assert.deepEqual(claim(listed, {}, now).seen, { sentence: 'Old one.', source: '' });
  assert.equal(claim({ ...listed, level: 2, reviews: 3 }, {}, now), null);
  assert.equal(claim(own('loggia'), {}, now), null);
});

test('the screen is redrawn after a background change only where the change shows', () => {
  const listed = listedEntry({ head: 'adit', now, order: 0.2 });
  const mine = own('loggia');
  assert.equal(redrawAfter(listed, { route: 'library' }), true);
  assert.equal(redrawAfter(listed, { route: 'today' }), false);
  assert.equal(redrawAfter(listed, { route: 'settings' }), false);
  assert.equal(redrawAfter(listed, { route: 'entry', shownId: 'adit' }), true);
  assert.equal(redrawAfter(listed, { route: 'entry', shownId: 'other' }), false);
  assert.equal(redrawAfter(null, { route: 'today' }), false);
  assert.equal(redrawAfter(mine, { route: 'today' }), true);
});

test('recordings and speech wait until he meets a listed word', () => {
  const waiting = listedEntry({ head: 'adit', now, order: 0.2 });
  assert.equal(needsRecording(waiting), false);
  const looked = { ...waiting, say: { ...waiting.say, audioChecked: now.toISOString() } };
  delete looked.pending;
  assert.equal(needsSpeech(looked), false);
  assert.equal(needsSpeech({ ...looked, level: 1, reviews: 1 }), true);
  assert.equal(needsSpeech({ ...own('loggia'), say: { audioChecked: now.toISOString() } }), true);
});

test('when Wiktionary fails, the word keeps waiting and moves to the back', async () => {
  const listed = listedEntry({ head: 'alpha', now, order: 0.3 });
  const t = lookTools([listed], (head) => ({ entry: looked(head), missing: ['wiktionary'], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, true);
  assert.equal(t.calls.saved.length, 1);
  assert.equal(t.calls.saved[0].pending, 'lookup');
  assert.equal(t.calls.saved[0].lookupTries, 1);
  assert.ok(t.calls.saved[0].order >= 1);
});

test('after three failed tries the word is saved with what was found', async () => {
  const listed = { ...listedEntry({ head: 'alpha', now, order: 2.3 }), lookupTries: 2 };
  const t = lookTools([listed], (head) => ({ entry: looked(head), missing: ['wiktionary'], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, false);
  assert.equal('pending' in t.calls.saved[0], false);
  assert.equal('lookupTries' in t.calls.saved[0], false);
});

test('a written listed word whose corrected head is another saved word is found as a copy', () => {
  const base = own('abjure');
  const written = { ...listedEntry({ head: 'abjure', now, order: 0.4 }), id: 'abjured' };
  delete written.pending;
  assert.equal(duplicateOf(written, [base, written]).id, 'abjure');
  assert.equal(duplicateOf(written, [written]), null);
  const formOnly = own('rara avis', { forms: ['rarae aves'] });
  assert.equal(duplicateOf({ ...written, head: 'rarae aves' }, [formOnly, written]).id, 'rara-avis');
});
test('when Wiktionary refuses for too many requests, the word keeps its place and no try is counted', async () => {
  const listed = listedEntry({ head: 'alpha', now, order: 0.3 });
  const t = lookTools([listed], (head) => ({ entry: looked(head), missing: ['wiktionary'], limited: ['wiktionary'], saved: false }));
  const result = await lookUpNext(t);
  assert.equal(result.failed, true);
  assert.equal(result.limited, true);
  assert.equal(t.calls.saved.length, 0);
});

test('the opening screen lists his last five words, saved and only looked up, newest first', () => {
  const at = (h) => new Date(now.getTime() - h * 3600000).toISOString();
  const entries = [
    own('lambent', { savedAt: at(1) }), own('torii', { savedAt: at(5) }), own('nilotic', { savedAt: at(9) }),
    own('koppie', { savedAt: at(30) }), { ...own('listed'), from: 'list', savedAt: at(0) },
  ];
  const recent = [{ word: 'crepuscular', at: at(2) }, { word: 'Torii', at: at(3) }, { word: 'susurrus', at: at(40) }];
  const words = latestWords(entries, recent);
  assert.deepEqual(words.map((w) => w.entry ? w.entry.head : w.word), ['lambent', 'crepuscular', 'torii', 'nilotic', 'koppie']);
  assert.equal(words[1].entry, undefined, 'a lookup he did not save has no entry');
  assert.equal(latestWords(entries, recent, 2).length, 2);
});

test('on an entry\'s screen only a change to that entry redraws it, so a sentence he is typing is not lost to another word', () => {
  const mine = { id: 'bower', head: 'bower' };
  assert.equal(redrawAfter(mine, { route: 'entry', shownId: 'bower' }), true);
  assert.equal(redrawAfter(mine, { route: 'entry', shownId: 'corymb' }), false);
  assert.equal(redrawAfter(mine, { route: 'today' }), true);
});
