// Starts the app and draws the screen for the address after the #.
// Routes: today, library, entry/<id>, lookup/<word>, edit/<id>, study, study/more, puzzle, progress, place, settings.
import { h, mount, icon } from './ui/dom.js';
import { app, initState, startSync, trouble } from './ui/state.js';
import { takeReturn } from './cloud/index.js';
import { safeToReload } from './core/update.js';
import { renderToday } from './ui/today.js';
import { renderLibrary } from './ui/library.js';
import { renderEntry, renderLookup, renderEdit } from './ui/entry.js';
import { renderStudy } from './ui/study.js';
import { renderCrossword } from './ui/crossword.js';
import { renderProgress } from './ui/progress.js';
import { renderPlace } from './ui/place.js';
import { renderSettings } from './ui/settings.js';

const listEl = document.getElementById('list');
const viewEl = document.getElementById('view');
const navEl = document.getElementById('nav');
const WIDE = window.matchMedia('(min-width: 900px)');
const LIST_ROUTES = ['today', 'library'];
const DETAIL_ROUTES = ['entry', 'lookup', 'edit'];
let lastHash = null;

function parseRoute() {
  const hash = location.hash.replace(/^#/, '') || 'today';
  const slash = hash.indexOf('/');
  const name = slash < 0 ? hash : hash.slice(0, slash);
  let arg = slash < 0 ? '' : hash.slice(slash + 1);
  try {
    arg = decodeURIComponent(arg);
  } catch {
    arg = '';
  }
  return { name, arg };
}

function renderNav(route) {
  const current = route.name === 'place' ? 'progress' : route.name === 'puzzle' ? 'today' : LIST_ROUTES.includes(route.name) ? route.name : DETAIL_ROUTES.includes(route.name) ? app.listRoute : route.name;
  const link = (name, label, iconName, extra = '') =>
    h('a', { href: `#${name}`, class: `ui-dim ui-focus ${extra}`, 'aria-current': current === name ? 'page' : null }, icon(iconName), label);
  mount(navEl,
    link('today', 'Today', 'today'),
    link('library', 'Library', 'library'),
    link('progress', 'Progress', 'progress'),
    link('settings', 'Settings', 'gear', 'wide-only'));
}

function render() {
  const route = parseRoute();
  const known = [...LIST_ROUTES, ...DETAIL_ROUTES, 'study', 'puzzle', 'progress', 'place', 'settings'];
  if (!known.includes(route.name)) {
    location.replace('#today');
    return;
  }
  const mode = LIST_ROUTES.includes(route.name) ? 'list' : DETAIL_ROUTES.includes(route.name) ? 'detail' : 'solo';
  document.body.dataset.mode = mode;
  document.body.dataset.route = route.name;
  if (mode === 'list') app.listRoute = route.name;
  renderNav(route);
  // Opening a word is a new try for it, when its last request did not get through.
  if (location.hash !== lastHash && ['entry', 'lookup'].includes(route.name)) {
    const looked = route.name === 'lookup' && (app.lookups.get(route.arg) || {}).entry;
    trouble.forgive(looked ? looked.id : route.arg);
  }

  if (mode !== 'solo' && (mode === 'list' || WIDE.matches)) {
    (app.listRoute === 'library' ? renderLibrary : renderToday)(listEl);
  }
  switch (route.name) {
    case 'entry': renderEntry(viewEl, route.arg); break;
    case 'lookup': renderLookup(viewEl, route.arg); break;
    case 'edit': renderEdit(viewEl, route.arg); break;
    case 'study': renderStudy(viewEl, route.arg); break;
    case 'puzzle': renderCrossword(viewEl); break;
    case 'progress': renderProgress(viewEl); break;
    case 'place': renderPlace(viewEl); break;
    case 'settings': renderSettings(viewEl); break;
    default:
      if (WIDE.matches) {
        const first = app.lastEntryId || (app.entries[0] && app.entries[0].id);
        renderEntry(viewEl, first, { embedded: true });
      } else {
        mount(viewEl);
      }
  }
  // On a new screen, start at the top and move keyboard focus to it.
  if (location.hash !== lastHash) {
    lastHash = location.hash;
    if (mode !== 'list') {
      viewEl.scrollTop = 0;
      window.scrollTo(0, 0);
      viewEl.focus({ preventScroll: true });
    }
  }
}

async function boot() {
  // A return from Google's sign-in page puts a token in the address. It is taken out before the
  // router reads the address, because the router sends an unknown address to Today.
  takeReturn();
  try {
    await initState();
  } catch (error) {
    mount(viewEl, h('div', { class: 'pad stack', style: 'padding-top: 24px' },
      h('h1', { class: 'heading' }, 'Rara Avis could not start'),
      h('p', {}, 'Close this tab and open it again. If it still fails, your browser may be blocking storage.'),
      h('p', { class: 'small muted' }, String(error && error.message))));
    document.body.dataset.mode = 'solo';
    return;
  }
  if (window.BetterUI) window.BetterUI.init(document);
  // ?q=word runs a lookup, so the app can be a search shortcut in the browser.
  const q = new URLSearchParams(location.search).get('q');
  if (q) {
    history.replaceState(null, '', `${location.pathname}#lookup/${encodeURIComponent(q.trim())}`);
  }
  window.addEventListener('hashchange', render);
  window.addEventListener('ra:render', render);
  WIDE.addEventListener('change', render);
  render();
  startSync();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') keepCurrent();
}

/**
 * Keep the app on the newest version. A phone resumes a home-screen app instead of loading it again, so
 * without this a new version could wait for days. Each time the app comes to the front it asks for a
 * new version. When one has taken over, the page still runs the old code, so the page is loaded again,
 * at a moment when nothing can be lost (safeToReload).
 */
function keepCurrent() {
  // On the very first visit a service worker also "takes over", and that is not a new version.
  const hadWorker = Boolean(navigator.serviceWorker.controller);
  let waiting = false;
  const typing = () => {
    const el = document.activeElement;
    if (!el) return false;
    const textBox = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(el.type));
    return textBox && Boolean(el.value);
  };
  const loadIfSafe = () => {
    if (!waiting || document.visibilityState !== 'visible') return;
    if (safeToReload({ route: document.body.dataset.route, typing: typing(), busy: false })) location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker) return;
    waiting = true;
    loadIfSafe();
  });
  window.addEventListener('hashchange', () => setTimeout(loadIfSafe, 0));
  navigator.serviceWorker.register('sw.js').then((registration) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      registration.update().catch(() => {});
      loadIfSafe();
    });
  }).catch(() => {});
}

boot();
