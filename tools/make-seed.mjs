// Writes src/data/demo-seed.json: the ten entries a new browser starts with. Each is made by the app's own
// lookup (src/sources/lookup.js), so every part comes from the free sources with their labels: meanings from
// the dictionaries, origins and quotations from Wiktionary, pictures from Wikimedia Commons. No AI.
// The words are neutral rare words, not anyone's own lookups.
// Run from rara-avis/: node tools/make-seed.mjs
import { writeFileSync } from 'node:fs';
import { lookup } from '../src/sources/lookup.js';

const WORDS = ['palimpsest', 'verdigris', 'filigree', 'crepuscular', 'halcyon', 'petrichor', 'orrery', 'fumarole', 'gnomon', 'gloaming'];
const NOW = new Date('2026-12-06T12:00:00.000Z');
const PAUSE_MS = 7000; // Wikimedia refuses quick runs of requests
const PICK = { verdigris: 1, filigree: 4, gloaming: 4 };

const fetchJson = async (url) => {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'RaraAvisStartingWords/1.0' } });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};
const store = { allEntries: async () => [] };

// A word whose sources failed (Wikimedia refuses quick runs) is asked again after a minute, up to three rounds.
const done = new Map();
for (let round = 0; round < 3 && done.size < WORDS.length; round += 1) {
  if (round) await new Promise((r) => setTimeout(r, 60000));
  for (const [i, word] of WORDS.entries()) {
    if (done.has(word)) continue;
    await new Promise((r) => setTimeout(r, PAUSE_MS));
    const result = await lookup(word, {}, { fetchJson, store, now: NOW, timeoutMs: 15000 });
    const e = result.entry;
    const note = `${word}: ${e && e.sense ? e.sense.text.slice(0, 60) : 'no entry'} | origin ${e && e.origin ? 'yes' : 'no'} | picture ${e && e.picture ? 'yes' : 'no'} | missing ${result.missing.join(', ') || 'none'}`;
    console.log(note);
    if (!e || !e.sense || result.missing.length) continue;
    // Saved a few minutes apart on the same morning, in the list's order.
    e.savedAt = e.updatedAt = new Date(NOW.getTime() + i * 60000).toISOString();
    // Where the first picture found is about something else (checked by eye on 2026-12-06), a better one of
    // the six choices: verdigris's first was a town hall in Verdigris, Oklahoma, filigree's a clematis, and gloaming's a racehorse named Gloaming.
    if (PICK[word] !== undefined && e.pictureChoices && e.pictureChoices[PICK[word]]) e.picture = e.pictureChoices[PICK[word]];
    done.set(word, e);
  }
}
if (done.size === WORDS.length) {
  writeFileSync('src/data/demo-seed.json', `${JSON.stringify(WORDS.map((w) => done.get(w)), null, 2)}\n`);
  console.log(`wrote ${done.size} entries`);
} else {
  console.log(`not written: ${WORDS.filter((w) => !done.has(w)).join(', ')} still failed`);
}
