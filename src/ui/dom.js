// Small DOM helpers. Text always goes in as text nodes, never as markup.
import { ICONS } from './icons.js';
import { frameShape, isDrawing } from '../core/picture.js';

function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
}

/** Build an element. Props: class, on<Event> handlers, dataset, and plain attributes. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value') el.value = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, kids);
  return el;
}

/** Replace everything inside a node. */
export function mount(root, ...kids) {
  root.replaceChildren();
  append(root, kids);
}

const NS = 'http://www.w3.org/2000/svg';
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

/**
 * The crossorigin value for a picture address. Web pictures are requested with CORS, so the service
 * worker can store them as ordinary responses. A photo of his own is a data address and needs none.
 */
export const cors = (src) => (/^https?:/i.test(src || '') ? 'anonymous' : null);

// Wikimedia sometimes refuses a burst of picture requests, so a picture that fails tries again twice.
const RETRY_MS = [3000, 12000];

/**
 * A word picture: an img that loads `src` again after 3 and then 12 seconds when it fails. While it has failed it is
 * hidden (class "failed"), so the tile or frame behind it shows instead of a broken-picture mark.
 */
export function pictureImg(src, props = {}) {
  const el = h('img', { crossorigin: cors(src), ...props, src });
  let tries = 0;
  el.addEventListener('load', () => el.classList.remove('failed'));
  el.addEventListener('error', () => {
    if (!el.getAttribute('src')) return;
    el.classList.add('failed');
    if (tries >= RETRY_MS.length) return;
    const wait = RETRY_MS[tries];
    tries += 1;
    setTimeout(() => {
      if (!el.isConnected) return;
      el.removeAttribute('src');
      el.setAttribute('src', src);
    }, wait);
  });
  return el;
}

/**
 * A big word picture in a frame of its own shape, so nothing is cropped. A picture with no stored size (his own
 * photo) gives the frame its shape when it has loaded.
 */
export function pictureFrame(picture, alt = picture.alt || '') {
  const img = pictureImg(picture.thumb, { alt, class: isDrawing(picture) ? 'drawing' : null });
  const frame = h('div', { class: 'picture', style: `aspect-ratio: ${frameShape(picture).toFixed(4)}` }, img);
  if (!(picture.w > 0 && picture.h > 0)) {
    img.addEventListener('load', () => { frame.style.aspectRatio = String(frameShape({ w: img.naturalWidth, h: img.naturalHeight })); });
  }
  return frame;
}

/** Ask the shell to draw the current screen again. */
export const rerender = () => window.dispatchEvent(new Event('ra:render'));

/**
 * Draw again after something changed in the background (sync, or Gemini finishing an entry).
 * It does nothing while he is typing or in a study session, so nothing he is doing is reset.
 * Returns whether it drew.
 */
let redrawOwed = false;
export function softRender() {
  const active = document.activeElement;
  const typing = Boolean(active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName));
  // The study and edit screens are never redrawn from the background. A redraw would reset the question
  // or rebuild the form and lose what he typed. The crossword draws its own changes. Leaving these draws by itself.
  if (['study', 'edit', 'puzzle'].includes(document.body.dataset.route)) return false;
  if (typing) {
    // Draw once he leaves the field.
    if (!redrawOwed) {
      redrawOwed = true;
      active.addEventListener('blur', () => {
        redrawOwed = false;
        setTimeout(softRender, 100);
      }, { once: true });
    }
    return false;
  }
  rerender();
  return true;
}

let toastTimer;
/** A short message at the bottom of the screen, with an optional action such as Undo. */
export function toast(message, { action, onAction, ms = 6000 } = {}) {
  const host = document.getElementById('toast');
  clearTimeout(toastTimer);
  const close = () => host.replaceChildren();
  mount(host, h('div', {}, h('span', {}, message),
    action && h('button', { class: 'ui-dim ui-focus', onClick: () => { close(); onAction(); } }, action)));
  toastTimer = setTimeout(close, ms);
}

/** Names shown for each source code. */
export const SOURCE_NAMES = {
  wiktionary: 'Wiktionary', freedict: 'Free Dictionary API', 'merriam-webster': 'Merriam-Webster',
  commons: 'Wikimedia Commons', you: 'You', ai: 'Written by AI', 'wiktionary+ai': 'From Wiktionary, reworded by AI',
};
export const sourceLine = (src) => h('p', { class: 'small muted' }, SOURCE_NAMES[src] || src);

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "today", "tomorrow", "on Thursday", or "on 14 December" for a date relative to now. */
export function whenText(date, now = new Date()) {
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(date) - start(now)) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 7) return `on ${DAYS[date.getDay()]}`;
  return `on ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}
/** "Today", "Yesterday", a weekday, or a date, for a past day. */
export function dayLabel(date, now = new Date()) {
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return DAYS[date.getDay()];
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}
