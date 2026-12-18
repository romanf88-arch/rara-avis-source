// What the screens use for sign-in, sync, and Gemini. The Firebase code itself is loaded on demand,
// so the app starts from the browser database and works when this file has nothing to connect to.
import { CLOUD } from './config.js';
import { createSync } from '../sync/engine.js';
import { allow, spend, exhaust, rest } from '../ai/budget.js';
import { askInTurn } from '../ai/chain.js';
import { whyNoSpeech } from '../ai/speech.js';
import { googleUrl, readReturn, nonceOf, isStandalone, newNonce, returnAddress } from './google-return.js';

// The build sets __FAKE_CLOUD__. A release build sets it to false, which removes the stand-in from the output.
const FAKE = typeof __FAKE_CLOUD__ !== 'undefined' && __FAKE_CLOUD__;
// A demo build (npm run build -- --demo) has no Firebase project at all, so it cannot reach the owner's sign-in,
// data, or Gemini. The build checks that none of the project's settings end up in its files.
const DEMO = typeof __DEMO__ !== 'undefined' && __DEMO__;
const config = FAKE
  ? { models: [{ id: 'stand-in', thinking: null, timeoutMs: 30000 }], dailyLimit: null, googleClientId: '', speech: { models: [{ id: 'stand-in-voice', timeoutMs: 20000 }], voice: '', dailyLimit: null } }
  : DEMO ? null : CLOUD;
const NONCE = 'rara-avis:auth-nonce';
const USE = 'ai:use';
const SPEECH_USE = 'ai:speech-use';

export const cloud = {
  configured: Boolean(config),
  demo: DEMO,
  ready: false, // the Firebase code has loaded
  known: false, // the app has heard whether anyone is signed in
  user: null, // { uid, email, name } when signed in
  sync: 'off', // off | starting | sending | synced | denied | error | paused
  allowed: false, // this account was let in to its data, so it is one the Firestore rules list
  problem: '', // '' | 'load' | 'signin'
  busy: false, // a sign-in is under way
  model: config ? config.models[0].id : '', // the model that answered last
};

let api = null;
let engine = null;
let store = null;
let use = null;
let speechUse = null; // the day's count of speech requests, which have their own allowance
let pendingReturn = null;
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

/** Call fn whenever anything in `cloud` changes. */
export function onCloud(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * If the address holds the return from Google's sign-in page, keep it and put an ordinary route in its place.
 * Must run before the router reads the address, because the router would treat the token as an unknown route.
 */
export function takeReturn(win = window) {
  const back = readReturn(win.location.hash);
  if (!back) return false;
  pendingReturn = back;
  win.history.replaceState(null, '', `${win.location.pathname}${win.location.search}#settings`);
  return true;
}

async function finishReturn() {
  const back = pendingReturn;
  pendingReturn = null;
  const expected = localStorage.getItem(NONCE);
  localStorage.removeItem(NONCE);
  if (back.error) {
    if (back.error !== 'access_denied') cloud.problem = 'signin';
    return;
  }
  // The token must repeat the one-time value this browser sent, or it did not come from this sign-in.
  if (!expected || nonceOf(back.idToken) !== expected) {
    cloud.problem = 'signin';
    return;
  }
  try {
    await api.finishReturn(back.idToken);
  } catch {
    cloud.problem = 'signin';
  }
}

/**
 * Load the Firebase code and start following the signed-in state.
 * confirmAccount(user) is asked before this browser's words are merged into a different account than last time.
 */
export async function startCloud({ store: tracked, retention, onApplied, confirmAccount }) {
  if (!config || api) return;
  store = tracked;
  use = await store.raw.getMeta(USE, null);
  speechUse = await store.raw.getMeta(SPEECH_USE, null);
  try {
    // The condition is written out here so that a release build, where it is false, leaves the stand-in out.
    const module = await (typeof __FAKE_CLOUD__ !== 'undefined' && __FAKE_CLOUD__ ? import('./fake.js') : import('./firebase.js'));
    api = await module.connect(config);
  } catch {
    api = null;
    cloud.problem = 'load';
    changed();
    // The code is kept for offline use after the first visit, so this is rare. Try again when the connection returns.
    window.addEventListener('online', () => startCloud({ store: tracked, retention, onApplied, confirmAccount }), { once: true });
    return;
  }
  cloud.problem = '';
  cloud.ready = true;
  // On the local preview, a request can be sent by hand from the browser console: raraAsk('entry', { system, user, schema }).
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    window.raraAsk = (kind, request, options) => ask(kind, request, options);
    // raraSpeak('chatoyancy', 'gemini-3.8-flash-tts', 'Charon') sends one speech request and returns the raw answer.
    window.raraSpeak = (text, id, voice) => api.speak(text, { id }, voice);
  }
  let turn = 0;
  api.onUser(async (user) => {
    // A sign-in followed at once by a sign-out calls this twice. Only the latest call may start sync.
    turn += 1;
    const mine = turn;
    if (engine) engine.stop();
    engine = null;
    cloud.user = user;
    cloud.known = true;
    cloud.busy = false;
    cloud.allowed = false;
    if (!user) {
      cloud.sync = 'off';
      changed();
      return;
    }
    cloud.problem = '';
    const last = await store.raw.getMeta('sync:uid', null);
    if (mine !== turn) return;
    if (last && last !== user.uid && !(await confirmAccount(user))) {
      if (mine !== turn) return;
      cloud.sync = 'paused';
      changed();
      return;
    }
    if (mine !== turn) return;
    cloud.sync = 'starting';
    changed();
    const started = createSync({
      store, remote: api.remote(user.uid), uid: user.uid, retention, onApplied,
      onStatus: (status) => {
        if (mine !== turn) return;
        cloud.sync = status;
        // 'sending' and 'synced' are reached only after the account's data was read, which the rules
        // allow only for the accounts they list.
        if (status === 'sending' || status === 'synced') cloud.allowed = true;
        changed();
      },
    });
    engine = started;
    try {
      await started.start();
    } catch {
      if (mine !== turn) return;
      cloud.sync = 'error';
      changed();
    }
  });
  if (pendingReturn) await finishReturn();
  changed();
}

function goToGoogle() {
  const nonce = newNonce();
  localStorage.setItem(NONCE, nonce);
  location.assign(googleUrl({ clientId: config.googleClientId, redirectUri: returnAddress(location), nonce }));
}

/** Sign in with Google. Call it straight from a tap. */
export async function signIn() {
  if (!api || cloud.busy) return;
  cloud.problem = '';
  // From the home screen a popup may never report back, so the whole page goes to Google and returns.
  if (config.googleClientId && isStandalone(window)) {
    goToGoogle();
    return;
  }
  cloud.busy = true;
  changed();
  try {
    await api.signIn();
  } catch (error) {
    const code = (error && error.code) || '';
    const closed = code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
    const blocked = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(code);
    if (blocked && config.googleClientId) {
      goToGoogle();
      return;
    }
    if (!closed) cloud.problem = 'signin';
  } finally {
    cloud.busy = false;
    changed();
  }
}

export async function signOut() {
  if (api) await api.signOut();
}

/** Send queued changes now. Called when the connection returns or the app comes back to the front. */
export function syncNow() {
  if (engine) engine.flushNow();
}

/**
 * May a request of this kind go to Gemini now? The kinds are in src/ai/budget.js.
 * Only for an account that has been let in to its data, so a stranger who signs in on the public
 * site does not spend the owner's free allowance through these screens.
 */
export function canAsk(kind) {
  return Boolean(api && cloud.user && cloud.allowed && cloud.sync !== 'denied' && cloud.sync !== 'paused' && navigator.onLine !== false
    && allow(kind, use, config.dailyLimit, new Date()));
}

/** Why Gemini can or cannot say a word now: 'ok', 'off', 'signedOut', 'notAllowed', 'offline', or 'limit'. */
export function speechStatus() {
  const set = Boolean(config && config.speech);
  return whyNoSpeech({
    configured: set && cloud.configured,
    known: cloud.known,
    user: Boolean(cloud.user),
    allowed: Boolean(cloud.allowed),
    sync: cloud.sync,
    online: navigator.onLine !== false,
    budget: set && allow('speech', speechUse, config.speech.dailyLimit, new Date()),
  });
}

/** May a word be sent to a Gemini speech model now? Speech has its own models and its own daily allowance. */
export function canSpeak() {
  return Boolean(api && api.speak) && speechStatus() === 'ok';
}

/** Have Gemini say a text. Resolves to { mimeType, data }, the sound as base64. The speech models are tried in turn. */
export async function askSpeech(text) {
  if (!canSpeak()) throw Object.assign(new Error('Speech is not available now.'), { unavailable: true });
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const began = performance.now();
  const keepCount = () => store.raw.setMeta(SPEECH_USE, speechUse).catch(() => {});
  try {
    const { answer, model } = await askInTurn(config.speech.models, (which) => {
      speechUse = spend(speechUse, new Date());
      keepCount();
      return api.speak(text, which, config.speech.voice);
    }, {
      onFail: (which, error) => {
        if (local) console.warn(`Gemini speech model ${which.id} failed after ${Math.round(performance.now() - began)} ms:`, error && (error.message || error));
      },
    });
    if (local) console.info(`Gemini speech model ${model} answered in ${Math.round(performance.now() - began)} ms`);
    return answer;
  } catch (error) {
    if (error && error.quota) {
      speechUse = error.quota === 'day' ? exhaust(speechUse, new Date()) : rest(speechUse, new Date());
      keepCount();
    }
    throw error;
  }
}

const LONG = ['entry', 'sentences', 'picture', 'passage'];
/**
 * The models in the order to ask them. The passage is written once a day and nothing waits for it, so it goes to
 * the more careful model first, which is the last one in the config. That model allows only 20 requests a day.
 */
const inOrder = (kind) => (kind === 'passage' ? [...config.models].reverse() : config.models);

/**
 * Ask Gemini. Resolves to the parsed answer. The models in the config are tried in turn.
 * Rejects when Gemini is not available, when no model answers, or when all of them refuse for too many requests.
 */
export async function ask(kind, request) {
  if (!canAsk(kind)) throw Object.assign(new Error('Gemini is not available now.'), { unavailable: true });
  // On the local preview, each request's time and any failure go to the browser console.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const began = performance.now();
  // Long answers and pictures get each model's full wait. The shorter requests get a third of it.
  const models = inOrder(kind).map((model) => ({ ...model, timeoutMs: LONG.includes(kind) ? model.timeoutMs : Math.round(model.timeoutMs / 3) }));
  const count = () => {
    use = spend(use, new Date());
    store.raw.setMeta(USE, use).catch(() => {});
  };
  try {
    const { answer, model } = await askInTurn(models, (which) => {
      count();
      return api.generate(request, which);
    }, {
      onFail: (which, error) => {
        if (local) console.warn(`Gemini model ${which.id} failed a "${kind}" request after ${Math.round(performance.now() - began)} ms:`, error && (error.message || error));
      },
    });
    cloud.model = model;
    if (local) console.info(`Gemini model ${model} answered a "${kind}" request in ${Math.round(performance.now() - began)} ms`);
    return answer;
  } catch (error) {
    // Google refuses with the same code for "too many this minute" and "none left today".
    // Only the second stops requests for the day. The first stops them for two minutes.
    if (error && error.quota) {
      use = error.quota === 'day' ? exhaust(use, new Date()) : rest(use, new Date());
      store.raw.setMeta(USE, use).catch(() => {});
    }
    throw error;
  }
}
