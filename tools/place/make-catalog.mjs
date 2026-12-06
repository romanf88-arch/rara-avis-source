// Writes src/place/catalog.json: every picture of the place game, with what it is, where it fits, and its
// price class. Run from rara-avis/: node tools/place/make-catalog.mjs
// Every picture is drawn straight from the front (design Revision 2). Price classes 1 to 5 cost 1, 2, 3, 5,
// and 8 times the home's base price (src/core/place.js).
// `from` is the first home where a thing can be bought: 0 the small room, 1 the apartment, 2 the large
// apartment, 3 the house. `holds` (furniture that holds things) are where the bottom centre of a held thing
// goes, in fractions of the holder's picture, measured on each picture.
// Size: each thing has a real height in centimetres (rugs: a width). In the small room 1 cm is CM scene
// units; the picture's own proportions (src/place/art.json) give the width. Run this again after
// tools/place-key.py has made new pictures, so widths follow the pictures.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const CM = 1.75;
const art = existsSync('src/place/art.json') ? JSON.parse(readFileSync('src/place/art.json', 'utf8')) : {};
const aspect = (id) => (art[id] && !art[id].standin && art[id].w ? art[id].h / art[id].w : 1);
const widthOf = (id, cm, wide) => Math.round(wide ? wide * CM : (cm * CM) / aspect(id));
// The widest a thing of each kind may be (scene units in the small room), so every spot of that kind has
// room for it (homes.js, tests/place-homes.test.mjs). A wider picture is drawn smaller, keeping its shape.
// The street's kinds are sized for its spots at the street's scale (homes.js, streetHome).
const MAX_W = { big: 125, small: 170, shelf: 165, wall: 100, top: 45, plot: 1600, 'kerb-tall': 560, 'kerb-low': 480, monument: 300 };
const capped = (fits, w) => Math.min(w, MAX_W[fits] ?? Infinity);

// Part 1's things: id, name, where they stood (floor, wall, table, shelf), weight, topic, height in cm.
const green = new Set(['crystals', 'flower-vase', 'butterflies']);
const rows = [
  ['armchair', 'an armchair', 'floor', 2, null, 95],
  ['standing-lamp', 'a standing lamp', 'floor', 1, 'technology', 156],
  ['globe', 'a globe on a wooden stand', 'floor', 2, 'geography', 100],
  ['fern', 'a fern in a clay pot', 'floor', 1, 'nature', 56],
  ['fig-tree', 'a small fig tree in a large pot', 'floor', 2, 'nature', 150],
  ['chest', 'a chest of drawers', 'floor', 2, null, 90],
  ['bookcase', 'a tall bookcase full of books', 'floor', 3, 'literature', 190],
  ['case-clock', 'a tall wooden case clock', 'floor', 3, null, 200],
  ['cello', 'a cello on a stand', 'floor', 2, 'music', 125],
  ['telescope', 'a brass telescope on a wooden tripod', 'floor', 2, 'science', 140],
  ['easel', 'an easel with a half-finished landscape', 'floor', 2, 'art', 160],
  ['tea-table', 'a small round table with a teapot and two cups', 'floor', 1, 'food', 70],
  ['cat', 'a cat asleep on a round cushion', 'floor', 1, 'nature', 30],
  ['spinning-wheel', 'a wooden spinning wheel', 'floor', 2, 'textiles', 95],
  ['mannequin', "a dressmaker's form in a half-made dress", 'floor', 2, 'clothing', 160],
  ['boots', 'a pair of leather boots', 'floor', 1, 'clothing', 40],
  ['map', 'a framed old map', 'wall', 1, 'geography', 48],
  ['portrait', 'a framed portrait of a woman in a dark dress', 'wall', 1, 'art', 60],
  ['wall-clock', 'a round wall clock', 'wall', 1, null, 35],
  ['hanging-plant', 'a plant in a hanging pot', 'wall', 1, 'nature', 55],
  ['mirror', 'a small round mirror in a gilt frame', 'wall', 1, null, 40],
  ['butterflies', 'a glass case of pinned butterflies', 'wall', 1, 'science', 40],
  ['tapestry', 'a small woven tapestry with birds', 'wall', 2, 'textiles', 70],
  ['barometer', 'a wooden barometer', 'wall', 1, 'science', 60],
  ['sword', 'a sword on a wall mount', 'wall', 2, 'war', 25],
  ['violin', 'a violin hung on the wall', 'wall', 1, 'music', 60],
  ['oil-lamp', 'an oil lamp', 'table', 1, 'technology', 30],
  ['inkwell', 'an inkwell with a quill pen', 'table', 1, 'language', 18],
  ['book-stack', 'a stack of three old books', 'table', 1, 'literature', 15],
  ['magnifier', 'a magnifying glass on a sheet of notes', 'table', 1, 'science', 14],
  ['hourglass', 'an hourglass', 'table', 1, 'philosophy', 22],
  ['microscope', 'a small brass microscope', 'table', 1, 'medicine', 30],
  ['flower-vase', 'a vase of flowers', 'table', 1, 'nature', 35],
  ['chess-set', 'a chess set', 'table', 1, null, 14],
  ['scales', 'a small brass balance scale', 'table', 1, 'law', 25],
  ['bread', 'a loaf of bread and a wedge of cheese on a board', 'table', 1, 'food', 15],
  ['abacus', 'a wooden abacus', 'table', 1, 'mathematics', 20],
  ['letters', 'a bundle of letters tied with string', 'table', 1, 'society', 12],
  ['book-row', 'a row of old leather-bound books', 'shelf', 1, 'literature', 25],
  ['ship-bottle', 'a ship in a bottle', 'shelf', 1, 'sea', 15],
  ['shells', 'a small pile of seashells', 'shelf', 1, 'sea', 12],
  ['bust', 'a small marble bust of a bearded man', 'shelf', 1, 'philosophy', 30],
  ['music-box', 'a wooden music box', 'shelf', 1, 'music', 14],
  ['candlesticks', 'a pair of brass candlesticks', 'shelf', 1, 'religion', 30],
  ['crystals', 'a rock with purple crystals', 'shelf', 1, 'geology', 15],
  ['coins', 'a small pile of old coins', 'shelf', 1, 'history', 12],
  ['crown', 'a gold crown on a red cushion', 'shelf', 1, 'government', 22],
  ['heart-model', 'an anatomical model of a heart', 'shelf', 1, 'medicine', 20],
  ['temple-model', 'a small model of a temple with columns', 'shelf', 1, 'architecture', 25],
  ['astrolabe', 'a brass astrolabe', 'shelf', 1, 'history', 22],
];
// How a thing is turned when "straight from the front" alone would leave it unclear.
const DRAW = {
  globe: 'a large globe on a tall wooden floor stand with three legs',
  telescope: 'a brass telescope on a tall wooden tripod, seen from the side, pointing steeply up to the right, so the whole thing is tall and narrow',
  'fig-tree': 'a slender young fig tree, tall and narrow, in a large clay pot',
  'spinning-wheel': 'a wooden spinning wheel, seen from the side so the whole wheel shows',
  cat: 'a cat asleep curled up on a round cushion',
  boots: 'a pair of leather boots standing side by side',
  sword: 'a sword lying flat on a small wooden wall mount, the blade pointing right',
  violin: 'a violin hanging upright on a wall',
  'hanging-plant': 'a trailing plant in a small pot hanging from a wall bracket',
  'book-row': 'a short row of old leather-bound books standing upright, spines to the viewer',
  coins: 'a small pile of old gold and silver coins',
  letters: 'a bundle of letters tied with string, lying flat',
  magnifier: 'a magnifying glass lying on a sheet of notes',
};

const CLASS_OF_FACTOR = { 1: 1, 2: 2, 3: 3, 5: 4, 8: 5 };
const cheap = ['fern', 'boots', 'cat', 'flower-vase', 'letters', 'coins', 'shells', 'hanging-plant'];
const mid = ['armchair', 'chest', 'globe', 'easel', 'tea-table', 'spinning-wheel', 'mannequin', 'fig-tree'];
const dear = ['telescope', 'cello', 'bookcase', 'tapestry', 'microscope', 'astrolabe'];
const dearest = ['case-clock', 'crown'];
const factorOf = (id) => (dearest.includes(id) ? 8 : dear.includes(id) ? 5 : mid.includes(id) ? 3 : cheap.includes(id) ? 1 : 2);

// Where held things stand on each holder, measured on its front picture: x across, y the line they stand on.
const T = (x, y) => ({ x, y, kind: 'top' });
const Wd = (x, y) => ({ x, y, kind: 'word' });
const row = (y, xs, make) => xs.map((x) => make(x, y));
const HOLDS = {
  desk: row(0.1, [0.14, 0.86], T), // two ends, because the reader at the desk hides its middle
  bookshelf: [0.275, 0.465, 0.665, 0.865].flatMap((y) => row(y, [0.3, 0.7], Wd)),
  'wall-shelf': row(0.12, [0.25, 0.5, 0.75], Wd),
  'side-table': row(0.14, [0.5], T), // one: two would overlap on so small a top
  'dining-table': row(0.22, [0.38, 0.62], T),
  dresser: row(0.06, [0.2, 0.5, 0.8], T),
  cabinet: [0.265, 0.47, 0.675, 0.88].flatMap((y) => row(y, [0.28, 0.72], Wd)),
  chest: row(0.08, [0.3, 0.7], T),
};

// The box a word's picture must fit on furniture that holds words, as fractions of the holder's width: as
// wide as the space between two words and as high as the space between two boards (place-draw.js).
const WORD_BOX = { bookshelf: { w: 0.36, h: 0.32 }, cabinet: { w: 0.34, h: 0.31 }, 'wall-shelf': { w: 0.23, h: 0.3 } };

const items = [];
const shell = (id, name, draw) => items.push({ id, name, draw, from: 0, kind: 'shell', fits: null, cls: 1, w: 1000, topic: null, key: 'magenta' });
shell('room', 'the small room', 'a small empty room with pale pink walls and a wooden floor, one window with a deep windowsill in the back wall, left of the middle');
shell('apartment', 'the apartment', 'a small empty apartment: three rooms of the same size side by side, a living room on the left with pale pink walls, a study in the middle with pale green walls, and a bedroom on the right with pale blue walls, separated by thin inner walls with open doorways. Each room has one window with a deep windowsill near the left end of its back wall, like the window in the attached room, set high enough that a desk fits under it, so the right half of every back wall is plain wall. Wooden floors. The whole picture is about three times as wide as it is tall, each room has the same proportions as the attached room, and the two outer side walls are drawn exactly like the side walls of the attached room, with a flat ceiling line across the top');
shell('apartment-large', 'the large apartment', 'an empty apartment on two floors: two rooms of the same size on each floor. Downstairs a living room on the left and a kitchen on the right, with a built-in kitchen counter and a small stove along the right half of the kitchen\'s back wall; upstairs a bedroom on the left and a study on the right. A thick wooden floor between the two storeys, thin inner walls with open doorways, one window with a deep windowsill in the back wall of each room, wooden floors, and pale walls in a different soft colour in each room');
shell('house', 'the house', 'an empty two-storey house with a pitched tiled roof: three rooms of the same size on each floor (downstairs a study on the left, a living room in the middle, and a kitchen on the right with a built-in kitchen counter and a small stove along the right half of the kitchen\'s back wall; upstairs a bedroom on the left, a library in the middle, and a workroom on the right) and an attic room under the roof with a small round window. Thick wooden floors between the storeys, thin inner walls with open doorways, one window with a deep windowsill in the middle of the back wall of each room below the attic, set high enough that a desk fits under it, wooden floors, pale walls in a different soft colour in each room, and a narrow strip of green lawn with one round bush on each side of the house');
items.push({ id: 'reader-floor', name: 'you, reading on the floor', draw: 'the same man as in the attached chair picture (short straight brown hair, no glasses, mustard cardigan, blue trousers, brown shoes), sitting on the floor with his legs crossed and his back to the viewer, reading a book, drawn with the same adult proportions and the same simple style as the attached chair picture', from: 0, kind: 'reader', fits: null, cls: 1, w: widthOf('reader-floor', 85), topic: 'people', key: 'magenta' });

// Floor things are `big` when they are 120 cm or taller and `small` (low) below that, because a wall spot may
// hang above a low thing but never above a tall one (homes.js).
const TALL_CM = 120;
const FITS = (id, fits, cm) => (fits === 'floor' ? (id === 'bookcase' ? 'shelf' : cm >= TALL_CM ? 'big' : 'small') : fits === 'wall' ? 'wall' : 'top');
for (const [id, name, fits, weight, topic, cm] of rows) {
  const next = { id, name, draw: DRAW[id] || name, from: 0, kind: 'thing', fits: FITS(id, fits, cm), cls: CLASS_OF_FACTOR[factorOf(id)], w: capped(FITS(id, fits, cm), widthOf(id, cm)), topic, key: green.has(id) ? 'green' : 'magenta' };
  if (id === 'chest') next.holds = HOLDS.chest;
  items.push(next);
}

const FIRST = ['desk', 'chair', 'bookshelf']; // offered first in the bare room, so the basics come first
// id, name, kind, price factor, height in cm (or { wide } for a rug), first home, topic, holds, what to draw
const add = (id, name, fits, factor, size, from, topic, holds, draw) => items.push({ id, name, draw: draw || name, from, kind: 'thing', fits, cls: CLASS_OF_FACTOR[factor], w: capped(fits, typeof size === 'number' ? widthOf(id, size) : widthOf(id, 0, size.wide)), topic, key: 'magenta', ...(holds ? { holds } : {}), ...(WORD_BOX[id] ? { wordBox: WORD_BOX[id] } : {}), ...(FIRST.includes(id) ? { first: true } : {}) });
add('desk', 'a writing desk', 'desk', 3, 75, 0, null, HOLDS.desk, 'a plain wooden writing desk with nothing on it, standing against a wall');
add('chair', 'a chair with you reading in it', 'chair', 2, 123, 0, 'people', null, 'a plain wooden desk chair seen from behind, with a man in a mustard cardigan, short straight brown hair and blue trousers sitting on it with his back to the viewer, reading a book at a desk that is not shown');
add('bookshelf', 'a bookshelf for your words', 'shelf', 3, 175, 0, 'literature', HOLDS.bookshelf, 'a tall wooden bookshelf with four completely empty shelves');
add('rug', 'a woven rug', 'rug', 2, { wide: 171 }, 0, 'textiles', null, 'a rectangular woven rug with a simple border pattern lying flat on a floor, seen from the front and a little from above, so it is a wide low shape');
add('wall-shelf', 'a small wall shelf for your words', 'wall', 2, 25, 0, null, HOLDS['wall-shelf'], 'a small empty wooden wall shelf with one board and two brackets, hanging on a wall');
add('bed', 'a bed', 'bed', 3, 60, 1, null, null, 'a low single wooden bed with a patterned quilt and a pillow, its long side against the back wall and a low headboard at the left end, seen from the side');
add('sofa', 'a sofa', 'sofa', 3, 80, 1, null, null, 'a small two-seat sofa with cushions, facing the viewer');
add('wardrobe', 'a wardrobe', 'big', 5, 195, 1, 'clothing', null, 'a tall narrow wooden wardrobe with one closed door');
add('side-table', 'a side table', 'table', 2, 60, 1, null, HOLDS['side-table'], 'a small square wooden side table with nothing on it');
add('dining-table', 'a dining table with two chairs', 'table', 3, 80, 1, 'food', HOLDS['dining-table'], 'a small wooden dining table with nothing on it and one chair at each end, the chairs seen from the side');
add('dresser', 'a dresser', 'small', 5, 85, 1, null, HOLDS.dresser, 'a low wooden dresser with drawers and nothing on top');
add('cabinet', 'a glass cabinet for your words', 'big', 5, 180, 2, null, HOLDS.cabinet, 'a tall wooden display cabinet with glass doors and three empty shelves');
add('round-rug', 'a round rug', 'rug', 1, { wide: 140 }, 1, 'textiles', null, 'a round braided rug lying flat on a floor, seen from the front and a little from above, so it is a wide low oval');
add('runner-rug', 'a long striped rug', 'rug', 2, { wide: 190 }, 2, 'textiles', null, 'a long striped rug lying flat on a floor, seen from the front and a little from above, so it is a wide low shape');

// ---------- the street (design Revision 3) ----------
// The street's ground is drawn; its sky is a gradient made by tools/place-sky.py.
items.push({ id: 'street-ground', name: 'the street', draw: 'the ground of the street: pavement, kerb, and a cobbled road', from: 4, kind: 'shell', fits: null, cls: 1, w: 1000, topic: null, key: 'magenta' });
items.push({ id: 'street-sky', name: 'the sky', draw: 'a soft sky, made by tools/place-sky.py', from: 4, kind: 'shell', fits: null, cls: 1, w: 1000, topic: null, key: 'magenta' });
// Each building holds two words at its foot, one on each side of its door: a street-sized thing in a box of
// about 1.4 by 2.1 metres, as fractions of the building's width (place-draw.js).
const STREET_WORD = { w: 140, h: 210 }; // cm
const streetRows = [
  // id, name, fits, price factor, height in cm, topic, what to draw
  ['townhouse', 'a townhouse', 'plot', 5, 1100, null, 'a narrow three-storey townhouse painted soft blue, with a dark green front door with a fanlight and two stone steps, tall windows with white frames, and a flat roof behind a low parapet'],
  ['bakery', 'a bakery', 'plot', 5, 900, 'food', 'a narrow two-storey bakery: a shop window showing loaves of bread and a glass door under a striped red and cream awning, and a flat above with two windows with flower boxes; a pitched tiled roof with a small chimney'],
  ['cafe', 'a cafe', 'plot', 5, 900, 'food', 'a two-storey cafe with a wide window showing small round tables inside, a glass door, a dark red awning, and a flat above with two windows and a small balcony with plants; a pitched tiled roof'],
  ['florist', 'a flower shop', 'plot', 5, 900, 'nature', 'a narrow two-storey flower shop with a lilac-painted shopfront, buckets of flowers on low shelves under its window, and a flat above with one wide window; a pitched tiled roof with a chimney'],
  ['bookshop', 'a bookshop', 'plot', 8, 1000, 'literature', 'a two-storey bookshop with a deep green painted wooden shopfront, a wide shop window full of books on shelves, a wooden door, and a blank signboard above the window with no lettering; a flat above with two windows and a tiled roof with one dormer window'],
  ['clockmaker', "a clockmaker's shop", 'plot', 8, 1200, 'technology', "a narrow three-storey clockmaker's shop with a dark blue shopfront, a shop window full of clocks, a round clock hanging over the door, and two floors of windows above; a steep tiled roof"],
  ['apothecary', 'an apothecary', 'plot', 8, 1000, 'medicine', 'a two-storey apothecary with a cream stone front, a bay shop window with glass jars and bottles on shelves, a wooden door with a fanlight, and two windows above; a tiled roof with one dormer window'],
  ['music-shop', 'a music shop', 'plot', 8, 900, 'music', 'a two-storey music shop with a burgundy shopfront, a shop window showing a violin, a guitar, and a trumpet, a wooden door, and a flat above with two arched windows; a flat roof behind a low parapet'],
  ['street-lamp', 'a street lamp', 'kerb-tall', 1, 420, 'technology', 'an old cast-iron street lamp: a tall black post with a glass lantern on top'],
  ['double-lamp', 'a double lamp post', 'kerb-tall', 2, 450, 'technology', 'a tall cast-iron lamp post with two glass lanterns hanging from a curved bar at the top'],
  ['street-tree', 'a linden tree', 'kerb-tall', 2, 600, 'nature', 'a young linden tree in leaf with a straight trunk and a round crown, standing in a square iron grate set in the ground'],
  ['cherry-tree', 'a cherry tree in blossom', 'kerb-tall', 3, 500, 'nature', 'a young cherry tree in pink blossom with a straight trunk and a round crown, standing in a square iron grate set in the ground'],
  ['cypress', 'a cypress tree', 'kerb-tall', 2, 500, 'nature', 'a slender cypress tree in a large square stone planter'],
  ['street-clock', 'a street clock', 'kerb-tall', 3, 400, null, 'a tall cast-iron street clock: a dark green post with a round two-faced clock on top'],
  ['poster-column', 'an advertising column', 'kerb-tall', 2, 350, 'society', 'a round advertising column, dark green with a small domed top, covered in plain coloured posters with no writing or pictures on them'],
  ['bench', 'a park bench', 'kerb-low', 1, 95, null, 'a wooden park bench with cast-iron ends, its long side facing the viewer'],
  ['flower-tub', 'a tub of flowers', 'kerb-low', 1, 120, 'nature', 'a large wooden tub planted with flowers and a small round bush'],
  ['postbox', 'a postbox', 'kerb-low', 1, 150, 'society', 'a red cast-iron pillar postbox with a domed top and a letter slot, with no lettering'],
  ['flower-cart', 'a flower cart', 'kerb-low', 2, 220, 'nature', "a wooden flower seller's cart with two big spoked wheels and two handles, its bed full of buckets of flowers, its long side facing the viewer"],
  ['market-stall', 'a market stall', 'kerb-low', 2, 240, 'food', 'a small wooden market stall with a striped canvas roof and crates of apples and vegetables on its counter'],
  ['fountain', 'a fountain', 'kerb-low', 3, 150, null, 'a small round stone fountain: a wide basin with a top bowl on a pillar, and water falling from the bowl into the basin'],
  ['well', 'a stone well', 'kerb-low', 3, 220, null, 'an old round stone well with a little wooden roof, a winch, and a bucket'],
  // Street-sized things for words, matched by Gemini from the street on.
  ['statue-scholar', 'a statue of a scholar', 'monument', 1, 200, 'philosophy', 'a stone statue of a scholar in a long robe reading a book, standing on a square stone plinth'],
  ['stone-lion', 'a stone lion', 'monument', 1, 120, 'nature', 'a stone lion lying on a long stone plinth, its body seen from the side and its head turned to the viewer'],
  ['sundial', 'a sundial', 'monument', 1, 110, 'science', 'a stone sundial: a bronze dial on a short carved stone pillar'],
  ['birdbath', 'a birdbath', 'monument', 1, 100, 'nature', 'a stone birdbath: a shallow bowl on a carved pedestal, with a small bird on the rim'],
  ['armillary', 'an armillary sphere', 'monument', 1, 160, 'mathematics', 'a bronze armillary sphere (the rings of a celestial globe) on a stone pedestal'],
  ['obelisk', 'a small obelisk', 'monument', 1, 200, 'history', 'a small stone obelisk on a square base, with no writing'],
  ['bronze-deer', 'a bronze deer', 'monument', 1, 160, 'nature', 'a bronze statue of a deer standing on a low stone plinth, seen from the side'],
  ['urn', 'a stone urn with ivy', 'monument', 1, 130, 'architecture', 'a large stone garden urn on a pedestal, overflowing with ivy and white flowers'],
  ['anchor', 'an old anchor', 'monument', 1, 180, 'sea', "an old black iron ship's anchor standing upright on a low stone plinth"],
  ['poet-bust', 'a bust of a poet', 'monument', 1, 190, 'literature', 'a marble bust of a poet with a laurel wreath, on a tall round stone column'],
];
for (const [id, name, fits, factor, cm, topic, draw] of streetRows) {
  const w = capped(fits, widthOf(id, cm));
  const building = fits === 'plot' ? {
    holds: [Wd(0.1, 1), Wd(0.9, 1)],
    wordBox: { w: Math.round(((STREET_WORD.w * CM) / w) * 1000) / 1000, h: Math.round(((STREET_WORD.h * CM) / w) * 1000) / 1000 },
    wordSize: 'large',
  } : {};
  items.push({ id, name, draw, from: 4, kind: 'thing', fits, cls: CLASS_OF_FACTOR[factor], w, topic, key: 'magenta', ...building });
}
// People who walk along the street (one for his house and one for each building he owns).
const people = [
  ['walker-1', 'a woman with a basket of bread', 'a woman in a long green coat carrying a basket of bread on her arm'],
  ['walker-2', 'a man with a walking stick', 'an older man in a brown jacket and a flat cap, with a walking stick'],
  ['walker-3', 'a man walking his dog', 'a man in a blue coat walking a small brown dog on a lead, the dog walking ahead of him'],
  ['walker-4', 'a woman with a red umbrella', 'a young woman in a yellow raincoat holding a closed red umbrella'],
  ['walker-5', 'a boy with a toy boat', 'a boy in shorts and a striped shirt carrying a toy sailboat'],
  ['walker-6', 'a postwoman', 'a postwoman in a navy uniform with a leather bag over her shoulder'],
];
for (const [id, name, draw] of people) items.push({ id, name, draw, from: 4, kind: 'person', fits: null, cls: 1, w: widthOf(id, 170), topic: 'people', key: 'magenta' });

writeFileSync('src/place/catalog.json', JSON.stringify({ items }, null, 2) + '\n');
const count = {};
for (const item of items) count[item.fits || item.kind] = (count[item.fits || item.kind] || 0) + 1;
console.log(items.length, 'items', JSON.stringify(count));
