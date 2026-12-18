// What the screens share: the store, the loaded entries, settings, and study records.
import { idbStore } from '../data/store.js';
import { tracked } from '../sync/tracked.js';
import demoSeed from '../data/demo-seed.json';
import { loadScheduler } from '../core/schedule.js';
import { accuracy, adjust } from '../core/difficulty.js';
import { cloud, startCloud, onCloud, canAsk, ask, syncNow, canSpeak, askSpeech, speechStatus } from '../cloud/index.js';
import { speakNext, waitBeforeNext, spokenKey } from '../ai/speech.js';
import { hasSpoken, keepSpoken } from './spoken.js';
import { fillNext } from '../ai/fill.js';
import { createTrouble } from '../ai/trouble.js';
import { justAfter } from '../sync/merge.js';
import { commonsUrl, commonsFileUrl, parseCommons } from '../sources/commons.js';
import { articleUrl, parseArticlePicture } from '../sources/wikipedia.js';
import { quotesUrl, parseQuotes } from '../sources/quotes.js';
import { recordingsUrl, parseRecordings, needsRecording, withRecording } from '../sources/recordings.js';
import { titleVariants } from '../sources/wiktionary.js';
import { formsOf } from '../core/entry.js';
import { lookUpNext, workThroughList, redrawAfter } from '../core/list.js';
import { lookup } from '../sources/lookup.js';
import { fetchJson } from '../sources/net.js';
import { softRender } from './dom.js';
import placeCatalog from '../place/catalog.json';
import placeArt from '../place/art.json';
import { HOMES } from '../place/homes.js';
import { replayPlace, dailyUpkeep, stageInfo, LEGACY_DAILY_MINUTES } from '../core/place.js';
import { layoutHome, wordThings, offerFor } from '../core/place-layout.js';
import { drawList } from '../core/place-draw.js';
import { placeChoices, matchNext } from '../ai/place.js';
import { serialChanges } from '../core/changes.js';
import { isSettled } from '../sync/settled.js';

export const DEFAULT_SETTINGS = {
  dailyMinutes: 10,
  retention: 0.9,
  show: { audio: true, origin: true, facts: true, examples: true, picture: true, otherSenses: true },
};
export const DEFAULT_PACE = { meet: 20, pickMeaning: 10, pickWord: 10, typeWord: 20, judge: 8, write: 50 };
const THIRTY_DAYS = 30 * 86400000;

export const app = {
  store: null, entries: [], settings: DEFAULT_SETTINGS, days: {}, pace: DEFAULT_PACE,
  flow: null, recent: [], log: [], lastSource: '', keys: { wordnik: '' },
  listRoute: 'today', lastEntryId: null, libraryBy: 'all', librarySearch: '',
  lookups: new Map(),
  passage: null, // today's passage, kept on this device
  puzzle: null, // today's puzzle on the opening screen and his answer, kept on this device
  inFlight: new Set(), // ids of saved entries whose full text Gemini is writing right now
  place: { events: [], words: {} }, // the place game: purchases and the things from words (synced)
};

/** Read everything the screens need from the store. */
export async function reload() {
  const s = app.store;
  app.entries = await s.allEntries();
  const saved = await s.getMeta('settings', null);
  app.settings = { ...DEFAULT_SETTINGS, ...(saved || {}), show: { ...DEFAULT_SETTINGS.show, ...((saved && saved.show) || {}) } };
  app.days = await s.getMeta('days', {});
  app.pace = { ...DEFAULT_PACE, ...(await s.getMeta('pace', {})) };
  app.flow = await s.getMeta('session', null);
  app.lastSource = await s.getMeta('lastSource', '');
  app.keys = { wordnik: '', ...(await s.getMeta('keys', {})) };
  app.recent = (await s.getMeta('recent', [])).filter((r) => Date.now() - new Date(r.at).getTime() < THIRTY_DAYS);
  app.log = await s.recentLog(200);
  app.passage = await s.getMeta('passage', null);
  app.puzzle = await s.getMeta('puzzle', null);
  app.place = readPlace(await s.getMeta('place', null));
}

const readPlace = (stored) => ({ events: (stored && stored.events) || [], words: (stored && stored.words) || {} });

/** Take in what sync changed in the database, without touching the session in progress. */
async function applyRemote(changed) {
  const s = app.store;
  for (const id of changed.entries) {
    const fresh = await s.getEntry(id);
    const at = app.entries.findIndex((entry) => entry.id === id);
    if (fresh && at >= 0) app.entries[at] = fresh;
    else if (fresh) app.entries.push(fresh);
    else if (at >= 0) app.entries.splice(at, 1);
  }
  if (changed.profile) {
    const before = app.settings.retention;
    const saved = await s.getMeta('settings', null);
    app.settings = { ...DEFAULT_SETTINGS, ...(saved || {}), show: { ...DEFAULT_SETTINGS.show, ...((saved && saved.show) || {}) } };
    app.days = await s.getMeta('days', {});
    app.pace = { ...DEFAULT_PACE, ...(await s.getMeta('pace', {})) };
    app.keys = { wordnik: '', ...(await s.getMeta('keys', {})) };
    app.place = readPlace(await s.getMeta('place', null));
    if (app.settings.retention !== before) await loadScheduler(app.settings.retention);
  }
  if (changed.log) app.log = await s.recentLog(200);
  softRender();
}

/** Pictures for a search phrase, from Wikimedia Commons. Throws when the search is refused, which is not "nothing found". */
export async function findPictures(phrase) {
  const res = await fetchJson(commonsUrl(phrase));
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return parseCommons(res.json);
}

/** The lead picture of a Wikipedia article, when Wikimedia Commons holds it. Null when there is none. */
export async function findArticlePicture(title) {
  const article = await fetchJson(articleUrl(title));
  const name = article.status === 200 ? parseArticlePicture(article.json) : null;
  if (!name) return null;
  const file = await fetchJson(commonsFileUrl(name));
  return (file.status === 200 && parseCommons(file.json, { drawings: true })[0]) || null;
}

const READABLE = ['image/jpeg', 'image/png', 'image/webp'];
/** A picture as base64, for Gemini to look at: { mimeType, data }. Null when it does not load or is of another kind. */
export async function loadImage(address) {
  try {
    const res = await fetch(address, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const mimeType = blob.type.split(';')[0];
    if (!READABLE.includes(mimeType)) return null;
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return data ? { mimeType, data } : null;
  } catch {
    return null;
  }
}

/** Everything the steps in src/ai/fill.js need to reach Gemini and the sources. */
export const aiTools = { ask, findPictures, findArticlePicture, findQuotes, loadImage, now: () => new Date(), model: () => cloud.model };

/** Dated quotations from books for a head word, from Wiktionary. */
export async function findQuotes(head) {
  const res = await fetchJson(quotesUrl(head));
  return res.status === 200 ? parseQuotes(res.json) : [];
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The id of the entry that is open on the entry screen, or null. */
function shownEntryId() {
  if (document.body.dataset.route !== 'entry') return null;
  try {
    return decodeURIComponent(location.hash.replace(/^#entry\//, ''));
  } catch {
    return null;
  }
}

/** Redraw after a change made in the background, only on a screen where the change shows. */
function redrawFor(entry, step = 'entry') {
  const route = document.body.dataset.route;
  // New sentences and a new picture show on the entry and the wall. Today is not redrawn for them, because a run
  // through all his words would redraw it every few seconds.
  if (step !== 'entry' && !['entry', 'library'].includes(route)) return;
  if (redrawAfter(entry, { route, shownId: shownEntryId() })) softRender();
}

/** The id of the word whose question is on the study screen, or null. */
function studying() {
  const flow = document.body.dataset.route === 'study' && app.flow && !app.flow.finishedAt ? app.flow : null;
  return flow && flow.items[flow.at] ? flow.items[flow.at].entryId : null;
}

/** Words whose last step did not get through (src/ai/trouble.js). Their screens show what is there instead of "Choosing...". */
export const trouble = createTrouble();

let filling = false;
let askedAgain = false; // something asked for a run while one was at work, such as a word he opened
let afterRest = null;
/**
 * Take the next steps for his saved words: the meaning, the sentences, and the picture (nextStep in src/ai/fill.js).
 * One step at a time, with a pause between, and at most nine in one run, which is three new words.
 * The word on the study screen is left alone, so its question does not change while he answers it.
 * A step that does not get through is left for later, and the next word goes on.
 * Resolves true when it did at least one step or another run is at work, so there may be more to do.
 */
export async function fillWaiting() {
  if (filling) {
    askedAgain = true;
    return true;
  }
  filling = true;
  askedAgain = false;
  let wrote = false;
  try {
    for (let i = 0; i < 9; i += 1) {
      const asked = studying();
      const first = shownEntryId();
      const result = await fillNext({
        first,
        entries: app.entries.filter((entry) => !app.inFlight.has(entry.id) && entry.id !== asked
          && !trouble.has(entry.id) && (!trouble.resting() || entry.id === first)),
        canAsk, ...aiTools,
        latest: async (id) => entryById(id),
        save: putQuietly,
        remove: removeEntry,
      });
      // null: nothing left, or Gemini is not available.
      if (!result) break;
      if (result.failed) {
        trouble.failed(result.entry.id, Date.now());
        redrawFor(result.entry, result.step);
        if (trouble.resting() && !afterRest) afterRest = setTimeout(() => { afterRest = null; fillListed(); }, 301000);
        await pause(1000);
        continue;
      }
      trouble.worked();
      wrote = true;
      redrawFor(result.entry, result.step);
      await pause(4000);
    }
  } finally {
    filling = false;
  }
  if (askedAgain) setTimeout(fillWaiting, 0);
  return wrote;
}

/**
 * Has sync merged the account's copy? A change made before then gets a new edit time, which would replace
 * a newer edit made on another device.
 */
const settled = () => isSettled(cloud);

let listing = false;
/**
 * Look up the words from an added list, one at a time, while the app is open on screen. After each one,
 * Gemini writes any saved word that waits for it (his own words first), then the loop pauses, because
 * Wikimedia refuses quick runs of requests. It stops when the app goes to the background, the connection
 * drops, and starts again when the app comes back. When Wikimedia refuses, it waits and goes on.
 */
export async function fillListed() {
  if (listing) return;
  listing = true;
  try {
    await workThroughList({
      keepGoing: () => document.visibilityState === 'visible' && navigator.onLine !== false && settled(),
      lookNext: async () => {
        const result = await lookUpNext({
          entries: app.entries.filter((entry) => !app.inFlight.has(entry.id)),
          lookup: (head) => lookup(head, {}, { fetchJson, store: app.store, now: new Date(), light: true }),
          latest: async (id) => entryById(id),
          save: putQuietly,
          remove: removeEntry,
        });
        if (result && !result.failed) redrawFor(result.entry);
        return result;
      },
      fillSome: fillWaiting,
      rest: () => pause(4000),
      wait: pause,
    });
  } finally {
    listing = false;
  }
}

/** A recording of a saved word, from Wiktionary. Null when it has none. Throws when the request fails. */
export async function findRecording(entry) {
  const res = await fetchJson(recordingsUrl(titleVariants(entry.head)));
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return parseRecordings(res.json, formsOf(entry));
}

let recording = false;
/**
 * Fetch a recording for each saved word that has never been checked for one: words saved before
 * recordings existed, and words whose request failed at lookup. One at a time, with a pause, because
 * Wikimedia refuses quick runs of requests.
 *
 * It waits until sync has merged the account's copy. Marking an entry gives it a new edit time, and an
 * edit time on a copy that sync has not yet brought up to date would replace a newer edit made on
 * another device.
 */
export async function fillRecordings() {
  if (recording || navigator.onLine === false || !settled()) return;
  recording = true;
  try {
    for (let i = 0; i < 20; i += 1) {
      const entry = app.entries.find((item) => needsRecording(item) && !app.inFlight.has(item.id));
      if (!entry || !settled()) break;
      let found;
      try {
        found = await findRecording(entry);
      } catch {
        break;
      }
      const latest = entryById(entry.id);
      if (latest && needsRecording(latest) && !app.inFlight.has(latest.id)) {
        await putQuietly(withRecording(latest, found, new Date()));
        softRender();
      }
      await pause(4000);
    }
  } finally {
    recording = false;
  }
  fillSpoken();
}

/** What the entry screen shows about spoken files: the word being spoken now, and the words whose request failed. */
export const speech = { nowId: null, failed: new Set() };
let speaking = false;
let wantedFirst = null; // the word on screen, or the words coming up in a study session, which go before the others
let retry = null;
const sentAt = []; // when each speech request went out, for the three-a-minute limit
const unspeakable = new Set(); // names of files that came back unusable; not asked for again until the app restarts

/** Did Gemini's sound for this word come back unusable in this run of the app? */
export const cannotBeSpoken = (entry) => unspeakable.has(spokenKey(entry));

/**
 * Have Gemini say each saved word that has no recording, and keep the file on this device. The word on
 * screen (firstId: an id, or a list of ids in order) goes first, then the newest saved. Google allows three speech requests a minute on
 * the free plan: three go out at once, and a later one waits its turn (waitBeforeNext).
 */
export async function fillSpoken(firstId = null) {
  if (firstId) wantedFirst = firstId;
  if (speaking) return;
  speaking = true;
  try {
    for (let i = 0; i < 12; i += 1) {
      const result = await speakNext({
        entries: app.entries,
        has: hasSpoken,
        canSpeak,
        keep: keepSpoken,
        skip: unspeakable,
        first: wantedFirst,
        began: (id) => {
          speech.nowId = id;
          speech.failed.delete(id);
          softRender();
        },
        speak: async (text) => {
          const wait = waitBeforeNext(sentAt, Date.now());
          if (wait) await pause(wait);
          sentAt.push(Date.now());
          return askSpeech(text);
        },
      });
      speech.nowId = null;
      // null: no word needs a file, or speech is not available now.
      if (!result) break;
      if (result.failed || !result.done) speech.failed.add(result.id);
      softRender();
      if (result.failed) {
        // Refused for too many in one minute: requests rest for two minutes, and then the others are tried.
        if (result.quota === 'minute' && !retry) retry = setTimeout(() => { retry = null; fillSpoken(); }, 125000);
        break;
      }
    }
  } finally {
    speaking = false;
    speech.nowId = null;
  }
}

// ---------- the place game ----------

/** Stages whose pictures have shipped. Only these can be moved to: the four homes and the street. */
export const STAGES_READY = [0, 1, 2, 3, 4];

const isFake = () => typeof __FAKE_CLOUD__ !== 'undefined' && __FAKE_CLOUD__;
const asked = (name) => isFake() && new URLSearchParams(location.search).get(name);

// Each home's height follows its picture, so a new picture is neither cropped nor letterboxed. The street's
// picture is only its sky, so the street keeps the height it was laid out with.
const SCENES = HOMES.map((home) => {
  const art = placeArt[home.shell];
  return { ...home, height: art && !home.shellHeight ? Math.round((home.width * art.h) / art.w) : home.height };
});
/** The home for a stage: the four homes, then the street until the town ships. */
export const homeFor = (stage) => SCENES[Math.min(stage, SCENES.length - 1)];
const HOUSE = 3;

/** Every spot filled, by the real layout rules, for checking positions. Only in a --fake build, with window.standIn.fillPlace. */
function filledLayout(home, now) {
  const things = [];
  const counts = {};
  for (const spot of home.spots) counts[spot.kind] = (counts[spot.kind] || 0) + 1;
  for (const [kind, count] of Object.entries(counts)) {
    placeCatalog.items.filter((item) => item.kind === 'thing' && item.fits === kind).slice(0, count + (kind === 'top' ? 12 : 0)).forEach((item, i) => {
      things.push({ id: `fill-${item.id}`, item: item.id, stage: 0, price: 1, at: new Date(now.getTime() + i).toISOString(), worn: false });
    });
  }
  const spare = placeCatalog.items.filter((item) => item.kind === 'thing' && ['top', 'wall'].includes(item.fits) && !item.holds).slice(0, 20);
  // Street-sized things for the buildings' word spots; in a home they have no spot and wait.
  const large = placeCatalog.items.filter((item) => item.fits === 'monument');
  const words = [...spare, ...large].map((item, i) => ({ entryId: `fill-${i}`, item: item.id, at: new Date(now.getTime() + i).toISOString(), faded: i % 3 === 0, why: i % 3 === 0 ? 'due' : null }));
  return layoutHome({ things, wordThings: words, home, catalog: placeCatalog });
}

/** The place as it is now: the replay, the home, its layout, what Build offers, the draw list, and the daily upkeep. */
export function placeNow(now = new Date()) {
  // Each day stores its own goal; days from before the game count with a fixed one, so changing the
  // daily minutes never changes the balance.
  // A thing with no spot in the home of the day is packed: it costs no upkeep and never wears.
  const packedOf = (things, stage) => new Set(layoutHome({ things, wordThings: [], home: homeFor(stage), catalog: placeCatalog }).packed);
  const replay = replayPlace({ days: app.days, events: app.place.events, dailyMinutes: LEGACY_DAILY_MINUTES, now, packedOf });
  // In a --fake build, ?home=<stage> shows that home instead, for checking it before reaching it.
  const shown = asked('home') ? Math.max(0, Math.min(SCENES.length - 1, Number(asked('home')) || 0)) : replay.stage;
  const home = homeFor(shown);
  const words = wordThings({ entries: app.entries, words: app.place.words, now });
  // In a --fake build, window.standIn.fillPlace or ?fill in the address fills every spot, for checking.
  const fill = isFake() && ((window.standIn && window.standIn.fillPlace) || new URLSearchParams(location.search).has('fill'));
  const layoutOf = (h) => (fill ? filledLayout(h, now) : layoutHome({ things: replay.things, wordThings: words, home: h, catalog: placeCatalog }));
  const layout = layoutOf(home);
  const offer = offerFor({ replay, catalog: placeCatalog, home, stagesReady: STAGES_READY });
  const list = drawList({ home, layout, catalog: placeCatalog, art: placeArt });
  // On the street, Look closer can show the house on its own, as it was before the move.
  const houseHome = homeFor(HOUSE);
  const houseLayout = home.inner ? layoutOf(houseHome) : null;
  const inside = home.inner ? { home: houseHome, layout: houseLayout, list: drawList({ home: houseHome, layout: houseLayout, catalog: placeCatalog, art: placeArt }) } : null;
  return { replay, home, layout, offer, list, inside, upkeep: dailyUpkeep(replay.things), stage: stageInfo(shown), words };
}

export const placeItem = (id) => placeCatalog.items.find((item) => item.id === id) || null;

// Every change to the place reads the newest stored copy and is written before the next one starts, so a
// purchase and a word's new thing made at the same moment never overwrite each other.
const placeChanges = serialChanges({
  read: async () => readPlace(await app.store.getMeta('place', null)),
  write: async (next) => {
    app.place = next;
    await app.store.setMeta('place', next);
  },
});

const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Record a purchase, a restoring, or an opening at the price shown. Returns the event. */
export async function spendOn(event) {
  const full = { id: newId(), at: new Date().toISOString(), ...event };
  await placeChanges.change((place) => ({ ...place, events: [...place.events, full] }));
  return full;
}

let placing = false;
const placeTries = {}; // failed picture requests by entry id, in this run of the app
/**
 * Give each word he has come to know its thing in the place, oldest first, at most five in one run.
 * Gemini picks the picture when it can be asked; otherwise the word's topic does. It waits until sync
 * has merged the account's copy, and stops when a request fails.
 */
export async function fillPlaceWords() {
  if (placing || !settled()) return;
  placing = true;
  try {
    for (let i = 0; i < 5; i += 1) {
      const stage = Math.min(replayPlace({ days: app.days, events: app.place.events, dailyMinutes: LEGACY_DAILY_MINUTES, now: new Date() }).stage, Math.max(...STAGES_READY));
      const out = await matchNext({ entries: app.entries, words: app.place.words, choices: placeChoices(placeCatalog, stage), canAsk, ask, now: () => new Date(), tries: placeTries });
      if (out && out.failed) placeTries[out.entryId] = (placeTries[out.entryId] || 0) + 1;
      if (!out || out.failed) break;
      await placeChanges.change((place) => (place.words[out.entryId] ? place : { ...place, words: { ...place.words, [out.entryId]: { item: out.item, at: out.at } } }));
      if (['progress', 'place'].includes(document.body.dataset.route)) softRender();
      if (out.asked) await pause(4000);
    }
  } finally {
    placing = false;
  }
}

/** Start sign-in state, sync, and Gemini. The app does not wait for this. */
export function startSync() {
  let wasAllowed = false;
  let wasSpeech = speechStatus();
  onCloud(() => {
    if (document.body.dataset.route === 'settings') softRender();
    // The line under a speaker button says whether Gemini can say the word, so it is redrawn when that changes.
    const isSpeech = speechStatus();
    if (isSpeech !== wasSpeech) {
      wasSpeech = isSpeech;
      softRender();
    }
    // Gemini answers only once sync has confirmed the account is let in, which comes after the sign-in
    // itself, so the waiting words are written when that happens.
    const isAllowed = Boolean(cloud.user && cloud.allowed);
    if (isAllowed && !wasAllowed) fillWaiting();
    wasAllowed = isAllowed;
    // Runs only once sync is settled, and does nothing when every word has been checked.
    fillRecordings();
    fillSpoken();
    fillListed();
    fillPlaceWords();
  });
  startCloud({
    store: app.store,
    retention: () => app.settings.retention,
    onApplied: applyRemote,
    confirmAccount: async (user) => window.confirm(`This browser last synced with a different Google account. Add this browser's words to ${user.email || 'this account'}?`),
  }).catch(() => {});
  fillRecordings();
  fillListed();
  fillPlaceWords();
  window.addEventListener('online', () => {
    syncNow();
    fillWaiting();
    fillRecordings();
    fillListed();
    fillPlaceWords();
    softRender();
  });
  window.addEventListener('offline', () => softRender());
  // Opening a screen is a new try for a word whose speech request failed.
  window.addEventListener('hashchange', () => speech.failed.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncNow();
      fillListed();
    }
  });
}

/**
 * Open the store, load ten starting entries on the first run of the demo or a test build, and get the scheduler
 * ready. An app with a Firebase project starts empty: the owner's words arrive by sync, and starting words would
 * be merged into the owner's account when they sign in on a new device.
 */
export async function initState() {
  // The wrapper notes each change, so sync knows what to send once he signs in.
  app.store = await tracked(await idbStore());
  const startsWithWords = (typeof __DEMO__ !== 'undefined' && __DEMO__) || isFake();
  if (startsWithWords && !(await app.store.getMeta('seeded', false))) {
    for (const entry of demoSeed) await app.store.putEntry(entry);
    await app.store.setMeta('seeded', true);
  }
  await reload();
  await loadScheduler(app.settings.retention);
  // Ask the browser not to clear this site's data when the device runs low on space. It may say no.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

export const entryById = (id) => app.entries.find((entry) => entry.id === id) || null;

/** Difficulty settings from his recent first-try answers. */
export const currentAdjust = () => adjust(accuracy(app.log));

/** Save a change to an entry's content. Study answers are saved by the session, not here. */
export async function putEntry(entry) {
  entry.updatedAt = new Date().toISOString();
  entry.editedAt = entry.updatedAt;
  await keep(entry);
}

/**
 * Save something the app found or wrote by itself. Its edit time is just after the copy it was built from, so when
 * he edited the word on another device meanwhile, his edit wins (justAfter in src/sync/merge.js).
 */
export async function putQuietly(entry) {
  entry.editedAt = justAfter(entry);
  await keep(entry);
}

async function keep(entry) {
  await app.store.putEntry(entry);
  const at = app.entries.findIndex((e) => e.id === entry.id);
  if (at >= 0) app.entries[at] = entry;
  else app.entries.push(entry);
}

export async function removeEntry(id) {
  await app.store.deleteEntry(id);
  app.entries = app.entries.filter((entry) => entry.id !== id);
}

export async function saveSettings(patch) {
  app.settings = { ...app.settings, ...patch, show: { ...app.settings.show, ...(patch.show || {}) } };
  await app.store.setMeta('settings', app.settings);
  if (patch.retention) await loadScheduler(app.settings.retention);
}

export async function setMeta(key, value) {
  app[key === 'session' ? 'flow' : key] = value;
  await app.store.setMeta(key, value);
}

/** Remember a lookup he did not save, for 30 days. */
export async function rememberLookup(word) {
  const rest = app.recent.filter((r) => r.word.toLowerCase() !== word.toLowerCase());
  await setMeta('recent', [{ word, at: new Date().toISOString() }, ...rest].slice(0, 20));
}
export async function forgetLookup(word) {
  await setMeta('recent', app.recent.filter((r) => r.word.toLowerCase() !== word.toLowerCase()));
}
