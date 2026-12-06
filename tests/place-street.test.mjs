import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { layoutHome, offerFor, roomForWords } from '../src/core/place-layout.js';
import { drawList, pickAt } from '../src/core/place-draw.js';
import { placeChoices } from '../src/ai/place.js';

// The street (design Revision 3): his house as one plot among buildings he buys, words as street-sized things.
const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const art = JSON.parse(readFileSync(new URL('../src/place/art.json', import.meta.url), 'utf8'));
const [, , , house, street] = HOMES;
const item = (id) => catalog.items.find((i) => i.id === id);
let n = 0;
const thing = (id, stage = 3) => {
  n += 1;
  return { id: `t${n}`, item: id, stage, price: 50, at: `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`, worn: false };
};
const word = (id, i) => ({ entryId: `w${i}`, item: id, at: `2026-12-02T00:00:${String(i).padStart(2, '0')}.000Z`, faded: false, why: null });
const houseThings = () => ['desk', 'chair', 'bookshelf', 'sofa', 'bed', 'globe', 'map', 'inkwell'].map((id) => thing(id));

test('his things stand in the same spots on the street as in the house', () => {
  const things = houseThings();
  const inHouse = layoutHome({ things, wordThings: [], home: house, catalog });
  const onStreet = layoutHome({ things, wordThings: [], home: street, catalog });
  const spots = (layout) => layout.placed.map((p) => `${p.item}@${p.spot}`).sort();
  assert.deepEqual(spots(onStreet), spots(inHouse));
  assert.deepEqual(onStreet.packed, []);
});

test('a tabletop word never stands at a building, and a street word never on a windowsill', () => {
  const things = [...houseThings(), thing('bakery', 4)];
  const words = [word('inkwell', 1), word('sundial', 2), word('globe', 3), word('stone-lion', 4), word('anchor', 5)];
  const layout = layoutHome({ things, wordThings: words, home: street, catalog });
  const bakery = layout.placed.find((p) => p.item === 'bakery');
  for (const p of layout.placed.filter((x) => x.entryId)) {
    const large = item(p.item).fits === 'monument';
    assert.equal(p.holder === bakery.key, large, `${p.item} on ${p.spot}`);
  }
  // The bakery has two word spots, so the third street word waits.
  assert.deepEqual(layout.waiting, ['w5']);
});

test('a street word waits in the house view, and Build offers the street\'s own things first', () => {
  const layout = layoutHome({ things: houseThings(), wordThings: [word('sundial', 1)], home: house, catalog });
  assert.deepEqual(layout.waiting, ['w1']);
  const replay = { things: houseThings(), stage: 4, boughtInStage: 0 };
  const offer = offerFor({ replay, catalog, home: street, stagesReady: [0, 1, 2, 3, 4] });
  assert.ok(offer.buy.length > 0);
  assert.ok(offer.buy.every((b) => item(b.item).from === 4), offer.buy.map((b) => b.item).join(', '));
});

test('from the street on, words become street-sized things, and buildings give them room', () => {
  assert.ok(placeChoices(catalog, 4).length >= 10);
  assert.ok(placeChoices(catalog, 4).every((c) => item(c.id).fits === 'monument'));
  assert.ok(placeChoices(catalog, 3).every((c) => ['top', 'wall'].includes(item(c.id).fits)));
  const line = roomForWords({ catalog, stage: 4, owned: [], free: new Set(['plot']) });
  assert.match(line, /bakery/);
  assert.doesNotMatch(line, /bookshelf/);
});

test('one person walks for the house and one for each building that is not worn, up to six', () => {
  const people = (things) => drawList({ home: street, layout: layoutHome({ things, wordThings: [], home: street, catalog }), catalog, art }).filter((e) => e.walk);
  assert.equal(people([]).length, 1);
  const worn = { ...thing('cafe', 4), worn: true };
  assert.equal(people([thing('bakery', 4), worn]).length, 2);
  const all = ['townhouse', 'bakery', 'cafe', 'florist', 'bookshop', 'clockmaker'].map((id) => thing(id, 4));
  assert.equal(people(all).length, 6);
  for (const p of people(all)) assert.ok(p.walk.ms > 0 && p.walk.x1 > p.walk.x0);
});

test('the ground runs the whole street, and a tap finds the house but never the ground or a person', () => {
  const list = drawList({ home: street, layout: layoutHome({ things: [], wordThings: [], home: street, catalog }), catalog, art });
  const ground = list.filter((e) => e.item === 'street-ground');
  assert.ok(ground.length >= 2);
  assert.ok(ground[ground.length - 1].x + ground[ground.length - 1].w >= street.width);
  assert.ok(ground.some((e) => e.flip) && ground.some((e) => !e.flip));
  const home = list.find((e) => e.key === 'house');
  assert.equal(pickAt(list, home.x + home.w / 2, home.y + 5).key, 'house');
  const g = ground[0];
  assert.equal(pickAt(list, g.x + 5, g.y + g.h - 2), null);
  const person = list.find((e) => e.walk);
  assert.notEqual((pickAt(list, person.x + person.w / 2, person.y + person.h / 2) || {}).key, person.key);
});

test('the street is laid out in the open: every building and street thing fits its spot', () => {
  for (const s of street.spots.filter((p) => p.room === street.rooms.length - 1)) {
    assert.ok(s.x > 0 && s.x < street.width && s.y <= street.height, s.id);
  }
  assert.ok(street.focus.x1 - street.focus.x0 < street.width);
});

test('Look closer finds a tapped thing with pickAt, so the ground and the people are never picked', () => {
  // Review finding 1: the canvas had its own hit test that ignored `pick: false`.
  const view = readFileSync(new URL('../src/ui/place-view.js', import.meta.url), 'utf8');
  assert.match(view, /import \{[^}]*pickAt[^}]*\} from '\.\.\/core\/place-draw\.js'/);
  assert.match(view, /onPick\(pickAt\(list, at\.x, at\.y\)\)/);
});

test('on the street, tabletop words with no place left stand at a building as street-sized things', () => {
  // Review finding 2: words that waited in the full house never got a place on the street.
  const fill = [...house.spots.reduce((m, s) => m.set(s.kind, (m.get(s.kind) || 0) + 1), new Map())]
    .flatMap(([kind, count]) => catalog.items.filter((i) => i.kind === 'thing' && i.fits === kind).slice(0, count + (kind === 'top' ? 12 : 0)).map((i) => thing(i.id)));
  const small = catalog.items.filter((i) => i.fits === 'top' && !i.holds);
  const words = Array.from({ length: 60 }, (_, i) => word(small[i % small.length].id, i));
  const inHouse = layoutHome({ things: fill, wordThings: words, home: house, catalog });
  assert.ok(inHouse.waiting.length > 2, 'some words wait in the full house');
  const things = [...fill, thing('bakery', 4)];
  const onStreet = layoutHome({ things, wordThings: words, home: street, catalog });
  const bakery = onStreet.placed.find((p) => p.item === 'bakery');
  const atBakery = onStreet.placed.filter((p) => p.entryId && p.holder === bakery.key);
  assert.equal(atBakery.length, 2);
  for (const p of atBakery) assert.equal(item(p.item).fits, 'monument', p.item);
  assert.equal(onStreet.waiting.length, inHouse.waiting.length - 2);
  // The words already placed in the house keep their spots.
  const spotsOf = (layout) => layout.placed.filter((p) => p.entryId && !p.holder?.startsWith(bakery.key)).map((p) => `${p.entryId}@${p.spot}`);
  assert.deepEqual(spotsOf(onStreet).filter((s) => spotsOf(inHouse).includes(s)).length, spotsOf(inHouse).length);
  // A word whose picture has a topic gets a street thing of the same topic when there is one.
  const sea = { entryId: 'sea', item: 'ship-bottle', at: '2026-12-09T00:00:00.000Z', faded: false, why: null };
  const fits = inHouse.placed.filter((p) => p.entryId).length; // the sea word is the first with no place in the house
  const later = layoutHome({ things, wordThings: [...words.slice(0, fits), sea], home: street, catalog });
  assert.equal(later.placed.find((p) => p.entryId === 'sea').item, 'anchor');
});

test('the Move row shows a picture of the street that reads at a small size, not the sky', () => {
  // Review finding 5: the row used the street's own picture, an 8 by 256 sky.
  const pic = art[street.thumb || street.shell];
  assert.ok(pic && pic.h / pic.w > 0.4 && pic.h / pic.w < 2.5, street.thumb || street.shell);
});

test('on a full street the words line does not promise a bigger home', () => {
  // Review finding 7: the town is not a home.
  const line = roomForWords({ catalog, stage: 4, owned: [], free: new Set() });
  assert.doesNotMatch(line, /home/);
  assert.match(line, /town/);
});
