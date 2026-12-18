// The lead picture of an English Wikipedia article. No key. Only the file's name is read here; its address, author,
// and license come from Wikimedia Commons (commonsFileUrl), so a picture that Wikipedia keeps to itself is not used.

export const articleUrl = (title) =>
  'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&prop=pageimages%7Cpageprops&piprop=name' +
  `&titles=${encodeURIComponent(title)}`;

/** The file name of the article's picture. Null for no article, no picture, or a page that only lists meanings. */
export function parseArticlePicture(json) {
  const page = Object.values((json && json.query && json.query.pages) || {})[0];
  if (!page || 'missing' in page || (page.pageprops && 'disambiguation' in page.pageprops)) return null;
  return page.pageimage || null;
}
