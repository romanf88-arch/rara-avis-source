// What an entry is, whether it is well formed, and what it can be used for. No DOM.
import { normalize } from './text.js';

// 'wiktionary+ai' is a Wiktionary text that the AI reworded.
export const SOURCES = ['wiktionary', 'wiktionary+ai', 'freedict', 'merriam-webster', 'commons', 'you', 'ai'];
export const EXERCISES = ['meet', 'pickMeaning', 'pickWord', 'typeWord', 'judge', 'write'];

// Fixed lists, so automatic grouping in the library does not split into near-duplicates.
export const TOPICS = [
  'architecture', 'art', 'body', 'clothing', 'food', 'geography', 'geology', 'government', 'history', 'language',
  'law', 'literature', 'mathematics', 'medicine', 'music', 'nature', 'people', 'philosophy', 'religion', 'science',
  'sea', 'society', 'technology', 'textiles', 'war',
];
export const LANGS = [
  'Afrikaans', 'Arabic', 'Dutch', 'English', 'French', 'German', 'Greek', 'Hebrew', 'Italian', 'Japanese', 'Latin',
  'Old English', 'Old Norse', 'Persian', 'Portuguese', 'Russian', 'Sanskrit', 'Spanish', 'Yiddish', 'Other',
];

/** A plain id from a head word: "Rara Avis" becomes "rara-avis". Letters of any alphabet are kept. */
export function slug(head) {
  return normalize(head).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
}

/** An entry with every field present and nothing filled in. */
export function newEntry({ head, asLooked, now }) {
  return {
    id: slug(head), head, asLooked: asLooked || head, forms: [], kind: /\s/.test(head) ? 'phrase' : 'word',
    lang: null, topic: null, pos: '',
    sense: null, otherSenses: [], literal: null,
    say: { respell: '', ipa: '', audio: null, audioSrc: null },
    origin: null, root: null, related: [], facts: [], examples: [], seen: null,
    picture: null, pictureChoices: [],
    drill: { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] },
    confusables: [], made: { by: 'free', at: now.toISOString() },
    level: 0, card: null, due: null, reviews: 0, upStreak: 0, seenRewards: [], retired: false,
    savedAt: null, updatedAt: null,
  };
}

/**
 * Make one of the other senses the entry's meaning. The old meaning goes to the top of the list.
 * Without AI the first dictionary sense is often the wrong one, so he picks the one he read.
 */
export function chooseSense(entry, index) {
  const picked = (entry.otherSenses || [])[index];
  if (!picked) return entry;
  const rest = entry.otherSenses.filter((_, i) => i !== index);
  const old = entry.sense ? [{ pos: entry.pos || '', text: entry.sense.text, src: entry.sense.src }] : [];
  return { ...entry, sense: { text: picked.text, src: picked.src }, pos: picked.pos || entry.pos, otherSenses: [...old, ...rest] };
}

/**
 * He tapped another sense to make it the meaning. In an entry Gemini has written, the sentences, the wrong choices,
 * the facts, and the picture all belong to the old meaning, so they go, and the entry is written again for the new
 * one (needsAi). What is his stays: his sentences, his notes, a picture he chose, and everything about his study.
 * In an entry that holds only dictionary text, the meaning changes and the mark tells Gemini which one to describe.
 */
export function startOver(entry, index) {
  const next = chooseSense(entry, index);
  if (next === entry) return entry;
  if (!entry.made || entry.made.by === 'free') return { ...next, sensePicked: true };
  const { sentences, looked, quotes, pictureHint, ...rest } = next;
  const mine = (list) => (list || []).filter((item) => item.src === 'you');
  const keepPicture = entry.picture && (entry.picture.picked || entry.picture.src === 'you');
  return {
    ...rest,
    sensePicked: true,
    examples: mine(entry.examples),
    facts: mine(entry.facts),
    drill: { wrongDefs: [], wrongWords: [], blanks: [], uses: [], models: [] },
    confusables: [],
    picture: keepPicture ? entry.picture : null,
    pictureChoices: keepPicture ? entry.pictureChoices : [],
    made: { by: 'free', at: entry.made.at },
  };
}

/**
 * The edit form's lines as a list of sentences or facts. `before` is the list the form was drawn with, and `now` is
 * the list as it is when he saves, which Gemini may have replaced while the form was open. Lines he left alone keep
 * their source, new or changed lines become his, and when the list was replaced, only his own changes go into it.
 */
export function editLines(text, before, now) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const mine = (line) => ({ text: line, src: 'you' });
  const texts = (list) => (list || []).map((item) => item.text);
  if (texts(before).join('\n') === texts(now).join('\n')) return lines.map((line) => now.find((item) => item.text === line) || mine(line));
  const removed = texts(before).filter((line) => !lines.includes(line));
  const added = lines.filter((line) => !texts(before).includes(line) && !texts(now).includes(line));
  return [...(now || []).filter((item) => !removed.includes(item.text)), ...added.map(mine)];
}

/** Every spelling that counts as this entry. */
export function formsOf(entry) {
  return [...new Set([entry.head, entry.asLooked, ...(entry.forms || [])].filter(Boolean))];
}

const count = (list) => (Array.isArray(list) ? list.length : 0);

/**
 * Can this exercise be built for this entry?
 * poolSize is the number of other entries with a meaning. Their meanings and head words
 * can stand in as wrong choices when the entry has none of its own.
 */
export function hasMaterial(entry, exercise, poolSize = 0) {
  const drill = entry.drill || {};
  const meaning = Boolean(entry.sense && entry.sense.text);
  switch (exercise) {
    case 'meet': return meaning;
    case 'pickMeaning': return meaning && (count(drill.wrongDefs) >= 3 || poolSize >= 3);
    case 'pickWord': return meaning && (count(drill.wrongWords) >= 3 || poolSize >= 3);
    case 'typeWord': return meaning && count(drill.blanks) >= 1;
    case 'judge': return count(drill.uses) >= 1;
    case 'write': return meaning && count(drill.models) >= 1;
    default: return false;
  }
}

/** complete: every exercise can be built. partial: it has a meaning. waiting: it has none. */
export function stateOf(entry) {
  if (!hasMaterial(entry, 'meet')) return 'waiting';
  return EXERCISES.every((exercise) => hasMaterial(entry, exercise)) ? 'complete' : 'partial';
}

/**
 * Should the AI still write this entry? True for a saved entry that holds only dictionary text,
 * until it has been written or three tries have failed. A listed word waits until it has been looked up.
 */
export function needsAi(entry) {
  return Boolean(entry && entry.made && entry.made.by === 'free' && !isLeftAlone(entry) && (entry.made.tries || 0) < 3);
}

/**
 * Gemini leaves this word alone: it waits for its lookup, or he marked it as known. A known word whose meaning he
 * changed is not left alone, because the change cleared what belonged to the old meaning (startOver).
 */
export const isLeftAlone = (entry) => Boolean(entry.pending || (entry.retired && !entry.sensePicked));

/** A word from an added list whose lookup has not been done. It is not shown and does not count as saved. */
export function isListedWaiting(entry) {
  return Boolean(entry && entry.from === 'list' && entry.pending);
}

/** A word from an added list that he has not met in a session yet. */
export function isUnmetListed(entry) {
  return Boolean(entry && entry.from === 'list' && !(entry.level >= 1) && !(entry.reviews > 0) && !entry.retired);
}

const exampleRank = (example) => (example.src === 'you' ? 0 : example.cite ? 1 : example.src === 'ai' ? 3 : 2);

/**
 * Example sentences in the order they are shown: his own, then real sentences with a credit
 * (quotations from books), then the dictionary's own examples, then sentences written by AI.
 */
export function orderExamples(list) {
  return (list || [])
    .map((example, i) => ({ example, i }))
    .sort((a, b) => exampleRank(a.example) - exampleRank(b.example) || a.i - b.i)
    .map(({ example }) => example);
}

/** The examples to show: in order, without the dictionary's examples of a meaning other than the entry's own. */
export function shownExamples(entry) {
  const meaning = entry.sense && entry.sense.text;
  return orderExamples(entry.examples).filter((example) => !example.of || example.of === meaning);
}

/** The tile takes its real colours at level 5. */
export function isKnown(entry) {
  return entry.level >= 5;
}

/** A list of what is wrong with an entry. Empty when it is well formed. */
export function validate(entry) {
  const problems = [];
  if (!entry.id) problems.push('id is missing');
  if (!entry.head) problems.push('head is missing');
  if (!(entry.level >= 0 && entry.level <= 5)) problems.push('level is not 0 to 5');

  const checkSrc = (part, name, allowed = SOURCES) => {
    if (part && !allowed.includes(part.src)) problems.push(`${name} src "${part.src}" is not an allowed source`);
  };
  checkSrc(entry.sense, 'sense');
  checkSrc(entry.literal, 'literal');
  checkSrc(entry.origin, 'origin');
  if (entry.origin && entry.origin.firstUse && !SOURCES.includes(entry.origin.firstUseSrc)) {
    problems.push('origin firstUse src is not an allowed source');
  }
  (entry.otherSenses || []).forEach((part, i) => checkSrc(part, `otherSenses[${i}]`));
  (entry.facts || []).forEach((part, i) => checkSrc(part, `facts[${i}]`));
  (entry.examples || []).forEach((part, i) => checkSrc(part, `examples[${i}]`));
  checkSrc(entry.picture, 'picture', ['commons', 'you']);

  const drill = entry.drill || {};
  const forms = formsOf(entry).map(normalize);
  (drill.blanks || []).forEach((sentence, i) => {
    if (!sentence.includes('____')) problems.push(`blank sentence ${i} has no gap`);
    if (forms.some((form) => normalize(sentence).includes(form))) problems.push(`blank sentence ${i} still shows the word`);
  });
  if (entry.sense && (drill.wrongDefs || []).some((text) => normalize(text) === normalize(entry.sense.text))) {
    problems.push('a wrong meaning equals the right meaning');
  }
  if ((drill.wrongWords || []).some((word) => forms.includes(normalize(word)))) {
    problems.push('a wrong word equals the head word');
  }
  (drill.uses || []).forEach((use, i) => {
    if (typeof use.ok !== 'boolean' || !use.why || !use.text) problems.push(`usage sentence ${i} needs text, ok, and why`);
  });
  return problems;
}
