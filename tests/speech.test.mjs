import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speechText, needsSpeech, spokenKey, wavBytes, readWav, usable, speakNext } from '../src/ai/speech.js';
import { allow, spend } from '../src/ai/budget.js';

const NOW = new Date('2026-12-04T22:00:00.000Z');

/** Raw 16-bit sound: a tone of the given loudness, or silence. */
function pcm(seconds, rate = 24000, peak = 12000) {
  const count = Math.round(seconds * rate);
  const bytes = new Uint8Array(count * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < count; i += 1) view.setInt16(i * 2, Math.round(peak * Math.sin((2 * Math.PI * 440 * i) / rate)), true);
  return bytes;
}
const base64 = (bytes) => Buffer.from(bytes).toString('base64');
const checked = (id, extra = {}) => ({ id, head: id, savedAt: '2026-12-01T10:00:00.000Z', say: { respell: '', ipa: '', audio: null, audioSrc: null, audioChecked: '2026-12-04T20:00:00.000Z' }, ...extra });

test('the text to speak is the head word alone', () => {
  assert.equal(speechText({ head: '  sub specie   aeternitatis ' }), 'sub specie aeternitatis');
  assert.equal(speechText({ head: '' }), '');
  assert.equal(speechText({}), '');
  assert.equal(speechText({ head: 'x'.repeat(200) }).length, 80);
});

test('a word needs a spoken file only after it was checked for a recording and none was found', () => {
  assert.equal(needsSpeech(checked('chatoyancy')), true);
  assert.equal(needsSpeech({ id: 'new', head: 'new', say: { audio: null } }), false, 'not checked for a recording yet');
  const recorded = checked('happy');
  recorded.say.audio = 'https://upload.wikimedia.org/x.mp3';
  assert.equal(needsSpeech(recorded), false);
  assert.equal(needsSpeech({ id: 'x', head: '', say: { audioChecked: 'yes' } }), false);
});

test('the name of a spoken file changes when the head word changes', () => {
  const before = spokenKey({ id: 'koppie', head: 'koppie' });
  assert.equal(before, spokenKey({ id: 'koppie', head: 'Koppie ' }));
  assert.notEqual(before, spokenKey({ id: 'koppie', head: 'kopje' }));
  assert.match(before, /^[a-z0-9-]+$/);
});

test('a WAV answer is kept as it is', () => {
  const wav = wavBytes({ mimeType: 'audio/L16;codec=pcm;rate=24000', data: base64(pcm(0.5)) });
  const again = wavBytes({ mimeType: 'audio/wav', data: base64(wav) });
  assert.deepEqual(again, wav);
});

test('raw sound gets a WAV header with its own rate', () => {
  const raw = pcm(0.5, 16000);
  const wav = wavBytes({ mimeType: 'audio/L16;codec=pcm;rate=16000', data: base64(raw) });
  const text = (from, to) => String.fromCharCode(...wav.slice(from, to));
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 12), 'WAVE');
  assert.equal(wav.length, 44 + raw.length);
  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(4, true), 36 + raw.length);
  assert.equal(view.getUint16(22, true), 1, 'one channel');
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16, 'bits per sample');
  assert.equal(view.getUint32(40, true), raw.length);
  assert.deepEqual(readWav(wav), { rate: 16000, channels: 1, bits: 16, seconds: 0.5, peak: 12000 });
});

test('raw sound with no rate in its type is taken as 24000 a second', () => {
  const wav = wavBytes({ mimeType: 'audio/l16', data: base64(pcm(1)) });
  assert.equal(readWav(wav).rate, 24000);
  assert.equal(readWav(wav).seconds, 1);
});

test('an answer that is not sound is refused', () => {
  assert.throws(() => wavBytes({ mimeType: 'text/plain', data: base64(pcm(0.5)) }), /sound/i);
  assert.throws(() => wavBytes({ mimeType: 'audio/wav', data: '' }), /sound/i);
  assert.throws(() => wavBytes(null), /sound/i);
  assert.equal(readWav(new Uint8Array([1, 2, 3])), null);
});

test('silence, a click, and a very long file are not usable', () => {
  const wav = (seconds, peak) => wavBytes({ mimeType: 'audio/l16;rate=24000', data: base64(pcm(seconds, 24000, peak)) });
  assert.equal(usable(wav(0.8, 12000)), true);
  assert.equal(usable(wav(0.8, 0)), false, 'silence');
  assert.equal(usable(wav(0.05, 12000)), false, 'too short to be a word');
  assert.equal(usable(wav(25, 12000)), false, 'too long');
  assert.equal(usable(new Uint8Array(10)), false);
});

test('speech has its own daily count', () => {
  let use = null;
  for (let i = 0; i < 19; i += 1) use = spend(use, NOW);
  assert.equal(allow('speech', use, 20, NOW), true);
  use = spend(use, NOW);
  assert.equal(allow('speech', use, 20, NOW), false);
});

function rig({ entries, kept = new Map(), allowed = true, answer }) {
  const asked = [];
  return {
    asked,
    kept,
    deps: {
      entries,
      has: async (key) => kept.has(key),
      canSpeak: () => allowed,
      speak: async (text) => {
        asked.push(text);
        if (answer instanceof Error) throw answer;
        return answer || { mimeType: 'audio/l16;rate=24000', data: base64(pcm(0.8)) };
      },
      keep: async (key, bytes) => { kept.set(key, bytes); },
      skip: new Set(),
    },
  };
}

test('the newest saved word with no recording and no spoken file is spoken, and the file is kept', async () => {
  const old = checked('nilotic', { savedAt: '2026-12-01T10:00:00.000Z' });
  const fresh = checked('chatoyancy', { savedAt: '2026-12-03T10:00:00.000Z' });
  const recorded = checked('happy', { savedAt: '2026-12-04T10:00:00.000Z' });
  recorded.say.audio = 'https://upload.wikimedia.org/x.mp3';
  const r = rig({ entries: [old, recorded, fresh] });
  assert.deepEqual(await speakNext(r.deps), { id: 'chatoyancy', done: true });
  assert.deepEqual(r.asked, ['chatoyancy']);
  assert.equal(readWav(r.kept.get(spokenKey(fresh))).seconds, 0.8);
  assert.deepEqual(await speakNext(r.deps), { id: 'nilotic', done: true });
  assert.equal(await speakNext(r.deps), null, 'nothing is left');
  assert.deepEqual(r.asked, ['chatoyancy', 'nilotic']);
});

test('nothing is asked when speech is not allowed now', async () => {
  const r = rig({ entries: [checked('chatoyancy')], allowed: false });
  assert.equal(await speakNext(r.deps), null);
  assert.deepEqual(r.asked, []);
});

test('a failed request is reported and nothing is kept', async () => {
  const r = rig({ entries: [checked('chatoyancy')], answer: Object.assign(new Error('RESOURCE_EXHAUSTED'), { quota: 'day' }) });
  assert.deepEqual(await speakNext(r.deps), { id: 'chatoyancy', failed: true, quota: 'day' }, 'the answer names the word, so its screen can say that it failed');
  assert.equal(r.kept.size, 0);
});

test('sound that is not usable is not kept, and the word is not asked for again in this run', async () => {
  const r = rig({ entries: [checked('chatoyancy')], answer: { mimeType: 'audio/l16;rate=24000', data: base64(pcm(0.8, 24000, 0)) } });
  assert.deepEqual(await speakNext(r.deps), { id: 'chatoyancy', done: false });
  assert.equal(r.kept.size, 0);
  assert.equal(await speakNext(r.deps), null);
  assert.deepEqual(r.asked, ['chatoyancy']);
});

// ---------- the word on screen first, pacing, and the reason shown when there is no file ----------

test('the word he is looking at is spoken before the others', async () => {
  const { speakNext: next } = await import('../src/ai/speech.js');
  const old = checked('chatoyancy', { savedAt: '2026-12-01T10:00:00.000Z' });
  const fresh = checked('torii', { savedAt: '2026-12-03T10:00:00.000Z' });
  const r = rig({ entries: [old, fresh] });
  assert.deepEqual(await next({ ...r.deps, first: 'chatoyancy' }), { id: 'chatoyancy', done: true });
  assert.deepEqual(await next({ ...r.deps, first: 'chatoyancy' }), { id: 'torii', done: true }, 'it has a file now, so the newest is next');
  const recorded = checked('happy');
  recorded.say.audio = 'https://upload.wikimedia.org/x.mp3';
  const r2 = rig({ entries: [recorded, fresh] });
  assert.deepEqual(await next({ ...r2.deps, first: 'happy' }), { id: 'torii', done: true }, 'a word with a recording is never spoken');
});

test('the words coming up in a study session are spoken first, a listed word he is meeting now included', async () => {
  // A word from an added list got no file until it was met, and the session never asked for one, so a silent
  // iPhone muted the computer voice in study.
  const listed = checked('chatoyancy', { from: 'list', level: 0, savedAt: '2026-12-01T10:00:00.000Z' });
  const next = checked('nilotic', { from: 'list', level: 0, savedAt: '2026-12-02T10:00:00.000Z' });
  const other = checked('torii', { savedAt: '2026-12-03T10:00:00.000Z' });
  assert.equal(needsSpeech(listed), false, 'in the background a listed word still waits until it is met');
  assert.equal(needsSpeech(listed, { meeting: true }), true);
  const r = rig({ entries: [listed, next, other] });
  const first = ['chatoyancy', 'nilotic'];
  assert.deepEqual(await speakNext({ ...r.deps, first }), { id: 'chatoyancy', done: true });
  assert.deepEqual(await speakNext({ ...r.deps, first }), { id: 'nilotic', done: true });
  assert.deepEqual(await speakNext({ ...r.deps, first }), { id: 'torii', done: true });
  const alone = rig({ entries: [listed] });
  assert.equal(await speakNext(alone.deps), null, 'not asked for when no session wants it');
});

test('three requests may go out at once, and the fourth waits until a minute has passed since the first', async () => {
  const { waitBeforeNext } = await import('../src/ai/speech.js');
  const t = NOW.getTime();
  assert.equal(waitBeforeNext([], t), 0);
  assert.equal(waitBeforeNext([t - 5000, t - 2000], t), 0);
  assert.equal(waitBeforeNext([t - 9000, t - 6000, t - 3000], t), 52000);
  assert.equal(waitBeforeNext([t - 70000, t - 6000, t - 3000], t), 0, 'a request older than a minute no longer counts');
  assert.equal(waitBeforeNext([t - 200000, t - 59000, t - 58000, t - 57000], t), 2000);
});

test('the reason there is no Gemini sound is named', async () => {
  const { whyNoSpeech } = await import('../src/ai/speech.js');
  const ok = { configured: true, known: true, user: true, allowed: true, sync: 'synced', online: true, budget: true };
  assert.equal(whyNoSpeech(ok), 'ok');
  assert.equal(whyNoSpeech({ ...ok, known: false, user: false, allowed: false }), 'starting', 'in the first second the app does not know yet who is signed in');
  assert.equal(whyNoSpeech({ ...ok, allowed: false, sync: 'starting' }), 'starting', 'signed in, and the account is still being let in');
  assert.equal(whyNoSpeech({ ...ok, configured: false }), 'off');
  assert.equal(whyNoSpeech({ ...ok, user: false }), 'signedOut');
  assert.equal(whyNoSpeech({ ...ok, allowed: false, sync: 'error' }), 'notAllowed');
  assert.equal(whyNoSpeech({ ...ok, sync: 'denied' }), 'notAllowed');
  assert.equal(whyNoSpeech({ ...ok, online: false }), 'offline');
  assert.equal(whyNoSpeech({ ...ok, budget: false }), 'limit');
  assert.equal(whyNoSpeech({ ...ok, user: false, online: false }), 'signedOut', 'signing in comes first');
});
