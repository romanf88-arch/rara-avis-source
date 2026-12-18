// Which sentence the question "Is this word used correctly?" shows. No DOM.
//
// For a word with several meanings Gemini often has no safe wrong sentence, because a sentence that fits another
// meaning is correct English. Then the app puts the word into a sentence that was written for another of his words
// with the same part of speech. That sentence is wrong, and the reason names the word it was written for.

const vowel = (word) => /^[aeiou]/i.test(word);

/** The other word's sentence with this word in its gap. "a" and "an" before the gap follow the new word. */
function put(head, gap) {
  return gap.replace(/\b(an?) ____/i, (_, article) => `${article[0]}${vowel(head) ? 'n' : ''} ____`).replace('____', head);
}

/** { text, ok, why }, or undefined when the word has no sentences to judge. `random` is Math.random or a stand-in. */
export function useToJudge(entry, entries, random = Math.random) {
  const own = (entry.drill && entry.drill.uses) || [];
  const any = (list, at = random()) => list[Math.min(list.length - 1, Math.floor(at * list.length))];
  if (!own.length || own.some((use) => !use.ok)) return any(own);
  const roll = random();
  const confused = (entry.confusables || []).map((word) => word.toLowerCase());
  const lenders = entries.filter((other) => other.id !== entry.id && other.pos && other.pos === entry.pos
    && other.sense && other.sense.text && other.drill && (other.drill.blanks || []).length
    && !confused.includes(other.head.toLowerCase()));
  if (roll < 0.5 || !lenders.length) return any(own);
  const lender = any(lenders);
  return { text: put(entry.head, any(lender.drill.blanks)), ok: false, why: `This sentence was written for ${lender.head}: ${lender.sense.text}` };
}
