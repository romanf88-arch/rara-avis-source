// Picture addresses by size. Every tile once loaded the 960-pixel picture (about six times the bytes of a 330-pixel
// one), and Wikimedia refuses bursts of requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pictureSrc, frameShape, tileFocus, isDrawing } from '../src/core/picture.js';

const C = 'https://upload.wikimedia.org/wikipedia/commons';

test('a tile asks for the 330-pixel copy of a Wikimedia thumbnail', () => {
  const p = { thumb: `${C}/thumb/4/4f/Verdigris.JPG/960px-Verdigris.JPG`, w: 2816 };
  assert.equal(pictureSrc(p, 'small'), `${C}/thumb/4/4f/Verdigris.JPG/330px-Verdigris.JPG`);
  assert.equal(pictureSrc(p, 'large'), p.thumb, 'a big picture keeps its 960-pixel copy');
  assert.equal(pictureSrc(p), p.thumb);
});

test('thumbnails from the thumb.wikimedia.org address get the 330-pixel copy too', () => {
  // Commons now answers with this address for most pictures; the demo's words have it.
  const p = { thumb: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a3/Verdigris.JPG/960px-Verdigris.JPG', w: 2816 };
  assert.equal(pictureSrc(p, 'small'), 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a3/Verdigris.JPG/330px-Verdigris.JPG');
});

test('a scanned TIFF keeps its page prefix', () => {
  const p = { thumb: `${C}/thumb/a/ab/Map.tif/lossy-page1-960px-Map.tif.jpg` };
  assert.equal(pictureSrc(p, 'small'), `${C}/thumb/a/ab/Map.tif/lossy-page1-330px-Map.tif.jpg`);
});

test('a thumbnail already narrower than 330 pixels is left as it is', () => {
  const p = { thumb: `${C}/thumb/a/ab/Small.jpg/250px-Small.jpg` };
  assert.equal(pictureSrc(p, 'small'), p.thumb);
});

test('an original file wider than 330 pixels gets a thumbnail address; a narrow or unknown one stays', () => {
  const wide = { thumb: `${C}/6/63/Galens%27_Palimpsest_1.jpg`, w: 722 };
  assert.equal(pictureSrc(wide, 'small'), `${C}/thumb/6/63/Galens%27_Palimpsest_1.jpg/330px-Galens%27_Palimpsest_1.jpg`);
  const png = { thumb: `${C}/1/1a/Plan.png`, w: 900 };
  assert.equal(pictureSrc(png, 'small'), `${C}/thumb/1/1a/Plan.png/330px-Plan.png`);
  assert.equal(pictureSrc({ thumb: `${C}/6/63/Tiny.jpg`, w: 300 }, 'small'), `${C}/6/63/Tiny.jpg`);
  assert.equal(pictureSrc({ thumb: `${C}/6/63/Old.jpg` }, 'small'), `${C}/6/63/Old.jpg`, 'no width stored');
  assert.equal(pictureSrc({ thumb: `${C}/6/63/Moving.gif`, w: 800 }, 'small'), `${C}/6/63/Moving.gif`, 'only JPEG and PNG');
});

test('his own photo and a missing picture are left alone', () => {
  const own = { thumb: 'data:image/jpeg;base64,AAAA', src: 'you' };
  assert.equal(pictureSrc(own, 'small'), own.thumb);
  assert.equal(pictureSrc(null, 'small'), null);
  assert.equal(pictureSrc({ thumb: '' }, 'small'), null);
});

// ---------- showing the part that matters (the flowers of the corymb were once cut off) ----------

test('the big picture is shown whole: its frame takes the picture\'s own shape, within limits', () => {
  assert.equal(frameShape({ w: 800, h: 600 }), 4 / 3);
  assert.equal(frameShape({ w: 458, h: 599 }), 1, 'a tall picture gets a square frame with space beside it');
  assert.equal(frameShape({ w: 3000, h: 500 }), 2);
  assert.equal(frameShape({}), 4 / 3);
  assert.equal(frameShape(null), 4 / 3);
});

test('a square tile is cropped around the part that shows the word', () => {
  // The corymb drawing: 458 by 599, flowers along the top edge. The square must show the top.
  assert.equal(tileFocus({ w: 458, h: 599, focus: { x: 50, y: 6 } }), '50% 0%');
  assert.equal(tileFocus({ w: 458, h: 599, focus: { x: 50, y: 50 } }), '50% 50%');
  assert.equal(tileFocus({ w: 458, h: 599, focus: { x: 50, y: 100 } }), '50% 100%');
  // A wide picture with the subject two thirds across: the square is centered on it.
  assert.equal(tileFocus({ w: 1200, h: 600, focus: { x: 60, y: 50 } }), '70% 50%');
  assert.equal(tileFocus({ w: 800, h: 600 }), null, 'without a focus the middle is kept');
  assert.equal(tileFocus(null), null);
  // The word's name covers the bottom of a tile on the library wall, so the part that matters goes above it.
  assert.equal(tileFocus({ w: 458, h: 599, focus: { x: 50, y: 50 } }, { label: true }), '50% 95%');
  assert.equal(tileFocus({ w: 1200, h: 600, focus: { x: 60, y: 50 } }, { label: true }), '70% 50%');
});

test('a drawing with a clear ground is told from a photograph by its file type', () => {
  assert.equal(isDrawing({ thumb: 'https://upload.wikimedia.org/x/960px-S.svg.png' }), true);
  assert.equal(isDrawing({ thumb: 'https://upload.wikimedia.org/x/Corymb.PNG' }), true);
  assert.equal(isDrawing({ thumb: 'https://upload.wikimedia.org/x/960px-A.jpg' }), false);
  assert.equal(isDrawing({ thumb: 'data:image/jpeg;base64,AAAA' }), false);
  assert.equal(isDrawing(null), false);
});
