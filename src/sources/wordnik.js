// Wordnik example sentences, fetched with the reader's own key.
// Wordnik's API terms forbid storing its content, so these are shown while online and never saved:
// not in the entry, not in the database, not in the service worker's cache.

export const wordnikExamplesUrl = (word, key) =>
  `https://api.wordnik.com/v4/word.json/${encodeURIComponent(word)}/examples` +
  `?includeDuplicates=false&useCanonical=false&limit=5&api_key=${encodeURIComponent(key)}`;

const webLink = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null);

/** Up to 5 examples as { text, title, url, year }. Empty and repeated texts are dropped. */
export function parseWordnikExamples(json) {
  const seen = new Set();
  const out = [];
  for (const example of (json && json.examples) || []) {
    const text = typeof example.text === 'string' ? example.text.replace(/\s+/g, ' ').trim() : '';
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ text, title: example.title || '', url: webLink(example.url), year: example.year || null });
  }
  return out.slice(0, 5);
}

/** A plain message for a failed request, or null when the request worked (404 means "no examples"). */
export function wordnikProblem(status) {
  if (status === 200 || status === 404) return null;
  if (status === 401 || status === 403) return 'Wordnik did not accept the key. Check it in Settings.';
  if (status === 429) return 'Wordnik’s hourly limit for this key is used up. Try again later.';
  return 'Wordnik did not answer.';
}
