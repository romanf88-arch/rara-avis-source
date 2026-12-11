// Spoken files: a word said by a Gemini speech model, kept as a sound file. No DOM, no Firebase.
//
// A word gets one only when Wiktionary has no recording of it. The reason for a file at all: an iPhone
// in silent mode mutes the built-in voice of a web page and does not mute a sound file.

import { normalize } from '../core/text.js';
import { isUnmetListed } from '../core/entry.js';

/** The text sent to the speech model: the head word alone, because the model says its input exactly as written. */
export function speechText(entry) {
  return String((entry && entry.head) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * Does this saved word need a spoken file? It was checked for a recording and none was found.
 * `meeting`: the word is in the study session on screen, so a listed word he has not met yet counts too.
 */
export function needsSpeech(entry, { meeting = false } = {}) {
  // Speech requests are few (about 20 a day), so in the background a listed word waits until he meets it in a session.
  if (!meeting && isUnmetListed(entry)) return false;
  const say = (entry && entry.say) || {};
  return Boolean(say.audioChecked) && !say.audio && Boolean(speechText(entry));
}

/**
 * The name a spoken file is kept under: the entry's id and its head word. It changes when the head word
 * is edited, so an edited word is spoken again. Only letters, digits, and hyphens.
 */
export function spokenKey(entry) {
  const plain = (text) => normalize(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const head = normalize(speechText(entry));
  // Letters outside a to z would all become hyphens, so their codes are kept as well.
  const codes = [...head].filter((ch) => /[^a-z0-9 -]/.test(ch)).map((ch) => ch.codePointAt(0).toString(36)).join('');
  return [plain(String(entry.id || '')), plain(head), codes].filter(Boolean).join('--');
}

function fromBase64(data) {
  const text = atob(String(data || ''));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

const tag = (bytes, at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

/**
 * The bytes of a WAV file from a speech answer { mimeType, data }, where data is base64.
 * Gemini answers with a whole WAV file, or with raw 16-bit sound ("audio/L16;rate=24000") that gets a
 * header here. Throws when the answer is not sound.
 */
export function wavBytes(answer) {
  const type = String((answer && answer.mimeType) || '').toLowerCase();
  if (!type.startsWith('audio/')) throw new Error('The answer is not sound.');
  const bytes = fromBase64(answer.data);
  if (!bytes.length) throw new Error('The answer holds no sound.');
  if (bytes.length > 12 && tag(bytes, 0) === 'RIFF' && tag(bytes, 8) === 'WAVE') return bytes;
  if (!/^audio\/(l16|pcm)/.test(type)) throw new Error(`This kind of sound cannot be kept: ${type}`);
  const rate = Number((type.match(/rate=(\d+)/) || [])[1]) || 24000;
  const wav = new Uint8Array(44 + bytes.length);
  const view = new DataView(wav.buffer);
  const write = (at, text) => { for (let i = 0; i < text.length; i += 1) wav[at + i] = text.charCodeAt(i); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + bytes.length, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true); // size of the format part
  view.setUint16(20, 1, true); // plain samples, not compressed
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // bytes a second
  view.setUint16(32, 2, true); // bytes for one sample
  view.setUint16(34, 16, true); // bits for one sample
  write(36, 'data');
  view.setUint32(40, bytes.length, true);
  wav.set(bytes, 44);
  return wav;
}

/** What a WAV file holds: { rate, channels, bits, seconds, peak }. Null when it is not plain 16-bit WAV. */
export function readWav(bytes) {
  if (!bytes || bytes.length < 44 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WAVE') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(bytes, at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 24 <= bytes.length) {
      format = { kind: view.getUint16(at + 8, true), channels: view.getUint16(at + 10, true), rate: view.getUint32(at + 12, true), bits: view.getUint16(at + 22, true) };
    }
    if (id === 'data') {
      if (!format || format.kind !== 1 || format.bits !== 16 || !format.rate || !format.channels) return null;
      const length = Math.min(size, bytes.length - (at + 8));
      const count = Math.floor(length / 2);
      let peak = 0;
      for (let i = 0; i < count; i += 1) {
        const value = Math.abs(view.getInt16(at + 8 + i * 2, true));
        if (value > peak) peak = value;
      }
      const seconds = Math.round((count / format.channels / format.rate) * 100) / 100;
      return { rate: format.rate, channels: format.channels, bits: format.bits, seconds, peak };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** Can this file stand for a spoken word? Between a fifth of a second and 12 seconds, and not silence. */
export function usable(bytes) {
  const info = readWav(bytes);
  return Boolean(info && info.seconds >= 0.2 && info.seconds <= 12 && info.peak >= 500);
}

/**
 * Make the spoken file for one saved word that needs it, newest saved first.
 *   entries: the saved entries.
 *   has(key): is a file kept under this name?
 *   canSpeak(): may a speech request be sent now?
 *   speak(text): resolves to a speech answer { mimeType, data }.
 *   keep(key, bytes): keeps the file.
 *   skip: a Set of names not to ask for again in this run.
 *   first: the id of the word on screen, or the ids of the words coming up in a study session, in order. They go
 *     before the others, because he is waiting for them.
 *   began(id): called just before the request is sent.
 * Resolves to { id, done } for the word it handled, { id, failed, quota } when the request did not get
 * through, or null when no word needs a file or speech is not allowed now.
 */
export async function speakNext({ entries, has, canSpeak, speak, keep, skip = new Set(), first = null, began = () => {} }) {
  // `first`: one id, or a list of ids in order (the words coming up in a study session). They go before the others.
  const wanted = [].concat(first || []);
  const rank = (entry) => (wanted.includes(entry.id) ? wanted.indexOf(entry.id) : wanted.length);
  const waiting = entries
    .filter((entry) => needsSpeech(entry, { meeting: wanted.includes(entry.id) }))
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')))
    .sort((a, b) => rank(a) - rank(b));
  let entry = null;
  for (const candidate of waiting) {
    const key = spokenKey(candidate);
    if (skip.has(key) || await has(key)) continue;
    entry = candidate;
    break;
  }
  if (!entry || !canSpeak()) return null;
  const key = spokenKey(entry);
  let answer;
  began(entry.id);
  try {
    answer = await speak(speechText(entry));
  } catch (error) {
    return { id: entry.id, failed: true, quota: (error && error.quota) || undefined };
  }
  let bytes = null;
  try {
    bytes = wavBytes(answer);
  } catch {
    bytes = null;
  }
  if (!bytes || !usable(bytes)) {
    skip.add(key);
    return { id: entry.id, done: false };
  }
  await keep(key, bytes);
  return { id: entry.id, done: true };
}

/**
 * How long to wait before the next speech request, in milliseconds. Google allows three a minute on the
 * free plan. `times` are the moments of the requests already sent. Three may go out at once; the next
 * one waits until a minute and a second have passed since the oldest of the last three.
 */
export function waitBeforeNext(times, now, perMinute = 3) {
  const recent = times.filter((time) => now - time < 60000).sort((a, b) => a - b);
  if (recent.length < perMinute) return 0;
  return Math.max(0, recent[recent.length - perMinute] + 61000 - now);
}

/**
 * Why Gemini cannot say a word now, as one word the screen turns into a sentence:
 * 'ok' (it can), 'off' (this copy of the app has no account service), 'starting' (the app does not know
 * yet who is signed in, or the account is still being let in), 'signedOut', 'notAllowed' (the account is
 * not the owner's), 'offline', 'limit' (the day's or the minute's allowance is used).
 * `known` is false until the app has heard whether anyone is signed in.
 */
export function whyNoSpeech({ configured, known, user, allowed, sync, online, budget }) {
  if (!configured) return 'off';
  if (!known) return 'starting';
  if (!user) return 'signedOut';
  if (sync === 'denied' || sync === 'paused') return 'notAllowed';
  if (!allowed) return sync === 'starting' ? 'starting' : 'notAllowed';
  if (!online) return 'offline';
  if (!budget) return 'limit';
  return 'ok';
}
