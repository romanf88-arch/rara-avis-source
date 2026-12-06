// The four homes, drawn straight from the front (design Revision 2): each home's picture, its rooms, its
// spots, and its word spots. No DOM.
//
// Coordinates are scene units: each home's picture is 1000 wide, and the height follows the picture
// (src/ui/state.js sets it from art.json). (x, y) is where the bottom centre of a thing goes. z is the
// layer: 0 the back walls, 1 windowsills, counters, and things that stand on others, 1.5 rugs, 2 the floor.
// `scale` sets how big things are drawn in this home: its rooms' back walls against the small room's.
// A spot takes only things whose `fits` is its kind. Word spots on the picture are windowsills; the rest
// come from furniture that holds words (the bookshelf, the wall shelf, the cabinet).
//
// Each room's lines are measured on its home's picture, in pixels (tools/place-lines.py and
// tools/place-grid.py): x0 and x1 the back wall's usable left and right edges, top the back wall's top (in
// the attic, the lowest point of the roof over x0 to x1), back the floor's back edge, front the floor's
// front edge, and each window's recess with the line things stand on along its sill. Things stand on a
// few straight rows between the floor's back and front edges (ROWS). Tall things (`big`, `shelf`) never
// stand under a wall spot; low things (`small`, the desk, the bed) may.

const SMALL_ROOM_WALL = (679 * 1000) / 1528; // the small room's back wall height, in its scene units
// Where each row stands, as a fraction of the way from the floor's back edge to its front edge.
const ROWS = { back: 0.15, chair: 0.6, front: 0.8, rug: 0.96 };
// A rug lies on the floor: it is drawn no deeper than this share of its floor, so it never climbs the wall.
const RUG_DEPTH = 0.88;
const WALL = 0.55; // a wall thing's bottom, as a fraction of the way from the wall's top to the floor
const Z = { wall: 0, top: 1, rug: 1.5 };

/**
 * A home from its picture's measurements. spots: [kind, room, x, row] in pixels, where row is a name in
 * ROWS, 'wall', 'sill', or a y in pixels (a counter). words: [room, x, row] in the same way. In a designed
 * order: a kind's first spot is the one that looks best when there is only one thing of that kind.
 */
function frontHome({ stage, shell, size: [widthPx, heightPx], wallPx, rooms, spots, words, chairAt }) {
  const S = 1000 / widthPx;
  const u = (px) => Math.round(px * S);
  const yOf = (room, row) => {
    const r = rooms[room];
    if (typeof row === 'number') return row;
    if (row === 'wall') return r.top + WALL * (r.back - r.top);
    if (row === 'sill') return r.windows[0].sill.y;
    return r.back + ROWS[row] * (r.front - r.back);
  };
  const scale = Math.round(((wallPx * S) / SMALL_ROOM_WALL) * 1000) / 1000;
  const counts = {};
  const spot = ([kind, room, x, row]) => {
    counts[kind] = (counts[kind] || 0) + 1;
    const rug = kind === 'rug' ? { box: { w: 1000, h: Math.floor((rooms[room].front - rooms[room].back) * RUG_DEPTH * S) } } : {};
    return { id: `${kind}-${counts[kind]}`, kind, x: u(x), y: u(yOf(room, row)), z: Z[kind] ?? 2, room, row: typeof row === 'number' ? 'counter' : row, ...rug };
  };
  const box = { w: Math.round(50 * scale), h: Math.round(55 * scale) };
  const [chairRoom, chairX] = chairAt;
  return {
    stage,
    shell,
    width: 1000,
    height: u(heightPx),
    seed: 1931 + stage,
    scale,
    rooms: rooms.map((r) => ({
      x0: u(r.x0), x1: u(r.x1), top: u(r.top), back: u(r.back), front: u(r.front),
      windows: (r.windows || []).map((w) => ({ x0: u(w.x0), x1: u(w.x1), top: u(w.top), sill: { y: u(w.sill.y), x0: u(w.sill.x0), x1: u(w.sill.x1) } })),
    })),
    spots: spots.map(spot),
    wordSpots: words.map(([room, x, row], i) => ({ id: `sill-${i + 1}`, x: u(x), y: u(yOf(room, row)), box, room, row: typeof row === 'number' ? 'counter' : row })),
    // Without a chair, the reader sits on the floor where the chair would be.
    readerAt: { x: u(chairX), y: u(yOf(chairRoom, 'chair')), z: 2 },
  };
}

const win = (x0, x1, top, sillY, sx0, sx1) => ({ x0, x1, top, sill: { y: sillY, x0: sx0, x1: sx1 } });

// The small room (place/room.webp, 1528 by 866): one window left of the middle, the desk under it, and the
// tall things and the bookshelf along the wall to the right.
const room = frontHome({
  stage: 0, shell: 'room', size: [1528, 866], wallPx: 679,
  rooms: [{ x0: 85, x1: 1441, top: 43, back: 722, front: 862, windows: [win(237, 653, 115, 501, 212, 675)] }],
  spots: [
    ['desk', 0, 445, 'back'], ['chair', 0, 445, 'chair'], ['shelf', 0, 810, 'back'], ['rug', 0, 790, 'rug'],
    ['big', 0, 1060, 'back'], ['small', 0, 1308, 'back'], ['wall', 0, 1308, 'wall'],
    ['top', 0, 262, 'sill'], ['top', 0, 628, 'sill'],
  ],
  words: [[0, 340, 'sill'], [0, 555, 'sill']],
  chairAt: [0, 445],
});

// The apartment (place/apartment.webp, 2000 by 508): three rooms side by side, each with its window left
// of the middle: a living room with the sofa under its window, a study with the desk under its window,
// and a bedroom with the bed under its window; tall and low things along the wall to the right.
const apartment = frontHome({
  stage: 1, shell: 'apartment', size: [2000, 508], wallPx: 397,
  rooms: [
    { x0: 53, x1: 628, top: 27, back: 424, front: 504, windows: [win(98, 329, 69, 286, 86, 340)] },
    { x0: 683, x1: 1280, top: 27, back: 424, front: 504, windows: [win(722, 948, 69, 286, 710, 960)] },
    { x0: 1336, x1: 1944, top: 27, back: 424, front: 504, windows: [win(1375, 1601, 69, 286, 1363, 1613)] },
  ],
  spots: [
    ['desk', 1, 835, 'back'], ['chair', 1, 835, 'chair'], ['shelf', 1, 1040, 'back'], ['rug', 1, 835, 'rug'],
    ['big', 1, 1200, 'back'], ['small', 0, 548, 'back'], ['wall', 0, 548, 'wall'],
    ['top', 1, 740, 'sill'], ['top', 1, 930, 'sill'],
    ['bed', 2, 1488, 'back'], ['rug', 2, 1488, 'rug'], ['small', 2, 1700, 'back'], ['wall', 2, 1700, 'wall'],
    ['top', 2, 1393, 'sill'], ['top', 2, 1583, 'sill'],
    ['sofa', 0, 213, 'front'], ['big', 0, 408, 'back'], ['big', 2, 1860, 'back'], ['rug', 0, 213, 'rug'],
    ['top', 0, 115, 'sill'], ['top', 0, 315, 'sill'],
  ],
  words: [[1, 800, 'sill'], [1, 870, 'sill'], [2, 1453, 'sill'], [2, 1523, 'sill'], [0, 175, 'sill'], [0, 255, 'sill']],
  chairAt: [1, 835],
});

// The large apartment (place/apartment-large.webp, 1461 by 987): two floors. The upstairs windows are low,
// so the desk stands under a downstairs window: below, a study on the left and a kitchen on the right with
// its counter and stove; above, a bedroom on the left and a living room on the right.
const apartmentLarge = frontHome({
  stage: 2, shell: 'apartment-large', size: [1461, 987], wallPx: 375,
  rooms: [
    { x0: 81, x1: 680, top: 524, back: 892, front: 982, windows: [win(203, 479, 555, 781, 189, 492)] },
    { x0: 741, x1: 1377, top: 524, back: 892, front: 982, windows: [win(806, 1072, 555, 781, 798, 1079)] },
    { x0: 81, x1: 682, top: 53, back: 436, front: 496, windows: [win(202, 486, 109, 349, 189, 501)] },
    { x0: 741, x1: 1377, top: 53, back: 436, front: 496, windows: [win(951, 1230, 109, 349, 937, 1245)] },
  ],
  spots: [
    ['desk', 0, 341, 'back'], ['chair', 0, 341, 'chair'], ['shelf', 0, 585, 'back'], ['rug', 0, 341, 'rug'],
    ['big', 0, 135, 'back'], ['small', 2, 590, 'back'], ['wall', 2, 590, 'wall'],
    ['top', 0, 215, 'sill'], ['top', 0, 466, 'sill'],
    ['bed', 2, 344, 'back'], ['rug', 2, 344, 'rug'], ['big', 2, 135, 'back'], ['wall', 1, 1320, 'wall'],
    ['top', 2, 220, 'sill'], ['top', 2, 470, 'sill'],
    ['sofa', 3, 1090, 'front'], ['small', 3, 846, 'back'], ['wall', 3, 846, 'wall'], ['big', 3, 1310, 'back'],
    ['top', 3, 970, 'sill'], ['top', 3, 1212, 'sill'],
    ['table', 1, 939, 'front'], ['rug', 1, 939, 'rug'], ['top', 1, 1130, 770], ['top', 1, 1215, 770],
    ['top', 1, 830, 'sill'], ['top', 1, 1048, 'sill'],
  ],
  words: [[0, 262, 'sill'], [0, 420, 'sill'], [2, 270, 'sill'], [2, 420, 'sill'], [3, 1025, 'sill'], [3, 1160, 'sill'], [1, 885, 'sill'], [1, 995, 'sill']],
  chairAt: [0, 341],
});

// The house (place/house.webp, 1516 by 1006): two floors of three rooms and an attic under the roof.
// Below, a study, a living room, and a kitchen whose counter and stove fill the right of its back wall;
// above, a bedroom, a library, and a workroom; low things and a rug in the attic, clear of the round window.
// The attic's top is the roof over its x0 to x1.
const house = frontHome({
  stage: 3, shell: 'house', size: [1516, 1006], wallPx: 249,
  rooms: [
    { x0: 132, x1: 524, top: 659, back: 915, front: 953, windows: [win(241, 407, 677, 822, 234, 414)] },
    { x0: 562, x1: 952, top: 659, back: 915, front: 953, windows: [win(675, 840, 677, 822, 667, 848)] },
    { x0: 989, x1: 1385, top: 659, back: 915, front: 953, windows: [win(1107, 1272, 677, 822, 1100, 1281)] },
    { x0: 132, x1: 524, top: 361, back: 603, front: 633, windows: [win(241, 407, 383, 531, 234, 414)] },
    { x0: 562, x1: 952, top: 361, back: 603, front: 633, windows: [win(675, 840, 383, 531, 667, 848)] },
    { x0: 989, x1: 1385, top: 361, back: 603, front: 633, windows: [win(1107, 1272, 383, 531, 1100, 1281)] },
    { x0: 500, x1: 1016, top: 174, back: 285, front: 324, windows: [] },
  ],
  spots: [
    ['desk', 0, 324, 'back'], ['chair', 0, 324, 'chair'], ['shelf', 0, 466, 'back'], ['rug', 1, 757, 'rug'],
    ['big', 0, 186, 'back'], ['small', 1, 618, 'back'], ['wall', 1, 618, 'wall'],
    ['top', 0, 249, 'sill'], ['top', 0, 400, 'sill'],
    ['bed', 3, 324, 'back'], ['rug', 3, 324, 'rug'], ['wall', 3, 186, 'wall'],
    ['top', 3, 249, 'sill'], ['top', 3, 400, 'sill'],
    ['sofa', 1, 757, 'front'], ['big', 1, 896, 'back'], ['small', 3, 466, 'back'], ['wall', 3, 466, 'wall'],
    ['top', 1, 682, 'sill'], ['top', 1, 833, 'sill'],
    ['table', 2, 1190, 'front'], ['small', 2, 1045, 'back'], ['wall', 2, 1045, 'wall'],
    ['top', 2, 1115, 'sill'], ['top', 2, 1266, 'sill'],
    ['shelf', 4, 618, 'back'], ['big', 4, 896, 'back'], ['table', 4, 762, 'front'],
    ['top', 4, 682, 'sill'], ['top', 4, 833, 'sill'],
    ['big', 5, 1048, 'back'], ['big', 5, 1328, 'back'],
    ['top', 5, 1115, 'sill'], ['top', 5, 1266, 'sill'],
    ['rug', 6, 758, 'rug'], ['small', 6, 600, 'back'], ['small', 6, 916, 'back'],
  ],
  words: [
    [0, 286, 'sill'], [0, 362, 'sill'], [1, 720, 'sill'], [1, 795, 'sill'], [2, 1152, 'sill'], [2, 1228, 'sill'],
    [3, 286, 'sill'], [3, 362, 'sill'], [4, 720, 'sill'], [4, 795, 'sill'], [5, 1152, 'sill'], [5, 1228, 'sill'],
  ],
  chairAt: [0, 324],
});

/**
 * The street (design Revision 3): one long front view. His house stands as one plot, at a quarter of its own
 * size, between three plots on each side; in front run the pavement, the kerb, and the road. The house's
 * spots, word spots, rooms, and reader are moved and shrunk into its plot, in the house's own order, so his
 * things stand where they stood in the house. The street's own spots: a building on each plot, a tall street
 * thing in each gap between plots, and a low one at the kerb in front of each plot. Things are drawn at the
 * house's scale times a quarter, so 1 metre is 175 x scale units, and the street's things get their size from
 * their real heights as in the homes.
 */
function streetHome(inner) {
  const K = 0.25;
  const scale = Math.round(inner.scale * K * 10000) / 10000;
  const M = 175 * scale; // scene units per metre
  const PLOT = Math.round(1600 * scale); // the widest building (MAX_W.plot in tools/place/make-catalog.mjs)
  const GAP = 44;
  const END = 60;
  const SKY = 36;
  const GROUND = Math.round(2.5 * M); // pavement, kerb, and road on screen (the street's ground picture)
  const houseW = inner.width * K;
  const houseH = inner.height * K;
  // Three plots, the house, three plots.
  const lefts = [];
  let x = END;
  let houseX = 0;
  for (let i = 0; i < 6; i += 1) {
    if (i === 3) {
      houseX = x;
      x += houseW + GAP;
    }
    lefts.push(x);
    x += PLOT + GAP;
  }
  const width = Math.round(x - GAP + END);
  const back = Math.round(SKY + Math.max(12.5 * M, houseH)); // the pavement's back line; the clockmaker is 12 m
  const height = back + GROUND;
  const houseTop = back - houseH;
  const mx = (v) => houseX + v * K;
  const my = (v) => houseTop + v * K;
  const STREET = inner.rooms.length; // the street's own room, after the house's rooms
  const feet = { walk: back + 0.2 * GROUND, kerb: back + 0.31 * GROUND }; // pavement: top 35% of the ground
  const centre = (i) => lefts[i] + PLOT / 2;
  // The middle of each gap, from left to right: after plots 1, 2, and 3, then before plots 4, 5, and 6 (the
  // third and fourth gaps are the two sides of the house). Used nearest the house first.
  const gapAt = [0, 1, 2].map((i) => lefts[i] + PLOT + GAP / 2).concat([3, 4, 5].map((i) => lefts[i] - GAP / 2));
  const gaps = [2, 3, 1, 4, 0, 5].map((i) => gapAt[i]);
  const counts = {};
  const spot = (kind, sx, sy, row, z) => {
    counts[kind] = (counts[kind] || 0) + 1;
    return { id: `${kind}-${counts[kind]}`, kind, x: Math.round(sx * 10) / 10, y: Math.round(sy * 10) / 10, z, room: STREET, row };
  };
  const nearHouse = [2, 3, 1, 4, 0, 5];
  return {
    stage: 4,
    shell: 'street-sky',
    shellHeight: back + 4,
    thumb: 'bakery', // the picture on Build's "Move to your street" row; the sky alone would be a thin stripe
    width,
    height,
    seed: 1931 + 4,
    scale,
    rooms: [
      ...inner.rooms.map((r) => ({
        x0: mx(r.x0), x1: mx(r.x1), top: my(r.top), back: my(r.back), front: my(r.front),
        windows: r.windows.map((w) => ({ x0: mx(w.x0), x1: mx(w.x1), top: my(w.top), sill: { y: my(w.sill.y), x0: mx(w.sill.x0), x1: mx(w.sill.x1) } })),
      })),
      { x0: 0, x1: width, top: 0, back, front: height, windows: [] },
    ],
    spots: [
      ...inner.spots.map((s) => ({ ...s, x: mx(s.x), y: my(s.y), ...(s.box ? { box: { w: s.box.w * K, h: s.box.h * K } } : {}) })),
      ...nearHouse.map((i) => spot('plot', centre(i), back + 1, 'plot', 0.5)),
      ...gaps.map((gx) => spot('kerb-tall', gx, feet.kerb, 'kerb', 3)),
      ...nearHouse.map((i) => spot('kerb-low', centre(i), feet.kerb, 'kerb', 3)),
    ],
    wordSpots: inner.wordSpots.map((s) => ({ ...s, x: mx(s.x), y: my(s.y), box: { w: s.box.w * K, h: s.box.h * K } })),
    readerAt: { ...inner.readerAt, x: mx(inner.readerAt.x), y: my(inner.readerAt.y) },
    // Pictures that are part of the street itself: the ground, repeated along it, and the house's own picture.
    decor: [
      { key: 'ground', item: 'street-ground', tiles: true, x: 0, y: back, h: GROUND, to: width },
      { key: 'house', item: inner.shell, name: 'your house', x: houseX, y: houseTop, w: houseW, h: houseH, pick: true },
    ],
    // People walk along the pavement between the street's ends.
    walk: { y: feet.walk, x0: END / 2, x1: width - END / 2, perMetre: M },
    // The Progress card shows the house and the plot on each side.
    focus: { x0: lefts[2] - GAP / 2, x1: lefts[3] + PLOT + GAP / 2 },
    inner: { x: houseX, y: houseTop, k: K },
  };
}

const street = streetHome(house);

export const HOMES = [room, apartment, apartmentLarge, house, street];
