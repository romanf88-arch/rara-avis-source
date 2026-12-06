// Look closer: the place full screen. Drag to move, pinch or the zoom buttons to zoom, tap a thing to see what it
// is. The list under the picture names everything in the place, for keyboard and screen-reader use.
import { h, mount, icon, rerender } from './dom.js';
import { placeNow, placeItem, entryById } from './state.js';
import placeCatalog from '../place/catalog.json';
import { placeCanvas } from './place-view.js';
import { summaryOf, capital } from './place-parts.js';
import { fadedNote, roomForWords } from '../core/place-layout.js';

let full = null;
let picked = null; // the key of the thing he tapped
let insideHouse = false; // on the street: Look closer shows the house on its own
let focusGo = false; // after the inside button redraws the screen, focus goes back to it

function wordLine(entryId, why) {
  const entry = entryById(entryId);
  if (!entry) return null;
  return [
    h('a', { class: 'ui-link ui-focus', href: `#entry/${encodeURIComponent(entry.id)}` }, h('b', {}, entry.head)),
    entry.sense ? `: ${entry.sense.text}` : '',
    why ? h('span', { class: 'small muted' }, ` ${fadedNote(why)}`) : null,
  ];
}

/** The kinds of spot still free in the home. */
function freeKinds(place) {
  const used = new Set(place.layout.placed.map((p) => p.spot));
  return new Set(place.home.spots.filter((spot) => !used.has(spot.id)).map((spot) => spot.kind));
}

function about(sprite) {
  if (!sprite) return null;
  const item = placeItem(sprite.item);
  const body = sprite.entryId
    ? [h('p', {}, wordLine(sprite.entryId, sprite.why)), h('p', { class: 'small muted' }, `Shown as ${(item || {}).name || 'a thing'}.`)]
    : [h('p', {}, h('b', {}, capital(sprite.name))), sprite.look === 'worn' && h('p', { class: 'small muted' }, 'Worn. Restore it from Build on the Progress screen.')];
  return h('div', { class: 'notice placepanel', role: 'status' }, ...body);
}

export function renderPlace(root) {
  // A redraw (after the inside button, a sync, or Gemini) rebuilds the screen; focus on the inside button stays.
  const active = document.activeElement;
  if (active && active.classList && active.classList.contains('placego')) focusGo = true;
  const place = placeNow(new Date());
  // On the street, tapping his house (or the button under the picture) shows the house on its own.
  if (!place.inside) insideHouse = false;
  const shown = insideHouse ? place.inside : place;
  const summary = insideHouse ? summaryOf({ ...place, layout: place.inside.layout, stage: { label: 'Your house' } }) : summaryOf(place);
  const go = (inside, fromButton = false) => () => {
    insideHouse = inside;
    picked = null;
    focusGo = fromButton;
    rerender();
  };
  if (!full || full.stopped || full.home !== shown.home.shell) {
    full = placeCanvas({ scene: shown.home, mode: 'full', label: summary, onPick: (sprite) => {
      if (sprite && sprite.key === 'house' && !insideHouse) return go(true)();
      picked = sprite ? sprite.key : null;
      rerender();
    } });
    full.home = shown.home.shell;
  }
  full.label(summary);
  full.draw(shown.list);
  const sprite = picked && shown.list.find((e) => e.key === picked);
  const bought = place.layout.placed.filter((p) => !p.entryId);
  const packed = place.layout.packed.map((id) => place.replay.things.find((t) => t.id === id)).filter(Boolean);
  const words = place.layout.placed.filter((p) => p.entryId);
  const where = place.stage.label.toLowerCase();
  mount(root,
    h('header', { class: 'bar' },
      h('a', { class: 'textbtn ui-dim ui-focus', href: '#progress' }, icon('back'), 'Progress'),
      h('span', {}, h('b', {}, place.replay.balance.toLocaleString('en-US')), place.replay.balance === 1 ? ' point' : ' points')),
    h('div', { class: 'placefull', style: `--place-aspect: ${shown.home.width} / ${shown.home.height}` }, full.el),
    // Under the picture, so they never cover part of a wide home.
    h('div', { class: 'placebar' },
      place.inside && h('button', { type: 'button', class: 'btn secondary md ui-press ui-press--surface ui-focus placego', onClick: go(!insideHouse, true) }, insideHouse ? 'Back to the street' : 'Inside your house'),
      about(sprite),
      h('div', { class: 'placezoom' },
        h('button', { type: 'button', class: 'iconbtn ui-press ui-press--surface ui-focus', 'aria-label': 'Zoom in', onClick: () => full.zoomBy(1.5) }, icon('plus')),
        h('button', { type: 'button', class: 'iconbtn ui-press ui-press--surface ui-focus', 'aria-label': 'Zoom out', onClick: () => full.zoomBy(1 / 1.5) }, h('span', { class: 'minus', 'aria-hidden': 'true' })))),
    h('div', { class: 'pad stack', style: 'padding-top: 16px; padding-bottom: 24px' },
      h('h1', { class: 'heading' }, place.stage.label),
      bought.length > 0 && h('div', {},
        h('h2', { class: 'heading' }, `Built in ${where}`),
        h('ul', { class: 'thinglist' }, bought.map((p) => h('li', {}, capital((placeItem(p.item) || {}).name || p.item), p.worn ? h('span', { class: 'small muted' }, ' Worn.') : null)))),
      words.length > 0 && h('div', {},
        h('h2', { class: 'heading' }, 'From your words'),
        h('ul', { class: 'thinglist' }, words.map((p) => h('li', {}, wordLine(p.entryId, p.why))))),
      packed.length > 0 && h('div', {},
        h('h2', { class: 'heading' }, 'Packed for your next home'),
        h('ul', { class: 'thinglist' }, packed.map((t) => h('li', {}, capital((placeItem(t.item) || {}).name || t.item))))),
      place.layout.waiting.length > 0 && h('p', { class: 'small muted' }, roomForWords({ catalog: placeCatalog, stage: place.replay.stage, owned: place.replay.things.map((t) => t.item), free: freeKinds(place) }))));
  if (!sprite) picked = null;
  // The screen was drawn anew, so a keyboard user would lose their place on the inside button.
  if (focusGo) {
    focusGo = false;
    const button = root.querySelector('.placego');
    if (button) button.focus();
  }
}
