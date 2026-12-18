// The Free Dictionary API (dictionaryapi.dev). No key. Its data comes from Wiktionary, CC BY-SA 3.0.

export const freedictUrl = (word) => `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;

/**
 * Turn the service's answer into senses, pronunciation, audio, and examples. Null when it has no entry.
 * `of` is the definition an example stands under, so an example of another meaning is not shown (shownExamples).
 */
export function parseFreeDict(json) {
  if (!Array.isArray(json) || !json.length) return null;
  const senses = [];
  const examples = [];
  const audios = [];
  let ipa = null;
  for (const item of json) {
    for (const phonetic of item.phonetics || []) {
      if (!ipa && phonetic.text) ipa = phonetic.text;
      if (phonetic.audio) audios.push(phonetic.audio);
    }
    if (!ipa && item.phonetic) ipa = item.phonetic;
    for (const meaning of item.meanings || []) {
      for (const definition of meaning.definitions || []) {
        if (definition.definition) senses.push({ pos: meaning.partOfSpeech || 'word', text: definition.definition, src: 'freedict' });
        if (definition.example) examples.push({ text: definition.example, src: 'freedict', of: definition.definition });
      }
    }
  }
  if (!senses.length) return null;
  if (ipa && !ipa.startsWith('/')) ipa = `/${ipa}/`;
  const audio = audios.find((url) => /-us\.mp3$/.test(url)) || audios[0] || null;
  return { head: json[0].word, senses, ipa, audio, examples };
}
