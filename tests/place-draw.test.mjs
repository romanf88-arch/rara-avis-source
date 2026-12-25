import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { layoutHome } from '../src/core/place-layout.js';
import { drawList, pickAt, openingZoom } from '../src/core/place-draw.js';

const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const art = new Proxy({}, { get: () => ({ w: 200, h: 200 }) }); // every picture square, for easy sums
const item = (id) => catalog.items.find((i) => i.id === id);
let n = 0;
const thing = (id) => {
  n += 1;
  return { id: `t${n}`, item: id, stage: 0, price: 50, at: `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`, worn: false };
};
const draw = (things, words = [], home = HOMES[0]) => drawList({ home, layout: layoutHome({ things, wordThings: words, home, catalog }), catalog, art });

test('the home\'s picture is drawn first, then things by layer and from back to front', () => {
  const list = draw([thing('desk'), thing('map'), thing('rug'), thing('globe')]);
  assert.equal(list[0].key, 'shell');
  assert.deepEqual([list[0].w, list[0].h], [1000, 1000]);
  const z = list.slice(1).map((e) => e.z);
  assert.deepEqual(z, [...z].sort((a, b) => a - b));
});

test('a thing on the desk stands on the desk\'s picture and is drawn after it', () => {
  const list = draw([thing('desk'), thing('inkwell')]);
  const desk = list.find((e) => e.item === 'desk');
  const ink = list.find((e) => e.item === 'inkwell');
  const hold = item('desk').holds[0];
  assert.ok(Math.abs(ink.x + ink.w / 2 - (desk.x + hold.x * desk.w)) < 0.01);
  assert.ok(Math.abs(ink.y + ink.h - (desk.y + hold.y * desk.h)) < 0.01);
  assert.ok(list.indexOf(ink) > list.indexOf(desk));
});

test('a word thing on the bookshelf fits its spot and is drawn after the shelf', () => {
  const words = [0, 1, 2].map((i) => ({ entryId: `w${i}`, item: 'inkwell', at: `2026-12-02T00:00:0${i}.000Z`, faded: false, why: null }));
  const list = draw([thing('bookshelf')], words);
  const shelf = list.find((e) => e.item === 'bookshelf');
  const onShelf = list.find((e) => e.entryId === 'w2');
  assert.ok(onShelf.w <= 46 && onShelf.h <= 52 && onShelf.w < shelf.w / 2, 'fits a word spot on one shelf');
  assert.ok(list.indexOf(onShelf) > list.indexOf(shelf));
});

test('words on the wall shelf fit its own box and do not overlap each other', () => {
  // Two words fill the windowsill; the next three stand on the wall shelf.
  const words = [0, 1, 2, 3, 4].map((i) => ({ entryId: `w${i}`, item: 'flower-vase', at: `2026-12-02T00:00:0${i}.000Z`, faded: false, why: null }));
  const list = draw([thing('wall-shelf')], words);
  const shelf = list.find((e) => e.item === 'wall-shelf');
  const held = list.filter((e) => ['w2', 'w3', 'w4'].includes(e.entryId)).sort((a, b) => a.x - b.x);
  assert.equal(held.length, 3);
  for (const e of held) assert.ok(e.w <= item('wall-shelf').wordBox.w * shelf.w + 1e-9, 'fits the shelf\'s word box');
  for (let i = 1; i < held.length; i += 1) assert.ok(held[i].x >= held[i - 1].x + held[i - 1].w, 'no overlap');
});

test('a word in the glass cabinet stays below the board above it', () => {
  // The large apartment has eight word spots on its windowsills; the ninth word goes into the cabinet.
  const words = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ entryId: `w${i}`, item: 'candlesticks', at: `2026-12-02T00:00:0${i}.000Z`, faded: false, why: null }));
  const list = draw([thing('cabinet')], words, HOMES[2]);
  const cabinet = list.find((e) => e.item === 'cabinet');
  const word = list.find((e) => e.entryId === 'w8');
  assert.ok(word && word.x >= cabinet.x && word.x + word.w <= cabinet.x + cabinet.w, 'the ninth word stands in the cabinet');
  assert.ok(word.h <= item('cabinet').wordBox.h * cabinet.w + 1e-9);
});

test('the reader on the floor is drawn only without a chair', () => {
  assert.equal(draw([thing('desk')]).filter((e) => e.key === 'reader').length, 1);
  assert.equal(draw([thing('desk'), thing('chair')]).filter((e) => e.key === 'reader').length, 0);
});

test('things are drawn smaller in a bigger home', () => {
  const small = draw([thing('globe')]).find((e) => e.item === 'globe');
  const big = draw([thing('globe')], [], HOMES[3]).find((e) => e.item === 'globe');
  assert.ok(Math.abs(big.w - small.w * HOMES[3].scale) < 0.01);
});

test('a tap finds the topmost thing and never the home itself', () => {
  const list = [
    { key: 'shell', x: 0, y: 0, w: 1000, h: 800 },
    { key: 'a', x: 100, y: 100, w: 100, h: 100 },
    { key: 'b', x: 150, y: 150, w: 100, h: 100 },
  ];
  assert.equal(pickAt(list, 160, 160).key, 'b');
  assert.equal(pickAt(list, 110, 110).key, 'a');
  assert.equal(pickAt(list, 600, 600), null);
});

// ---------- how close Look closer opens ----------
// On a phone the house once fitted the screen's width at 259 px tall in a 320 px band, 9% larger than on the Progress
// card, because the zoom only began when a home filled less than 60% of the band's height.

test('a home narrower than its band opens filling the band\'s height, and he drags sideways for the rest', () => {
  // The house (1516 x 1006) on a phone: 390 px wide, in a band 520 px tall.
  const zoom = openingZoom({ sceneW: 1516, sceneH: 1006, boxW: 390, boxH: 520, maxZoom: 3 });
  const fitted = 1006 * (390 / 1516);
  assert.ok(Math.abs(fitted * zoom - 520) < 0.5, `drawn ${fitted * zoom} px tall`);
});

test('the opening zoom never passes the most the home allows', () => {
  // The apartment (2000 x 508) is so wide that filling the height would need more than its limit.
  assert.equal(openingZoom({ sceneW: 2000, sceneH: 508, boxW: 390, boxH: 520, maxZoom: 3 }), 3);
});

test('a home that already fills the band\'s height opens whole', () => {
  // On a computer the band takes the home's own shape.
  assert.equal(openingZoom({ sceneW: 1516, sceneH: 1006, boxW: 640, boxH: 640 * (1006 / 1516), maxZoom: 3 }), 1);
  // A band wider than the home: the height limits the fit, so nothing is cut off at the start.
  assert.equal(openingZoom({ sceneW: 1516, sceneH: 1006, boxW: 900, boxH: 400, maxZoom: 3 }), 1);
});
