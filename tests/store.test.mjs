import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore, idbStore } from '../src/data/store.js';
import { groups, related, toCsv } from '../src/core/sort.js';

const e = (id, over = {}) => ({
  id, head: id, lang: 'Latin', topic: 'language', root: null, seen: null, level: 0,
  sense: { text: `meaning of ${id}`, src: 'ai' }, savedAt: '2026-12-01T10:00:00.000Z', ...over,
});

test('an entry that was put can be read back, and is a copy', async () => {
  const store = memoryStore();
  const entry = e('torii');
  await store.putEntry(entry);
  entry.head = 'changed after saving';
  const back = await store.getEntry('torii');
  assert.equal(back.head, 'torii');
  back.head = 'changed after reading';
  assert.equal((await store.getEntry('torii')).head, 'torii');
});

test('a missing entry reads as null', async () => {
  assert.equal(await memoryStore().getEntry('nothing'), null);
});

test('all entries are listed and a deleted one is gone', async () => {
  const store = memoryStore();
  await store.putEntry(e('a'));
  await store.putEntry(e('b'));
  await store.deleteEntry('a');
  assert.deepEqual((await store.allEntries()).map((x) => x.id), ['b']);
});

test('answer records get an id and come back oldest first for one entry', async () => {
  const store = memoryStore();
  await store.addLog({ entryId: 'a', at: '2026-12-03T10:00:00.000Z', grade: 'good', right: true });
  await store.addLog({ entryId: 'b', at: '2026-12-02T10:00:00.000Z', grade: 'again', right: false });
  const saved = await store.addLog({ entryId: 'a', at: '2026-12-01T10:00:00.000Z', grade: 'hard', right: true });
  assert.ok(saved.id);
  const forA = await store.logFor('a');
  assert.deepEqual(forA.map((r) => r.grade), ['hard', 'good']);
  assert.equal(new Set((await store.recentLog(10)).map((r) => r.id)).size, 3);
});

test('recent records are the newest n, oldest first', async () => {
  const store = memoryStore();
  for (let d = 1; d <= 5; d++) await store.addLog({ entryId: 'a', at: `2026-12-0${d}T10:00:00.000Z`, grade: 'good', right: true });
  assert.deepEqual((await store.recentLog(2)).map((r) => r.at.slice(8, 10)), ['04', '05']);
});

test('a setting falls back until it is set', async () => {
  const store = memoryStore();
  assert.deepEqual(await store.getMeta('settings', { dailyMinutes: 10 }), { dailyMinutes: 10 });
  await store.setMeta('settings', { dailyMinutes: 15 });
  assert.deepEqual(await store.getMeta('settings', { dailyMinutes: 10 }), { dailyMinutes: 15 });
});

test('export holds the entries, the records, and the settings', async () => {
  const store = memoryStore();
  await store.putEntry(e('a'));
  await store.addLog({ entryId: 'a', at: '2026-12-03T10:00:00.000Z', grade: 'good', right: true });
  await store.setMeta('days', { '2026-12-03': { seconds: 60 } });
  const out = await store.exportAll();
  assert.equal(out.entries.length, 1);
  assert.equal(out.log.length, 1);
  assert.deepEqual(out.meta.days, { '2026-12-03': { seconds: 60 } });
});

test('without IndexedDB the app gets a temporary store that still works', async () => {
  const store = await idbStore();
  assert.equal(store.temporary, true);
  await store.putEntry(e('a'));
  assert.equal((await store.allEntries()).length, 1);
});

test('all is one untitled group, newest saved first', () => {
  const g = groups([e('old', { savedAt: '2026-11-01T00:00:00.000Z' }), e('new', { savedAt: '2026-12-02T00:00:00.000Z' })], 'all');
  assert.equal(g.length, 1);
  assert.equal(g[0].title, '');
  assert.deepEqual(g[0].entries.map((x) => x.id), ['new', 'old']);
});

test('by origin groups by language, titles and words in alphabetical order', () => {
  const g = groups([e('torii', { lang: 'Japanese' }), e('rara avis'), e('primus inter pares'), e('koppie', { lang: 'Afrikaans' })], 'origin');
  assert.deepEqual(g.map((x) => x.title), ['Afrikaans', 'Japanese', 'Latin']);
  assert.deepEqual(g[2].entries.map((x) => x.id), ['primus inter pares', 'rara avis']);
});

test('entries with no topic or source go in a last group', () => {
  const byTopic = groups([e('a', { topic: null }), e('b', { topic: 'architecture' })], 'topic');
  assert.deepEqual(byTopic.map((x) => x.title), ['architecture', 'Other']);
  const bySource = groups([e('a'), e('b', { seen: { sentence: 's', source: 'A Book' } })], 'source');
  assert.deepEqual(bySource.map((x) => x.title), ['A Book', 'No source']);
});

test('related entries share a root first, then a language, then a source, and stop at 6', () => {
  const me = e('reticulated', { root: 'Latin rete', lang: 'Latin', seen: { sentence: 's', source: 'A Book' } });
  const sameRoot = e('reticle', { root: 'Latin rete', lang: 'English' });
  const sameLang = e('rara avis');
  const sameSource = e('torii', { lang: 'Japanese', seen: { sentence: 's', source: 'A Book' } });
  const none = e('koppie', { lang: 'Afrikaans' });
  assert.deepEqual(related(me, [none, sameSource, sameLang, sameRoot, me]).map((x) => x.id), ['reticle', 'rara avis', 'torii']);
  const many = Array.from({ length: 9 }, (_, i) => e(`latin${i}`));
  assert.equal(related(me, many).length, 6);
});

test('the spreadsheet export quotes commas and quotes', () => {
  const csv = toCsv([e('loggia', { lang: 'Italian', topic: 'architecture', level: 3, sense: { text: 'a gallery, "open" on one side', src: 'ai' } })]);
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'word,meaning,origin language,topic,level,saved');
  assert.equal(lines[1], 'loggia,"a gallery, ""open"" on one side",Italian,architecture,3,2026-12-01');
});
