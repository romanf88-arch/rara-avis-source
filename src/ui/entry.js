// One entry: its picture, pronunciation, meaning, origin, facts, examples, and study state.
// Also the lookup result screen and the edit screen.
import { h, pictureFrame, mount, icon, toast, rerender, softRender, sourceLine, whenText, SOURCE_NAMES } from './dom.js';
import { app, entryById, putEntry, putQuietly, removeEntry, rememberLookup, forgetLookup, aiTools, trouble, fillWaiting, fillRecordings, fillSpoken, speech, cannotBeSpoken, fillPlaceWords } from './state.js';
import { cloud, canAsk, speechStatus } from '../cloud/index.js';
import { complete } from '../ai/fill.js';
import { needsSentences, writeSentences } from '../ai/sentences.js';
import { needsPicture, choosePicture } from '../ai/pictures.js';
import { normalize } from '../core/text.js';
import { speak } from './speak.js';
import { spokenUrl, prepareSpoken } from './spoken.js';
import { needsSpeech } from '../ai/speech.js';
import { lookup, saveEntry } from '../sources/lookup.js';
import { commonsUrl, parseCommons } from '../sources/commons.js';
import { fetchJson } from '../sources/net.js';
import { related } from '../core/sort.js';
import { isKnown, stateOf, startOver, needsAi, formsOf, slug, shownExamples, editLines, isListedWaiting, TOPICS, LANGS } from '../core/entry.js';
import { createLock } from '../core/busy.js';
import { claim } from '../core/list.js';
import { wordnikExamplesUrl, parseWordnikExamples, wordnikProblem } from '../sources/wordnik.js';

// Wordnik examples for this visit only, kept in memory. Its terms do not allow storing them.
const wordnikSeen = new Map();

/** Wordnik's example sentences for an entry, fetched live with his key. Nothing here is saved. */
function wordnikBlock(entry) {
  const key = app.keys.wordnik;
  if (!key) return null;
  const page = `https://www.wordnik.com/words/${encodeURIComponent(entry.head)}`;
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });
  const draw = (result) => {
    if (result.problem) {
      mount(box, h('p', { class: 'small muted' }, result.problem));
      return;
    }
    if (!result.examples.length) {
      mount(box, h('p', { class: 'small muted' }, 'Wordnik has no example sentences for this.'));
      return;
    }
    mount(box,
      h('ul', {}, result.examples.map((example) => h('li', {},
        example.text, ' ',
        h('span', { class: 'small muted' }, '(',
          example.url ? h('a', { class: 'ui-link ui-focus', href: example.url, target: '_blank', rel: 'noopener' }, example.title || 'source') : (example.title || 'source'),
          example.year ? `, ${example.year}` : '', ')')))),
      h('p', { class: 'small muted' }, 'From ', h('a', { class: 'ui-link ui-focus', href: page, target: '_blank', rel: 'noopener' }, 'Wordnik'), '. Shown while you are online and not saved.'));
  };
  if (wordnikSeen.has(entry.head)) {
    draw(wordnikSeen.get(entry.head));
  } else if (navigator.onLine === false) {
    mount(box, h('p', { class: 'small muted' }, 'Wordnik examples appear when you are online.'));
  } else {
    mount(box, h('div', { class: 'skel line' }), h('div', { class: 'skel line', style: 'width: 80%' }));
    fetchJson(wordnikExamplesUrl(entry.head, key))
      .then((res) => ({ problem: wordnikProblem(res.status), examples: res.status === 200 ? parseWordnikExamples(res.json) : [] }))
      .catch(() => ({ problem: 'Wordnik did not answer.', examples: [] }))
      .then((result) => {
        if (!result.problem) wordnikSeen.set(entry.head, result);
        draw(result);
      });
  }
  return box;
}

const saving = createLock();

/** What a text is credited to. A quotation from a book names its author, the work, and the year. */
const creditOf = (item) => (item.cite ? `${item.cite}. From Wiktionary` : SOURCE_NAMES[item.src] || item.src);

/** A list of texts with their sources: one label under the list when they all share a source, else one per item. */
function sourcedList(items) {
  const same = items.every((item) => creditOf(item) === creditOf(items[0]));
  return [
    h('ul', {}, items.map((item) => h('li', {}, item.text, !same && ' ', !same && h('span', { class: 'small muted' }, `(${creditOf(item)})`)))),
    same && h('p', { class: 'small muted' }, creditOf(items[0])),
  ];
}

const backBar = (right) => h('header', { class: 'bar' },
  h('a', { class: 'textbtn ui-dim ui-focus', href: `#${app.listRoute}` }, icon('back'), app.listRoute === 'library' ? 'Library' : 'Today'),
  right);

/** Shrink a photo he picked to at most 640 px and return it as a data address. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a picture')); };
    img.src = url;
  });
}

/**
 * The newest copy of a saved entry. A screen keeps the entry it was drawn with, and sync or Gemini may
 * have replaced that entry since. Every handler that saves applies its change to this copy.
 */
const live = (entry, saved = true) => (saved && entryById(entry.id)) || entry;

/**
 * Is Gemini choosing this part of the entry right now, so the old or unchecked one is not shown? `busy` is true for
 * a lookup while its requests run, and for a saved word on its own screen, because it goes first. An entry shown
 * beside the library on a wide screen shows what it has.
 */
const beingChosen = (entry, busy, kind) => busy && canAsk(kind) && !trouble.has(entry.id);

function pictureBlock(shown, saved, busy) {
  const picture = shown.picture;
  const entry = shown;
  const file = h('input', { type: 'file', accept: 'image/*', class: 'sr', id: `photo-${entry.id}`, onChange: async (event) => {
    const chosen = event.target.files[0];
    if (!chosen) return;
    try {
      const data = await shrinkPhoto(chosen);
      const target = live(shown, saved);
      target.picture = { thumb: data, url: data, alt: `Your photo for ${target.head}`, caption: '', credit: 'You', license: 'Your photo', page: '', src: 'you' };
      if (saved) await putEntry(target);
      rerender();
    } catch {
      toast('That file could not be read as a picture.');
    }
  } });
  const another = h('button', { type: 'button', class: 'linkbtn ui-dim ui-focus', onClick: async () => {
    const entry = live(shown, saved);
    if (!entry.pictureChoices || entry.pictureChoices.length < 2) {
      another.textContent = 'Looking...';
      try {
        const res = await fetchJson(commonsUrl(entry.head));
        entry.pictureChoices = res.status === 200 ? parseCommons(res.json).slice(0, 6).map((p) => ({ ...p, alt: `A picture for ${entry.head}` })) : [];
      } catch {
        entry.pictureChoices = [];
      }
    }
    const choices = entry.pictureChoices;
    if (!choices.length) {
      another.textContent = 'Another picture';
      toast('No other picture was found.');
      return;
    }
    const at = choices.findIndex((p) => entry.picture && p.thumb === entry.picture.thumb);
    // `picked` records that he chose this picture, so a later rewrite of the entry leaves it alone.
    const { unseen, ...next } = choices[(at + 1) % choices.length];
    entry.picture = { ...next, picked: true };
    if (saved) await putEntry(entry);
    rerender();
  } }, 'Another picture');
  const own = h('label', { class: 'linkbtn ui-dim ui-focus', for: `photo-${entry.id}`, tabindex: '0', onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, 'Use my own photo');
  // The first search result is not shown while Gemini can look at it, because it is often the wrong thing.
  // An older picture of a saved word is looked at again when he opens the word, so it waits in the same way.
  if (picture && (needsPicture(entry) || (picture.unseen && (!saved || needsAi(entry)))) && beingChosen(entry, busy, 'picture')) {
    return h('div', { role: 'status' }, h('div', { class: 'skel pic' }), h('p', { class: 'small muted', style: 'margin-top: 8px' }, 'Choosing a picture.'));
  }
  if (!picture) {
    return h('div', { class: 'notice small' }, h('p', {}, entry.looked && entry.looked.v ? 'No picture was found that shows this meaning.' : 'This entry has no picture yet.'), h('div', { class: 'actions' }, another, own), file);
  }
  const credit = picture.src === 'you' ? 'Your photo' : `${picture.credit}, ${picture.license}, Wikimedia Commons`;
  return h('figure', {},
    pictureFrame(picture, picture.alt || `A picture for ${entry.head}`),
    picture.caption && h('figcaption', { class: 'caption small' }, h('span', {}, picture.caption)),
    (picture.link || (picture.hinted && entry.pictureHint && entry.pictureHint.link)) && h('p', { class: 'small', style: 'margin-top: 8px' },
      picture.link || entry.pictureHint.link, ' ', h('span', { class: 'muted' }, '(Written by AI)')),
    h('div', { class: 'caption small muted' },
      picture.page ? h('a', { class: 'ui-dim ui-focus', href: picture.page, target: '_blank', rel: 'noopener' }, credit) : h('span', {}, credit)),
    h('div', { class: 'actions small', style: 'margin-top: 8px' }, another, own), file);
}

/** "Dvortygirl, CC BY-SA 3.0, Wikimedia Commons": who made the recording and under which license. */
const recordingCredit = (say) => [say.audioCredit, say.audioLicense, 'Wikimedia Commons'].filter(Boolean).join(', ');
// An iPad reports itself as a Mac, so touch points are checked too.
const IPHONE = typeof navigator !== 'undefined'
  && (/iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/**
 * The line under the speaker button when the word has neither a recording nor a spoken file yet.
 * It names the voice in use, and says whether Gemini's sound is on its way or why it is not.
 */
function voiceNote(entry, saved) {
  const voice = `The audio is a computer voice and can be wrong for rare words.${IPHONE ? ' An iPhone in silent mode mutes this voice.' : ''}`;
  if (!saved || !needsSpeech(entry)) return voice;
  if (speech.nowId === entry.id) return `${voice} Gemini is making a sound file for this word. It can take a minute.`;
  if (cannotBeSpoken(entry)) return `${voice} Gemini's sound for this word could not be used.`;
  const why = speechStatus();
  if (why === 'starting') return `${voice} Gemini will say this word shortly.`;
  if (why === 'signedOut') return `${voice} Sign in under Settings, and Gemini will say this word.`;
  if (why === 'limit') return `${voice} The free speech requests are used up for now. Gemini will say this word later.`;
  if (why === 'offline') return `${voice} With a connection, Gemini will say this word.`;
  if (why !== 'ok') return voice;
  if (speech.failed.has(entry.id)) return `${voice} Gemini could not say this word just now. Open the word again to try once more.`;
  return `${voice} Gemini will say this word shortly.`;
}

function statusLine(entry) {
  if (entry.retired) return ['Marked as known', 'It is out of study.'];
  if (stateOf(entry) === 'waiting') return ['Waiting for a meaning', 'It stays out of study until it has one.'];
  if (!(entry.level >= 1)) return ['New', 'It joins your next session.'];
  const next = entry.due ? `Next review ${whenText(new Date(entry.due))}` : '';
  return [isKnown(entry) ? 'Known, level 5 of 5' : `Level ${entry.level} of 5`, next];
}

/** For a saved word that holds only dictionary text: what will happen about the rest. */
function fillNote(entry) {
  if (!cloud.configured || !needsAi(entry)) return null;
  const now = app.inFlight.has(entry.id) || canAsk('entry');
  if (now) fillWaiting();
  const text = now ? 'The full entry is being written.'
    : cloud.user ? 'The full entry will be written when Gemini can be reached.'
    : 'Sign in under Settings to have the full entry written.';
  return h('p', { class: 'small muted', role: 'status' }, text);
}

/** Sentences he is typing under "Paste a sentence", by entry, so a redraw does not clear them. */
const drafts = new Map();

/** The example sentences. While Gemini is choosing the ones that fit the meaning, the unchecked ones are not shown. */
function examplesBlock(entry, busy) {
  const choosing = beingChosen(entry, busy, 'sentences') && !entry.sentences && (needsAi(entry) || needsSentences(entry));
  const list = shownExamples(entry).filter((example) => !choosing || example.src === 'you');
  return [
    list.length > 0 && sourcedList(list),
    choosing && h('p', { class: 'small muted', role: 'status' }, 'Choosing sentences that use this meaning.'),
    !list.length && !choosing && h('p', { class: 'muted' }, 'No example sentences yet.'),
  ];
}

/**
 * Everything below the top bar. `saved` is false on a lookup result that is not in the library yet.
 * `note` is a line about the full entry being written, shown under the meaning. `busy`: see beingChosen.
 */
function body(entry, saved, note = saved ? fillNote(entry) : null, busy = saved && document.body.dataset.route === 'entry') {
  const show = app.settings.show;
  const others = saved ? related(entry, app.entries) : [];
  const sentenceInput = h('input', { class: 'input ui-field', type: 'text', 'aria-label': 'A sentence you want to keep', placeholder: 'Paste a sentence you want to keep', value: drafts.get(entry.id) || '', onInput: (event) => drafts.set(entry.id, event.target.value) });
  const addSentence = h('form', { class: 'two', style: 'grid-template-columns: 1fr auto', onSubmit: async (event) => {
    event.preventDefault();
    const text = sentenceInput.value.trim();
    if (!text) return;
    const target = live(entry, saved);
    target.examples = [...(target.examples || []), { text, src: 'you' }];
    drafts.delete(entry.id);
    await putEntry(target);
    rerender();
  } }, sentenceInput, h('button', { class: 'btn secondary md ui-press ui-press--surface ui-focus', type: 'submit' }, 'Add'));
  const [state, next] = statusLine(entry);
  // A file spoken by Gemini is brought into memory now, so the speaker button can play it inside the tap.
  // If this device has no file for the word, Gemini is asked for one now, before the other words.
  if (saved && needsSpeech(entry) && !spokenUrl(entry)) {
    prepareSpoken(entry).then((fresh) => {
      if (fresh) softRender();
      else if (!spokenUrl(entry) && !speech.failed.has(entry.id) && speech.nowId !== entry.id) fillSpoken(entry.id);
    });
  }

  return [
    h('div', { class: 'pad stack' },
      show.picture && pictureBlock(entry, saved, busy),
      h('div', {},
        h('h1', { class: 'display' }, entry.head),
        h('div', { class: 'say' },
          h('p', {}, entry.pos && h('i', {}, entry.pos), entry.pos && h('br'), entry.say.respell, ' ', entry.say.ipa && h('span', { class: 'muted' }, entry.say.ipa)),
          show.audio && h('button', { type: 'button', class: 'speak ui-press ui-press--surface ui-focus', 'aria-label': `Hear ${entry.head}`, onClick: () => speak(entry) }, icon('speaker'))),
        entry.say.src === 'ai' && h('p', { class: 'small muted' }, 'Pronunciation written by AI.'),
        show.audio && entry.say.audio && h('p', { class: 'small muted' }, 'Recording by ',
          entry.say.audioPage
            ? h('a', { class: 'ui-dim ui-focus', href: entry.say.audioPage, target: '_blank', rel: 'noopener' }, recordingCredit(entry.say))
            : recordingCredit(entry.say)),
        show.audio && !entry.say.audio && spokenUrl(entry) && h('p', { class: 'small muted' }, 'Spoken by an AI voice from Google’s Gemini. It can be wrong for rare words.'),
        show.audio && !entry.say.audio && !spokenUrl(entry) && h('p', { class: 'small muted', role: 'status' }, voiceNote(entry, saved)),
        entry.asLooked && entry.asLooked !== entry.head && h('p', { class: 'small muted' }, `You looked up "${entry.asLooked}".`)),
      entry.sense
        ? h('div', {}, h('p', {}, entry.sense.text), sourceLine(entry.sense.src))
        : h('div', { class: 'notice' }, h('p', {}, 'No dictionary had a meaning for this.'), saved && h('p', { class: 'small muted' }, 'Use Edit to write one yourself.')),
      note,
      entry.literal && h('div', {}, h('p', { class: 'small muted' }, 'Word by word'), h('p', {}, entry.literal.text), sourceLine(entry.literal.src)),
      entry.seen && entry.seen.sentence && h('div', { class: 'quote' },
        h('p', { class: 'small muted' }, entry.seen.source ? `Where you read it: ${entry.seen.source}` : 'Where you read it'),
        h('p', {}, h('i', {}, entry.seen.sentence))),
      show.otherSenses && entry.otherSenses && entry.otherSenses.length > 0 && h('div', { class: 'sec' },
        h('h2', { class: 'heading' }, 'Other senses'),
        h('p', { class: 'small muted' }, 'Tap the one you read to make it the meaning.'),
        h('ul', { class: 'choices' }, entry.otherSenses.map((sense, index) => h('li', {},
          h('button', { type: 'button', class: 'choice ui-press ui-press--surface ui-focus', onClick: async () => {
            // The list may have changed since it was drawn, so the sense is found again by its text.
            const target = live(entry, saved);
            const at = (target.otherSenses || []).findIndex((other) => other.text === sense.text);
            if (at < 0) {
              rerender();
              return;
            }
            // The sentences and the picture belong to the old meaning, so the entry is written again for this one.
            const next = startOver(target, at);
            if (saved) await putEntry(next);
            else changeLookup(entry, next);
            rerender();
          } }, h('span', {}, sense.pos && h('i', {}, `${sense.pos}: `), sense.text))))),
        sourceLine(entry.otherSenses[0].src)),
      show.origin && entry.origin && h('div', { class: 'sec' },
        h('h2', { class: 'heading' }, 'Origin'),
        h('p', {}, entry.origin.text),
        sourceLine(entry.origin.src),
        entry.origin.firstUse && h('p', {}, `First known use in English: ${entry.origin.firstUse}.`),
        entry.origin.firstUse && sourceLine(entry.origin.firstUseSrc),
        entry.related && entry.related.length > 0 && h('div', { class: 'stack' },
          h('p', { class: 'small muted' }, 'From the same root'),
          h('ul', {}, entry.related.map((r) => h('li', {}, h('a', { class: 'ui-link ui-focus', href: `#lookup/${encodeURIComponent(r.word)}` }, r.word), `: ${r.gloss}`))))),
      show.facts && entry.facts && entry.facts.length > 0 && h('div', { class: 'sec' },
        h('h2', { class: 'heading' }, 'Facts'),
        sourcedList(entry.facts)),
      show.examples && h('div', { class: 'sec' },
        h('h2', { class: 'heading' }, 'Examples'),
        examplesBlock(entry, busy),
        wordnikBlock(entry),
        saved && addSentence,
        h('p', {}, h('a', { class: 'ui-link ui-focus', href: `https://www.wordnik.com/words/${encodeURIComponent(entry.head)}`, target: '_blank', rel: 'noopener' }, 'More examples on Wordnik'))),
      others.length > 0 && h('div', { class: 'sec' },
        h('h2', { class: 'heading' }, 'Related in your library'),
        h('div', { class: 'chips' }, others.map((other) => h('a', { class: 'chip ui-press ui-press--surface ui-focus', href: `#entry/${other.id}` }, other.head)))),
      h('p', { class: 'small' },
        h('a', { class: 'ui-link ui-focus', href: `https://en.wiktionary.org/wiki/${encodeURIComponent(entry.head.replace(/ /g, '_'))}`, target: '_blank', rel: 'noopener' }, 'Check this entry on Wiktionary'))),
    saved && h('div', { class: 'status small' }, h('b', {}, state), h('span', { class: 'muted' }, next)),
    saved && h('div', { class: 'pad actions', style: 'margin-top: 16px' },
      h('a', { class: 'btn secondary md ui-press ui-press--surface ui-focus', href: `#edit/${entry.id}` }, 'Edit'),
      h('button', { type: 'button', class: 'btn secondary md ui-press ui-press--surface ui-focus', onClick: async () => {
        const target = live(entry);
        target.retired = !target.retired;
        await putEntry(target);
        rerender();
        // A word marked as known becomes a thing in his place.
        if (target.retired) fillPlaceWords();
      } }, entry.retired ? 'Study this again' : 'I know this'),
      h('button', { type: 'button', class: 'btn danger md ui-press ui-press--surface ui-focus', onClick: async () => {
        const copy = structuredClone(live(entry));
        await removeEntry(entry.id);
        app.lastEntryId = null;
        location.hash = app.listRoute;
        toast(`Deleted ${copy.head}.`, { action: 'Undo', onAction: async () => { await putEntry(copy); rerender(); } });
      } }, 'Delete')),
  ];
}

export function renderEntry(root, id, { embedded = false } = {}) {
  const entry = entryById(id);
  if (!entry) {
    mount(root, embedded ? null : backBar(), h('div', { class: 'pad stack' }, h('p', { class: 'muted' }, embedded ? 'Choose a word to see its entry.' : 'That word is not in your library.')));
    return;
  }
  app.lastEntryId = entry.id;
  // The word he opens is brought up to date before the others (nextStep in src/ai/fill.js).
  if (!embedded && (needsSentences(entry) || needsPicture(entry)) && canAsk('entry') && !trouble.has(entry.id)) fillWaiting();
  mount(root, h('div', { class: 'inner' },
    embedded ? h('div', { style: 'height: 16px' }) : backBar(h('span', { class: 'textbtn', style: 'color: inherit' }, icon('check'), 'Saved')),
    body(entry, true)));
}

const SOURCE_FAILS = { freedict: 'The Free Dictionary API', wiktionary: 'Wiktionary', commons: 'Wikimedia Commons' };

// Lookups whose full entry Gemini is writing now. If he saves the word before the answer comes,
// savedId is set, and the answer goes into the saved entry.
const flights = new Map();
const onLookup = (word) => {
  try {
    return decodeURIComponent(location.hash.replace(/^#lookup\//, '')) === word;
  } catch {
    return false;
  }
};

/** Ask Gemini for the full entry of a lookup result. The dictionary text stays on screen while it writes. */
function startCompletion(word, cached) {
  if (cached.completing || !cached.entry || cached.saved || cached.error || !canAsk('entry')) return;
  cached.completing = 'yes';
  const flight = { savedId: null };
  flights.set(word, flight);
  complete(cached.entry, {
    ...aiTools, context: cached.context || {},
    latest: async () => (flight.savedId ? entryById(flight.savedId) : (app.lookups.get(word) || {}).entry || null),
  }).then(async (out) => {
    flights.delete(word);
    const changed = out.entry && (out.done || (out.entry.made && out.entry.made.tries));
    if (flight.savedId) {
      app.inFlight.delete(flight.savedId);
      // The answer is written only if it was built from the saved entry. If the save finished in the
      // instant after the entry was read, the answer still carries the unsaved copy, and writing it
      // could replace another word with the same id. The saved word is then completed by fillWaiting.
      if (changed && out.entry.id === flight.savedId && out.entry.savedAt) await putQuietly(out.entry);
      else fillWaiting();
      softRender();
      return;
    }
    const now = app.lookups.get(word);
    if (!now) return;
    if (out.done) {
      // Gemini may have corrected the form (rarae aves to rara avis). That word may already be in the library.
      // A word from an added list that has not been looked up holds only its head, so it is not shown here.
      const have = app.entries.find((other) => !isListedWaiting(other) && formsOf(other).map(normalize).includes(normalize(out.entry.head)));
      if (have) {
        // A listed word he has not met becomes his own when he looks it up.
        const mine = claim(have, now.context || {}, new Date());
        if (mine) await putEntry(mine);
        now.entry = mine || have;
        now.saved = true;
      } else {
        now.entry = { ...out.entry, id: slug(out.entry.head) || out.entry.id };
      }
      now.completing = 'done';
      if (!now.saved) finishLookup(word);
    } else if (out.stale) {
      // Drawing the lookup again asks once more, now for the meaning he picked.
      now.completing = undefined;
    } else {
      if (changed) now.entry = out.entry;
      now.completing = 'failed';
    }
    if (onLookup(word)) softRender();
  }).catch(() => {
    flights.delete(word);
    if (flight.savedId) app.inFlight.delete(flight.savedId);
    const now = app.lookups.get(word);
    if (now) now.completing = 'failed';
    if (onLookup(word)) softRender();
  });
}

/**
 * Choose the picture and write the sentences for a lookup he has not saved, after its meaning is in. If he saves the
 * word meanwhile, this stops, and the saved copy goes through the same steps in the background (fillWaiting).
 */
async function finishLookup(word) {
  const open = () => {
    const cached = app.lookups.get(word);
    return cached && !cached.saved && cached.completing === 'done' ? cached : null;
  };
  const mine = open();
  if (!mine || mine.finishing) return;
  mine.finishing = true; // the screen says "Choosing..." only while this runs
  try {
    for (const [needs, step] of [[needsPicture, choosePicture], [needsSentences, writeSentences]]) {
      const cached = open();
      if (!cached || !needs(cached.entry)) continue;
      const out = await step(cached.entry, { ...aiTools, latest: async () => (open() || {}).entry || null });
      const still = open();
      if (out.failed) trouble.failed(cached.entry.id, Date.now());
      else if (still && out.entry) still.entry = out.entry;
      if (onLookup(word)) softRender();
    }
  } finally {
    mine.finishing = false;
    if (onLookup(word)) softRender();
  }
}

/** He picked another meaning in a lookup he has not saved: keep the new copy and have it written for that meaning. */
function changeLookup(shown, next) {
  for (const cached of app.lookups.values()) {
    if (cached.entry !== shown) continue;
    cached.entry = next;
    if (needsAi(next) && cached.completing !== 'yes') cached.completing = undefined;
  }
}

export async function renderLookup(root, word) {
  const cached = app.lookups.get(word);
  if (!cached) {
    mount(root, h('div', { class: 'inner' }, backBar(),
      h('div', { class: 'pad stack', 'aria-busy': 'true' },
        h('p', { class: 'sr', role: 'status' }, `Looking up ${word}`),
        h('div', { class: 'skel pic' }), h('div', { class: 'skel line', style: 'width: 60%; height: 38px' }),
        h('div', { class: 'skel line' }), h('div', { class: 'skel line', style: 'width: 85%' }))));
    const context = app.pendingContext || {};
    app.pendingContext = null;
    let result;
    try {
      result = navigator.onLine === false && !app.entries.length
        ? { entry: null, error: 'offline' }
        : await lookup(word, context, { fetchJson, store: app.store, now: new Date() });
    } catch {
      result = { entry: null, error: 'failed', missing: [] };
    }
    result.context = context;
    // A word from an added list that he has not met becomes his own when he looks it up: it moves ahead
    // of the list, and the sentence he typed is kept.
    const mine = result.saved ? claim(result.entry, context, new Date()) : null;
    if (mine) {
      await putEntry(mine);
      result.entry = mine;
    }
    app.lookups.set(word, result);
    if (decodeURIComponent(location.hash.replace(/^#lookup\//, '')) !== word) return;
    if (result.entry && !result.saved && result.entry.sense) await rememberLookup(result.entry.head);
    rerender();
    return;
  }
  const { entry, saved, missing = [], suggestion, error } = cached;
  if (saved) {
    location.replace(`#entry/${entry.id}`);
    return;
  }
  if (error || !entry) {
    const text = error === 'empty' ? 'Type a word or phrase to look up.'
      : error === 'too-long' ? 'That is too long to look up. Try one word or a short phrase.'
      : 'The lookup did not work. Check your connection and try again.';
    mount(root, h('div', { class: 'inner' }, backBar(), h('div', { class: 'pad stack' }, h('div', { class: 'notice' }, h('p', {}, text)),
      error !== 'empty' && error !== 'too-long' && h('button', { class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => { app.lookups.delete(word); rerender(); } }, 'Try again'))));
    return;
  }
  const allDown = missing.length === 3 || (navigator.onLine === false && !entry.sense);
  if (!allDown) startCompletion(word, cached);
  // A step that did not get through is tried again when he comes back to the lookup.
  if (cached.completing === 'done' && !cached.finishing && canAsk('picture') && !trouble.has(entry.id) && (needsPicture(entry) || needsSentences(entry))) finishLookup(word);
  const note = cached.completing === 'yes'
    ? h('div', { class: 'stack', role: 'status' }, h('p', { class: 'small muted' }, 'Writing the full entry.'), h('div', { class: 'skel line' }), h('div', { class: 'skel line', style: 'width: 70%' }))
    : cached.completing === 'failed'
      ? h('p', { class: 'small muted', role: 'status' }, 'The full entry could not be written just now. If you save the word, it is written later.')
      : null;
  const save = h('button', { type: 'button', class: 'btn primary md ui-press ui-press--on-dark ui-focus', onClick: () => saving.run(async () => {
    const stored = await saveEntry(entry, app.store, new Date());
    const at = app.entries.findIndex((e) => e.id === stored.id);
    if (at >= 0) app.entries[at] = stored;
    else app.entries.push(stored);
    // An answer still on its way from Gemini now belongs to the saved entry.
    const flight = flights.get(word);
    if (flight) {
      flight.savedId = stored.id;
      app.inFlight.add(stored.id);
    }
    app.lookups.delete(word);
    await forgetLookup(stored.head);
    // A word saved with no recording is checked once more if its request failed, and then spoken by Gemini.
    fillRecordings();
    toast(!stored.sense ? `Saved ${stored.head}. It waits for a meaning.`
      : flight ? `Saved ${stored.head}. The full entry is being written.`
        : `Saved ${stored.head}. It joins your next session.`);
    if (!flight) fillWaiting();
    location.replace(`#entry/${stored.id}`);
  }).catch(() => toast('That word could not be saved. Try it again.')) }, icon('plus'), entry.sense ? 'Save' : 'Save anyway');
  mount(root, h('div', { class: 'inner' },
    backBar(!allDown && save),
    (missing.length > 0 || suggestion || !entry.sense) && h('div', { class: 'pad stack', style: 'margin-bottom: 16px' },
      allDown && h('div', { class: 'notice' },
        h('p', {}, navigator.onLine === false ? 'You are offline, so this word cannot be looked up now.' : 'None of the dictionaries answered.'),
        h('button', { class: 'btn secondary md ui-press ui-press--surface ui-focus', onClick: () => { app.lookups.delete(word); rerender(); } }, 'Try again')),
      !allDown && missing.length > 0 && h('div', { class: 'notice small' },
        h('p', {}, `${missing.map((m) => SOURCE_FAILS[m]).join(' and ')} did not answer, so part of this entry is missing.`),
        h('button', { class: 'linkbtn ui-dim ui-focus', onClick: () => { app.lookups.delete(word); rerender(); } }, 'Try again')),
      suggestion && h('div', { class: 'notice' },
        h('p', {}, 'Did you mean ', h('a', { class: 'ui-link ui-focus', href: `#lookup/${encodeURIComponent(suggestion)}` }, suggestion), '?'))),
    !allDown && body(entry, false, note, cached.completing === 'yes' || Boolean(cached.finishing))));
}

/** Edit screen: he can change any part. A part he changes is labeled as his. */
export function renderEdit(root, id) {
  const entry = entryById(id);
  if (!entry) {
    location.replace(`#${app.listRoute}`);
    return;
  }
  const lines = (list) => (list || []).map((item) => item.text).join('\n');
  const area = (idName, value, rows = 3) => h('textarea', { class: 'textarea ui-field', id: idName, rows: String(rows) }, value || '');
  const meaning = area('ed-meaning', entry.sense && entry.sense.text);
  const sentence = area('ed-sentence', entry.seen && entry.seen.sentence, 2);
  const source = h('input', { class: 'input ui-field', id: 'ed-source', type: 'text', value: (entry.seen && entry.seen.source) || '' });
  const origin = area('ed-origin', entry.origin && entry.origin.text);
  const facts = area('ed-facts', lines(entry.facts), 4);
  const examples = area('ed-examples', lines(entry.examples), 4);
  const option = (value, current) => h('option', { value, selected: value === (current || '') }, value || 'None');
  const topic = h('select', { class: 'select ui-field', id: 'ed-topic' }, ['', ...TOPICS].map((t) => option(t, entry.topic)));
  const lang = h('select', { class: 'select ui-field', id: 'ed-lang' }, ['', ...LANGS].map((l) => option(l, entry.lang)));
  const row = (label, forId, control) => h('div', { class: 'formrow' }, h('label', { class: 'lab small muted', for: forId }, label), control);
  // The lists the form is drawn with. Gemini may replace the entry's lists while the form is open (editLines).
  const before = { facts: [...(entry.facts || [])], examples: [...(entry.examples || [])] };

  // What each field showed when the form was drawn. Only a field he changed is written, and it is
  // written to the newest copy of the entry, so a change that arrived meanwhile (from the other device,
  // or Gemini finishing the entry) is kept.
  const shown = {
    meaning: (entry.sense && entry.sense.text) || '', origin: (entry.origin && entry.origin.text) || '',
    facts: lines(entry.facts), examples: lines(entry.examples),
    sentence: (entry.seen && entry.seen.sentence) || '', source: (entry.seen && entry.seen.source) || '',
    topic: entry.topic || '', lang: entry.lang || '',
  };
  mount(root, h('form', { class: 'inner', onSubmit: async (event) => {
    event.preventDefault();
    const target = live(entry);
    const text = meaning.value.trim();
    if (text !== shown.meaning) {
      target.sense = text ? { text, src: 'you' } : null;
      // The sentences and the picture are checked again against his wording. The old ones stay until then.
      delete target.sentences;
      delete target.looked;
    }
    const originText = origin.value.trim();
    if (originText !== shown.origin) {
      target.origin = originText ? { ...(target.origin || { firstUse: null, firstUseSrc: null }), text: originText, src: 'you' } : null;
    }
    if (facts.value !== shown.facts) target.facts = editLines(facts.value, before.facts, target.facts);
    if (examples.value !== shown.examples) target.examples = editLines(examples.value, before.examples, target.examples);
    if (sentence.value.trim() !== shown.sentence || source.value.trim() !== shown.source) {
      target.seen = sentence.value.trim() ? { sentence: sentence.value.trim(), source: source.value.trim() } : null;
    }
    if (topic.value !== shown.topic) target.topic = topic.value || null;
    if (lang.value !== shown.lang) target.lang = lang.value || null;
    await putEntry(target);
    toast('Saved your changes.');
    location.hash = `entry/${entry.id}`;
  } },
    h('header', { class: 'bar' },
      h('a', { class: 'textbtn ui-dim ui-focus', href: `#entry/${entry.id}` }, icon('back'), 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary md ui-press ui-press--on-dark ui-focus' }, 'Save changes')),
    h('div', { class: 'pad' },
      h('h1', { class: 'heading', style: 'margin-bottom: 16px' }, `Edit ${entry.head}`),
      row('Meaning', 'ed-meaning', meaning),
      row('The sentence where you read it', 'ed-sentence', sentence),
      row('Book or article', 'ed-source', source),
      row('Origin', 'ed-origin', origin),
      row('Facts, one on each line', 'ed-facts', facts),
      row('Examples, one on each line', 'ed-examples', examples),
      row('Topic', 'ed-topic', topic),
      row('Origin language', 'ed-lang', lang))));
}
