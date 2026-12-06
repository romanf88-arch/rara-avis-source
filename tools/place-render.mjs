// Draws a home offline, with every spot filled, using the app's own layout and draw list, so a home can be
// checked without a browser. Writes the draw list as JSON for tools/place-render.py.
// Run from rara-avis/: node tools/place-render.mjs <home 0-3> [things...] > list.json
//   with no things: every spot filled (as the --fake build's window.standIn.fillPlace)
import { readFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { layoutHome } from '../src/core/place-layout.js';
import { drawList } from '../src/core/place-draw.js';

const catalog = JSON.parse(readFileSync('src/place/catalog.json', 'utf8'));
const art = JSON.parse(readFileSync('src/place/art.json', 'utf8'));
const index = Number(process.argv[2] || 0);
const base = HOMES[index];
const home = { ...base, height: art[base.shell] ? Math.round((base.width * art[base.shell].h) / art[base.shell].w) : base.height };
const now = new Date('2026-12-05T12:00:00Z');
let things = [];
const bare = process.argv.includes('--bare');
const named = process.argv.slice(3).filter((a) => a !== '--bare');
if (bare) {
  things = [];
} else if (named.length) {
  things = named.map((item, i) => ({ id: `r${i}`, item, stage: 0, price: 1, at: new Date(now.getTime() + i).toISOString(), worn: false }));
} else {
  const counts = {};
  for (const spot of home.spots) counts[spot.kind] = (counts[spot.kind] || 0) + 1;
  for (const [kind, count] of Object.entries(counts)) {
    catalog.items.filter((item) => item.kind === 'thing' && item.fits === kind && (item.from ?? 0) <= index).slice(0, count + (kind === 'top' ? 12 : 0)).forEach((item, i) => {
      things.push({ id: `f-${item.id}`, item: item.id, stage: 0, price: 1, at: new Date(now.getTime() + i).toISOString(), worn: false });
    });
  }
}
const spare = catalog.items.filter((item) => item.kind === 'thing' && ['top', 'small'].includes(item.fits)).slice(0, 20);
const words = named.length || bare ? [] : spare.map((item, i) => ({ entryId: `w${i}`, item: item.id, at: new Date(now.getTime() + i).toISOString(), faded: false, why: null }));
const layout = layoutHome({ things, wordThings: words, home, catalog });
console.log(JSON.stringify({ width: home.width, height: home.height, list: drawList({ home, layout, catalog, art }), packed: layout.packed, waiting: layout.waiting.length }));
