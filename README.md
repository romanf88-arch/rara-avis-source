# Rara Avis

Rara Avis is a dictionary that teaches you the words you save. You look up a rare word, and it builds an entry from free dictionaries, Wiktionary, and Wikimedia Commons. The entry has the meaning, the origin, how to say it, quotations from books, and a picture. Saved words come back in short daily study sessions, each at about the time you would otherwise forget it. The opening screen also has a small crossword made from your words each day.

Study also earns points for a small game. You furnish a room, move to bigger homes, and later build up a street, and each word you come to know becomes a thing in your place.

Try the demo first: https://romanf88-arch.github.io/rara-avis-demo/ (no sign-in and no AI, and your words stay in your browser).

## Run your own copy

There are two ways, and both are free.

- **Without any accounts but GitHub.** You build the app and put it on GitHub Pages. It works on a phone and a computer, and your words stay in each browser. Entries come from the free dictionaries only.
- **With your own Firebase project.** You also get Google sign-in and your words kept the same on your phone and your computer. Gemini writes a fuller entry for each word, with example sentences for the meaning you chose and a picture it has looked at. It also writes a short passage each day that uses a few of your words. It stays on Firebase's free Spark plan, with no billing.

[SETUP.md](SETUP.md) has every step. If you use an AI coding agent such as Claude Code or Codex, open this folder with it. Then ask it to read [AGENTS.md](AGENTS.md) and set up the app with you. You will still do the steps in the Firebase and Google consoles yourself, because they need your sign-in.

## Build and test

You need Node.js 20 or later.

```
npm install
npm test
npm run build -- --minify
```

`npm run build` writes the site into `dist/`. Other builds:

- `npm run build -- --fake` uses a stand-in for Firebase and Gemini, for trying the screens without a project.
- `npm run build -- --minify --demo` makes a demo with no Firebase project at all, which starts with ten sample words. The build stops if any of your project's settings ends up in the demo's files.

To look at a build on your computer, serve `dist/` and open http://localhost:8833/ (for example, `python -m http.server 8833 --directory dist`).

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/core/` | The rules, with no screen code: entries, study sessions, scheduling, levels, the daily crossword, and the place game's points, layout, and drawing order. |
| `src/sources/` | Dictionary lookups: Free Dictionary API, Wiktionary, Wikimedia Commons, Wikipedia, and Wordnik. |
| `src/ai/` | Requests to Gemini and the checks on its answers. |
| `src/cloud/` | Sign-in and sync. `config.js` holds your Firebase project; until you fill it in, the app runs without one. |
| `src/sync/` | Sync, which decides between two copies of a word and keeps both devices the same. |
| `src/ui/` | The screens. `src/main.js` starts the app. |
| `src/place/` | The place game's homes, the street, and its catalog of things. |
| `place/` | The place game's pictures. |
| `css/` | Styles. `DESIGN.md` lists every color, size, and spacing they use. |
| `tools/` | The build and the scripts that made the pictures and the sample words. |
| `tests/` | Tests for the rules, the lookups, the checks on Gemini's answers, sync, and the place game. |
| `firestore.rules` | Who may read and write in your Firebase project. You paste it into the Firebase console. |

## Rules the app keeps

- Wordnik's example sentences are shown live with your own Wordnik key and never stored, because Wordnik's terms forbid stored copies. Nothing from Wordnik is sent to Gemini.
- Parts written by AI are labeled "Written by AI". A part is labeled with a source only when the app got it from that source.
- The app keeps its words in the browser database `rara-avis-v1` and its caches under `rara-avis-…`, and never clears anything else. This matters on GitHub Pages, where all your projects share one browser storage area.
- The pictures in `place/` were drawn for this app with ChatGPT's image tool. Dictionary text and pictures come from their sources with the credits the app shows.

## License

The code, the place game's pictures in `place/`, and the guides are under the MIT License (see [LICENSE](LICENSE)). Some files hold content from other sources under their own licenses. The sample words (`src/data/demo-seed.json`) and the test files (`tests/fixtures/`) quote text from Wiktionary (CC BY-SA 4.0). They also hold data from Wikimedia Commons and the Free Dictionary API, and each picture's entry names its own license and author. The libraries bundled into a build are listed with their licenses in `LICENSES.txt`, which the build writes.
