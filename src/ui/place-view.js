// The canvas that draws the place from a draw list (src/core/place-draw.js).
//
// card mode: the room fits the width of the Progress card; a tap calls onPick(null).
// full mode: drag to move, pinch or Ctrl with the wheel to zoom from 1x to 3x a home's size against the
// small room (zoomBy for buttons), and a tap calls onPick(the sprite).
// The reader on the floor moves a little up and down; a new thing drops into place. With reduced motion turned on,
// nothing moves. Drawing stops while the canvas is off screen, detached, or the page is hidden.
import art from '../place/art.json';
import { pickAt } from '../core/place-draw.js';

const BOB_UNITS = 2;
const BOB_MS = 4000;
const DROP_UNITS = 24;
const DROP_MS = 400;
const SQUASH_MS = 180;
const IDLE_FRAME_MS = 33; // about 30 frames a second while only the person moves
const TAP_PX = 6;
const MAX_ZOOM = 3; // in the small room; a home whose things are drawn smaller zooms further
const MAX_ZOOM_ANY = 12;

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - (1 - t) ** 3;

// ---------- pictures ----------

const pictures = new Map(); // item id -> { img, ready, grey, faded }
const waiting = new Set(); // redraw functions to call when a picture arrives
const failed = new Map(); // item id -> how many times its picture failed to load
// Back online: pictures that gave up are asked for again.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    for (const [id, tries] of failed) {
      if (tries > 3) {
        failed.delete(id);
        pictures.delete(id);
      }
    }
    waiting.forEach((fn) => fn());
  });
}
let lastHome = null; // the home the last canvas showed, so only a move fades in

export const pictureUrl = (id) => `place/${id}.webp?v=${(art[id] && art[id].v) || '0'}`;

function picture(id) {
  let p = pictures.get(id);
  if (!p) {
    const img = new Image();
    p = { img, ready: false, grey: null, faded: null };
    img.onload = () => {
      p.ready = true;
      waiting.forEach((fn) => fn());
    };
    // A picture that fails to load (no connection, or the first visit while the app installs) is asked
    // for again a little later, up to three times, instead of staying missing until the next visit.
    const tries = (failed.get(id) || 0) + 1;
    img.onerror = () => {
      failed.set(id, tries);
      if (tries > 3) return;
      setTimeout(() => {
        pictures.delete(id);
        waiting.forEach((fn) => fn());
      }, 1500 * tries);
    };
    img.src = pictureUrl(id);
    pictures.set(id, p);
  }
  return p;
}

const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x1b3c9e;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A grey copy, and a copy in grey screened over the blue of a tile still being learned (DESIGN.md). */
function variant(p, kind, paint) {
  if (p[kind]) return p[kind];
  const c = document.createElement('canvas');
  c.width = p.img.naturalWidth;
  c.height = p.img.naturalHeight;
  const x = c.getContext('2d');
  x.drawImage(p.img, 0, 0);
  const data = x.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  const [pr, pg, pb] = paint.map((v) => v / 255);
  for (let i = 0; i < d.length; i += 4) {
    let l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    if (kind === 'grey') {
      d[i] = d[i + 1] = d[i + 2] = Math.round(l * 255);
    } else {
      l = Math.min(1, Math.max(0, ((l - 0.5) * 1.25 + 0.5) * 1.05));
      d[i] = Math.round(255 * (1 - (1 - pr) * (1 - l)));
      d[i + 1] = Math.round(255 * (1 - (1 - pg) * (1 - l)));
      d[i + 2] = Math.round(255 * (1 - (1 - pb) * (1 - l)));
    }
  }
  x.putImageData(data, 0, 0);
  p[kind] = c;
  return c;
}

// The drop survives a redraw of the screen, which makes a new canvas.
let drop = null; // { key, at }

/** Start the drop animation for a thing just bought or restored. */
export function dropNext(key) {
  drop = { key, at: performance.now() };
}

export function placeCanvas({ scene, mode = 'card', label = '', onPick = () => {} }) {
  const el = document.createElement('div');
  // A move to a new home fades the new home in, once. Coming back to the same home does not, and the class
  // goes after the fade, so putting the canvas back on the page after a redraw does not fade it again.
  const moved = lastHome !== null && lastHome !== scene.shell;
  lastHome = scene.shell;
  el.className = `place-canvas ${mode}${moved ? ' placefresh' : ''}`;
  if (moved) setTimeout(() => el.classList.remove('placefresh'), 700);
  const canvas = document.createElement('canvas');
  // On the Progress card the same sentence is printed under the picture and Look closer is a link, so the
  // card's picture is hidden from screen readers. In Look closer it carries the summary.
  if (mode === 'card') canvas.setAttribute('aria-hidden', 'true');
  else {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
  }
  el.append(canvas);
  const ctx = canvas.getContext('2d');
  const paint = hexToRgb(getComputedStyle(document.documentElement).getPropertyValue('--paint') || '#1B3C9E');

  let list = [];
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let zoom = 1;
  // The street draws things at a tenth of the small room's size; zooming to 12x shows them about as large.
  // Things are drawn at scene.scale of their size in the small room; the bob and the drop follow that size.
  const thingScale = Math.min(1, scene.scale || 1);
  const maxZoom = Math.min(MAX_ZOOM_ANY, MAX_ZOOM / thingScale);
  // On the Progress card the street shows only the part around his house (`focus`), across the card's width.
  const focus = mode === 'card' && scene.focus ? scene.focus : { x0: 0, x1: scene.width };
  const focusW = focus.x1 - focus.x0;
  let zoomed = false; // he has zoomed; until then a wide home opens filling the band's height
  let pan = { x: 0, y: 0 }; // in CSS pixels, added after the fit
  let onScreen = true;
  let frame = 0;
  let last = 0;

  const fit = () => Math.min(cssW / focusW, cssH / scene.height);
  const view = () => {
    const s = fit() * zoom;
    const ox = cssW / 2 - ((focus.x0 + focus.x1) / 2) * s + pan.x;
    const oy = (cssH - scene.height * s) / 2 + pan.y;
    return { s, ox, oy };
  };

  function size() {
    const box = el.getBoundingClientRect();
    cssW = Math.max(1, box.width);
    cssH = mode === 'card' ? cssW * (scene.height / focusW) : Math.max(1, box.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    // On a narrow screen a wide home would be a thin strip, so Look closer opens it as tall as the band
    // and he drags sideways to see the rest.
    if (mode === 'full' && !zoomed) {
      const fitted = scene.height * fit();
      zoom = fitted < 0.6 * cssH ? Math.min(maxZoom, cssH / fitted) : 1;
    }
    clampPan();
    request();
  }

  function clampPan() {
    const s = fit() * zoom;
    const maxX = Math.max(0, (scene.width * s - cssW) / 2);
    const maxY = Math.max(0, (scene.height * s - cssH) / 2);
    pan = { x: Math.max(-maxX, Math.min(maxX, pan.x)), y: Math.max(-maxY, Math.min(maxY, pan.y)) };
  }

  function render(now) {
    const still = reduced();
    const { s, ox, oy } = view();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    let moving = false;
    for (const e of list) {
      const p = picture(e.item);
      if (!p.ready) continue;
      let { x, y, w, h } = e;
      let { flip } = e;
      // A person walking along the street goes there and back; the picture faces right, so it turns
      // round for the way back. The small bob is the step.
      if (e.walk && !still) {
        // The walk sprite's own phase is where it starts, so with no motion it stands there.
        const t = (now / e.walk.ms + e.walk.phase) % 2;
        const f = t < 1 ? t : 2 - t;
        x = e.walk.x0 + (e.walk.x1 - e.walk.x0) * f - w / 2;
        y -= 0.04 * h * Math.abs(Math.sin((Math.PI * now) / 280));
        flip = t >= 1;
        moving = true;
      }
      if (e.key === 'reader' && !still) {
        y -= BOB_UNITS * thingScale * (0.5 - 0.5 * Math.cos((2 * Math.PI * now) / BOB_MS));
        moving = true;
      }
      if (drop && drop.key === e.key && !still) {
        const t = now - drop.at;
        if (t < DROP_MS) {
          y -= DROP_UNITS * thingScale * (1 - easeOut(t / DROP_MS));
          moving = true;
        } else if (t < DROP_MS + SQUASH_MS) {
          const sx = 1 + 0.12 * Math.sin((Math.PI * (t - DROP_MS)) / SQUASH_MS);
          const sy = 1 / sx;
          x += (w - w * sx) / 2;
          y += h - h * sy;
          w *= sx;
          h *= sy;
          moving = true;
        }
      }
      const source = e.look === 'worn' ? variant(p, 'grey', paint) : e.look === 'faded' ? variant(p, 'faded', paint) : p.img;
      if (e.look === 'worn') ctx.globalAlpha = 0.45;
      if (flip) {
        ctx.save();
        ctx.translate(x + w, y);
        ctx.scale(-1, 1);
        ctx.drawImage(source, 0, 0, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(source, x, y, w, h);
      }
      ctx.globalAlpha = 1;
    }
    return moving;
  }

  function tick(now) {
    frame = 0;
    if (!el.isConnected) return stop();
    if (!onScreen || document.hidden) return;
    const busy = drop && now - drop.at < DROP_MS + SQUASH_MS;
    if (!busy && now - last < IDLE_FRAME_MS) {
      frame = requestAnimationFrame(tick);
      return;
    }
    last = now;
    if (render(now)) frame = requestAnimationFrame(tick);
  }

  function request() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  // ---------- input ----------

  const toScene = (clientX, clientY) => {
    const box = canvas.getBoundingClientRect();
    const { s, ox, oy } = view();
    return { x: (clientX - box.left - ox) / s, y: (clientY - box.top - oy) / s };
  };
  const pointers = new Map();
  let start = null;
  let pinch = null;

  function zoomAt(next, cx, cy) {
    const box = canvas.getBoundingClientRect();
    const before = view();
    const sx = (cx - box.left - before.ox) / before.s;
    const sy = (cy - box.top - before.oy) / before.s;
    zoom = Math.max(1, Math.min(maxZoom, next));
    zoomed = true;
    const after = view();
    pan.x += cx - box.left - (after.ox + sx * after.s);
    pan.y += cy - box.top - (after.oy + sy * after.s);
    clampPan();
    request();
  }

  canvas.addEventListener('pointerdown', (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) start = { x: event.clientX, y: event.clientY, moved: false };
    if (pointers.size === 2 && mode === 'full') {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      start = null;
    }
    if (mode === 'full') canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const prev = pointers.get(event.pointerId);
    if (!prev || mode !== 'full') return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      zoomAt(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (start && Math.hypot(now.x - start.x, now.y - start.y) > TAP_PX) start.moved = true;
    if (pointers.size === 1 && start && start.moved) {
      pan.x += now.x - prev.x;
      pan.y += now.y - prev.y;
      clampPan();
      request();
    }
  });
  const end = (event) => {
    const wasTap = start && !start.moved && pointers.size === 1;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (event.type === 'pointerup' && wasTap) {
      if (mode === 'card') onPick(null);
      else {
        // pickAt skips the home's picture and sprites that are not picked (the street's ground, people walking).
        const at = toScene(event.clientX, event.clientY);
        onPick(pickAt(list, at.x, at.y));
      }
    }
    if (!pointers.size) start = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  if (mode === 'full') {
    // A plain wheel scrolls the page. Ctrl with the wheel zooms, and a trackpad pinch arrives that way too.
    canvas.addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomAt(zoom * Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
    }, { passive: false });
  }

  // ---------- life ----------

  const resize = new ResizeObserver(() => size());
  resize.observe(el);
  const seen = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    if (onScreen) request();
  });
  seen.observe(el);
  const wake = () => request();
  document.addEventListener('visibilitychange', wake);
  waiting.add(wake);

  let stopped = false;
  function stop() {
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    resize.disconnect();
    seen.disconnect();
    document.removeEventListener('visibilitychange', wake);
    waiting.delete(wake);
  }

  return {
    el,
    get stopped() {
      return stopped;
    },
    /** Zoom by a factor around the middle of the canvas (the zoom buttons). */
    zoomBy(factor) {
      const box = canvas.getBoundingClientRect();
      zoomAt(zoom * factor, box.left + box.width / 2, box.top + box.height / 2);
    },
    label(text) {
      if (mode !== 'card') canvas.setAttribute('aria-label', text);
    },
    draw(next) {
      list = next;
      for (const e of list) picture(e.item);
      request();
    },
    stop,
  };
}
