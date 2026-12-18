// Choosing a word's picture. Pictures once showed the wrong thing (bower gave a church) or cut off the part that
// matters (the flowers of corymb).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newEntry, validate } from '../src/core/entry.js';
import { PICTURES_VERSION, needsPicture, hintRequest, lookRequest, readLook, choosePicture } from '../src/ai/pictures.js';
import { articleUrl, parseArticlePicture } from '../src/sources/wikipedia.js';
import { commonsFileUrl, parseCommons } from '../src/sources/commons.js';

const now = new Date('2026-12-16T10:00:00.000Z');
const pic = (name, extra = {}) => ({ thumb: `https://upload.wikimedia.org/${name}.jpg`, alt: '', caption: '', credit: 'A', license: 'CC0', page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, src: 'commons', w: 800, h: 600, ...extra });
const hint = { shows: 'a leafy arch over a garden seat', searches: ['garden bower', 'rose arbor garden', 'bowerbird bower'], article: 'Pergola', src: 'ai' };

function bower(extra = {}) {
  return {
    ...newEntry({ head: 'bower', now }), savedAt: now.toISOString(), pos: 'noun', sense: { text: 'A shady place under trees or climbing plants.', src: 'ai' },
    made: { by: 'ai', at: now.toISOString(), tries: 1 }, pictureHint: hint, picture: pic('Bower_Church'), pictureChoices: [pic('Bower_Church')], ...extra,
  };
}
const look = (best, extra = {}) => ({ best, others: [], seen: 'An arch of roses over a bench.', link: 'The roses make a shady place to sit.', x: 50, y: 20, ...extra });

function tools({ looks = [look(2)], finds = {}, article = pic('Pergola'), ...rest } = {}) {
  const calls = { asked: [], searched: [], loaded: [] };
  let n = 0;
  return {
    calls,
    now: () => now,
    ask: async (kind, request) => {
      calls.asked.push({ kind, request });
      if ('searches' in request.schema.properties) return { shows: 'a seat under vines', searches: ['pergola seat'], article: '' };
      const out = looks[Math.min(n, looks.length - 1)];
      n += 1;
      return out;
    },
    findPictures: async (phrase) => {
      calls.searched.push(phrase);
      if (finds[phrase] instanceof Error) throw finds[phrase];
      return finds[phrase] || [pic(`${phrase} 1`), pic(`${phrase} 2`), pic('shared')];
    },
    findArticlePicture: async () => article,
    loadImage: async (src) => { calls.loaded.push(src); return { mimeType: 'image/jpeg', data: 'AAAA' }; },
    ...rest,
  };
}
const names = (list) => list.map((p) => p.page.split('File:')[1]);

test('a word with a written meaning needs a picture looked at once, unless the picture is his own choice', () => {
  assert.equal(needsPicture(bower()), true);
  assert.equal(needsPicture(bower({ looked: { v: PICTURES_VERSION } })), false);
  assert.equal(needsPicture(bower({ picture: pic('x', { picked: true }) })), false);
  assert.equal(needsPicture(bower({ picture: pic('x', { src: 'you' }) })), false);
  assert.equal(needsPicture(bower({ made: { by: 'free', at: '' } })), false);
  assert.equal(needsPicture(bower({ retired: true })), false);
  assert.equal(needsPicture(bower({ looked: { v: 0, tries: 3 } })), false);
  assert.equal(needsPicture(bower({ picture: null })), true);
});

test('Gemini is shown the article picture and the best of every search, not only the first result', async () => {
  const t = tools();
  await choosePicture(bower(), t);
  assert.deepEqual(t.calls.searched, hint.searches);
  const request = t.calls.asked[0].request;
  assert.equal(t.calls.asked[0].kind, 'picture');
  assert.equal(request.images.length, 8);
  assert.deepEqual(t.calls.loaded.map((src) => src.split('/').pop()), ['Pergola.jpg', 'garden bower 1.jpg', 'rose arbor garden 1.jpg', 'bowerbird bower 1.jpg', 'garden bower 2.jpg', 'rose arbor garden 2.jpg', 'bowerbird bower 2.jpg', 'shared.jpg']);
  assert.ok(request.user.includes('A shady place under trees or climbing plants.'));
  assert.ok(request.user.includes('8 pictures'));
});

test('the picture it picks is used, with what it shows and where to look, and the others stay to choose from', async () => {
  const { entry, done } = await choosePicture(bower(), tools({ looks: [look(3, { others: [5, 3, 99] })] }));
  assert.equal(done, true);
  assert.equal(names([entry.picture])[0], 'rose arbor garden 1.jpg');
  assert.equal(entry.picture.alt, 'An arch of roses over a bench.');
  assert.equal(entry.picture.link, 'The roses make a shady place to sit.');
  assert.deepEqual(entry.picture.focus, { x: 50, y: 20 });
  assert.deepEqual(names(entry.pictureChoices).slice(0, 2), ['rose arbor garden 1.jpg', 'garden bower 2.jpg'], 'the ones that also fit come next');
  assert.equal(entry.pictureChoices.length, 8);
  assert.equal(entry.looked.v, PICTURES_VERSION);
  assert.deepEqual(validate(entry), []);
});

test('when none of them shows it, new searches are tried, without the pictures already refused', async () => {
  const t = tools({ looks: [look(0), look(1)] });
  const { entry } = await choosePicture(bower(), t);
  assert.deepEqual(t.calls.asked.map((a) => Object.keys(a.request.schema.properties)[0]), ['best', 'shows', 'best']);
  assert.ok(t.calls.asked[1].request.user.includes('garden bower'), 'it is told what was tried');
  assert.equal(t.calls.searched.at(-1), 'pergola seat');
  assert.ok(!t.calls.loaded.slice(8).some((src) => src.includes('shared')));
  assert.equal(names([entry.picture])[0], 'pergola seat 1.jpg');
});

test('when no picture shows the word, it has none, which is better than a wrong one', async () => {
  const { entry, done } = await choosePicture(bower(), tools({ looks: [look(0)] }));
  assert.equal(done, true);
  assert.equal(entry.picture, null);
  assert.ok(entry.pictureChoices.length > 0, 'he can still look through them');
  assert.equal(entry.looked.v, PICTURES_VERSION);
});

test('an older entry with no search phrases gets them first', async () => {
  const t = tools({ looks: [look(1)] });
  const { entry } = await choosePicture(bower({ pictureHint: { shows: 'a bower', link: 'Old.', src: 'ai' } }), t);
  assert.ok('searches' in t.calls.asked[0].request.schema.properties);
  assert.deepEqual(t.calls.searched, ['pergola seat']);
  assert.deepEqual(entry.pictureHint.searches, ['pergola seat']);
  assert.equal(entry.picture.link, 'The roses make a shady place to sit.');
});

test('a picture that does not load is left out, and the numbers still match', async () => {
  const t = tools({ looks: [look(2)], loadImage: async (src) => (src.includes('garden bower 1') ? null : { mimeType: 'image/jpeg', data: 'AAAA' }) });
  const { entry } = await choosePicture(bower(), t);
  assert.equal(names([entry.picture])[0], 'rose arbor garden 1.jpg');
});

test('a refused search, an offline request, or pictures that all fail to load change nothing', async () => {
  const refused = Object.fromEntries(hint.searches.map((phrase) => [phrase, new Error('429')]));
  for (const t of [
    tools({ finds: refused, article: null }),
    tools({ loadImage: async () => null }),
    tools({ ask: async () => { throw new Error('offline'); } }),
  ]) {
    const before = bower();
    const out = await choosePicture(before, t);
    assert.equal(out.failed, true);
    assert.deepEqual(out.entry, before);
  }
});

test('an answer that cannot be read counts a try and keeps the picture he has', async () => {
  const out = await choosePicture(bower(), tools({ looks: ['text'] }));
  assert.equal(out.done, false);
  assert.equal(out.failed, false);
  assert.equal(out.entry.looked.tries, 1);
  assert.equal(names([out.entry.picture])[0], 'Bower_Church.jpg');
});

test('a picture he chose, or a meaning he changed, while Gemini was looking wins', async () => {
  const mine = bower({ picture: pic('mine', { picked: true }) });
  const kept = await choosePicture(bower(), tools({ latest: async () => mine }));
  assert.deepEqual(kept.entry, mine);
  const changed = bower({ sense: { text: 'A card in euchre.', src: 'freedict' } });
  assert.deepEqual((await choosePicture(bower(), tools({ latest: async () => changed }))).entry, changed);
  assert.equal((await choosePicture(bower(), tools({ latest: async () => null }))).entry, null);
});

test('a meaning he changes in the very same entry object is noticed', async () => {
  const entry = bower();
  const t = tools({ latest: async () => entry });
  const ask = t.ask;
  t.ask = async (kind, request) => { entry.sense = { text: 'A card in euchre.', src: 'you' }; return ask(kind, request); };
  const out = await choosePicture(entry, t);
  assert.equal(out.done, false);
  assert.equal(out.entry.looked, undefined);
});

test('when some searches or pictures were refused and none of the rest fits, the old picture stays and a try is counted', async () => {
  const refused = { 'garden bower': new Error('429'), 'rose arbor garden': new Error('429') };
  for (const t of [tools({ looks: [look(0)], finds: refused }), tools({ looks: [look(0)], loadImage: async (src) => (src.includes('Pergola') || src.includes('pergola seat 1') ? { mimeType: 'image/jpeg', data: 'AAAA' } : null) })]) {
    const out = await choosePicture(bower(), t);
    assert.equal(out.done, false);
    assert.equal(out.failed, false);
    assert.equal(names([out.entry.picture])[0], 'Bower_Church.jpg');
    assert.equal(out.entry.looked.tries, 1);
  }
});

test('the look answer is cleaned', () => {
  assert.deepEqual(readLook({ best: '2', others: [2, '3', 9], seen: ' A bench. ', link: '', x: 140, y: -3 }, 4), { best: 2, others: [3], seen: 'A bench.', link: '', focus: { x: 100, y: 0 } });
  assert.deepEqual(readLook({ best: 0 }, 4), { best: 0, others: [], seen: '', link: '', focus: null });
  assert.equal(readLook({ best: 7 }, 4).best, 0);
  assert.equal(readLook({}, 4), null);
  assert.equal(readLook(null, 4), null);
});

test('the request says that a place or a person with the same name does not count', () => {
  assert.match(lookRequest(bower(), 8).user, /village, a building, a person, or a company/);
  assert.ok(hintRequest(bower(), { tried: ['garden bower'] }).user.includes('"garden bower"'));
});

// ---------- the encyclopedia's own picture ----------

test('the lead picture of the Wikipedia article is found by its file name', () => {
  assert.ok(articleUrl('Arbor (garden)').startsWith('https://en.wikipedia.org/w/api.php?'));
  assert.ok(articleUrl('Arbor (garden)').includes('titles=Arbor%20(garden)'));
  const page = (extra) => ({ query: { pages: { 1: { pageid: 1, title: 'Corymb', ...extra } } } });
  assert.equal(parseArticlePicture(page({ pageimage: 'Schirmtraube.svg' })), 'Schirmtraube.svg');
  assert.equal(parseArticlePicture(page({ pageimage: 'X.jpg', pageprops: { disambiguation: '' } })), null);
  assert.equal(parseArticlePicture(page({})), null);
  assert.equal(parseArticlePicture({ query: { pages: { '-1': { missing: '', title: 'Nope' } } } }), null);
  assert.equal(parseArticlePicture(null), null);
});

test('a drawing in SVG form is accepted for an article picture, and one the Commons does not hold is not', () => {
  assert.ok(commonsFileUrl('Schirm traube.svg').includes('titles=File%3ASchirm%20traube.svg'));
  const info = { thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/S.svg/960px-S.svg.png', url: 'u', descriptionurl: 'https://commons.wikimedia.org/wiki/File:S.svg', mime: 'image/svg+xml', width: 512, height: 600, extmetadata: {} };
  const json = { query: { pages: { 5: { imageinfo: [info] } } } };
  assert.equal(parseCommons(json).length, 0, 'a search still returns photographs and bitmaps only');
  assert.equal(parseCommons(json, { drawings: true })[0].h, 600);
  assert.deepEqual(parseCommons({ query: { pages: { '-1': { missing: '' } } } }, { drawings: true }), []);
});
