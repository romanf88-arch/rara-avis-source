// Days studied, the run of days, the repair offer, and how many words are at each stage.
import { h, mount, rerender, toast } from './dom.js';
import { app, placeNow, placeItem, spendOn, homeFor } from './state.js';
import { placeCanvas, dropNext, pictureUrl } from './place-view.js';
import { points, theName, capital, summaryOf } from './place-parts.js';
import { shortfall, upkeepOf, stageInfo } from '../core/place.js';
import { dayKey, isDone, streak, repairOffer } from '../core/calendar.js';
import { progressCounts } from '../core/list.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function calendar(now, goal) {
  const todayKey = dayKey(now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Five weeks ending with this week, Sunday first.
  const start = new Date(today);
  start.setDate(today.getDate() - today.getDay() - 28);
  const cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => h('div', { class: 'dow', 'aria-hidden': 'true' }, d));
  for (let i = 0; i < 35; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const day = app.days[key];
    const future = key > todayKey;
    const state = future ? 'future' : day && day.repaired ? 'fixed' : isDone(day, goal) ? 'done' : '';
    const words = future ? '' : state === 'fixed' ? ', repaired' : state === 'done' ? `, studied ${Math.max(1, Math.round(day.seconds / 60))} minutes` : ', not studied';
    cells.push(h('div', { class: `d ${state}${key === todayKey ? ' today' : ''}` },
      h('span', { 'aria-hidden': 'true' }, String(date.getDate())),
      h('span', { class: 'sr' }, `${date.getDate()} ${MONTHS[date.getMonth()]}${key === todayKey ? ', today' : ''}${words}`)));
  }
  return h('div', { class: 'cal', role: 'group', 'aria-label': 'Days studied in the last five weeks' }, cells);
}

// ---------- the place game ----------

let buildOpen = false; // kept across redraws, so the list stays open after a purchase
let card = null; // the canvas is reused across redraws, so it never flashes blank
let focusKey = null; // the Build row to focus again after a redraw
let spending = false; // one purchase at a time, so a double tap cannot buy twice

/** One Build row: its picture, what it does, and its price. A row he cannot pay for yet says how much more he needs. */
function buildRow({ key, item, title, price, need, onBuy }) {
  return h('li', {},
    h('button', {
      type: 'button',
      class: `row ui-press ui-press--surface ui-focus${need ? ' short' : ''}`,
      'aria-disabled': need ? 'true' : null,
      dataset: { key },
      onClick: async () => {
        if (need) {
          toast(`You need ${points(need)} more for ${theName(item.name)}.`);
          return;
        }
        if (spending) return;
        spending = true;
        focusKey = key;
        try {
          await onBuy();
        } finally {
          spending = false;
        }
        rerender();
      },
    },
    h('span', { class: 'placepic' }, h('img', { src: pictureUrl(item.id), alt: '', loading: 'lazy' })),
    h('span', {}, h('b', {}, title), need ? h('span', { class: 'small muted' }, `${capital(points(need))} more needed.`) : null),
    h('span', { class: 'small' }, points(price))));
}

/** Spend only if the price can still be paid now (a session or another device may have changed the balance). */
async function spend(event, addedUpkeep, done) {
  const fresh = placeNow(new Date());
  const need = shortfall(fresh.replay, event.price, addedUpkeep);
  if (need) {
    toast(`You need ${points(need)} more.`);
    return;
  }
  const saved = await spendOn(event);
  done(saved);
}

function buildList(place) {
  const { replay, offer } = place;
  const rows = [];
  for (const r of offer.restore) {
    const item = placeItem(r.item);
    const thing = replay.things.find((t) => t.id === r.of);
    if (!item || !thing) continue;
    rows.push(buildRow({
      key: `restore:${r.of}`, item, title: `Restore ${theName(item.name)}`, price: r.price,
      need: shortfall(replay, r.price, upkeepOf(thing.price)),
      onBuy: () => spend({ kind: 'restore', of: r.of, price: r.price }, upkeepOf(thing.price), () => {
        dropNext(`buy:${r.of}`);
        toast(`${capital(theName(item.name))} is restored.`);
      }),
    }));
  }
  for (const b of offer.buy) {
    const item = placeItem(b.item);
    if (!item) continue;
    rows.push(buildRow({
      key: `buy:${b.item}`, item, title: capital(item.name), price: b.price,
      need: shortfall(replay, b.price, upkeepOf(b.price)),
      onBuy: () => spend({ kind: 'buy', item: b.item, price: b.price }, upkeepOf(b.price), (saved) => {
        dropNext(`buy:${saved.id}`);
        toast(`${capital(theName(item.name))} is in ${place.stage.label.toLowerCase()}.`);
      }),
    }));
  }
  const parts = [];
  if (offer.restore.length) parts.push(h('p', { class: 'small muted' }, 'Worn things are restored before anything new is built.'));
  if (rows.length) parts.push(h('ul', { class: 'rows' }, rows));
  if (offer.open) {
    // "Your apartment" becomes "your apartment" in a sentence.
    const next = stageInfo(offer.open.stage).label.replace(/^Your/, 'your');
    parts.push(offer.open.ready
      ? h('ul', { class: 'rows' }, buildRow({
        key: `open:${offer.open.stage}`, item: placeItem(homeFor(offer.open.stage).thumb || homeFor(offer.open.stage).shell), title: `Move to ${next}`, price: offer.open.price,
        need: shortfall(replay, offer.open.price, 0),
        onBuy: () => spend({ kind: 'open', stage: offer.open.stage, price: offer.open.price }, 0, () => toast(`You moved to ${next}.`)),
      }))
      : h('p', {}, `Nothing more fits in ${place.stage.label.toLowerCase()}. ${capital(next)} comes in a later update.`));
  }
  if (!parts.length) parts.push(h('p', {}, 'Nothing can be built right now.'));
  return parts;
}

function placeSection(now) {
  const place = placeNow(now);
  const summary = summaryOf(place);
  // A move to a new home starts a new canvas, which fades in over the old home.
  if (!card || card.stopped || card.home !== place.home.shell) {
    card = placeCanvas({ scene: place.home, mode: 'card', label: summary, onPick: () => { location.hash = '#place'; } });
    card.home = place.home.shell;
  }
  card.label(summary);
  card.draw(place.list);
  const wrap = h('div', { class: `buildwrap${buildOpen ? ' open' : ''}`, id: 'build-list' }, h('div', { class: 'stack' }, buildList(place)));
  const toggle = h('button', {
    type: 'button',
    class: 'btn primary md ui-press ui-press--on-dark ui-focus',
    'aria-expanded': String(buildOpen),
    'aria-controls': 'build-list',
    onClick: () => {
      buildOpen = !buildOpen;
      toggle.setAttribute('aria-expanded', String(buildOpen));
      wrap.classList.toggle('open', buildOpen);
    },
  }, 'Build');
  return h('section', { class: 'place', 'aria-labelledby': 'place-h' },
    h('div', { class: 'placehead' },
      h('h2', { class: 'heading', id: 'place-h' }, place.stage.label),
      h('span', {}, h('b', {}, place.replay.balance.toLocaleString('en-US')), place.replay.balance === 1 ? ' point' : ' points')),
    h('div', { class: 'placeframe' }, card.el),
    h('p', {}, summary),
    place.upkeep > 0 && h('p', { class: 'small muted' }, `Upkeep costs ${points(place.upkeep)} a day.`),
    h('div', { class: 'placebtns' }, toggle,
      h('a', { class: 'btn secondary md ui-press ui-press--surface ui-focus', href: '#place' }, 'Look closer')),
    wrap);
}

export function renderProgress(root) {
  const now = new Date();
  const goal = app.settings.dailyMinutes * 60;
  const run = streak(app.days, now, goal);
  const missed = repairOffer(app.days, now, goal);
  const todaySec = (app.days[dayKey(now)] || { seconds: 0 }).seconds;
  const needed = Math.max(0, Math.ceil((goal / 2 + 180 - todaySec) / 60));
  const { known, learning, fresh } = progressCounts(app.entries);
  const weekAgo = new Date(now.getTime() - 6 * 86400000);
  const weekSec = Object.entries(app.days).filter(([key]) => key >= dayKey(weekAgo) && key <= dayKey(now)).reduce((sum, [, day]) => sum + day.seconds, 0);

  const weekMin = Math.round(weekSec / 60);
  mount(root,
    h('header', { class: 'bar' }, h('h1', { class: 'heading' }, 'Progress')),
    h('div', { class: 'pad stack' },
      placeSection(now),
      h('p', {}, run > 0 ? `${run} ${run === 1 ? 'day' : 'days'} in a row.` : 'No run of days yet. One session starts it.', ` ${weekMin} ${weekMin === 1 ? 'minute' : 'minutes'} in the last 7 days.`),
      missed && h('div', { class: 'notice' },
        h('p', {}, needed > 0
          ? `Yesterday was missed. ${needed} more ${needed === 1 ? 'minute' : 'minutes'} of study today repairs it.`
          : 'Yesterday was missed. Finish one more answer today and it is repaired.')),
      calendar(now, goal),
      h('div', { class: 'legend small muted' },
        h('span', {}, h('i', { class: 'sw' }), 'Studied'),
        h('span', {}, h('i', { class: 'sw', style: 'background: var(--yellow)' }), 'Repaired')),
      h('h2', { class: 'heading' }, 'Your words'),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', {}, String(known)), h('span', { class: 'small muted' }, 'Known')),
        h('div', { class: 'stat' }, h('b', {}, String(learning)), h('span', { class: 'small muted' }, 'Learning')),
        h('div', { class: 'stat' }, h('b', {}, String(fresh)), h('span', { class: 'small muted' }, 'New')))));
  if (focusKey) {
    const again = root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`) || root.querySelector('[aria-controls="build-list"]');
    focusKey = null;
    if (again) again.focus({ preventScroll: true });
  }
}
