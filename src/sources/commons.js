// Wikimedia Commons picture search. No key. Each file has its own author and license, shown with the picture.

export const commonsUrl = (phrase) =>
  'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=8' +
  `&gsrsearch=${encodeURIComponent(`${phrase} filetype:bitmap`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=960`;

/** One file by its name, with the same details as a search result. */
export const commonsFileUrl = (name) =>
  'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*' +
  `&titles=${encodeURIComponent(`File:${name}`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=960`;

const BITMAPS = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/gif'];

const plainText = (html) =>
  String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;|&gt;/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Picture candidates in the order the search returned them. Photographs and bitmap drawings only, unless `drawings`
 * allows SVG files too, which Wikimedia gives as PNG pictures.
 */
export function parseCommons(json, { drawings = false } = {}) {
  const kinds = drawings ? [...BITMAPS, 'image/svg+xml'] : BITMAPS;
  const pages = Object.values((json && json.query && json.query.pages) || {});
  return pages
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map((page) => ({ page, info: (page.imageinfo || [])[0] }))
    .filter(({ info }) => info && info.thumburl && info.descriptionurl && kinds.includes(info.mime))
    .map(({ info }) => {
      const meta = info.extmetadata || {};
      const value = (key) => plainText(meta[key] && meta[key].value);
      return {
        thumb: info.thumburl.split('?')[0],
        url: info.url,
        alt: '',
        caption: '',
        credit: value('Artist').slice(0, 80) || 'Unknown author',
        license: value('LicenseShortName') || 'See the file page',
        page: info.descriptionurl,
        src: 'commons',
        w: info.width,
        h: info.height,
      };
    });
}
