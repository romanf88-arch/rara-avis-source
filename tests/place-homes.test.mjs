import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { largest, fitProblems } from '../src/core/place-fit.js';

const catalog = JSON.parse(readFileSync(new URL('../src/place/catalog.json', import.meta.url), 'utf8'));
const art = JSON.parse(readFileSync(new URL('../src/place/art.json', import.meta.url), 'utf8'));
const sizes = largest(catalog, art);

// Feedback on the earlier isometric homes: "Deals and chairs float or go into walls as do other items and everything
// is askew." Each spot is filled with the largest thing of its kind, and nothing may leave its room,
// overlap a neighbour in its row, hang over a tall thing, or cover a window.
for (const home of HOMES) {
  test(`every spot in ${home.shell} holds the largest thing of its kind without a collision`, () => {
    assert.deepEqual(fitProblems(home, sizes), []);
  });
}

test('the check finds a collision: two spots on top of each other', () => {
  const home = HOMES[0];
  const desk = home.spots.find((s) => s.kind === 'desk');
  const crowded = { ...home, spots: [...home.spots, { ...desk, id: 'big-9', kind: 'big' }] };
  assert.ok(fitProblems(crowded, sizes).some((p) => p.includes('desk-1 and big-9 overlap')));
});

test('the check finds a wall thing hanging over a tall thing', () => {
  const home = HOMES[0];
  const big = home.spots.find((s) => s.kind === 'big');
  const wall = home.spots.find((s) => s.kind === 'wall');
  const moved = { ...home, spots: home.spots.map((s) => (s === wall ? { ...s, x: big.x } : s)) };
  assert.ok(fitProblems(moved, sizes).some((p) => p.includes(`${wall.id} hangs over ${big.id}`)));
});

test('the check finds a tall thing standing over the end of a windowsill', () => {
  const home = HOMES[0];
  const shelf = home.spots.find((s) => s.kind === 'shelf');
  const sill = home.rooms[0].windows[0].sill;
  // The shelf's left edge a little short of the sill's right end, past the window itself.
  const x = sill.x1 + (sizes.shelf.w * home.scale) / 2 - 5;
  const moved = { ...home, spots: home.spots.map((s) => (s === shelf ? { ...s, x } : s)) };
  assert.ok(fitProblems(moved, sizes).some((p) => p.includes(`${shelf.id} rises in front of a window`)));
});

test('the check finds a rug that climbs the back wall of a shallow floor', () => {
  const home = HOMES[3];
  const rug = home.spots.find((s) => s.kind === 'rug' && s.room === 3);
  const unboxed = { ...home, spots: home.spots.map((s) => (s === rug ? { ...s, box: undefined } : s)) };
  assert.ok(fitProblems(unboxed, sizes).some((p) => p.includes(`${rug.id} climbs the back wall`)));
});

test('the check finds a front-row thing standing in front of a wall picture', () => {
  const home = HOMES[2];
  const wall = home.spots.find((s) => s.kind === 'wall');
  const big = home.spots.find((s) => s.kind === 'big');
  const room = home.rooms[wall.room];
  const front = { ...big, row: 'front', x: wall.x, room: wall.room, y: room.back + 0.8 * (room.front - room.back) };
  const moved = { ...home, spots: home.spots.map((s) => (s === big ? front : s)) };
  assert.ok(fitProblems(moved, sizes).some((p) => p.includes(`${big.id} stands in front of ${wall.id}`)));
});

test('the reader sits where the chair goes, on the floor of the room with the desk', () => {
  for (const home of HOMES) {
    const chair = home.spots.find((s) => s.kind === 'chair');
    assert.deepEqual([home.readerAt.x, home.readerAt.y], [chair.x, chair.y], home.shell);
  }
});
