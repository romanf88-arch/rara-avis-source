// Choosing the picture for a word by looking at the candidates. No DOM, no Firebase.
//
// The app used to take the first result of a text search, and nothing checked what it showed. A search for "bower"
// finds Bower Church, in a village called Bower. Now several searches and the picture of the
// Wikipedia article give up to eight candidates, and Gemini looks at all of them: it picks the one that shows the
// meaning, or says that none does. It also says where in the picture to look, so a square tile keeps that part.
// No picture is better than a wrong one: when two rounds of searches show nothing that fits, the word has none.
import { PICTURE_PART, PICTURE_RULES, readPictureHint } from './entry.js';
import { isLeftAlone } from '../core/entry.js';
import { pictureSrc } from '../core/picture.js';

/** Raise this when the rules change, and every word's picture is looked at again (needsPicture). */
export const PICTURES_VERSION = 1;
const MAX_TRIES = 3;
const ROUNDS = 2;
const MOST = 8;

const text = { type: 'string' };
const integer = { type: 'integer' };
const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const hisOwn = (picture) => Boolean(picture && (picture.picked || picture.src === 'you'));

/** Does this word still need its picture chosen by looking? Its meaning has to be written first. */
export function needsPicture(entry) {
  if (!entry || !entry.made || entry.made.by === 'free' || isLeftAlone(entry)) return false;
  if (!(entry.sense && entry.sense.text) || hisOwn(entry.picture)) return false;
  const mark = entry.looked || {};
  return (mark.v || 0) < PICTURES_VERSION && (mark.tries || 0) < MAX_TRIES;
}

const about = (entry) => [`Word: ${entry.head}`, entry.pos ? `Part of speech: ${entry.pos}` : '', `Meaning: ${cut(entry.sense.text, 400)}`].filter(Boolean);

/** Ask for search phrases: for an older entry that has none, and when the first ones found nothing that fits. */
export function hintRequest(entry, { tried = [] } = {}) {
  return {
    system: 'You find pictures for one reader\'s personal dictionary. Write in plain, exact words. Answer with the JSON object only.',
    user: [
      ...about(entry),
      `Write these parts: ${PICTURE_RULES}`,
      tried.length ? `These searches found no picture that shows the word in this meaning, so give different ones, and choose something easier to find that still shows the meaning: ${tried.map((phrase) => `"${phrase}"`).join(', ')}.` : '',
    ].filter(Boolean).join('\n'),
    schema: PICTURE_PART,
  };
}

/** Show Gemini `count` pictures and ask which one shows the word. The pictures go beside this text, in order. */
export function lookRequest(entry, count) {
  return {
    system: 'You choose the picture for a word in an illustrated dictionary. You look at each picture itself, not at its name. Write in plain, exact words. Answer with the JSON object only.',
    user: [
      ...about(entry),
      `You are given ${count} pictures, numbered in order.`,
      'best: the number of the one picture that best shows this meaning to a reader who does not know the word. The thing itself, or something that plainly has the quality, is large, clear, and easy to find in it. A clean labeled drawing counts. Give 0 if none of them shows it.',
      'A picture does not count because of its name: a village, a building, a person, or a company that is only called by the word does not show the meaning. A page of text, a book cover, a map, or a logo does not count either, unless the word names such a thing.',
      'others: the numbers of the other pictures that also show this meaning, best first. The list may be empty.',
      'seen: what the best picture shows, in under 20 words, as a description for a reader who cannot see it.',
      'link: one full sentence, shown to the reader under the picture, that says what in it makes it an example of the word, such as "The yellow flowers all reach the same height, which makes the cluster a corymb." Do not say where in the picture it is, and do not write "the picture shows".',
      'x and y: the middle of that part in the best picture, as whole numbers from 0 to 100. x counts from the left edge and y counts from the top edge.',
    ].join('\n'),
    schema: {
      type: 'object',
      properties: { best: integer, others: { type: 'array', items: integer }, seen: text, link: text, x: integer, y: integer },
      required: ['best', 'others', 'seen', 'link', 'x', 'y'],
    },
  };
}

const whole = (value) => (typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value);

/** Gemini's choice, or null when the answer does not say which picture is best. */
export function readLook(out, count) {
  const best = out && typeof out === 'object' ? whole(out.best) : null;
  if (!Number.isInteger(best)) return null;
  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= count;
  const chosen = valid(best) ? best : 0;
  const [x, y] = [whole(out.x), whole(out.y)];
  const within = (n) => Math.min(100, Math.max(0, n));
  return {
    best: chosen,
    others: chosen ? [...new Set((Array.isArray(out.others) ? out.others : []).map(whole))].filter((n) => valid(n) && n !== chosen) : [],
    seen: typeof out.seen === 'string' ? cut(out.seen, 200) : '',
    link: typeof out.link === 'string' ? cut(out.link, 240) : '',
    focus: chosen && Number.isInteger(x) && Number.isInteger(y) ? { x: within(x), y: within(y) } : null,
  };
}

/** The first of each list, then the second of each, and so on, so one search cannot fill all the places. */
function inTurn(lists) {
  const out = [];
  for (let i = 0; i < Math.max(0, ...lists.map((list) => list.length)); i += 1) {
    for (const list of lists) if (list[i]) out.push(list[i]);
  }
  return out;
}

/**
 * Choose the picture for one entry and put it in. Returns { entry, done, failed }, as complete() in fill.js does.
 *   findPictures(phrase): picture candidates from a search. It throws when the search is refused.
 *   findArticlePicture(title): the lead picture of a Wikipedia article, or null.
 *   loadImage(address): { mimeType, data } for Gemini to look at, or null when it does not load.
 */
export async function choosePicture(entry, { ask, findPictures, findArticlePicture, loadImage, latest, now = () => new Date() }) {
  const unchanged = { entry, done: false, failed: true };
  // Kept as text: the edit form changes the saved entry itself, so `entry` may have his new meaning by the end.
  const meaning = entry.sense.text;
  let hint = entry.pictureHint && (entry.pictureHint.searches || []).length ? entry.pictureHint : null;
  let seen = []; // every candidate so far, in the order shown
  const tried = [];
  let chosen = null;
  let unreadable = false;
  let missed = false; // some searches or pictures were refused, so "none fits" would say too much
  try {
    for (let round = 0; round < ROUNDS && !chosen; round += 1) {
      if (!hint) hint = readPictureHint(await ask('picture', hintRequest(entry, { tried })));
      if (!hint || !hint.searches.length) {
        unreadable = !seen.length;
        break;
      }
      let refused = 0;
      const lists = [];
      if (hint.article && findArticlePicture) {
        const lead = await findArticlePicture(hint.article).catch(() => null);
        lists.push(lead ? [lead] : []);
      }
      for (const phrase of hint.searches) {
        try {
          lists.push(await findPictures(phrase));
        } catch {
          refused += 1;
        }
      }
      tried.push(...hint.searches);
      if (refused) missed = true;
      const fresh = inTurn(lists)
        .filter((picture, i, all) => all.findIndex((other) => other.page === picture.page) === i && !seen.some((other) => other.page === picture.page))
        .slice(0, MOST);
      // Wikimedia refused the searches, so nothing is known about the pictures. Try again another time.
      if (!fresh.length && refused) return unchanged;
      const shown = [];
      const images = [];
      for (const picture of fresh) {
        const image = await loadImage(pictureSrc(picture, 'small'));
        if (!image) {
          missed = true;
          continue;
        }
        shown.push(picture);
        images.push(image);
      }
      if (fresh.length && !shown.length) return unchanged;
      seen = [...seen, ...shown];
      if (shown.length) {
        const look = readLook(await ask('picture', { ...lookRequest(entry, shown.length), images }), shown.length);
        if (!look) {
          unreadable = true;
          break;
        }
        if (look.best) chosen = { look, hint, shown };
      }
      if (!chosen && round + 1 < ROUNDS) hint = null;
    }
  } catch {
    return unchanged;
  }

  const base = latest ? await latest(entry.id) : entry;
  if (!base) return { entry: null, done: false, failed: false };
  // A picture he chose meanwhile stays, and a picture for a meaning he changed meanwhile is of no use.
  if (hisOwn(base.picture) || !base.sense || base.sense.text !== meaning) return { entry: base, done: false, failed: false };
  if (unreadable || (!chosen && missed)) {
    const mark = base.looked || {};
    return { entry: { ...base, looked: { ...mark, v: mark.v || 0, tries: (mark.tries || 0) + 1 } }, done: false, failed: false };
  }
  const looked = { v: PICTURES_VERSION, at: now().toISOString() };
  const plain = (picture) => ({ ...picture, alt: `A picture for ${base.head}` });
  if (!chosen) return { entry: { ...base, picture: null, pictureChoices: seen.slice(0, MOST).map(plain), looked }, done: true, failed: false };
  const { look, shown } = chosen;
  const picture = { ...shown[look.best - 1], alt: look.seen || `A picture for ${base.head}`, link: look.link, focus: look.focus };
  const others = look.others.map((n) => shown[n - 1]);
  const rest = [...shown, ...seen].filter((item, i, all) => all.findIndex((other) => other.page === item.page) === i && item.page !== picture.page && !others.includes(item));
  return {
    entry: { ...base, picture, pictureChoices: [picture, ...[...others, ...rest].map(plain)].slice(0, MOST), pictureHint: chosen.hint, looked },
    done: true, failed: false,
  };
}
