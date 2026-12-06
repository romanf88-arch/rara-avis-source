import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { TOPICS } from '../src/core/entry.js';

const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const KINDS = ['desk', 'chair', 'shelf', 'rug', 'bed', 'sofa', 'table', 'big', 'small', 'wall', 'top', 'plot', 'kerb-tall', 'kerb-low', 'monument'];
const PART_1 = ['armchair', 'standing-lamp', 'globe', 'fern', 'fig-tree', 'chest', 'bookcase', 'case-clock', 'cello', 'telescope', 'easel', 'tea-table', 'cat', 'spinning-wheel', 'mannequin', 'boots', 'map', 'portrait', 'wall-clock', 'hanging-plant', 'mirror', 'butterflies', 'tapestry', 'barometer', 'sword', 'violin', 'oil-lamp', 'inkwell', 'book-stack', 'magnifier', 'hourglass', 'microscope', 'flower-vase', 'chess-set', 'scales', 'bread', 'abacus', 'letters', 'book-row', 'ship-bottle', 'shells', 'bust', 'music-box', 'candlesticks', 'crystals', 'coins', 'crown', 'heart-model', 'temple-model', 'astrolabe'];

test('every drawing in the catalog is well formed and has a unique id', () => {
  const ids = new Set();
  for (const item of catalog.items) {
    assert.ok(!ids.has(item.id), item.id);
    ids.add(item.id);
    assert.match(item.id, /^[a-z0-9-]+$/);
    assert.ok(item.name && item.draw, item.id);
    assert.ok(['shell', 'reader', 'thing', 'person'].includes(item.kind), item.id);
    assert.ok(Number.isInteger(item.from) && item.from >= 0 && item.from <= 4, item.id); // 4: the street
    if (item.kind === 'thing') {
      assert.ok(KINDS.includes(item.fits), `${item.id} fits ${item.fits}`);
      assert.ok([1, 2, 3, 4, 5].includes(item.cls), `${item.id} class ${item.cls}`);
    }
    assert.ok(item.w > 0, item.id);
    assert.ok(item.topic === null || TOPICS.includes(item.topic), item.id);
    assert.ok(['magenta', 'green'].includes(item.key), item.id);
    assert.ok(!/—/.test(item.name + item.draw), item.id);
    for (const hold of item.holds || []) {
      assert.ok(hold.x >= 0 && hold.x <= 1 && hold.y >= 0 && hold.y <= 1, `${item.id} hold`);
      assert.ok(['top', 'word'].includes(hold.kind), `${item.id} hold kind`);
    }
  }
});

test('every thing from part 1 is still in the catalog, so his purchases still lay out', () => {
  const ids = new Set(catalog.items.map((item) => item.id));
  for (const id of PART_1) assert.ok(ids.has(id), id);
});

test('there is one reader drawing, and each home has its picture', () => {
  assert.equal(catalog.items.filter((item) => item.kind === 'reader').length, 1);
  for (const home of HOMES) assert.ok(catalog.items.some((item) => item.id === home.shell && item.kind === 'shell'), home.shell);
});

test('each home holds everything a home before it held, plus room for more', () => {
  const count = (home, kind) => home.spots.filter((spot) => spot.kind === kind).length;
  for (let i = 1; i < HOMES.length; i += 1) {
    for (const kind of KINDS) assert.ok(count(HOMES[i], kind) >= count(HOMES[i - 1], kind), `home ${i} ${kind}`);
    assert.ok(HOMES[i].spots.length > HOMES[i - 1].spots.length, `home ${i} is bigger`);
  }
  // The street keeps the house's 37 spots and adds 6 plots and 12 kerb spots.
  assert.deepEqual(HOMES.map((home) => home.spots.length), [9, 21, 27, 37, 55]);
});

test('a kind never has more spots than things of that kind, and every kind has things', () => {
  for (const kind of KINDS) {
    const things = catalog.items.filter((item) => item.kind === 'thing' && item.fits === kind).length;
    assert.ok(things > 0, kind);
    for (const home of HOMES) assert.ok(home.spots.filter((spot) => spot.kind === kind).length <= things, `${home.shell} ${kind}`);
  }
});

test('spots and word spots lie inside their home, and their ids are unique', () => {
  for (const home of HOMES) {
    const ids = [...home.spots, ...home.wordSpots].map((spot) => spot.id);
    assert.equal(new Set(ids).size, ids.length, home.shell);
    for (const spot of [...home.spots, ...home.wordSpots]) {
      assert.ok(spot.x > 0 && spot.x < home.width && spot.y > 0 && spot.y < home.height, `${home.shell} ${spot.id}`);
    }
    assert.ok(home.readerAt && home.scale > 0, home.shell);
  }
});
