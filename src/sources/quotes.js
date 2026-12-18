// Dated quotations from books, as English Wiktionary lists them under a word. No key. CC BY-SA 4.0.
//
// These are real sentences from published writing, each with its author, title, and year. The app shows
// them before any sentence written by AI. They are read from the page's HTML, because the plain-text
// form of a page does not mark which line is a quotation or where its credit ends.

const API = 'https://en.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&origin=*&prop=text&redirects=1';

/** One page as HTML. A title that does not exist answers with an error object and status 200. */
export const quotesUrl = (title) => `${API}&page=${encodeURIComponent(title)}`;

const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const point = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
/** Tags out, character codes turned into characters, spaces tidied. The result is plain text. */
function plain(html) {
  return html
    // A line of verse ends with a slash, so its last word does not run into the next line's first.
    .replace(/\s*<br\b[^>]*>\s*/gi, ' / ')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (whole, name) => NAMED[name.toLowerCase()] ?? '')
    .replace(/[<>‎‏]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The contents of every <div class="citation-whole">, found by counting opening and closing div tags. */
function citations(html) {
  const out = [];
  const open = /<div\b[^>]*class="[^"]*\bcitation-whole\b[^"]*"[^>]*>/g;
  let start;
  while ((start = open.exec(html))) {
    const tag = /<\/?div\b[^>]*>/g;
    tag.lastIndex = open.lastIndex;
    let depth = 1;
    let hit;
    while (depth > 0 && (hit = tag.exec(html))) depth += hit[0][1] === '/' ? -1 : 1;
    if (depth !== 0) break;
    out.push(html.slice(open.lastIndex, hit.index));
    open.lastIndex = hit.index;
  }
  return out;
}

/**
 * The part of a passage to show: all of it when it is short, otherwise the one sentence that has the word.
 * Null when the word is not in it.
 */
export function sentenceWith(text, word) {
  const has = (part) => part.toLowerCase().includes(word.toLowerCase());
  if (text.length <= 240) return has(text) ? text : null;
  // A sentence ends at . ! or ?, with an optional closing quote, before a space and a capital. " / " marks a line break in verse or dialogue.
  const parts = text.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?\p{Lu})| \/ /u);
  const hit = parts.find(has);
  return hit ? hit.trim() : null;
}

/** "Author, Title, Year" from the credit line, which also holds publishers, page numbers, and links. */
function credit(html) {
  const text = plain(html);
  const year = (text.match(/\b(1[0-9]{3}|20[0-9]{2})\b/) || [])[1] || null;
  const titleHtml = (html.match(/<cite\b[^>]*>(.*?)<\/cite>/s) || [])[1];
  // Wiktionary shortens long titles with "[…]". The mark and the punctuation left before it are removed.
  const title = titleHtml ? plain(titleHtml).replace(/[\s.,:;]*\[[^\]]*\]\s*/g, ' ').trim().slice(0, 80) : '';
  // The author is the first name after the date. What follows it before the title (a chapter, the
  // title of an article, an editor) is left out, and so are notes in square brackets.
  const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)';
  const author = plain(titleHtml ? html.slice(0, html.indexOf('<cite')) : html)
    .replace(/\[[^\]]*\]/g, '')
    // A note such as "(date written)" can follow the year.
    .replace(/\([^)]*\)/g, '')
    .replace(/^[^\p{L}]*(?:\d{4}[^,]*,)?\s*/u, '')
    .replace(new RegExp(`^${MONTH}[^,]*,\\s*`), '')
    .split(',')[0]
    .replace(/[\s:;]+$/g, '')
    .trim()
    .slice(0, 60);
  return { cite: [author, title, year].filter(Boolean).join(', ').slice(0, 160), year };
}

/**
 * Up to eight quotations from the English section of a page, newest first:
 * [{ text, word, cite, year }]. `word` is the form of the head word as the sentence has it ("loggias").
 * A passage is skipped when it is not English, has no word marked, is under 30 or over 300 characters
 * after cutting to one sentence, or has text cut out of it.
 */
export function parseQuotes(json) {
  const html = json && json.parse && typeof json.parse.text === 'string' ? json.parse.text : '';
  const at = html.search(/<h2\b[^>]*\bid="English"/);
  if (at < 0) return [];
  const rest = html.slice(at + 4);
  const end = rest.search(/<h2\b/);
  const section = end < 0 ? rest : rest.slice(0, end);

  const quotes = [];
  for (const block of citations(section)) {
    const split = block.indexOf('<dl');
    const open = block.match(/<span\b[^>]*class="[^"]*\be-quotation\b[^"]*"[^>]*>/);
    if (split < 0 || !open || !/\blang="en"/.test(open[0])) continue;
    const from = open.index + open[0].length;
    const until = block.indexOf('</dd>', from);
    const passage = block.slice(from, until < 0 ? undefined : until);
    const marked = passage.match(/<b\b[^>]*>(.*?)<\/b>/s);
    const word = marked ? plain(marked[1]) : '';
    if (!word) continue;
    const text = sentenceWith(plain(passage), word);
    if (!text || text.length < 30 || text.length > 300 || /\[\s*(…|\.\.\.)\s*\]/.test(text)) continue;
    if (quotes.some((other) => other.text === text)) continue;
    quotes.push({ text, word, ...credit(block.slice(0, split)) });
  }
  return quotes
    .map((quote, i) => ({ quote, i }))
    .sort((a, b) => Number(b.quote.year || 0) - Number(a.quote.year || 0) || a.i - b.i)
    .map(({ quote }) => quote)
    .slice(0, 8);
}
