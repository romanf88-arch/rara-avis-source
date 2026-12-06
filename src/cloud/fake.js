// A stand-in for firebase.js. It is only in builds made with `npm run build -- --fake`, never in a release.
// It lets every screen be checked without a Firebase project: sign-in, sync states, and Gemini's answers.
// A page can set window.standIn = { delay, fail, quota, unknown } to try the slow and failing cases.
const USER = { uid: 'stand-in-user', email: 'reader@example.com', name: 'Test Reader' };
const KEY = 'rara-avis:stand-in-user';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const knobs = () => (typeof window !== 'undefined' && window.standIn) || {};

function entryAnswer(text) {
  const word = (text.match(/^Looked up: "(.*)"$/m) || [])[1] || 'word';
  return {
    known: !knobs().unknown,
    head: word.toLowerCase(),
    forms: [],
    pos: 'noun',
    lang: 'Latin',
    topic: 'language',
    meaning: 'a stand-in meaning that the test build wrote in place of Gemini',
    literal: '',
    respell: 'STAND-in',
    ipa: '/ˈstænd.ɪn/',
    origin: 'The test build wrote this origin. No dictionary text was reworded.',
    root: 'Latin stare',
    related: [{ word: 'station', gloss: 'a place where something stands' }],
    facts: ['This fact came from the stand-in.', 'A second stand-in fact.', 'A third stand-in fact.'],
    examples: ['The first stand-in example sentence.', 'The second one is set somewhere else.', 'The third one is the shortest.'],
    picture: { shows: 'a grey heron standing in water', searches: ['grey heron Ardea cinerea'], link: 'The heron stands in for the real picture.' },
    wrongMeanings: ['a low wall around a roof', 'the habit of arriving late', 'a tax paid in grain', 'a knot used by sailors'],
    wrongWords: ['standard', 'stanza', 'stamen', 'stannary'],
    gapSentences: ['The teacher needed a ____ for the morning class.', 'Nobody had asked for a ____ before.', 'She was only a ____ until the real one arrived.'],
    uses: [
      { text: 'The stand-in sentence uses it correctly.', ok: true, why: 'The stand-in says this one fits.' },
      { text: 'The stand-in sentence misuses it.', ok: false, why: 'The stand-in says this one does not fit.' },
    ],
    models: ['A first model sentence from the stand-in.', 'A second model sentence from the stand-in.'],
    confusables: [],
    // The stand-in accepts the first two real sentences it was offered.
    realFits: [...text.matchAll(/^(\d+)\. "/gm)].map((match) => Number(match[1])).slice(0, 2),
  };
}

function passageAnswer(text) {
  const words = [...text.matchAll(/^- (.+?): /gm)].map((match) => match[1]);
  return { passage: `The walk began early. ${words.map((word, i) => `Stop ${i + 1} had a [[${word}]] beside the path.`).join(' ')} They were home by noon.` };
}

export async function connect() {
  let user = localStorage.getItem(KEY) ? USER : null;
  const watchers = new Set();
  const tell = () => watchers.forEach((fn) => fn(user));
  const held = { entries: new Map(), log: new Map(), profile: null };
  const listeners = new Set();
  let n = 0;

  return {
    onUser(fn) {
      watchers.add(fn);
      queueMicrotask(() => fn(user));
      return () => watchers.delete(fn);
    },
    async signIn() {
      await wait(400);
      if (knobs().fail) throw Object.assign(new Error('stand-in sign-in failure'), { code: 'auth/internal-error' });
      user = USER;
      localStorage.setItem(KEY, '1');
      tell();
    },
    async finishReturn() {
      user = USER;
      localStorage.setItem(KEY, '1');
      tell();
    },
    async signOut() {
      user = null;
      localStorage.removeItem(KEY);
      tell();
    },
    remote() {
      return {
        listen({ onBatch, onError }) {
          if (knobs().denied) {
            queueMicrotask(() => onError(Object.assign(new Error('denied'), { code: 'permission-denied' })));
            return () => {};
          }
          const first = { entries: [...held.entries.values()], log: [...held.log.values()], profile: held.profile, cursor: { n }, ready: true };
          setTimeout(() => onBatch(structuredClone(first)), 300);
          listeners.add(onBatch);
          return () => listeners.delete(onBatch);
        },
        async push({ entries = [], gone = [], log = [], profile = null }) {
          await wait(knobs().delay ?? 500);
          if (knobs().fail) throw new Error('stand-in push failure');
          n += 1;
          [...entries, ...gone].forEach((entry) => held.entries.set(entry.id, structuredClone(entry)));
          log.forEach((record) => held.log.set(record.id, structuredClone(record)));
          if (profile) held.profile = structuredClone(profile);
        },
      };
    },
    /** A short tone in place of a spoken word. */
    async speak() {
      await wait(knobs().delay ?? 900);
      if (knobs().quota) throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { quota: knobs().quota === 'day' ? 'day' : 'minute' });
      if (knobs().fail) throw new Error('stand-in Gemini failure');
      const rate = 24000;
      const count = rate * 0.4;
      let text = '';
      for (let i = 0; i < count; i += 1) {
        const value = Math.round(9000 * Math.sin((2 * Math.PI * 523 * i) / rate)) & 0xffff;
        text += String.fromCharCode(value & 0xff, value >> 8);
      }
      return { mimeType: `audio/L16;codec=pcm;rate=${rate}`, data: btoa(text) };
    },
    async generate({ user: text, schema }) {
      await wait(knobs().delay ?? 900);
      if (knobs().quota) throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { quota: knobs().quota === 'day' ? 'day' : 'minute' });
      if (knobs().fail) throw new Error('stand-in Gemini failure');
      const keys = Object.keys(schema.properties);
      if (keys.includes('meaning')) return entryAnswer(text);
      if (keys.includes('fits')) return /\bwrong\b/i.test(text.split('sentence:')[1] || '') ? { fits: false, comment: 'The stand-in says this misses the meaning.' } : { fits: true, comment: 'The stand-in says this fits the meaning.' };
      if (keys.includes('passage')) return passageAnswer(text);
      // A picture for the place game: the first one on the list.
      if (keys.includes('item')) return { item: (text.match(/^- ([a-z0-9-]+):/m) || [])[1] || '' };
      return { facts: [`A new stand-in fact, number ${Date.now() % 1000}.`, `Another new stand-in fact, number ${(Date.now() + 1) % 1000}.`] };
    },
  };
}
