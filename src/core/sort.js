// Automatic grouping of the library, related entries, and the spreadsheet export. No DOM.

const alpha = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const byHead = (a, b) => alpha(a.head, b.head);

const KEYS = {
  origin: { of: (entry) => entry.lang, rest: 'Unknown origin' },
  topic: { of: (entry) => entry.topic, rest: 'Other' },
  source: { of: (entry) => entry.seen && entry.seen.source, rest: 'No source' },
};

/**
 * Entries in groups. 'all' is one untitled group, newest saved first.
 * The other groupings sort group titles and words alphabetically, with the "none" group last.
 */
export function groups(entries, by = 'all') {
  const key = KEYS[by];
  if (!key) {
    const newestFirst = [...entries].sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : byHead(a, b)));
    return [{ title: '', entries: newestFirst }];
  }
  const found = new Map();
  for (const entry of entries) {
    const title = key.of(entry) || key.rest;
    if (!found.has(title)) found.set(title, []);
    found.get(title).push(entry);
  }
  return [...found.keys()]
    .sort((a, b) => (a === key.rest) - (b === key.rest) || alpha(a, b))
    .map((title) => ({ title, entries: found.get(title).sort(byHead) }));
}

/** Other entries that share this one's root, then its origin language, then its source. At most 6. */
export function related(entry, entries) {
  const others = entries.filter((other) => other.id !== entry.id);
  const source = entry.seen && entry.seen.source;
  const tiers = [
    others.filter((o) => entry.root && o.root === entry.root),
    others.filter((o) => entry.lang && o.lang === entry.lang),
    others.filter((o) => source && o.seen && o.seen.source === source),
  ];
  return [...new Set(tiers.flat())].slice(0, 6);
}

const cell = (value) => {
  const text = value == null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The library as a spreadsheet file (CSV). */
export function toCsv(entries) {
  const rows = [['word', 'meaning', 'origin language', 'topic', 'level', 'saved']];
  for (const entry of entries) {
    rows.push([entry.head, entry.sense && entry.sense.text, entry.lang, entry.topic, entry.level, (entry.savedAt || '').slice(0, 10)]);
  }
  return rows.map((row) => row.map(cell).join(',')).join('\n') + '\n';
}
