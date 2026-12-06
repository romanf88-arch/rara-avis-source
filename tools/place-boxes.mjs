// Lists the problems with each home's spots and writes each spot's worst-case box, for
// tools/place-boxes.py to draw on the home's picture. A design aid for setting spots, not proof.
// Run from rara-avis/: node tools/place-boxes.mjs && python tools/place-boxes.py
import { readFileSync, writeFileSync } from 'node:fs';
import { HOMES } from '../src/place/homes.js';
import { largest, boxesOf, fitProblems } from '../src/core/place-fit.js';

const catalog = JSON.parse(readFileSync('src/place/catalog.json', 'utf8'));
const art = JSON.parse(readFileSync('src/place/art.json', 'utf8'));
const sizes = largest(catalog, art);
console.log('largest per kind (scene units at scale 1):', JSON.stringify(Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, [Math.round(v.w), Math.round(v.h)]]))));
const out = HOMES.map((home) => {
  const problems = fitProblems(home, sizes);
  console.log(`${home.shell} (scale ${home.scale}, ${home.spots.length} spots): ${problems.length ? '' : 'no problems'}`);
  for (const p of problems) console.log('  ' + p);
  return { shell: home.shell, width: home.width, rooms: home.rooms, boxes: boxesOf(home, sizes) };
});
writeFileSync('art/place/sheets/boxes.json', JSON.stringify(out));
