// A year of study, to set the place game's numbers. Used by tests/place-sim.test.mjs.
//
// The model (my call, in the ledger): 30 of his own words at levels 1 to 3 and 977 listed words at level 0.
// Each study day: due words first, oldest due first, then 5 new words, at most 40 answers, each right
// with a chance of 0.85, scheduled by the app's own scheduler and levels. After each study day a buyer
// restores the cheapest worn thing while it can, then buys the cheapest offered thing while it can, then
// opens the next stage when that is all that is left. Stages past the room use made-up things whose
// price classes go 1, 2, 1, 3, 2, 4, 1, 5 in turn. A missed day has no record and no buying.
import { firstCard, review } from '../src/core/schedule.js';
import { nextLevel } from '../src/core/levels.js';
import { dayKey } from '../src/core/calendar.js';
import { wordPoints, replayPlace, priceOf, stageInfo, restorePriceOf, upkeepOf, affordable } from '../src/core/place.js';

const ADJUST = { startLevel: 1, needTwo: false };
// Price classes of the made-up things bought in the simulation, in turn.
const WEIGHTS = [1, 2, 1, 3, 2, 4, 1, 5];

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate({ days = 365, missed = () => false, seed = 7, answers = 40, fresh = 5, right = 0.85, dailyMinutes = 10 } = {}) {
  const chance = random(seed);
  const at = (i, h = 20) => new Date(2026, 11, 7 + i, h);
  const entries = [];
  for (let i = 0; i < 30; i += 1) {
    const r = review(firstCard(at(-1)), 'good', at(-1));
    entries.push({ id: `own${i}`, level: 1 + (i % 3), upStreak: 0, card: r.card, due: r.due.toISOString(), retired: false });
  }
  for (let i = 0; i < 977; i += 1) entries.push({ id: `list${i}`, from: 'list', level: 0, upStreak: 0, card: null, due: null, retired: false });

  const answer = (entry, ok, now) => {
    const r = review(entry.card, ok ? 'good' : 'again', now);
    const next = nextLevel(entry, ok, ADJUST);
    Object.assign(entry, { level: next.level, upStreak: next.upStreak, card: r.card, due: r.due.toISOString() });
  };

  const record = {};
  const events = [];
  let n = 0;
  const id = () => `e${String((n += 1)).padStart(6, '0')}`;
  const out = { fullByDay: [], opened: [], purchaseDays: 0, studyDays: 0, restoreSpans: [], firstRestore: [], boughtByDay: [], earnedByDay: [], upkeepByDay: [] };
  let wornFor = null; // study days since things wore out
  let restoredOnce = false;

  for (let i = 0; i < days; i += 1) {
    out.boughtByDay[i] = 0;
    if (missed(i)) continue;
    const now = at(i);
    out.studyDays += 1;
    let budget = answers;
    const due = entries.filter((e) => e.level >= 1 && e.due && new Date(e.due) <= now).sort((a, b) => (a.due < b.due ? -1 : 1));
    for (const entry of due) {
      if (!budget) break;
      budget -= 1;
      answer(entry, chance() < right, now);
    }
    for (const entry of entries.filter((e) => !(e.level >= 1)).slice(0, Math.min(fresh, budget))) {
      budget -= 1;
      const r = review(firstCard(now), 'good', now);
      Object.assign(entry, { level: nextLevel(entry, true, ADJUST).level, card: r.card, due: r.due.toISOString() });
    }
    record[dayKey(now)] = { seconds: dailyMinutes * 60, finished: true, repaired: false, words: wordPoints(entries, now) };

    const when = at(i, 21);
    const replay = replayPlace({ days: record, events, dailyMinutes, now: when });
    out.earnedByDay[i] = replay.today;
    const state = { balance: replay.balance, things: replay.things.map((t) => ({ ...t })) };
    let { stage, boughtInStage: bought } = replay;
    if (state.things.some((t) => t.worn) && wornFor === null) {
      wornFor = 0;
      restoredOnce = false;
    }
    let acted = false;
    const spend = (event) => {
      events.push({ id: id(), at: when.toISOString(), ...event });
      state.balance -= event.price;
      acted = true;
    };
    for (const thing of state.things.filter((t) => t.worn).sort((a, b) => a.price - b.price)) {
      const price = restorePriceOf(thing.price);
      if (!affordable(state, price, upkeepOf(thing.price))) break;
      spend({ kind: 'restore', price, of: thing.id });
      thing.worn = false;
      if (!restoredOnce) {
        out.firstRestore.push(wornFor + 1);
        restoredOnce = true;
      }
    }
    if (!state.things.some((t) => t.worn)) {
      for (;;) {
        const info = stageInfo(stage);
        if (bought < info.bought) {
          const price = priceOf(stage, WEIGHTS[bought % WEIGHTS.length], bought);
          if (!affordable(state, price, upkeepOf(price))) break;
          const thingId = `t${n}`;
          spend({ kind: 'buy', price, item: thingId });
          state.things.push({ id: events[events.length - 1].id, price, worn: false, stage });
          bought += 1;
          out.boughtByDay[i] += 1;
          if (bought === info.bought && out.fullByDay[stage] === undefined) out.fullByDay[stage] = i;
        } else {
          const price = stageInfo(stage + 1).open;
          if (!affordable(state, price, 0)) break;
          spend({ kind: 'open', price, stage: stage + 1 });
          out.opened[stage] = i;
          stage += 1;
          bought = 0;
        }
      }
    }
    out.upkeepByDay[i] = state.things.reduce((sum, t) => sum + (t.worn ? 0 : upkeepOf(t.price)), 0);
    if (acted) out.purchaseDays += 1;
    if (wornFor !== null) {
      wornFor += 1;
      if (!state.things.some((t) => t.worn)) {
        out.restoreSpans.push(wornFor);
        wornFor = null;
      }
    }
  }
  return out;
}
