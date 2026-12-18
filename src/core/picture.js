// Picture addresses for the size a screen shows. No DOM.
//
// Word pictures come from Wikimedia Commons, stored at 960 pixels wide (or as the original file when it is no
// wider). A tile is 56 to 130 pixels on screen, so it asks for the 330-pixel copy: a sixth of the bytes or less.
// 330 is one of Wikimedia's standard widths, which it keeps ready and does not throttle as it does other widths.

export const SMALL = 330;

// Thumbnails come from upload.wikimedia.org or, for most pictures now, thumb.wikimedia.org.
const THUMB = /^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/.+\/thumb\/.+\/)((?:lossy-)?(?:page\d+-)?)(\d+)px-([^/]+)$/;
const ORIGINAL = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[^/]+\/)([0-9a-f]\/[0-9a-f]{2}\/)([^/]+\.(?:jpe?g|png))$/i;

/**
 * The address to load for a picture: 'small' for a tile, 'large' (the default) for a big picture, which keeps the
 * stored address. Null when there is no picture. His own photos and other addresses are returned unchanged.
 */
export function pictureSrc(picture, size = 'large') {
  const thumb = picture && picture.thumb;
  if (!thumb) return null;
  if (size !== 'small') return thumb;
  // A thumbnail address: the original is wider than its width, so a narrower copy exists.
  const sized = thumb.match(THUMB);
  if (sized) return Number(sized[3]) > SMALL ? `${sized[1]}${sized[2]}${SMALL}px-${sized[4]}` : thumb;
  // The original file. Only a JPEG or PNG known to be wider than 330 pixels gets a thumbnail address.
  const original = thumb.match(ORIGINAL);
  if (original && Number(picture.w) > SMALL) return `${original[1]}thumb/${original[2]}${original[3]}/${SMALL}px-${original[3]}`;
  return thumb;
}

const size = (picture) => [Number(picture && picture.w), Number(picture && picture.h)];

/**
 * Width divided by height for the frame of a big picture. The frame follows the picture, so nothing is cropped. A
 * picture taller than wide gets a square frame with space at its sides, so it does not push the text off a phone.
 */
export function frameShape(picture) {
  const [w, h] = size(picture);
  return w > 0 && h > 0 ? Math.min(2, Math.max(1, w / h)) : 4 / 3;
}

/**
 * Where a square tile cuts a picture, as a CSS object-position, so the part that shows the word stays in the tile.
 * `picture.focus` is the middle of that part in percent (Gemini names it when it picks the picture). Null: no focus
 * is known, and the middle is kept. `label`: the word's name covers the bottom of the tile, so the part goes above it.
 */
export function tileFocus(picture, { label = false } = {}) {
  const [w, h] = size(picture);
  const focus = picture && picture.focus;
  if (!focus || !(w > 0 && h > 0)) return null;
  // `share` is how much of that side the square shows. The position is where the square starts, out of the room it has.
  // `middle` is where in the square the part should stand.
  const along = (at, share, middle = 0.5) => (share >= 1 ? 50 : Math.round(Math.min(1, Math.max(0, (at / 100 - share * middle) / (1 - share))) * 100));
  return `${along(focus.x, h / w)}% ${along(focus.y, w / h, label ? 0.36 : 0.5)}%`;
}

/** Is it a drawing that may have a clear ground? It is shown on white, so dark lines can be read in dark mode. */
export const isDrawing = (picture) => /\.(?:png|svg|gif)$/i.test((picture && picture.thumb) || '');
