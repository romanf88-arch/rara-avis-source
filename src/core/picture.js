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
