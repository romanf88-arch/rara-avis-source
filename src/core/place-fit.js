// Checks that a home's spots work for every thing that could stand on them: each spot is filled with the
// largest thing of its kind (widest and tallest at once), and nothing may leave its room, overlap a
// neighbour in its row, hang over a tall thing, or cover a window. Used by tests and tools, not the app.

const TALL = new Set(['big', 'shelf']);

/**
 * The largest box each kind can take, in scene units at scale 1: { kind: { w, h, stack } }. `stack` is the
 * height with the tallest tabletop thing standing on furniture that holds one.
 */
export function largest(catalog, art) {
  const out = {};
  const aspect = (id) => (art[id] && art[id].w ? art[id].h / art[id].w : 1);
  const tops = catalog.items.filter((item) => item.fits === 'top');
  const topH = Math.max(0, ...tops.map((item) => item.w * aspect(item.id)));
  for (const item of catalog.items) {
    const kind = item.kind === 'thing' ? item.fits : item.kind;
    const h = item.w * aspect(item.id);
    const holds = (item.holds || []).filter((hold) => hold.kind === 'top');
    const stack = holds.length ? Math.max(h, ...holds.map((hold) => h - hold.y * h + topH)) : h;
    const now = out[kind] || { w: 0, h: 0, stack: 0 };
    out[kind] = { w: Math.max(now.w, item.w), h: Math.max(now.h, h), stack: Math.max(now.stack, stack) };
  }
  return out;
}

/** Every spot's worst-case box: [{ id, kind, room, row, x0, x1, y0, y1 }]. */
export function boxesOf(home, sizes) {
  const box = (id, kind, room, row, x, y, w, h) => ({ id, kind, room, row, x0: x - w / 2, x1: x + w / 2, y0: y - h, y1: y });
  const out = home.spots.map((s) => {
    const size = sizes[s.kind] || { w: 0, h: 0, stack: 0 };
    let w = size.w * home.scale;
    let h = size.h * home.scale;
    let stack = (size.stack || size.h) * home.scale;
    // A spot with a box draws its thing no bigger than the box, keeping its shape (place-draw.js).
    if (s.box) {
      const k = Math.min(s.box.w / w, s.box.h / h, 1);
      w *= k;
      h *= k;
      stack *= k;
    }
    return { ...box(s.id, s.kind, s.room, s.row, s.x, s.y, w, h), stackTop: s.y - stack };
  });
  for (const s of home.wordSpots) out.push(box(s.id, 'word', s.room, s.row, s.x, s.y, s.box.w, s.box.h));
  return out;
}

const across = (a, b) => a.x0 < b.x1 && b.x0 < a.x1;
const overlap = (a, b) => across(a, b) && a.y0 < b.y1 && b.y0 < a.y1;

/** Every problem with a home's spots, as sentences; an empty list means every spot works. */
export function fitProblems(home, sizes) {
  const boxes = boxesOf(home, sizes);
  const problems = [];
  const say = (text) => problems.push(`${home.shell}: ${text}`);
  const rowOf = (b) => (b.row === 'counter' ? 'counter' : b.row);
  for (const b of boxes) {
    const room = home.rooms[b.room];
    if (!room) { say(`${b.id} has no room`); continue; }
    if (b.x0 < room.x0 || b.x1 > room.x1) say(`${b.id} leaves room ${b.room} sideways (${Math.round(b.x0)} to ${Math.round(b.x1)}, room ${room.x0} to ${room.x1})`);
    if (b.y0 < room.top) say(`${b.id} rises above room ${b.room} (top ${Math.round(b.y0)}, room top ${room.top})`);
    // A rug lies on the floor: its far edge stays in front of the wall.
    if (b.kind === 'rug' && b.y0 < room.back) say(`${b.id} climbs the back wall of room ${b.room}`);
    for (const w of room.windows) {
      const pane = { x0: w.x0, x1: w.x1, y0: w.top, y1: w.sill.y };
      if (b.row === 'wall' && overlap(b, pane)) say(`${b.id} covers a window`);
      // The sill reaches past the window on both sides, so a thing taller than the sill keeps clear of it too.
      const reach = { x0: Math.min(w.x0, w.sill.x0), x1: Math.max(w.x1, w.sill.x1) };
      if (b.row === 'back' && across(b, reach) && b.y0 < w.sill.y) say(`${b.id} rises in front of a window`);
      if ((b.row === 'sill') && across(b, { x0: w.sill.x0, x1: w.sill.x1 }) && (b.x0 < w.sill.x0 || b.x1 > w.sill.x1)) say(`${b.id} hangs off the windowsill`);
    }
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.room !== b.room) continue;
      const pair = `${a.id} and ${b.id}`;
      if (rowOf(a) === rowOf(b) && a.row !== 'rug' && across(a, b)) say(`${pair} overlap in the ${rowOf(a)} row`);
      const [wall, other] = a.row === 'wall' ? [a, b] : b.row === 'wall' ? [b, a] : [null, null];
      // A low thing counts with whatever stands on it.
      const withTops = other && { ...other, y0: Math.min(other.y0, other.stackTop ?? other.y0) };
      if (wall && other.row === 'back' && (TALL.has(other.kind) ? across(wall, other) : overlap(wall, withTops))) say(`${wall.id} hangs over ${other.id}`);
      if (wall && other.row === 'front' && overlap(wall, withTops)) say(`${other.id} stands in front of ${wall.id}`);
      const [front, back] = a.row === 'front' ? [a, b] : b.row === 'front' ? [b, a] : [null, null];
      if (front && (back.row === 'back' || back.row === 'chair') && across(front, back)) say(`${front.id} stands in front of ${back.id}`);
      if (front && back.row === 'sill' && overlap(front, back)) say(`${front.id} hides ${back.id} on the windowsill`);
    }
  }
  return problems;
}
