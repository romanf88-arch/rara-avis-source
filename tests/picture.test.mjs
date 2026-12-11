// Picture addresses by size. Every tile once loaded the 960-pixel picture (about six times the bytes of a 330-pixel
// one), and Wikimedia refuses bursts of requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pictureSrc } from '../src/core/picture.js';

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
