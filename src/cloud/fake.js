// A stand-in for firebase.js. It is only in builds made with `npm run build -- --fake`, never in a release.
// It lets every screen be checked without a Firebase project: sign-in, sync states, and Gemini's answers.
// A page can set window.standIn = { delay, fail, failWord, quota, unknown, noPicture } to try the slow and failing cases.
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
    picture: { shows: 'a grey heron standing in water', searches: ['grey heron Ardea cinerea', 'grey heron wading'], article: 'Grey heron' },
    wrongMeanings: ['a low wall around a roof', 'the habit of arriving late', 'a tax paid in grain', 'a knot used by sailors'],
    wrongWords: ['standard', 'stanza', 'stamen', 'stannary'],
    confusables: [],
  };
}

const wordIn = (text) => (text.match(/^Word: (.*)$/m) || [])[1] || 'word';

function sentencesAnswer(text) {
  const word = wordIn(text);
  return {
    // The stand-in accepts the first two real sentences it was offered.
    realFits: [...text.matchAll(/^(\d+)\. "/gm)].map((match) => Number(match[1])).slice(0, 2),
    examples: [`Nobody on the stairs noticed the ${word} until noon.`, `She asked about the ${word} twice and got no answer.`, `The rain had spoiled the ${word} by then.`],
    gapSentences: ['The teacher asked for a ____ before the morning class.', 'Nobody had wanted the ____ before that week.', 'He left the ____ by the door and went up.'],
    uses: [
      { text: `The stand-in carried the ${word} home.`, ok: true, why: 'The stand-in says this one fits.' },
      { text: `They ${word} every Tuesday at four.`, ok: false, why: 'The stand-in says this one does not fit.' },
    ],
  };
}

/** Every sentence passes, except the one the stand-in wrote as a wrong use. */
function reviewAnswer(text) {
  const all = [...text.matchAll(/^(\d+)\. (.*)$/gm)];
  return { rightSense: all.filter((m) => !/every Tuesday at four/.test(m[2])).map((m) => Number(m[1])), otherMeaning: [], givesMeaning: [], awkward: [] };
}

function passageAnswer(text) {
  const words = [...text.matchAll(/^- (.+?): /gm)].map((match) => match[1]).slice(0, 3);
  const filler = 'and she went on through the wet grass, counting the gates as she had done when she was small, because the count had always come out wrong';
  return { plan: 'A walk.', passage: `The walk began early, ${filler}. ${words.map((word, i) => `At stop ${i + 1} there was a [[${word}]] beside the path, ${filler}.`).join(' ')} They were home by noon, and the count was right.` };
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
    async generate({ user: text, schema, images }) {
      await wait(knobs().delay ?? 900);
      if (knobs().quota) throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { quota: knobs().quota === 'day' ? 'day' : 'minute' });
      if (knobs().fail) throw new Error('stand-in Gemini failure');
      // standIn.failWord: every request about this one word fails. standIn.asked counts the requests for it and the others.
      const about = (text.match(/^(?:Word: (.*)|Looked up: "(.*)")$/m) || []).slice(1).find(Boolean) || '';
      if (knobs().asked) knobs().asked[about] = (knobs().asked[about] || 0) + 1;
      if (knobs().failWord && about === knobs().failWord) throw new Error('stand-in failure for one word');
      const keys = Object.keys(schema.properties);
      if (keys.includes('meaning')) return entryAnswer(text);
      if (keys.includes('gapSentences')) return sentencesAnswer(text);
      if (keys.includes('rightSense')) return reviewAnswer(text);
      if (keys.includes('onePiece')) return { onePiece: true, misused: [] };
      // standIn.noPicture: none of the pictures shows the word.
      if (keys.includes('best')) return { best: knobs().noPicture ? 0 : 2, others: [1], seen: `A picture the stand-in picked, number 2 of ${(images || []).length}.`, link: 'The stand-in says to look at the top.', x: 50, y: 15 };
      if (keys.includes('searches')) return { shows: 'a grey heron', searches: ['grey heron Ardea cinerea'], article: '' };
      if (keys.includes('fits')) return /\bwrong\b/i.test(text.split('sentence:')[1] || '') ? { fits: false, comment: 'The stand-in says this misses the meaning.' } : { fits: true, comment: 'The stand-in says this fits the meaning.' };
      if (keys.includes('passage')) return passageAnswer(text);
      // A picture for the place game: the first one on the list.
      if (keys.includes('item')) return { item: (text.match(/^- ([a-z0-9-]+):/m) || [])[1] || '' };
      return { facts: [`A new stand-in fact, number ${Date.now() % 1000}.`, `Another new stand-in fact, number ${(Date.now() + 1) % 1000}.`] };
    },
  };
}
