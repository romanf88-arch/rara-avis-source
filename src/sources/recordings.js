// Recorded pronunciations: the audio files on a word's English Wiktionary page. No key.
// The files are on Wikimedia Commons, each with its own speaker and license, shown with the recording.
//
// Why recordings come before the device's voice: an iPhone in silent mode mutes the built-in voice of a
// web page, and a page cannot change that. It does not mute an audio file. A recording is also a person
// saying the word, where the built-in voice guesses.

import { normalize } from '../core/text.js';
import { isListedWaiting } from '../core/entry.js';

const API = 'https://en.wiktionary.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1';

/** One request: every file used on the pages with these titles, with its formats, author, and license. */
export const recordingsUrl = (titles) =>
  `${API}&titles=${encodeURIComponent(titles.join('|'))}&generator=images&gimlimit=max&prop=videoinfo&viprop=url%7Cmime%7Cderivatives%7Cextmetadata`;

const plainText = (html) =>
  String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;|&gt;/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a file name says. English recordings are named in two ways:
 *   "en-us-happy.ogg"                    accent, then the word
 *   "LL-Q1860 (eng)-Vealhurl-loggia.wav" Lingua Libre: language, speaker, then the word
 * Returns { rank, rest, libre } or null for a file in another language. A lower rank is preferred.
 */
function readName(title) {
  const name = String(title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ');
  const accent = name.match(/^en-(us|uk|gb|au|ca|nz|ie|in|za)-(.+)$/i);
  if (accent) return { rank: accent[1].toLowerCase() === 'us' ? 0 : 2, rest: accent[2], libre: false };
  const libre = name.match(/^LL-Q1860 \(eng\)-(.+)$/);
  if (libre) return { rank: 1, rest: libre[1], libre: true };
  return null;
}

/**
 * How well a file name fits a form: 0 when it is named for exactly that word, 1 when the word is followed
 * by a number ("loggia2", a second take), null when it is a recording of something else.
 */
function fit(name, form) {
  const rest = normalize(name.rest);
  if (!name.libre) return rest === form ? 0 : null;
  if (rest.endsWith(`-${form}`)) return 0;
  if (/\d$/.test(rest) && rest.slice(0, -1).endsWith(`-${form}`)) return 1;
  return null;
}

/** The address a phone can play: the mp3 form, or the file itself when it is an mp3 or a wav. */
function playable(info) {
  const mp3 = (info.derivatives || []).find((item) => item && typeof item.src === 'string' && String(item.type || '').startsWith('audio/mpeg'));
  if (mp3) return mp3.src;
  if (/^audio\/(mpeg|mp3|wav|x-wav|wave)$/.test(info.mime || '') && typeof info.url === 'string') return info.url.split('?')[0];
  return null;
}

/**
 * The best English recording of one of the forms, or null: { url, credit, license, page }.
 * A file counts only when it is named for the word itself, so a recording of another word on the same
 * page is never used. A United States recording comes first, then Lingua Libre, then other accents.
 */
export function parseRecordings(json, forms) {
  const pages = (json && json.query && Array.isArray(json.query.pages)) ? json.query.pages : [];
  const wanted = (forms || []).map(normalize).filter(Boolean);
  const found = [];
  pages.forEach((page, order) => {
    const info = (page.videoinfo || [])[0];
    const name = readName(page.title);
    if (!info || !name) return;
    let match = null;
    for (const form of wanted) {
      const exact = fit(name, form);
      if (exact !== null && (!match || exact < match.exact)) match = { exact, form };
    }
    if (!match) return;
    const url = playable(info);
    if (!url) return;
    const meta = info.extmetadata || {};
    const value = (key) => plainText(meta[key] && meta[key].value);
    // A Lingua Libre name holds the speaker between the language and the word.
    const speaker = name.libre ? name.rest.slice(0, name.rest.length - match.form.length - 1 - match.exact).trim() : '';
    found.push({
      rank: name.rank,
      exact: match.exact,
      order,
      recording: {
        url,
        credit: (speaker || value('Artist')).slice(0, 80) || 'Unknown author',
        license: value('LicenseShortName') || 'See the file page',
        page: info.descriptionurl || '',
      },
    });
  });
  found.sort((a, b) => a.rank - b.rank || a.exact - b.exact || a.order - b.order);
  return found.length ? found[0].recording : null;
}

/** Has this entry never been checked for a recording? An entry is checked once. */
export function needsRecording(entry) {
  // A listed word waiting for its lookup gets its recording from the lookup.
  if (isListedWaiting(entry)) return false;
  const say = (entry && entry.say) || {};
  return !say.audio && !say.audioChecked;
}

/** A copy of the entry with the recording on it, or with only the date of the check when none was found. */
export function withRecording(entry, found, now) {
  const say = { respell: '', ipa: '', audio: null, audioSrc: null, ...(entry.say || {}) };
  if (found) {
    say.audio = found.url;
    say.audioSrc = 'commons';
    say.audioCredit = found.credit;
    say.audioLicense = found.license;
    say.audioPage = found.page;
  }
  say.audioChecked = now.toISOString();
  return { ...entry, say };
}
