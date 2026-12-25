// What the canvas draws, in what order, and what a tap lands on. No DOM.
// Positions are scene units (a home's picture is home.width wide); the canvas scales them to the screen.

const aspect = (art, id) => (art[id] && art[id].w ? art[id].h / art[id].w : 1);

// A thing from a word on furniture fits the holder's own box (`wordBox`, fractions of the holder's width),
// or this box (scene units, times the home's scale) when the holder has none.
const HELD_WORD_BOX = { w: 46, h: 52 };

/**
 * The sprites in drawing order: the home's picture first, then everything else by layer (spot z: back
 * walls, windowsills and furniture tops, floor) and, within a layer, from back to front by where it
 * stands. A thing on furniture stands where the furniture's picture holds it and is drawn just after it.
 * Without a chair, the reader sits on the floor.
 * Returns [{ key, item, name, x, y, w, h, look, why, entryId, z, flip }], with (x, y) the top-left corner.
 */
export function drawList({ home, layout, catalog, art }) {
  const byId = new Map(catalog.items.map((item) => [item.id, item]));
  const spots = new Map([...home.spots, ...home.wordSpots].map((spot) => [spot.id, spot]));
  const scale = home.scale || 1;
  const out = [];
  const boxes = new Map(); // holder key -> its sprite
  const lookOf = (p) => (p.worn ? 'worn' : p.faded ? 'faded' : 'normal');
  const sprite = (p, item, x, y, w, h, z, depth, flip) => ({
    key: p.key, item: item.id, name: item.name, x, y, w, h, look: lookOf(p), why: p.why || null, entryId: p.entryId || null, z, flip: Boolean(flip), depth,
  });
  const fit = (w, h, box) => {
    const s = Math.min(box.w / w, box.h / h, 1);
    return [w * s, h * s];
  };

  // Things that stand on a spot of the home's own picture.
  for (const p of layout.placed) {
    if (p.holder) continue;
    const spot = spots.get(p.spot);
    const item = byId.get(p.item);
    if (!spot || !item) continue;
    let w = item.w * scale;
    let h = w * aspect(art, item.id);
    if (spot.box) [w, h] = fit(w, h, spot.box);
    const s = sprite(p, item, spot.x - w / 2, spot.y - h, w, h, spot.z ?? 1, spot.y, spot.flip);
    out.push(s);
    boxes.set(p.key, s);
  }
  // Things that stand on furniture, at the furniture's holds, drawn just after it.
  const heldCount = new Map();
  for (const p of layout.placed) {
    if (!p.holder) continue;
    const holder = boxes.get(p.holder);
    const item = byId.get(p.item);
    const holderItem = holder && byId.get(holder.item);
    if (!holder || !item || !holderItem) continue;
    const [, kind, index] = /#([tw])(\d+)$/.exec(p.spot) || [];
    const holds = (holderItem.holds || []).filter((h) => h.kind === (kind === 't' ? 'top' : 'word'));
    const hold = holds[Number(index) - 1];
    if (!hold) continue;
    let w = item.w * scale;
    let h = w * aspect(art, item.id);
    if (kind === 'w') {
      const box = holderItem.wordBox ? { w: holderItem.wordBox.w * holder.w, h: holderItem.wordBox.h * holder.w } : { w: HELD_WORD_BOX.w * scale, h: HELD_WORD_BOX.h * scale };
      [w, h] = fit(w, h, box);
    }
    const hx = holder.x + hold.x * holder.w;
    const hy = holder.y + hold.y * holder.h;
    const nth = (heldCount.get(p.holder) || 0) + 1;
    heldCount.set(p.holder, nth);
    out.push(sprite(p, item, hx - w / 2, hy - h, w, h, holder.z, holder.depth + nth / 1000, holder.flip));
  }
  if (layout.reader === 'floor' && home.readerAt) {
    const reader = catalog.items.find((i) => i.kind === 'reader');
    if (reader) {
      const w = reader.w * scale;
      const h = w * aspect(art, reader.id);
      out.push({ key: 'reader', item: reader.id, name: reader.name, x: home.readerAt.x - w / 2, y: home.readerAt.y - h, w, h, look: 'normal', why: null, entryId: null, z: home.readerAt.z ?? 2, flip: false, depth: home.readerAt.y });
    }
  }
  out.push(...walkers({ home, layout, catalog, art, byId }));
  out.sort((a, b) => a.z - b.z || a.depth - b.depth || (a.key < b.key ? -1 : 1));
  const shell = byId.get(home.shell);
  const shellH = home.shellHeight ?? home.width * aspect(art, home.shell);
  const fixed = (d) => ({ key: d.key, item: d.item, name: d.name || (byId.get(d.item) || {}).name || '', x: d.x, y: d.y, w: d.w, h: d.h, look: 'normal', why: null, entryId: null, z: -1, flip: Boolean(d.flip), depth: 0, pick: Boolean(d.pick) });
  // Pictures that are part of the home itself (the street's ground and the house on it), drawn after its
  // picture and before everything else. The ground repeats along the street, every other copy mirrored, so
  // its ends meet.
  const decor = [];
  for (const d of home.decor || []) {
    if (!d.tiles) {
      decor.push(fixed(d));
      continue;
    }
    const w = d.h / aspect(art, d.item);
    for (let i = 0; d.x + i * w < d.to; i += 1) decor.push(fixed({ ...d, key: `${d.key}-${i}`, x: d.x + i * w, w, flip: i % 2 === 1 }));
  }
  return [{ key: 'shell', item: home.shell, name: (shell || {}).name || '', x: 0, y: 0, w: home.width, h: shellH, look: 'normal', why: null, entryId: null, z: -1, flip: false, depth: 0 }, ...decor, ...out];
}

// People walk at about this pace, in metres a second, each a little differently.
const PACE = [1.1, 1.3, 1.0, 1.25, 1.4, 1.15];
const MAX_PEOPLE = 6;

/**
 * People walking along a street (a home with `walk`): one for his house and one for each building he owns
 * that is not worn, up to six, each there and back between the street's ends at its own pace. Their place
 * on the list is where they stand with no motion. They are not picked by a tap, because they move.
 */
function walkers({ home, layout, catalog, art, byId }) {
  if (!home.walk) return [];
  const people = catalog.items.filter((item) => item.kind === 'person');
  const buildings = layout.placed.filter((p) => !p.entryId && !p.worn && (byId.get(p.item) || {}).fits === 'plot').length;
  const n = Math.min(MAX_PEOPLE, people.length, 1 + buildings);
  const { x0, x1, y, perMetre } = home.walk;
  const scale = home.scale || 1;
  return people.slice(0, n).map((item, i) => {
    const w = item.w * scale;
    const h = w * aspect(art, item.id);
    const phase = (i * 0.37) % 2; // where along the way there and back each one starts
    const f = phase < 1 ? phase : 2 - phase;
    const ms = ((x1 - x0) / (PACE[i % PACE.length] * perMetre)) * 1000;
    return { key: `person-${i + 1}`, item: item.id, name: item.name, x: x0 + (x1 - x0) * f - w / 2, y: y - h, w, h, look: 'normal', why: null, entryId: null, z: 2.5, flip: false, depth: y, walk: { x0, x1, ms, phase }, pick: false };
  });
}

/** The topmost sprite whose box holds the point, never the home's own picture or a sprite marked not to be picked; null when there is none. */
export function pickAt(list, x, y) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const e = list[i];
    if (e.key === 'shell' || e.pick === false) continue;
    if (x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h) return e;
  }
  return null;
}

/**
 * How far Look closer is zoomed in when it opens, against the home fitted whole into the band (box).
 * A home that leaves a gap above and below opens filling the band's height, so on a phone the things are drawn
 * large and he drags sideways for the rest. A home that already fills the height opens whole. Never past maxZoom.
 */
export function openingZoom({ sceneW, sceneH, boxW, boxH, maxZoom }) {
  const fitted = sceneH * Math.min(boxW / sceneW, boxH / sceneH);
  return fitted < boxH - 0.5 ? Math.min(maxZoom, boxH / fitted) : 1;
}
