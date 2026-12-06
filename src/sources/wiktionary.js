// English Wiktionary, read as plain text through the MediaWiki API. No key. CC BY-SA 4.0.
import { normalize, distance } from '../core/text.js';
import { LANGS } from '../core/entry.js';

const API = 'https://en.wiktionary.org/w/api.php?action=query&format=json&origin=*';

/** One request for several spellings of a title. Wiktionary titles are case-sensitive. */
export const wiktionaryUrl = (titles) =>
  `${API}&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(titles.join('|'))}`;

/** A fuzzy search of page titles, used for "Did you mean". */
export const suggestUrl = (word) => `${API}&list=search&srlimit=5&srprop=&srsearch=${encodeURIComponent(`intitle:${word}~`)}`;

/** The spellings worth asking for: as typed, lower case, and with a capital first letter. */
export function titleVariants(word) {
  const lower = word.toLowerCase();
  return [...new Set([word, lower, lower.charAt(0).toUpperCase() + lower.slice(1)])];
}

const PARTS = 'Noun|Proper noun|Verb|Adjective|Adverb|Phrase|Prepositional phrase|Interjection|Preposition|Conjunction|Pronoun|Proverb|Idiom';
const tidy = (text) => text.replace(/[‎‏]/g, '').replace(/\s+/g, ' ').trim();

/** The text of one language's section of a page. */
function sectionOf(text, language) {
  const heading = `== ${language} ==`;
  const start = text.indexOf(heading);
  if (start < 0) return '';
  const rest = text.slice(start + heading.length);
  const end = rest.search(/\n== [^=]/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The origin language named first in an etymology. */
function languageIn(origin) {
  let best = null;
  for (const name of LANGS) {
    if (name === 'English' || name === 'Other') continue;
    const at = origin.search(new RegExp(`\\b${name}\\b`));
    if (at >= 0 && (!best || at < best.at)) best = { name, at };
  }
  return best ? best.name : null;
}

/**
 * Turn an extracts answer into origin, pronunciation, senses, and plural forms.
 * Uses the English section when there is one, otherwise the first language on the page.
 * Null when no asked title exists.
 */
export function parseWiktionary(json) {
  const pages = Object.values((json && json.query && json.query.pages) || {});
  const page = pages.find((p) => p.extract);
  if (!page) return null;
  const text = page.extract;
  const languages = [...text.matchAll(/^== ([^=]+) ==$/gm)].map((m) => m[1]);
  const language = languages.includes('English') ? 'English' : languages[0];
  const section = language ? sectionOf(text, language) : text;

  const etymology = section.match(/={3,4} ?Etymology[^=\n]*={3,4}\s*\n+([^\n=][^\n]*)/);
  const origin = etymology ? tidy(etymology[1]) : null;
  const ipaMatch = section.match(/IPA\(key\):\s*(\/[^/\n]+\/)/);

  const senses = [];
  const forms = [];
  const heading = new RegExp(`^={3,5} ?(${PARTS}) ?={3,5}$`, 'gm');
  for (const match of section.matchAll(heading)) {
    const body = section.slice(match.index + match[0].length).split(/\n=/)[0];
    const lines = body.split('\n').map(tidy).filter(Boolean);
    const plural = (lines[0] || '').match(/\bplural ([^)]+)\)/);
    if (plural) forms.push(...plural[1].split(/\s+or\s+|,\s*/).map((f) => f.trim()).filter(Boolean));
    // The first line repeats the head word. Lines that start with a year are quotations.
    for (const line of lines.slice(1, 5)) {
      if (/^\d{4}\b/.test(line) || line.length > 300) continue;
      senses.push({ pos: match[1].toLowerCase(), text: line, src: 'wiktionary' });
    }
  }
  return {
    title: page.title,
    language: language || null,
    origin,
    lang: origin ? languageIn(origin) : null,
    ipa: ipaMatch ? ipaMatch[1] : null,
    senses: senses.slice(0, 8),
    forms: [...new Set(forms)],
  };
}

/** The title closest to a misspelled word. Null when the word itself is a title or nothing is close. */
export function parseSuggestion(json, word) {
  const titles = ((json && json.query && json.query.search) || []).map((hit) => hit.title);
  const typed = normalize(word);
  if (!titles.length || titles.some((title) => normalize(title) === typed)) return null;
  const ranked = titles.map((title) => ({ title, d: distance(typed, normalize(title)) })).sort((a, b) => a.d - b.d);
  // One letter off for a short word, two for a word of ten letters or more. Anything further is a guess.
  const allowed = typed.replace(/[^\p{L}\p{N}]/gu, '').length >= 10 ? 2 : 1;
  return ranked[0].d <= allowed ? ranked[0].title : null;
}
