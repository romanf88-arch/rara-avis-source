// The study session: one exercise at a time, feedback after each answer, and a summary at the end.
// The rules live in core/flow.js. This file draws them and stores the result after every answer.
import { h, cors, mount, icon, toast, rerender, whenText, sourceLine } from './dom.js';
import { app, entryById, setMeta, currentAdjust, putEntry, placeNow, fillPlaceWords } from './state.js';
import { wordPoints } from '../core/place.js';
import { earnedLine } from '../core/place-layout.js';
import { canAsk, ask } from '../cloud/index.js';
import { checkRequest, readCheck, factsRequest, readFacts, pickPassageWords, passageRequest, readPassage } from '../ai/extras.js';
import { passageBlock } from './passage.js';
import { createLock } from '../core/busy.js';
import { speak } from './speak.js';
import { prepareSpoken } from './spoken.js';
import { buildSession, extendSession } from '../core/session.js';
import { startFlow, currentItem, answer, extendFlow, nextReward } from '../core/flow.js';
import { checkTyped } from '../core/grading.js';
import { addStudy, repair, streak, dayKey, setWords } from '../core/calendar.js';
import { hasMaterial } from '../core/entry.js';

// What is on screen for the current item. Kept outside the flow because it is not worth storing.
let ui = { key: null };
/** Forget the current question, including its pending 4-second timer. */
function resetUi() {
  clearTimeout(ui.timer);
  ui = { key: null };
}

const shuffle = (list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const pick = (list, n) => shuffle(list).slice(0, n);
const median = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

function bar(flow) {
  const share = Math.min(1, flow.seconds / Math.max(1, flow.budgetSec));
  return h('div', { class: 'studybar' },
    h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Time studied', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(share * 100)) },
      h('i', { style: `width: ${Math.round(share * 100)}%` })),
    h('span', { class: 'small muted' }, `${Math.floor(flow.seconds / 60)} of ${Math.round(flow.budgetSec / 60)} minutes`),
    h('a', { class: 'iconbtn ui-press ui-press--surface ui-focus', href: '#today', 'aria-label': 'Leave the session. You can continue later.' }, icon('close')));
}

/** A sentence with ____ drawn as a gap. */
function gapped(sentence) {
  const [before, after = ''] = sentence.split('____');
  return h('p', { class: 'prompt' }, before, h('span', { class: 'gap' }, h('span', { class: 'sr' }, 'blank')), after);
}

/** Wrong choices: the entry's own, or meanings and words borrowed from his other entries. */
function wrongChoices(entry, kind) {
  const own = (entry.drill && entry.drill[kind === 'defs' ? 'wrongDefs' : 'wrongWords']) || [];
  if (own.length >= 3) return pick(own, 3);
  const pool = app.entries.filter((other) => other.id !== entry.id && hasMaterial(other, 'meet'));
  return pick(pool, 3).map((other) => (kind === 'defs' ? other.sense.text : other.head));
}

const answering = createLock();

/**
 * Store what one answer changed, then draw the feedback or the next item.
 * A second tap or Enter while the first answer is being saved is ignored.
 */
function commit(entry, result, extra = {}) {
  return answering.run(() => saveAnswer(entry, result, extra))
    .catch(() => toast('That answer could not be saved. Try it again.'));
}

async function saveAnswer(shown, result, extra) {
  // The newest copy of the entry. The one the question was drawn with may have been replaced by sync.
  const entry = entryById(shown.id) || shown;
  const now = new Date();
  const flow = app.flow;
  const item = currentItem(flow);
  const out = answer(flow, entry, result, now, { adjust: currentAdjust(), retention: app.settings.retention, medianMs: app.pace[item.exercise] * 1000 });
  let updated = out.entry;
  let reward = null;
  if (item.exercise !== 'meet' && !result.met && result.right) {
    const seenBefore = (updated.seenRewards || []).length;
    reward = nextReward(updated);
    if (reward) updated = { ...updated, seenRewards: reward.seen };
    // Every part of the entry has been shown once, so two new facts are fetched for the next reviews.
    if (reward && seenBefore > 0 && reward.seen.length === 1) moreFacts(updated.id);
  }
  updated = { ...updated, updatedAt: now.toISOString() };
  let pace = app.pace;
  if (out.record) {
    const times = [...app.log, out.record].filter((r) => r.exercise === item.exercise && r.ms > 0).slice(-20).map((r) => r.ms / 1000);
    const typical = median(times);
    if (typical) pace = { ...app.pace, [item.exercise]: Math.min(120, Math.max(3, Math.round(typical))) };
  }
  const goal = app.settings.dailyMinutes * 60;
  // The day's word points for the place game are worked out after each answer and saved with it.
  const after = app.entries.map((e) => (e.id === updated.id ? updated : e));
  const days = setWords(repair(addStudy(app.days, now, out.addSec, Boolean(out.flow.finishedAt)), now, goal), now, wordPoints(after, now), goal);
  // The entry, the answer record, the minutes, and the place in the session are saved together or not at all.
  const saved = await app.store.applyAnswer({ entry: updated, record: out.record, meta: { pace, days, session: out.flow } });
  const at = app.entries.findIndex((e) => e.id === updated.id);
  if (at >= 0) app.entries[at] = updated;
  if (saved) app.log.push(saved);
  app.pace = pace;
  app.days = days;
  app.flow = out.flow;
  if (out.flow.finishedAt) {
    preparePassage(out.flow);
    fillPlaceWords();
  }
  clearTimeout(ui.timer);
  if (item.exercise === 'meet' || result.met) {
    resetUi();
  } else {
    ui = { ...ui, phase: 'feedback', result, reward, entryId: entry.id, item, record: out.record, ...extra };
  }
  rerender();
}

// ---------- what Gemini adds, when it can be reached ----------

/** Fetch two new facts for an entry in the background. Nothing waits for this. */
function moreFacts(id) {
  const entry = entryById(id);
  if (!entry || !entry.sense || (entry.facts || []).length >= 12 || !canAsk('facts')) return;
  ask('facts', factsRequest(entry)).then(async (out) => {
    const latest = entryById(id);
    if (!latest) return;
    const facts = readFacts(out, latest);
    if (!facts.length) return;
    latest.facts = [...(latest.facts || []), ...facts];
    await putEntry(latest);
  }).catch(() => {});
}

let passageBusy = false;
/** Once a day, after a finished session, have a short passage written with the day's words. */
function preparePassage(flow) {
  if (passageBusy || (app.passage && app.passage.day === flow.day) || !canAsk('passage')) return;
  const words = pickPassageWords(app.entries, app.log, (record) => dayKey(new Date(record.at)) === flow.day);
  if (!words.length) return;
  passageBusy = true;
  ask('passage', passageRequest(words))
    .then((out) => readPassage(out, words))
    .then(async (read) => {
      if (read) await setMeta('passage', { day: flow.day, ...read, picks: {}, checked: false });
    })
    .catch(() => {})
    .finally(() => {
      passageBusy = false;
      // Only the end screen is drawn again. A question in progress is left alone.
      if (document.body.dataset.route === 'study' && app.flow && app.flow.finishedAt && ui.phase !== 'feedback') rerender();
    });
}

/** Send the sentence he wrote to Gemini. Its verdict becomes the answer. If it does not come, he compares for himself. */
function startCheck(entry) {
  const key = ui.key;
  ui.check = 'asking';
  ask('check', checkRequest(entry, ui.typed)).then(readCheck, () => null).then((verdict) => {
    if (ui.key !== key || ui.phase !== 'question') return;
    if (!verdict) {
      ui.check = 'failed';
      rerender();
      return;
    }
    commit(entry, { right: verdict.fits, hint: false, slip: false, ms: ui.answerMs }, { typed: ui.typed, verdict }).then(() => {
      // If the answer could not be saved, the question is still on screen. Show the two buttons, so he is not left waiting.
      if (ui.key === key && ui.phase === 'question') {
        ui.check = 'failed';
        rerender();
      }
    });
  });
}

// ---------- the six exercises ----------

function meet(entry, item) {
  const show = app.settings.show;
  prepareSpoken(entry);
  return [
    h('p', { class: 'small muted' }, item.isNew ? 'A new word' : 'Read it again'),
    show.picture && entry.picture && h('div', { class: 'picture' }, h('img', { src: entry.picture.thumb, crossorigin: cors(entry.picture.thumb), alt: entry.picture.alt || '' })),
    h('div', {},
      h('h1', { class: 'display' }, entry.head),
      h('div', { class: 'say' },
        h('p', {}, entry.pos && h('i', {}, entry.pos), entry.pos && h('br'), entry.say.respell, ' ', entry.say.ipa && h('span', { class: 'muted' }, entry.say.ipa)),
        show.audio && h('button', { type: 'button', class: 'speak ui-press ui-press--surface ui-focus', 'aria-label': `Hear ${entry.head}`, onClick: () => speak(entry) }, icon('speaker')))),
    h('p', {}, entry.sense.text),
    entry.literal && h('p', { class: 'muted' }, entry.literal.text),
    entry.seen && entry.seen.sentence && h('div', { class: 'quote' }, h('p', { class: 'small muted' }, 'Where you read it'), h('p', {}, h('i', {}, entry.seen.sentence))),
    h('div', { class: 'foot', style: 'padding-left: 0; padding-right: 0' },
      h('button', { type: 'button', class: 'btn primary ui-press ui-press--on-dark ui-focus', dataset: { main: '1' }, onClick: () => commit(entry, { met: true, ms: performance.now() - ui.startedMs }) }, 'Got it')),
  ];
}

/** Four choices that appear after 4 seconds, so he tries to recall before he reads them. */
function choices(entry, options, isRight, label) {
  const list = h('div', { class: 'choices' });
  const question = ui.key;
  const reveal = () => {
    // A timer left over from an earlier question must not touch this one.
    if (ui.key !== question || ui.revealed) return;
    clearTimeout(ui.timer);
    ui.revealed = true;
    mount(list, options.map((option) => h('button', { type: 'button', class: 'choice ui-press ui-press--surface ui-focus', onClick: () => {
      const right = isRight(option);
      commit(entry, { right, hint: false, slip: false, ms: performance.now() - ui.startedMs }, { chosen: option });
    } }, option)));
    const first = list.querySelector('button');
    if (first && document.activeElement && document.activeElement.dataset.main) first.focus();
  };
  if (ui.revealed) {
    ui.revealed = false;
    reveal();
  } else {
    mount(list,
      h('div', { class: 'waitbar', 'aria-hidden': 'true' }, h('i')),
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', dataset: { main: '1' }, onClick: reveal }, 'Show choices'));
    clearTimeout(ui.timer);
    ui.timer = setTimeout(reveal, 4000);
  }
  return [h('p', { class: 'small muted' }, label), list];
}

function pickMeaning(entry) {
  ui.options = ui.options || shuffle([entry.sense.text, ...wrongChoices(entry, 'defs')]);
  return [
    h('h1', { class: 'display' }, entry.head),
    ...choices(entry, ui.options, (option) => option === entry.sense.text, 'Recall the meaning, then pick it.'),
  ];
}

function pickWord(entry) {
  ui.options = ui.options || shuffle([entry.head, ...wrongChoices(entry, 'words')]);
  const blanks = (entry.drill && entry.drill.blanks) || [];
  const sentence = blanks.length ? blanks[(entry.reviews || 0) % blanks.length] : null;
  return [
    sentence ? gapped(sentence) : h('p', { class: 'prompt' }, entry.sense.text),
    sentence && h('p', {}, entry.sense.text),
    ...choices(entry, ui.options, (option) => option === entry.head, 'Recall the word, then pick it.'),
  ];
}

function typeWord(entry) {
  const blanks = entry.drill.blanks;
  const sentence = blanks[(entry.reviews || 0) % blanks.length];
  const input = h('input', { class: 'answer ui-field', type: 'text', 'aria-label': 'Your answer', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done', dataset: { main: '1' }, value: ui.typed || '' });
  input.addEventListener('input', () => { ui.typed = input.value; });
  const hints = currentAdjust().hints;
  return [
    h('p', { class: 'small muted' }, 'Type the missing word'),
    gapped(sentence),
    h('p', {}, entry.sense.text),
    h('form', { class: 'stack', onSubmit: (event) => {
      event.preventDefault();
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      const checked = checkTyped(input.value, entry);
      commit(entry, { right: checked.right, slip: checked.slip, hint: Boolean(ui.hint), ms: performance.now() - ui.startedMs }, { typed: input.value.trim() });
    } },
      input,
      ui.hint && h('p', { class: 'small muted' }, `It starts with "${entry.head.charAt(0)}".`),
      h('div', { class: hints && !ui.hint ? 'two' : '' },
        hints && !ui.hint && h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => { ui.hint = true; rerender(); } }, 'First letter'),
        h('button', { type: 'submit', class: 'btn primary ui-press ui-press--on-dark ui-focus' }, 'Check'))),
  ];
}

function judge(entry) {
  const uses = entry.drill.uses;
  if (ui.useIndex == null) ui.useIndex = Math.floor(Math.random() * uses.length);
  const use = uses[ui.useIndex];
  const reply = (saysOk) => commit(entry, { right: saysOk === use.ok, hint: false, slip: false, ms: performance.now() - ui.startedMs }, { use, saidOk: saysOk });
  return [
    h('p', { class: 'small muted' }, `Is "${entry.head}" used correctly?`),
    h('p', { class: 'prompt' }, use.text),
    h('div', { class: 'even' },
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', dataset: { main: '1' }, onClick: () => reply(true) }, 'Used correctly'),
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => reply(false) }, 'Not correct')),
  ];
}

function write(entry) {
  const area = h('textarea', { class: 'textarea ui-field', rows: '3', 'aria-label': `Your sentence with ${entry.head}`, dataset: { main: '1' } }, ui.typed || '');
  area.addEventListener('input', () => { ui.typed = area.value; });
  if (!ui.compared) {
    return [
      h('p', { class: 'small muted' }, 'Write a sentence'),
      h('h1', { class: 'display' }, entry.head),
      h('p', {}, entry.sense.text),
      h('form', { class: 'stack', onSubmit: (event) => {
        event.preventDefault();
        if (!area.value.trim()) {
          area.focus();
          return;
        }
        ui.compared = true;
        ui.answerMs = performance.now() - ui.startedMs;
        if (canAsk('check')) startCheck(entry);
        rerender();
      } }, area, h('button', { type: 'submit', class: 'btn primary ui-press ui-press--on-dark ui-focus' }, canAsk('check') ? 'Check' : 'Compare')),
    ];
  }
  if (ui.check === 'asking') {
    return [
      h('p', { class: 'small muted' }, 'Your sentence'),
      h('p', { class: 'prompt' }, ui.typed),
      h('div', { class: 'stack', role: 'status' }, h('p', { class: 'small muted' }, 'Checking your sentence.'), h('div', { class: 'skel line' }), h('div', { class: 'skel line', style: 'width: 70%' })),
    ];
  }
  const reply = (right) => commit(entry, { right, hint: false, slip: false, ms: ui.answerMs || performance.now() - ui.startedMs }, { typed: ui.typed });
  return [
    h('p', { class: 'small muted' }, 'Your sentence'),
    h('p', { class: 'prompt' }, ui.typed),
    ui.check === 'failed' && h('p', { class: 'small muted' }, 'The check did not answer, so compare your sentence with these yourself.'),
    h('div', { class: 'quote' },
      h('p', { class: 'small muted' }, `Two sentences that use ${entry.head} correctly`),
      entry.drill.models.slice(0, 2).map((model) => h('p', {}, model))),
    h('p', {}, entry.sense.text),
    h('div', { class: 'even' },
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', dataset: { main: '1' }, onClick: () => reply(true) }, 'Mine fits'),
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => reply(false) }, 'Mine does not fit')),
  ];
}

const EXERCISES = { meet, pickMeaning, pickWord, typeWord, judge, write };

// ---------- after an answer ----------

function rewardBlock(entry, reward) {
  if (!reward) return null;
  if (reward.kind === 'fact') {
    const fact = entry.facts[reward.index];
    return h('div', {}, h('p', {}, fact.text), sourceLine(fact.src));
  }
  if (reward.kind === 'origin') return h('div', {}, h('h2', { class: 'heading' }, 'Origin'), h('p', {}, entry.origin.text), sourceLine(entry.origin.src));
  if (reward.kind === 'related') {
    const r = entry.related[reward.index];
    return h('div', {}, h('h2', { class: 'heading' }, 'From the same root'), h('p', {}, h('b', {}, r.word), `: ${r.gloss}`));
  }
  if (reward.kind === 'picture' && app.settings.show.picture && entry.picture) {
    const p = entry.picture;
    return h('figure', {}, h('div', { class: 'picture' }, h('img', { src: p.thumb, crossorigin: cors(p.thumb), alt: p.alt || '' })),
      h('figcaption', { class: 'caption small muted' }, h('span', {}, [p.caption, p.src === 'you' ? 'Your photo' : `${p.credit}, ${p.license}`].filter(Boolean).join(' '))));
  }
  return null;
}

function feedback(flow) {
  const entry = entryById(ui.entryId);
  const { result, item, record } = ui;
  const head = result.right
    ? (result.slip ? `Right. The spelling is ${entry.head}.` : `Right: ${entry.head}`)
    : `Not yet: ${entry.head}`;
  let comesBack;
  if (!result.right) comesBack = 'It comes back later in this session.';
  else if (record) comesBack = `Now at level ${entry.level} of 5. It comes back ${whenText(new Date(entry.due))}.`;
  else comesBack = `It comes back ${whenText(new Date(entry.due))}.`;
  const next = () => { resetUi(); rerender(); };
  return [
    bar(flow),
    h('div', { class: 'pad stack entryin', 'aria-live': 'polite' },
      h('div', { class: 'result' },
        h('span', { class: `badge${result.right ? '' : ' no'}` }, icon(result.right ? 'check' : 'close')),
        h('h1', { class: 'heading' }, head)),
      item.exercise === 'judge' && h('div', { class: 'quote' },
        h('p', {}, h('i', {}, ui.use.text)),
        h('p', {}, `${ui.use.ok ? 'This use is correct.' : 'This use is not correct.'} ${ui.use.why}`)),
      item.exercise === 'typeWord' && !result.right && h('p', { class: 'muted' }, `You typed "${ui.typed}".`),
      item.exercise === 'write' && ui.verdict && h('div', { class: 'quote' },
        h('p', {}, h('i', {}, ui.typed)),
        h('p', {}, `${ui.verdict.fits ? 'This use fits.' : 'This use does not fit.'} ${ui.verdict.comment}`),
        sourceLine('ai')),
      (item.exercise === 'pickMeaning' || item.exercise === 'pickWord') && !result.right && h('p', { class: 'muted' }, `You picked "${ui.chosen}".`),
      !result.right && h('div', {}, h('p', {}, entry.sense.text), app.settings.show.picture && entry.picture && h('div', { class: 'picture', style: 'margin-top: 16px' }, h('img', { src: entry.picture.thumb, crossorigin: cors(entry.picture.thumb), alt: entry.picture.alt || '' }))),
      result.right && rewardBlock(entry, ui.reward),
      h('p', { class: 'small muted' }, comesBack)),
    h('div', { class: 'foot' }, h('button', { type: 'button', class: 'btn primary ui-press ui-press--on-dark ui-focus', dataset: { main: '1' }, onClick: next }, 'Next')),
  ];
}

function endScreen(flow) {
  const now = new Date();
  const goal = app.settings.dailyMinutes * 60;
  const name = (id) => (entryById(id) || { head: id }).head;
  const up = flow.moved.filter((m) => m.to > m.from);
  const minutes = Math.max(1, Math.round(flow.seconds / 60));
  const run = streak(app.days, now, goal);
  const yesterdayFixed = Object.values(app.days).some((d) => d.repaired) && app.days[dayKey(new Date(now.getTime() - 86400000))] && app.days[dayKey(new Date(now.getTime() - 86400000))].repaired;
  return [
    h('div', { class: 'pad stack', style: 'padding-top: 24px' },
      h('div', { class: 'result' }, h('span', { class: 'badge' }, icon('check')), h('h1', { class: 'heading' }, 'Session done')),
      h('p', {}, `You studied ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.${run > 1 ? ` That makes ${run} days in a row.` : ''}`),
      yesterdayFixed && h('p', {}, 'The extra minutes repaired yesterday.'),
      h('p', {}, earnedLine(placeNow(now).replay.today)),
      up.length > 0 && h('div', {}, h('h2', { class: 'heading' }, 'Moved up'),
        h('ul', {}, up.map((m) => h('li', {}, `${name(m.entryId)}, to level ${m.to}${m.to === 5 ? '. Its tile is now in full color.' : ''}`)))),
      flow.missed.length > 0 && h('div', {}, h('h2', { class: 'heading' }, 'To see again'),
        h('p', {}, flow.missed.map(name).join(', '))),
      app.passage && app.passage.day === flow.day
        ? passageBlock(app.passage)
        : passageBusy && h('p', { class: 'small muted', role: 'status' }, 'Today\u2019s passage is being written.')),
    h('div', { class: 'foot' }, h('div', { class: 'stack' },
      h('a', { class: 'btn secondary ui-press ui-press--surface ui-focus', href: '#study/more' }, '5 more minutes'),
      h('a', { class: 'btn primary ui-press ui-press--on-dark ui-focus', href: '#today', dataset: { main: '1' } }, 'Done'))),
  ];
}

// ---------- entry point ----------

async function begin(arg) {
  const now = new Date();
  const today = dayKey(now);
  const adjust = currentAdjust();
  const common = { entries: app.entries, now, pace: app.pace, adjust };
  let flow = app.flow && app.flow.day === today ? app.flow : null;
  if (arg === 'more') {
    const base = flow ? { items: flow.items, estSec: 0 } : { items: [], estSec: 0 };
    const longer = extendSession(base, { ...common, addSec: 300, doneIds: flow ? flow.doneIds : [] });
    const added = longer.items.slice(base.items.length);
    if (!added.length) {
      toast('There is nothing more to study right now.');
      location.replace('#today');
      return;
    }
    flow = flow ? { ...extendFlow(flow, added), budgetSec: flow.budgetSec + 300 } : startFlow({ items: added }, now, 300);
    await setMeta('session', flow);
    resetUi();
    location.replace('#study');
    return;
  }
  if (!flow) {
    const session = buildSession({ ...common, budgetSec: app.settings.dailyMinutes * 60 });
    if (session.items.length) {
      flow = startFlow(session, now, app.settings.dailyMinutes * 60);
      await setMeta('session', flow);
      resetUi();
    }
  }
  rerender();
}

export function renderStudy(root, arg) {
  const today = dayKey(new Date());
  const flow = app.flow && app.flow.day === today ? app.flow : null;
  if (arg === 'more' || (!flow && !ui.starting)) {
    ui.starting = true;
    mount(root, h('div', { class: 'pad', style: 'padding-top: 24px', 'aria-busy': 'true' }, h('div', { class: 'skel line', style: 'width: 60%' })));
    begin(arg).finally(() => { ui.starting = false; });
    return;
  }
  if (!flow) {
    mount(root, h('div', { class: 'pad stack', style: 'padding-top: 24px' },
      h('h1', { class: 'heading' }, 'Nothing is due today'),
      h('p', {}, 'Look up a word to add it, or review a few words early.'),
      h('a', { class: 'btn primary ui-press ui-press--on-dark ui-focus', href: '#study/more' }, 'Review early'),
      h('a', { class: 'btn secondary ui-press ui-press--surface ui-focus', href: '#today' }, 'Back')));
    return;
  }
  if (ui.phase === 'feedback') {
    mount(root, feedback(flow));
    focusMain(root);
    return;
  }
  if (flow.finishedAt) {
    mount(root, endScreen(flow));
    focusMain(root);
    return;
  }
  const item = currentItem(flow);
  const entry = entryById(item.entryId);
  if (!entry || !hasMaterial(entry, 'meet')) {
    // The word was deleted or lost its meaning mid-session. Skip it.
    setMeta('session', { ...flow, at: flow.at + 1, finishedAt: flow.at + 1 >= flow.items.length ? new Date().toISOString() : null }).then(rerender);
    return;
  }
  const key = `${flow.startedAt}:${flow.at}:${flow.items.length}`;
  if (ui.key !== key) {
    clearTimeout(ui.timer);
    ui = { key, phase: 'question', startedMs: performance.now() };
  }
  // The same count the session builder uses: other entries that have a meaning to lend as wrong choices.
  const pool = app.entries.filter((other) => other.id !== entry.id && hasMaterial(other, 'meet')).length;
  const exercise = hasMaterial(entry, item.exercise, pool) ? item.exercise : 'meet';
  mount(root, bar(flow), h('div', { class: 'pad stack entryin grow', style: 'display: flex; flex-direction: column' }, EXERCISES[exercise](entry, item)));
  focusMain(root);
}

function focusMain(root) {
  const main = root.querySelector('[data-main]');
  if (main) main.focus({ preventScroll: true });
}
