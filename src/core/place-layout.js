// Where things go in the place, what Build offers, and which words have become things. No DOM.
// Everything here is worked out from the purchases and the words, with a fixed seed, so two devices
// with the same data arrange the same place without storing any positions.
import { isKnown, isListedWaiting } from './entry.js';
import { dayKey } from './calendar.js';
import { stageInfo, priceOf, restorePriceOf } from './place.js';

const MAX_OFFER = 6;

/** A seeded order (mulberry32): the same list and seed give the same order on every device. */
export function shuffle(list, seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const byAt = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

/**
 * Place everything he has bought, in any home, in the current home. Each thing takes the first free spot of
 * its kind in the home's own order (the spots are listed in a designed order). Small things (`top`) stand
 * on furniture that holds them first, then on the home's own top spots, so they are placed after the rest.
 * A thing with no free spot is packed for the next home. Things from words fill the windowsills, then the
 * word spots of furniture that holds words, oldest first; the rest wait.
 * Returns { placed: [{ key, item, spot, holder, worn, faded, why, entryId }], packed, waiting, reader }.
 * A held spot's id is `<holder key>#t<n>` (things) or `<holder key>#w<n>` (words).
 */
export function layoutHome({ things, wordThings, home, catalog }) {
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const taken = new Set();
  const placed = [];
  const packed = [];
  const heldTops = [];
  const heldWords = [];
  const free = (kind) => home.spots.find((spot) => spot.kind === kind && !taken.has(spot.id));
  const ordered = [...things].sort(byAt);
  const put = (thing, spot, holder) => {
    const p = { key: `buy:${thing.id}`, item: thing.item, spot, holder: holder || null, worn: Boolean(thing.worn), faded: false, why: null, entryId: null };
    placed.push(p);
    const item = items.get(thing.item) || {};
    const holds = item.holds || [];
    // A building on the street holds street-sized words (`wordSize: 'large'`); furniture holds tabletop ones.
    holds.forEach((hold, i) => (hold.kind === 'top' ? heldTops : heldWords).push({ id: `${p.key}#${hold.kind === 'top' ? 't' : 'w'}${holds.slice(0, i + 1).filter((h) => h.kind === hold.kind).length}`, holder: p.key, large: item.wordSize === 'large' }));
  };
  for (const thing of ordered) {
    const kind = (items.get(thing.item) || {}).fits;
    if (kind === 'top') continue;
    const spot = free(kind);
    if (!spot) {
      packed.push(thing.id);
      continue;
    }
    taken.add(spot.id);
    put(thing, spot.id);
  }
  for (const thing of ordered) {
    if ((items.get(thing.item) || {}).fits !== 'top') continue;
    const held = heldTops.find((h) => !taken.has(h.id));
    const spot = held || free('top');
    if (!spot) {
      packed.push(thing.id);
      continue;
    }
    taken.add(spot.id);
    put(thing, spot.id, held ? held.holder : null);
  }
  // Each word takes the first free word spot of its size: a street-sized thing (`monument`) stands at the
  // foot of a building, any other on a windowsill or on furniture.
  const wordSpots = [...home.wordSpots.map((spot) => ({ id: spot.id, holder: null, large: false })), ...heldWords];
  const usedWords = new Set();
  const left = [];
  const place = (word, spot, item) => {
    usedWords.add(spot.id);
    placed.push({ key: `word:${word.entryId}`, item, spot: spot.id, holder: spot.holder, worn: false, faded: Boolean(word.faded), why: word.why || null, entryId: word.entryId });
  };
  [...wordThings].sort((x, y) => byAt(x, y) || (x.entryId < y.entryId ? -1 : 1)).forEach((word) => {
    const large = (items.get(word.item) || {}).fits === 'monument';
    const spot = wordSpots.find((s) => !usedWords.has(s.id) && s.large === large);
    if (spot) place(word, spot, word.item);
    else left.push(word);
  });
  // On the street, a tabletop word with no small spot left (the house was full when he moved) stands at a
  // building as a street-sized thing, because a tabletop thing would be too small to see there: one of the
  // same topic when there is one, otherwise one picked by the word, the same on every device.
  const monuments = catalog.items.filter((item) => item.fits === 'monument');
  const waiting = [];
  for (const word of left) {
    const small = (items.get(word.item) || {}).fits !== 'monument';
    const spot = small && monuments.length && wordSpots.find((s) => !usedWords.has(s.id) && s.large);
    if (!spot) {
      waiting.push(word.entryId);
      continue;
    }
    const topic = (items.get(word.item) || {}).topic;
    const sameTopic = monuments.filter((m) => topic && m.topic === topic);
    const pool = sameTopic.length ? sameTopic : monuments;
    place(word, spot, pool[[...word.entryId].reduce((sum, c) => sum + c.charCodeAt(0), 0) % pool.length].id);
  }
  const reader = placed.some((p) => (items.get(p.item) || {}).fits === 'chair' && !p.entryId) ? 'chair' : 'floor';
  return { placed, packed, waiting, reader };
}

const known = (entry) => Boolean(entry.retired) || isKnown(entry);
const overdue = (entry, now) => !entry.retired && Boolean(entry.due) && dayKey(new Date(entry.due)) < dayKey(now);

/**
 * The things from his words, oldest first. A word that was deleted takes its thing with it. A thing fades
 * while its word is below known or due before today.
 */
export function wordThings({ entries, words, now }) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return Object.entries(words || {})
    .filter(([id]) => byId.has(id) && !isListedWaiting(byId.get(id)))
    .map(([entryId, { item, at }]) => {
      const entry = byId.get(entryId);
      const why = !known(entry) ? 'learning' : overdue(entry, now) ? 'due' : null;
      return { entryId, item, at, faded: Boolean(why), why };
    })
    .sort((a, b) => byAt(a, b) || (a.entryId < b.entryId ? -1 : 1));
}

/** Words he knows (level 5 or "I know this") that have no thing yet, oldest saved first. */
export function knownWaiting(entries, words) {
  return entries
    .filter((entry) => known(entry) && !isListedWaiting(entry) && !(words && words[entry.id]))
    .sort((a, b) => ((a.savedAt || '9') < (b.savedAt || '9') ? -1 : (a.savedAt || '9') > (b.savedAt || '9') ? 1 : a.id < b.id ? -1 : 1));
}

/**
 * What Build offers now. While anything is worn: only restoring, cheapest first. Otherwise: up to six things
 * that can be bought in this home (or an earlier one), that he does not own, and that have a free spot of
 * their kind; the basics (`first`) come first, then the things new in this home (after a move), then a
 * seeded mix of prices. When nothing more fits, the
 * next home is offered at its price (`ready` once its picture ships).
 * Returns { restore: [{ of, item, price }], buy: [{ item, price }], open: { stage, price, ready } | null }.
 */
export function offerFor({ replay, catalog, home, stagesReady }) {
  const worn = replay.things.filter((thing) => thing.worn);
  if (worn.length) {
    const restore = worn
      .map((thing) => ({ of: thing.id, item: thing.item, price: restorePriceOf(thing.price), at: thing.at }))
      .sort((a, b) => a.price - b.price || byAt(a, b))
      .map(({ of, item, price }) => ({ of, item, price }));
    return { restore, buy: [], open: null };
  }
  const stage = replay.stage;
  const layout = layoutHome({ things: replay.things, wordThings: [], home, catalog });
  const used = new Set(layout.placed.map((p) => p.spot));
  const freeKinds = new Set(home.spots.filter((spot) => !used.has(spot.id)).map((spot) => spot.kind));
  // A free spot on furniture he owns also takes a small thing.
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const heldTops = layout.placed.reduce((sum, p) => sum + ((items.get(p.item) || {}).holds || []).filter((h) => h.kind === 'top').length, 0);
  const usedHeld = layout.placed.filter((p) => p.holder && !p.entryId).length;
  if (heldTops > usedHeld) freeKinds.add('top');
  const owned = new Set(replay.things.map((thing) => thing.item));
  const candidates = catalog.items.filter((item) => item.kind === 'thing' && (item.from ?? 0) <= stage && !owned.has(item.id) && freeKinds.has(item.fits));
  if (!candidates.length) {
    return { restore: [], buy: [], open: { stage: stage + 1, price: stageInfo(stage + 1).open, ready: stagesReady.includes(stage + 1) } };
  }
  const first = candidates.filter((item) => item.first);
  const isNew = (item) => stage > 0 && (item.from ?? 0) === stage;
  const fresh = shuffle(candidates.filter((item) => !item.first && isNew(item)), home.seed + replay.things.length);
  const rest = shuffle(candidates.filter((item) => !item.first && !isNew(item)), home.seed + replay.things.length);
  const buy = [...first, ...fresh, ...rest].slice(0, MAX_OFFER).map((item) => ({ item: item.id, price: priceOf(stage, item.cls, replay.boughtInStage) }));
  return { restore: [], buy, open: null };
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n, one, many) => `${n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : n} ${n === 1 ? one : many}`;
const joined = (parts) => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);

/**
 * One sentence about the place, for screen readers and as a summary under the picture. It names up to
 * three bought things, counts the rest and the things from words, and says when things are worn,
 * without a number (no count of neglected things is shown anywhere).
 */
export function placeSummary({ stageLabel, bought, wordCount, worn }) {
  const where = stageLabel.toLowerCase();
  if (!bought.length && !wordCount) return `${stageLabel} is empty. Build to add the first thing.`;
  const parts = bought.slice(0, 3);
  if (bought.length > 3) parts.push(count(bought.length - 3, 'other thing', 'other things'));
  if (wordCount) parts.push(count(wordCount, 'thing from your words', 'things from your words'));
  return `${stageLabel} has ${joined(parts)}.${worn ? ` Some things in ${where} are worn.` : ''}`;
}

/** The line on the session end screen. */
export function earnedLine(n) {
  return `You have earned ${n.toLocaleString('en-US')} ${n === 1 ? 'point' : 'points'} today.`;
}

/**
 * The line under Look closer when words wait for a place: the furniture for words he can buy in this home,
 * does not own yet, and has a free spot for (`free`: the kinds with a free spot), or the next home when
 * there is none.
 */
export function roomForWords({ catalog, stage, owned, free }) {
  const have = new Set(owned);
  // From the street on, new words are street-sized and wait for buildings; before it, for furniture.
  const street = stage >= 4;
  const names = catalog.items
    .filter((item) => item.kind === 'thing' && (item.holds || []).some((hold) => hold.kind === 'word') && (item.wordSize === 'large') === street && (item.from ?? 0) <= stage && !have.has(item.id) && free.has(item.fits))
    .map((item) => item.name);
  if (!names.length) return street ? 'More words wait for a place. The town will have room for them.' : 'More words wait for a place. A bigger home will have room for them.';
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
  return `More words wait for a place. ${list.charAt(0).toUpperCase()}${list.slice(1)} would give them room.`;
}

/** Why a thing from a word is faded: its word is due for review, or below known. */
export function fadedNote(why) {
  if (why === 'due') return 'Faded until you review it.';
  if (why === 'learning') return 'Faded until you know it again.';
  return '';
}
