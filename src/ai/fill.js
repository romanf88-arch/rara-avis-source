// Writes what a word needs from Gemini, one step at a time. No DOM, no Firebase.
// The three steps, in order: the meaning and what is known about the word (complete, here), its sentences
// (sentences.js), and its picture (pictures.js). The last two need the meaning, so they come after it. Each step
// marks the entry when it is done, with the version of its rules, so when the rules improve, the words he already
// has go through that step again.
// The screens pass in how to ask Gemini, how to search, and how to save.
import { needsAi, isUnmetListed } from '../core/entry.js';
import { newWordOrder } from '../core/session.js';
import { duplicateOf } from '../core/list.js';
import { entryRequest, applyAi } from './entry.js';
import { needsSentences, writeSentences } from './sentences.js';
import { needsPicture, choosePicture } from './pictures.js';

/**
 * Ask Gemini for one entry's meaning, origin, and facts, and put the answer in.
 * Returns { entry, done, failed }.
 *   failed: the request did not get through (offline, allowance used up, too slow). Nothing changed.
 *   done false, failed false: the answer could not be used, and the entry has one more try counted.
 *   entry null: the entry was deleted during the wait.
 *   stale: he changed the meaning during the wait, so the entry still has to be written.
 * `latest(id)` returns the entry as it is after the wait, because he may have saved, studied, or edited
 * it meanwhile. It is read last, right before the answer is put in, so nothing he did is overwritten.
 */
export async function complete(entry, { ask, latest, now = () => new Date(), model = '', context }) {
  // Kept as text: the edit form changes the saved entry itself, so `entry` may have his new meaning by the end.
  const meaning = (entry.sense && entry.sense.text) || '';
  const reading = context || (entry.seen ? { sentence: entry.seen.sentence, source: entry.seen.source } : {});
  let out;
  try {
    out = await ask('entry', entryRequest(entry, reading));
  } catch {
    return { entry, done: false, failed: true };
  }
  const base = latest ? await latest(entry.id) : entry;
  if (!base) return { entry: null, done: false, failed: false };
  // He picked another meaning while this was being written, so the answer is about the old one. No try is counted.
  if (((base.sense && base.sense.text) || '') !== meaning) return { entry: base, done: false, failed: false, stale: true };
  const next = applyAi(base, out, { now: now(), model: typeof model === 'function' ? model() : model });
  return { entry: next, done: next.made.by === 'ai', failed: false };
}

const STEPS = { entry: complete, sentences: writeSentences, picture: choosePicture };
const stepFor = (entry) => (needsAi(entry) ? 'entry' : needsSentences(entry) ? 'sentences' : needsPicture(entry) ? 'picture' : null);

/**
 * The next step to take, { entry, step }, or null when nothing is left or the day's share is used.
 *   0. the word on screen (`first`, its id), because he is looking at it;
 *   1. his own words that are new, or whose meaning he changed: all three steps, the one saved longest ago first;
 *   2. words he is studying whose sentences or picture come from older rules, the one due first before the others.
 *      They stop at the 'redo' share of the day;
 *   3. words from an added list that he has not met, in their order, each one finished before the next.
 *      They stop at the 'list' share.
 */
export function nextStep(entries, canAsk, first = null) {
  const open = entries.map((entry) => ({ entry, step: stepFor(entry) })).filter((job) => job.step);
  const onScreen = first && open.find((job) => job.entry.id === first);
  if (onScreen && canAsk('entry')) return onScreen;
  const listed = (job) => isUnmetListed(job.entry);
  const isNew = (job) => job.step === 'entry' || !(job.entry.level >= 1) || Boolean(job.entry.sensePicked);
  const inOrder = (a, b) => newWordOrder(a.entry, b.entry);
  const byDue = (a, b) => new Date(a.entry.due || 0) - new Date(b.entry.due || 0);
  const groups = [
    ['entry', open.filter((job) => !listed(job) && isNew(job)).sort(inOrder)],
    ['redo', open.filter((job) => !listed(job) && !isNew(job)).sort(byDue)],
    ['list', open.filter(listed).sort(inOrder)],
  ];
  for (const [share, jobs] of groups) if (jobs.length && canAsk(share)) return jobs[0];
  return null;
}

/**
 * Take the next step for one saved word. Returns the step's result with `step` added, or null when there is
 * nothing to do or asking is not allowed now.
 */
export async function fillNext({ entries, canAsk, first, save, remove, ...tools }) {
  const job = nextStep(entries, canAsk, first);
  if (!job) return null;
  const { entry, step } = job;
  const result = { ...(await STEPS[step](entry, tools)), step };
  // Gemini gives the base form as the head ("abjured" becomes "abjure"). A listed word he has not met
  // that turns out to be another saved word is removed, so the same word is never studied twice.
  if (remove && step === 'entry' && result.done && isUnmetListed(result.entry) && duplicateOf(result.entry, entries)) {
    await remove(result.entry.id);
    return { ...result, entry: null };
  }
  if (result.entry && result.entry !== entry) await save(result.entry);
  return result;
}
