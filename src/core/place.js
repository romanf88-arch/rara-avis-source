// The place game's points, prices, upkeep, and the replay that works out the balance. No DOM.
//
// Points are worked out, never counted: the balance, and which things are worn, come from replaying the
// day records and the purchase events in time order. Both devices hold the same records, so both show
// the same place. Design: docs/superpowers/specs/2026-12-05-rara-avis-place-game-design.md.
import { dayKey, dayBefore, isDone } from './calendar.js';
import { isKnown } from './entry.js';

// Starting values from the design. The simulation (tests/place-sim.test.mjs) sets the final ones.
export const WORD_POINTS = [0, 1, 2, 3, 5, 8];
export const MINUTE_POINTS = 10;
export const RISE = 1.01;
// A thing's price class sets its price: classes 1 to 5 cost 1, 2, 3, 5, and 8 times the base price.
export const CLASS_FACTOR = [0, 1, 2, 3, 5, 8];
export const UPKEEP_RATE = 0.006;
export const RESTORE_RATE = 0.01;

// bought: places for things he buys. words: places for things from his words.
// base: the price of a thing of weight 1 in this stage. open: the price to open this stage.
// The four homes come first; moving to the next one is the `open` of that stage. Then the street, town,
// and city. For the homes, `bought` is the simulation's estimate of new things per home: a home is full
// when Build has nothing left to offer in it (place-layout.js).
export const STAGES = [
  { name: 'room', label: 'Your room', bought: 11, words: 0, base: 45, open: 0 },
  { name: 'apartment', label: 'Your apartment', bought: 12, words: 0, base: 170, open: 1000 },
  { name: 'apartment-large', label: 'Your large apartment', bought: 9, words: 0, base: 760, open: 5000 },
  { name: 'house', label: 'Your house', bought: 13, words: 0, base: 2200, open: 16000 },
  { name: 'street', label: 'Your street', bought: 18, words: 12, base: 3000, open: 30000 },
  { name: 'town', label: 'Your town', bought: 90, words: 200, base: 1550, open: 20000 },
  { name: 'city', label: 'Your city', bought: 140, words: 400, base: 1250, open: 30000 },
];
// Each district past the city costs more to open than the one before it.
export const DISTRICT = { bought: 60, words: 200, base: 3500, open: 150000, grow: 1.25 };

/** The stage at an index, or past the city, a district. */
export function stageInfo(index) {
  if (index < STAGES.length) return STAGES[index];
  const n = index - STAGES.length;
  return { name: 'district', label: 'Your city', bought: DISTRICT.bought, words: DISTRICT.words, base: DISTRICT.base, open: Math.round(DISTRICT.open * DISTRICT.grow ** n) };
}

const overdue = (entry, now) => !entry.retired && Boolean(entry.due) && dayKey(new Date(entry.due)) < dayKey(now);

/** The points his words earn on a day he studies: by level, 8 for a known word, nothing for a word due before today. */
export function wordPoints(entries, now) {
  let sum = 0;
  for (const entry of entries) {
    if (overdue(entry, now)) continue;
    if (entry.retired || isKnown(entry)) sum += WORD_POINTS[5];
    else sum += WORD_POINTS[entry.level >= 1 ? Math.min(4, entry.level) : 0];
  }
  return sum;
}

/** The points for the minutes studied on a day, up to twice the daily minutes. */
export function studyPoints(day, dailyMinutes) {
  if (!day) return 0;
  return MINUTE_POINTS * Math.min(Math.floor((day.seconds || 0) / 60), 2 * dailyMinutes);
}

// A day counts with the goal it was studied under. A day from before the game has none stored, and the
// caller says which goal to use for it.
const goalOf = (day, fallbackSec) => (day && typeof day.goal === 'number' ? day.goal : fallbackSec);
const counts = (day, goalSec) => isDone(day, goalOf(day, goalSec)) || Boolean(day && day.repaired);

/** The run of days that count, ending at the day `key`. 0 when that day does not count. */
export function runAt(days, key, goalSec) {
  let run = 0;
  let at = key;
  while (counts(days[at], goalSec)) {
    run += 1;
    at = dayBefore(at);
  }
  return run;
}

/** The daily goal for days stored before the game, which have none of their own. */
export const LEGACY_DAILY_MINUTES = 10;

/** A day's points are multiplied by 1 plus a tenth of the run, up to double. */
export function multiplier(run) {
  return 1 + Math.min(run, 10) / 10;
}

/**
 * What one day earned. A day that counts (finished, or half the daily minutes) earns its minutes and its
 * word points, times its run. A shorter day earns its minutes only. A missed or repaired day earns nothing.
 */
export function dayEarnings(days, key, dailyMinutes, knownRun) {
  const day = days[key];
  if (!day) return 0;
  const goal = goalOf(day, dailyMinutes * 60);
  const done = isDone(day, goal);
  const words = done && typeof day.words === 'number' ? day.words : 0;
  // The replay passes the run it has counted while walking forward, which saves walking back each day.
  const run = done ? knownRun ?? runAt(days, key, dailyMinutes * 60) : 0;
  return Math.round((studyPoints(day, goal / 60) + words) * multiplier(run));
}

/** The price of a thing of a price class (1 to 5): dearer by RISE for each thing already bought in the stage. */
export function priceOf(stageIndex, cls, boughtInStage) {
  return Math.round(stageInfo(stageIndex).base * CLASS_FACTOR[cls] * RISE ** boughtInStage);
}

/** What a bought thing costs each day to keep up. */
export function upkeepOf(price) {
  return Math.max(1, Math.round(price * UPKEEP_RATE));
}

/** What it costs to restore a worn thing. */
export function restorePriceOf(price) {
  return Math.max(1, Math.round(price * RESTORE_RATE));
}

// A purchase must leave this many days of upkeep, so spending after a session never makes things wear
// out that night. Missing more days than this is what wears them.
export const RESERVE_DAYS = 2;

/** What everything in good repair costs each day. */
export function dailyUpkeep(things) {
  return things.reduce((sum, thing) => sum + (thing.worn || thing.packed ? 0 : upkeepOf(thing.price)), 0);
}

/** The points still needed before spending `price` leaves RESERVE_DAYS of upkeep, counting `addedUpkeep`. 0 when it can be spent. */
export function shortfall({ balance, things }, price, addedUpkeep = 0) {
  return Math.max(0, price + RESERVE_DAYS * (dailyUpkeep(things) + addedUpkeep) - balance);
}

/** Can `price` be spent now? */
export function affordable(state, price, addedUpkeep = 0) {
  return shortfall(state, price, addedUpkeep) === 0;
}

const dayAfter = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
};

const byTime = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Replay every day from the first record to today: the day's points, then its purchases, restorings, and
 * openings in time order, then (for each day before today) its upkeep. When the balance cannot cover a
 * day's upkeep, things wear out, newest first, until the rest can be paid. Worn things cost no upkeep, and
 * neither do packed things: `packedOf(things, stage)` names the things with no spot in that stage's home
 * (src/core/place-layout.js), and a packed thing never wears.
 * events: { id, kind: 'buy' | 'restore' | 'open', at, price, item?, of?, stage? }.
 * Returns { balance, stage, boughtInStage, things: [{ id, item, stage, price, at, worn, packed }], today }.
 */
export function replayPlace({ days = {}, events = [], dailyMinutes, now, packedOf = null }) {
  const todayKey = dayKey(now);
  const sorted = [...events].sort(byTime);
  const onDay = new Map();
  for (const event of sorted) {
    const key = dayKey(new Date(event.at));
    if (!onDay.has(key)) onDay.set(key, []);
    onDay.get(key).push(event);
  }
  const keys = [...Object.keys(days), ...onDay.keys()].filter((key) => key <= todayKey).sort();
  let balance = 0;
  let stage = 0;
  let boughtInStage = 0;
  let today = 0;
  const things = [];
  const byId = new Map();

  const markPacked = () => {
    if (!packedOf || !things.length) return;
    const packed = packedOf(things, stage);
    for (const thing of things) thing.packed = packed.has(thing.id);
  };
  const goal = dailyMinutes * 60;
  let run = 0;
  for (let key = keys[0]; key && key <= todayKey; key = dayAfter(key)) {
    run = counts(days[key], goal) ? run + 1 : 0;
    const earned = dayEarnings(days, key, dailyMinutes, run);
    balance += earned;
    if (key === todayKey) today = earned;
    for (const event of onDay.get(key) || []) {
      if (event.kind === 'buy') {
        const thing = { id: event.id, item: event.item, stage, price: event.price, at: event.at, worn: false };
        things.push(thing);
        byId.set(thing.id, thing);
        boughtInStage += 1;
        balance -= event.price;
      } else if (event.kind === 'open') {
        // Two devices may both move to the same home. Only the first move counts.
        if (event.stage <= stage) continue;
        stage = event.stage;
        boughtInStage = 0;
        balance -= event.price;
      } else if (event.kind === 'restore') {
        // Another device may have restored the same thing already. Only the first restoring costs.
        const thing = byId.get(event.of);
        if (thing && thing.worn) {
          thing.worn = false;
          balance -= event.price;
        }
      }
    }
    markPacked();
    if (key === todayKey) break;
    let upkeep = dailyUpkeep(things);
    const can = Math.max(balance, 0);
    for (let i = things.length - 1; i >= 0 && upkeep > can; i -= 1) {
      if (things[i].worn || things[i].packed) continue;
      things[i].worn = true;
      upkeep -= upkeepOf(things[i].price);
    }
    balance -= upkeep;
  }
  return { balance: Math.max(0, balance), stage, boughtInStage, things, today };
}
