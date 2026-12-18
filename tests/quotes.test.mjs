import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quotesUrl, parseQuotes, sentenceWith } from '../src/sources/quotes.js';
import { blank } from '../src/core/text.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/wiktionary/${name}`, import.meta.url), 'utf8'));
const page = (html) => ({ parse: { title: 'test', text: html } });
const quote = ({ cite, passage, lang = 'en' }) =>
  `<ul><li><div class="citation-whole"><span class="cited-source">${cite}</span><dl><dd><div class="h-quotation"><span class="Latn e-quotation cited-passage" lang="${lang}">${passage}</span></div></dd></dl></div></li></ul>`;
const english = (body) => `<div class="mw-heading mw-heading2"><h2 id="English">English</h2></div>${body}`;

test('the address asks for one page as HTML and follows redirects', () => {
  const url = new URL(quotesUrl('rara avis'));
  assert.equal(url.searchParams.get('action'), 'parse');
  assert.equal(url.searchParams.get('page'), 'rara avis');
  assert.equal(url.searchParams.get('prop'), 'text');
  assert.equal(url.searchParams.get('redirects'), '1');
  assert.equal(url.searchParams.get('origin'), '*');
});

test('a book quotation is read with its sentence, the form of the word, and a short credit', () => {
  const quotes = parseQuotes(fixture('loggia-parse.json'));
  const bramah = quotes.find((q) => q.year === '1927');
  assert.ok(bramah, 'the 1927 quotation is found');
  assert.equal(bramah.text, 'Mr Carrados was standing in the loggia of the Hotel Beverley when a not unfamiliar sound claimed his attention.');
  assert.equal(bramah.word, 'loggia');
  assert.equal(bramah.cite, 'Ernest Bramah, Max Carrados Mysteries, 1927');
});

test('the credit is the author, the work, and the year, without dates, chapters, or article titles', () => {
  const cites = parseQuotes(fixture('rara-avis-parse.json')).map((q) => q.cite);
  assert.ok(cites.includes('Mercedes Lackey, A Scandal in Battersea, 2017'), cites.join(' | '));
  assert.ok(cites.includes('Robert Potts, The Guardian, 2001'), cites.join(' | '));
  assert.ok(cites.includes('Virginia Woolf, Night and Day, 1919'), cites.join(' | '));
});

test('every quotation from a real page is usable as an example and as a gap sentence', () => {
  for (const name of ['loggia-parse.json', 'rara-avis-parse.json']) {
    const quotes = parseQuotes(fixture(name));
    assert.ok(quotes.length >= 1 && quotes.length <= 8, `${name}: ${quotes.length} quotations`);
    for (const q of quotes) {
      assert.ok(q.text.length >= 30 && q.text.length <= 300, `length of: ${q.text}`);
      assert.ok(q.text.toLowerCase().includes(q.word.toLowerCase()), `the word is in: ${q.text}`);
      assert.ok(!/\[\s*(…|\.\.\.)\s*\]/.test(q.text), `nothing is cut out of: ${q.text}`);
      assert.ok(!/[<>]|&#?\w+;/.test(q.text + q.cite), `no markup in: ${q.text} | ${q.cite}`);
      assert.ok(q.cite.length > 0 && q.cite.length <= 160, `credit: ${q.cite}`);
      assert.ok(blank(q.text, [q.word]).includes('____'));
    }
  }
});

test('quotations are in order of year, newest first', () => {
  const years = parseQuotes(fixture('rara-avis-parse.json')).map((q) => Number(q.year || 0));
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
});

test('only English quotations in the English section are taken', () => {
  const html = english(quote({ cite: '<b>1990</b>, A. Writer, <cite>A Book</cite>:', passage: 'The old <b>loggia</b> faced the square and caught the morning sun.' })
    + quote({ cite: '<b>1991</b>, B. Writer, <cite>Un Libro</cite>:', passage: 'La <b>loggia</b> era piena di gente quella mattina di mercato.', lang: 'it' }))
    + '<div class="mw-heading mw-heading2"><h2 id="Italian">Italian</h2></div>'
    + quote({ cite: '<b>1992</b>, C. Writer, <cite>Another Book</cite>:', passage: 'A <b>loggia</b> quoted under the Italian heading must not be taken at all.' });
  assert.deepEqual(parseQuotes(page(html)), [
    { text: 'The old loggia faced the square and caught the morning sun.', word: 'loggia', cite: 'A. Writer, A Book, 1990', year: '1990' },
  ]);
});

test('markup, entities, and bracketed notes in the credit are removed', () => {
  const html = english(quote({
    cite: '<span class="None" lang="und"><b>1927</b></span>, <a href="x">Ernest Bramah</a> &#91;pseudonym&#59; Ernest Brammah Smith&#93;, <cite>Max &amp; Co.</cite>, London: Publisher, <small>OCLC</small>, page 5:',
    passage: 'He said &quot;the <i><b>loggias</b></i>&quot; were&#32;cool in summer &#38; warm in winter, year after year.',
  }));
  assert.deepEqual(parseQuotes(page(html)), [
    { text: 'He said "the loggias" were cool in summer & warm in winter, year after year.', word: 'loggias', cite: 'Ernest Bramah, Max & Co., 1927', year: '1927' },
  ]);
});

test('a title that Wiktionary shortened loses its cut mark and its last full stop', () => {
  const html = english(quote({
    cite: '<b>1857</b>, Anthony Trollope, <cite>Barchester Towers. &#91;…&#93;</cite>, volume I, London:',
    passage: 'It was clear that Dr. Gwynne was not very <b>sanguine</b> as to the effects of his journey to Barchester.',
  }));
  assert.equal(parseQuotes(page(html))[0].cite, 'Anthony Trollope, Barchester Towers, 1857');
});

test('a note in brackets after the year is not taken for the author', () => {
  const html = english(quote({
    cite: '<b>1836</b> (date written), Letitia Elizabeth Landon, <cite>Lady Anne Granard</cite>, published 1842:',
    passage: 'His sunken eyes emitted a stream of <b>lambent</b> fire as he rose from the chair.',
  }));
  assert.equal(parseQuotes(page(html))[0].cite, 'Letitia Elizabeth Landon, Lady Anne Granard, 1836');
});

test('a long passage is cut to the sentence that has the word, and a sentence with text cut out is skipped', () => {
  const filler = 'It had rained for a week and the river was over the lower road by Tuesday. ';
  const long = `${filler}${filler}${filler}They ate under the <b>loggia</b> while the storm passed over the hills. ${filler}`;
  const cut = `${filler}${filler}${filler}They ate &#91;…&#93; under the <b>loggia</b> while it rained. ${filler}`;
  const html = english(quote({ cite: '<b>2001</b>, D. Writer, <cite>Long Book</cite>:', passage: long })
    + quote({ cite: '<b>2002</b>, E. Writer, <cite>Cut Book</cite>:', passage: cut }));
  const quotes = parseQuotes(page(html));
  assert.deepEqual(quotes.map((q) => q.text), ['They ate under the loggia while the storm passed over the hills.']);
});

test('a short passage, one without the word in bold, and a repeated one are skipped', () => {
  const html = english(quote({ cite: '<b>2001</b>, D. Writer, <cite>B</cite>:', passage: 'A <b>loggia</b>.' })
    + quote({ cite: '<b>2002</b>, E. Writer, <cite>C</cite>:', passage: 'A sentence long enough but with no word marked in bold anywhere.' })
    + quote({ cite: '<b>2003</b>, F. Writer, <cite>D</cite>:', passage: 'The <b>loggia</b> was the coolest place in the house at noon.' })
    + quote({ cite: '<b>2004</b>, G. Writer, <cite>E</cite>:', passage: 'The <b>loggia</b> was the coolest place in the house at noon.' }));
  assert.equal(parseQuotes(page(html)).length, 1);
});

test('a missing page, a page with no English section, and a broken answer give no quotations', () => {
  assert.deepEqual(parseQuotes({ error: { code: 'missingtitle' } }), []);
  assert.deepEqual(parseQuotes(page('<h2 id="Latin">Latin</h2>' + quote({ cite: '<b>1990</b>, A, <cite>B</cite>:', passage: 'An English-tagged <b>word</b> under a Latin heading is not taken.' }))), []);
  assert.deepEqual(parseQuotes(null), []);
  assert.deepEqual(parseQuotes({ parse: { text: 42 } }), []);
  assert.deepEqual(parseQuotes(page(english('<div class="citation-whole"><span class="cited-source">no end'))), []);
});

test('sentenceWith keeps a short passage whole and returns null when the word is not found', () => {
  assert.equal(sentenceWith('One. Two with loggia. Three.', 'loggia'), 'One. Two with loggia. Three.');
  const long = `${'Nothing here at all. '.repeat(15)}Then the Loggia appears! ${'Nothing here either. '.repeat(3)}`;
  assert.equal(sentenceWith(long, 'loggia'), 'Then the Loggia appears!');
  assert.equal(sentenceWith('x'.repeat(400), 'loggia'), null);
});

test('a line break inside a verse is kept as a slash, so the words on each side do not run together', () => {
  const html = '<h2 id="English">English</h2><div class="citation-whole"><span>1862, A. Poet, <cite>Verses</cite></span><dl><dd><span class="e-quotation" lang="en">Such-like flame<br>Shall <b>cleave</b> to me<br />for ever.</span></dd></dl></div>';
  assert.equal(parseQuotes({ parse: { text: html } })[0].text, 'Such-like flame / Shall cleave to me / for ever.');
});
