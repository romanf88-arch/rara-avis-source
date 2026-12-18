import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeEntry, mergeDays, mergeProfile, mergePlace, contentTime, STUDY_FIELDS, justAfter } from '../src/sync/merge.js';

const base = {
  id: 'loggia', head: 'loggia', sense: { text: 'a covered gallery open on one side', src: 'wiktionary' }, facts: [],
  level: 0, card: null, due: null, reviews: 0, upStreak: 0, seenRewards: [], retired: false,
  savedAt: '2026-12-03T18:00:00.000Z', updatedAt: '2026-12-03T18:00:00.000Z',
};
const make = (extra) => ({ ...base, ...extra });

test('no local copy takes the remote', () => {
  const out = mergeEntry(null, make({}));
  assert.equal(out.entry.id, 'loggia');
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, false);
});

test('more reviews keeps its schedule and the later edit keeps its text', () => {
  const local = make({ reviews: 3, level: 2, due: '2026-12-09T12:00:00.000Z', card: { stability: 4 }, updatedAt: '2026-12-05T08:00:00.000Z' });
  const remote = make({ sense: { text: 'an open-sided gallery', src: 'you' }, editedAt: '2026-12-05T09:00:00.000Z', updatedAt: '2026-12-05T09:00:00.000Z' });
  const out = mergeEntry(local, remote);
  assert.equal(out.entry.sense.text, 'an open-sided gallery');
  assert.equal(out.entry.reviews, 3);
  assert.equal(out.entry.level, 2);
  assert.deepEqual(out.entry.card, { stability: 4 });
  assert.equal(out.entry.editedAt, '2026-12-05T09:00:00.000Z');
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, true);
});

test('the same merge from the other device gives the same entry', () => {
  const a = make({ reviews: 3, level: 2, due: '2026-12-09T12:00:00.000Z', updatedAt: '2026-12-05T08:00:00.000Z' });
  const b = make({ sense: { text: 'an open-sided gallery', src: 'you' }, editedAt: '2026-12-05T09:00:00.000Z', updatedAt: '2026-12-05T09:00:00.000Z' });
  assert.deepEqual(mergeEntry(a, b).entry, mergeEntry(b, a).entry);
});

test('a later tombstone deletes', () => {
  const out = mergeEntry(make({ reviews: 5 }), { id: 'loggia', gone: true, editedAt: '2026-12-05T09:00:00.000Z' });
  assert.equal(out.entry.gone, true);
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, false);
});

test('an entry saved again after a delete survives', () => {
  const local = make({ editedAt: '2026-12-05T10:00:00.000Z' });
  const out = mergeEntry(local, { id: 'loggia', gone: true, editedAt: '2026-12-05T09:00:00.000Z' });
  assert.equal(out.entry.gone, undefined);
  assert.equal(out.changedLocal, false);
  assert.equal(out.pushBack, true);
});

test('a local delete beats an older remote copy', () => {
  const out = mergeEntry({ id: 'loggia', gone: true, editedAt: '2026-12-05T09:00:00.000Z' }, make({ reviews: 2 }));
  assert.equal(out.entry.gone, true);
  assert.equal(out.changedLocal, false);
  assert.equal(out.pushBack, true);
});

test('equal copies change nothing and push nothing', () => {
  const out = mergeEntry(make({ reviews: 1 }), make({ reviews: 1 }));
  assert.equal(out.changedLocal, false);
  assert.equal(out.pushBack, false);
});

test('a remote copy with more reviews replaces the local schedule', () => {
  const local = make({ reviews: 1, level: 1 });
  const remote = make({ reviews: 4, level: 3, due: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-06T08:00:00.000Z' });
  const out = mergeEntry(local, remote);
  assert.equal(out.entry.level, 3);
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, false);
});

test('content time falls back to the save time, and to the change time for a word never studied', () => {
  assert.equal(contentTime(make({})), '2026-12-03T18:00:00.000Z');
  assert.equal(contentTime(make({ updatedAt: '2026-12-04T10:00:00.000Z' })), '2026-12-04T10:00:00.000Z');
  assert.equal(contentTime(make({ reviews: 2, updatedAt: '2026-12-04T10:00:00.000Z' })), '2026-12-03T18:00:00.000Z');
  assert.equal(contentTime(make({ editedAt: '2026-12-05T00:00:00.000Z' })), '2026-12-05T00:00:00.000Z');
  assert.ok(STUDY_FIELDS.includes('card'));
});

test('days merge takes the larger seconds and keeps either flag', () => {
  const merged = mergeDays(
    { '2026-12-04': { seconds: 300, finished: true }, '2026-12-05': { seconds: 120 } },
    { '2026-12-05': { seconds: 400, finished: true, repaired: true }, '2026-12-06': { seconds: 60 } },
  );
  assert.deepEqual(merged, {
    '2026-12-04': { seconds: 300, finished: true, repaired: false },
    '2026-12-05': { seconds: 400, finished: true, repaired: true },
    '2026-12-06': { seconds: 60, finished: false, repaired: false },
  });
});

test('a calendar that comes back unchanged is equal to the one here', () => {
  const days = { '2026-12-05': { seconds: 12, finished: false, repaired: false } };
  const local = { settings: null, pace: { judge: 9 }, keys: null, days, stamps: { pace: '2026-12-05T10:00:00.000Z', days: '2026-12-05T10:00:00.000Z' } };
  const out = mergeProfile(local, structuredClone(local));
  assert.equal(out.changedLocal, false);
  assert.equal(out.pushBack, false);
});

test('profile parts follow the later stamp', () => {
  const local = { settings: { dailyMinutes: 15 }, pace: { judge: 9 }, keys: { wordnik: 'local' }, days: { a: { seconds: 5 } }, stamps: { settings: '2026-12-05T10:00:00.000Z', keys: '2026-12-01T00:00:00.000Z' } };
  const remote = { settings: { dailyMinutes: 10 }, pace: { judge: 7 }, keys: { wordnik: 'remote' }, days: { a: { seconds: 9 } }, stamps: { settings: '2026-12-04T10:00:00.000Z', keys: '2026-12-02T00:00:00.000Z', pace: '2026-12-02T00:00:00.000Z' } };
  const out = mergeProfile(local, remote);
  assert.equal(out.profile.settings.dailyMinutes, 15);
  assert.equal(out.profile.keys.wordnik, 'remote');
  assert.equal(out.profile.pace.judge, 7);
  assert.equal(out.profile.days.a.seconds, 9);
  assert.equal(out.profile.stamps.settings, '2026-12-05T10:00:00.000Z');
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, true);
});

test('a profile with no remote copy is pushed, and an equal one is left alone', () => {
  const local = { settings: { dailyMinutes: 15 }, pace: {}, keys: {}, days: {}, stamps: { settings: '2026-12-05T10:00:00.000Z' } };
  assert.equal(mergeProfile(local, null).pushBack, true);
  assert.equal(mergeProfile(local, null).changedLocal, false);
  const same = mergeProfile(local, structuredClone(local));
  assert.equal(same.pushBack, false);
  assert.equal(same.changedLocal, false);
});

test('the calendar merge keeps the larger word points and adds none when neither side has them', () => {
  const out = mergeDays(
    { d1: { seconds: 60, finished: false, repaired: false, words: 30 } },
    { d1: { seconds: 90, finished: false, repaired: false, words: 12 }, d2: { seconds: 10, finished: false, repaired: false } },
  );
  assert.deepEqual(out.d1, { seconds: 90, finished: false, repaired: false, words: 30 });
  assert.deepEqual(out.d2, { seconds: 10, finished: false, repaired: false });
});

test('word points from one side survive a merge with an old build that has none', () => {
  const out = mergeDays({ d1: { seconds: 60, finished: true, repaired: false, words: 30 } }, { d1: { seconds: 60, finished: true, repaired: false } });
  assert.equal(out.d1.words, 30);
});

// ---------- the place game ----------

const ev = (id, at, extra = {}) => ({ id, kind: 'buy', at, price: 30, item: 'globe', ...extra });

test('two devices that bought different things keep both, in time order', () => {
  const a = { events: [ev('e2', '2026-12-05T11:00:00.000Z')], words: {} };
  const b = { events: [ev('e1', '2026-12-05T10:00:00.000Z', { item: 'map' })], words: {} };
  assert.deepEqual(mergePlace(a, b).events.map((e) => e.id), ['e1', 'e2']);
});

test('the same purchase from both devices is kept once', () => {
  const one = ev('e1', '2026-12-05T10:00:00.000Z');
  assert.deepEqual(mergePlace({ events: [one], words: {} }, { events: [structuredClone(one)], words: {} }).events, [one]);
});

test('a word matched differently on two devices keeps the earlier match', () => {
  const a = { events: [], words: { loggia: { item: 'temple-model', at: '2026-12-05T10:00:00.000Z' }, torii: { item: 'map', at: '2026-12-05T09:00:00.000Z' } } };
  const b = { events: [], words: { loggia: { item: 'globe', at: '2026-12-05T09:30:00.000Z' }, kibbutz: { item: 'bread', at: '2026-12-05T08:00:00.000Z' } } };
  const out = mergePlace(a, b).words;
  assert.equal(out.loggia.item, 'globe');
  assert.deepEqual(Object.keys(out).sort(), ['kibbutz', 'loggia', 'torii']);
  assert.deepEqual(mergePlace(b, a).words, out);
});

test('a place missing on both sides stays missing', () => {
  assert.equal(mergePlace(undefined, null), null);
});

test('a profile from an old build with no place keeps this device\'s place and sends it back', () => {
  const place = { events: [ev('e1', '2026-12-05T10:00:00.000Z')], words: {} };
  const local = { settings: {}, pace: {}, keys: {}, days: {}, place, stamps: {} };
  const remote = { settings: {}, pace: {}, keys: {}, days: {}, stamps: {} };
  const out = mergeProfile(local, remote);
  assert.deepEqual(out.profile.place, place);
  assert.equal(out.pushBack, true);
  assert.equal(out.changedLocal, false);
});

test('a place bought on the other device is taken in here', () => {
  const local = { settings: {}, pace: {}, keys: {}, days: {}, place: { events: [ev('e1', '2026-12-05T10:00:00.000Z')], words: {} }, stamps: {} };
  const remote = { ...structuredClone(local), place: { events: [ev('e2', '2026-12-05T11:00:00.000Z')], words: {} }, stamps: { place: '2026-12-05T11:00:00.000Z' } };
  const out = mergeProfile(local, remote);
  assert.deepEqual(out.profile.place.events.map((e) => e.id), ['e1', 'e2']);
  assert.equal(out.changedLocal, true);
  assert.equal(out.pushBack, true);
  assert.equal(out.profile.stamps.place, '2026-12-05T11:00:00.000Z');
});

test('the calendar merge keeps the day\'s goal and adds none when neither side has it', () => {
  const out = mergeDays({ d1: { seconds: 60, finished: false, repaired: false, goal: 600 } }, { d1: { seconds: 90, finished: false, repaired: false }, d2: { seconds: 10, finished: false, repaired: false } });
  assert.equal(out.d1.goal, 600);
  assert.equal('goal' in out.d2, false);
});

test('what the app writes by itself counts as older than any edit he made after the copy it was built from', () => {
  const base = { id: 'bower', head: 'bower', savedAt: '2026-12-01T10:00:00.000Z', editedAt: '2026-12-10T10:00:00.000Z', reviews: 1, examples: [] };
  // 10:00 on the phone, offline: he adds a sentence. 10:05 on the computer: the app rewrites the same word.
  const phone = { ...base, examples: [{ text: 'Mine.', src: 'you' }], editedAt: '2026-12-16T10:00:00.000Z' };
  const computer = { ...base, examples: [{ text: 'Written.', src: 'ai' }], editedAt: justAfter(base) };
  assert.equal(mergeEntry(phone, computer).entry.examples[0].text, 'Mine.');
  assert.equal(mergeEntry(computer, phone).entry.examples[0].text, 'Mine.');
  // With no edit in between, the rewritten copy replaces the one it was built from.
  assert.equal(mergeEntry(base, computer).entry.examples[0].text, 'Written.');
  assert.equal(justAfter(base), '2026-12-10T10:00:00.001Z');
  assert.equal(justAfter({ savedAt: '2026-12-01T10:00:00.000Z' }), '2026-12-01T10:00:00.001Z');
  assert.ok(justAfter({}) > '');
});
