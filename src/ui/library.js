// The library: every saved word as a tile on a wall, grouped automatically.
import { h, mount, icon, pictureImg } from './dom.js';
import { pictureSrc, tileFocus, isDrawing } from '../core/picture.js';
import { app } from './state.js';
import { groups } from '../core/sort.js';
import { isKnown, isListedWaiting } from '../core/entry.js';
import { normalize } from '../core/text.js';

/**
 * One word's tile. Blue and white while it is being learned, full color with a check when known.
 * plain: no label and no link (used in rows, where the word is beside the tile).
 */
export function tile(entry, { plain = false } = {}) {
  const known = isKnown(entry) || entry.retired;
  const picture = app.settings.show.picture ? entry.picture : null;
  const cls = `tile${known ? ' known' : ''}${picture ? '' : ' blank named'}`;
  const focus = tileFocus(picture, { label: !plain });
  const inside = [
    // The 330-pixel copy: a tile is small, and the full picture is a sixth of the bytes or less this way.
    picture && pictureImg(pictureSrc(picture, 'small'), { alt: '', loading: 'lazy', decoding: 'async', class: isDrawing(picture) ? 'drawing' : null, style: focus ? `object-position: ${focus}` : null }),
    known && picture && h('span', { class: 'mark' }, icon('check')),
    !plain && h('span', { class: 'label' }, entry.head, known && h('span', { class: 'sr' }, ', known')),
  ];
  if (plain) return h('span', { class: cls }, inside);
  return h('a', { class: `${cls} ui-press ui-press--surface ui-focus`, href: `#entry/${entry.id}` }, inside);
}

function matches(entry, query) {
  if (!query) return true;
  const hay = normalize(`${entry.head} ${entry.asLooked} ${entry.sense ? entry.sense.text : ''} ${entry.lang || ''} ${entry.topic || ''}`);
  return hay.includes(query);
}

// A word from an added list is shown once it has been looked up.
const shown = () => app.entries.filter((entry) => !isListedWaiting(entry));

function walls() {
  const query = normalize(app.librarySearch);
  const all = shown();
  const found = all.filter((entry) => matches(entry, query));
  if (!found.length) {
    return h('p', { class: 'muted' }, all.length ? `No saved word matches "${app.librarySearch}".` : 'No words yet. Look one up to start your wall.');
  }
  return groups(found, app.libraryBy).map((group) => {
    // Fill the last row so the wall keeps its shape.
    const spare = app.libraryBy === 'all' && !query ? (3 - (group.entries.length % 3)) % 3 : 0;
    return h('section', { class: 'stack' },
      group.title && h('h2', { class: 'heading' }, group.title),
      h('div', { class: 'wall' }, group.entries.map((entry) => tile(entry)), Array.from({ length: spare }, () => h('span', { class: 'tile blank' }))));
  });
}

const BY = [['all', 'All'], ['origin', 'Origin'], ['topic', 'Topic'], ['source', 'Source']];

export function renderLibrary(root) {
  const holder = h('div', { class: 'stack' }, walls());
  const redraw = () => mount(holder, walls());
  const search = h('input', { type: 'search', 'aria-label': 'Search your words', placeholder: 'Search your words', value: app.librarySearch, autocomplete: 'off',
    onInput: (event) => { app.librarySearch = event.target.value; redraw(); } });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Group by' },
    BY.map(([key, label]) => h('button', { type: 'button', class: 'ui-press ui-press--surface ui-focus', 'aria-pressed': String(app.libraryBy === key),
      onClick: () => {
        app.libraryBy = key;
        for (const button of seg.children) button.setAttribute('aria-pressed', String(button.textContent === label));
        redraw();
      } }, label)));
  mount(root,
    h('header', { class: 'bar' },
      h('h1', { class: 'heading' }, 'Library'),
      h('span', { class: 'small muted' }, `${shown().length} saved`)),
    h('div', { class: 'pad stack' },
      h('div', { class: 'field' }, icon('search'), search),
      seg,
      holder,
      h('div', { class: 'legend small muted' },
        h('span', {}, h('i', { class: 'sw' }), 'Blue and white: still learning'),
        h('span', {}, h('i', { class: 'sw k' }, icon('check')), 'Full color with a check: known'))));
}
