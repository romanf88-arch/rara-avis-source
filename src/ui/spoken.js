// Spoken files on this device. A word that has no recording is said once by a Gemini speech model
// (src/ai/speech.js), and the sound file is kept here, in the browser's cache storage.
//
// The speaker button must start the sound inside the tap, or a phone refuses to play it. So a file is
// brought into memory when its entry is shown, and the button gets an address it can play at once.
// The files are not synced: each device asks for its own.

import { spokenKey } from '../ai/speech.js';

const CACHE = typeof __DEMO__ !== 'undefined' && __DEMO__ ? 'rara-demo-spoken-v1' : 'rara-avis-spoken-v1'; // a demo build keeps its own
const ready = new Map(); // name of a file → its address in memory
let names = null; // the names of the files kept, read once

const address = (key) => new URL(`spoken/${key}.wav`, document.baseURI).href;
const storage = () => (typeof caches === 'undefined' ? Promise.reject(new Error('no cache storage')) : caches.open(CACHE));

async function known() {
  if (names) return names;
  names = new Set();
  try {
    const cache = await storage();
    for (const request of await cache.keys()) {
      const hit = request.url.match(/\/spoken\/([a-z0-9-]+)\.wav$/);
      if (hit) names.add(hit[1]);
    }
  } catch {
    // A browser without cache storage keeps the files in memory only, until the page is closed.
  }
  return names;
}

/** Is a spoken file kept under this name? */
export async function hasSpoken(key) {
  return ready.has(key) || (await known()).has(key);
}

/** Keep a spoken file, and make it playable at once. */
export async function keepSpoken(key, bytes) {
  const blob = new Blob([bytes], { type: 'audio/wav' });
  ready.set(key, URL.createObjectURL(blob));
  (await known()).add(key);
  try {
    const cache = await storage();
    await cache.put(address(key), new Response(blob, { headers: { 'Content-Type': 'audio/wav' } }));
  } catch {
    // Kept in memory only.
  }
}

/** The address of the entry's spoken file when it is in memory, or null. */
export const spokenUrl = (entry) => ready.get(spokenKey(entry)) || null;

/** Bring the entry's spoken file into memory. Resolves to true when it has just become playable. */
export async function prepareSpoken(entry) {
  const key = spokenKey(entry);
  if (ready.has(key) || !(await known()).has(key)) return false;
  try {
    const cache = await storage();
    const hit = await cache.match(address(key));
    if (!hit) {
      names.delete(key);
      return false;
    }
    const blob = await hit.blob();
    if (ready.has(key)) return false;
    ready.set(key, URL.createObjectURL(blob));
    return true;
  } catch {
    return false;
  }
}
