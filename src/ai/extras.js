// Two smaller requests to Gemini: checking a sentence he wrote, and two new facts. The daily passage is in passage.js.
// Each has a request builder and a reader that refuses an answer it cannot use. No DOM, no Firebase.
import { normalize } from '../core/text.js';

const text = { type: 'string' };
const cut = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const PLAIN = 'Write in plain, exact words and short sentences. Use no metaphors and no praise. Answer with the JSON object only.';

// ---------- his sentence ----------

export function checkRequest(entry, sentence) {
  return {
    system: `You check whether a sentence uses a word with the right meaning. Judge the meaning only. Ignore spelling, grammar, and style. ${PLAIN}`,
    user: [
      `Word: ${entry.head}`,
      `Meaning: ${entry.sense.text}`,
      `The reader's sentence: "${cut(sentence, 400)}"`,
      'fits: true if the sentence uses the word with this meaning in a way that makes sense.',
      'comment: one sentence. If it fits, say what in the sentence shows the meaning. If it does not, say what the word means that the sentence misses.',
    ].join('\n'),
    schema: { type: 'object', properties: { fits: { type: 'boolean' }, comment: text }, required: ['fits', 'comment'] },
  };
}

export function readCheck(out) {
  if (!out || typeof out.fits !== 'boolean') return null;
  return { fits: out.fits, comment: typeof out.comment === 'string' ? cut(out.comment, 240) : '' };
}

// ---------- new facts ----------

export function factsRequest(entry) {
  const have = (entry.facts || []).map((fact) => `- ${fact.text}`).join('\n');
  return {
    system: `You add facts to an entry in a personal dictionary. State only what you are confident is true. Never invent a quotation, a date, or a source. ${PLAIN}`,
    user: [
      `Word: ${entry.head}`,
      `Meaning: ${entry.sense.text}`,
      have ? `Facts the entry already has:\n${have}` : 'The entry has no facts yet.',
      'facts: two new short, specific, true facts about the word or the thing it names. Do not repeat a fact from the list. Give fewer than two if you are not sure.',
    ].join('\n'),
    schema: { type: 'object', properties: { facts: { type: 'array', items: text } }, required: ['facts'] },
  };
}

export function readFacts(out, entry) {
  const have = new Set((entry.facts || []).map((fact) => normalize(fact.text)));
  const fresh = [];
  for (const item of out && Array.isArray(out.facts) ? out.facts : []) {
    if (typeof item !== 'string') continue;
    const fact = cut(item, 400);
    if (!fact || have.has(normalize(fact))) continue;
    have.add(normalize(fact));
    fresh.push({ text: fact, src: 'ai' });
  }
  return fresh.slice(0, 2);
}
