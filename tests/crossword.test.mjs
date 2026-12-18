// The daily crossword, a small grid of his own words. It replaced a one-question puzzle that felt like another flash card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROWS, COLS, answerOf, cluesFor, crosswordFor, cellsOf, startCursor, wordAt, tap, type, erase, move, stepWord,
  wrongCells, check, isFull, isSolved, showLetter, filledCount,
} from '../src/core/crossword.js';

const HEADS = ['aberrant', 'abnegate', 'acme', 'adipose', 'adit', 'adze', 'afflatus', 'agnate', 'aigrette', 'alluvium', 'alterity', 'anneal', 'bower', 'corymb', 'cistern', 'chancel', 'loggia', 'koppie', 'torii', 'gnomon', 'orrery', 'halcyon', 'filigree', 'sanguine'];
const word = (head, extra = {}) => ({
  id: head.replace(/ /g, '-'), head, forms: [], level: 1, savedAt: '2026-12-01T10:00:00.000Z', sense: { text: `the meaning number ${head.length} of this` },
  examples: [], drill: { blanks: [], uses: [], models: [], wrongDefs: [], wrongWords: [] }, ...extra,
});
const pool = () => HEADS.map((head) => word(head));
const DAY = new Date(2026, 11, 16, 9, 0);
const day = (n) => new Date(2026, 11, n, 9, 0);

/** The letters of the finished grid, from the words: 'row,col' to letter. Fails on two words that disagree. */
function solution(puzzle) {
  const grid = new Map();
  for (const w of puzzle.words) {
    cellsOf(w).forEach((cell, i) => {
      if (grid.has(cell)) assert.equal(grid.get(cell), w.answer[i], `two letters in one square at ${cell}`);
      grid.set(cell, w.answer[i]);
    });
  }
  return grid;
}

// ---------- which words ----------

test('a word becomes an answer in plain capital letters, and one that cannot fit is left out', () => {
  assert.equal(answerOf('loggia'), 'LOGGIA');
  assert.equal(answerOf('a fortiori'), 'AFORTIORI');
  assert.equal(answerOf('tête-à-tête'), 'TETEATETE');
  assert.equal(answerOf('éclat'), 'ECLAT');
  assert.equal(answerOf('ad'), null);
  assert.equal(answerOf('chiaroscuro'), null);
  assert.equal(answerOf('торий'), null);
});

test('only words he has met are used, and fewer than four that cross give no puzzle', () => {
  const unmet = HEADS.slice(0, 12).map((head) => word(head, { from: 'list', level: 0 }));
  assert.equal(crosswordFor([...unmet, word('loggia'), word('koppie'), word('torii')], DAY), null);
  assert.equal(crosswordFor([], DAY), null);
  assert.equal(crosswordFor([word('adze'), word('loch'), word('bump'), word('riffs'), word('numb')], DAY), null, 'nothing crosses');
});

// ---------- the grid ----------

test('every day gives a true crossword: each word crosses another, letters agree, and no stray words are made', () => {
  for (let d = 1; d <= 28; d += 1) {
    const puzzle = crosswordFor(pool(), day(d));
    assert.ok(puzzle.words.length >= 5, `day ${d}: ${puzzle.words.length} words`);
    assert.ok(puzzle.rows <= ROWS && puzzle.cols <= COLS);
    const grid = solution(puzzle);
    for (const cell of grid.keys()) {
      const [r, c] = cell.split(',').map(Number);
      assert.ok(r >= 0 && c >= 0 && r < puzzle.rows && c < puzzle.cols);
    }
    // Every run of two or more letters, across and down, is one of the words.
    const runs = [];
    for (const [a, b] of [[0, 1], [1, 0]]) {
      for (const cell of grid.keys()) {
        const [r, c] = cell.split(',').map(Number);
        if (grid.has(`${r - a},${c - b}`)) continue;
        let run = '';
        for (let i = 0; grid.has(`${r + a * i},${c + b * i}`); i += 1) run += grid.get(`${r + a * i},${c + b * i}`);
        if (run.length > 1) runs.push(run);
      }
    }
    assert.deepEqual(runs.sort(), puzzle.words.map((w) => w.answer).sort(), `day ${d}`);
    // All in one piece: from the first word, the crossings reach every other.
    const reached = new Set([0]);
    for (let grew = true; grew;) {
      grew = false;
      puzzle.words.forEach((w, i) => {
        if (!reached.has(i) && [...reached].some((j) => cellsOf(puzzle.words[j]).some((cell) => cellsOf(w).includes(cell)))) { reached.add(i); grew = true; }
      });
    }
    assert.equal(reached.size, puzzle.words.length);
  }
});

test('the same day gives the same puzzle, and another day a different one', () => {
  const one = crosswordFor(pool(), DAY);
  assert.deepEqual(crosswordFor(pool().reverse(), new Date(2026, 11, 16, 22, 0)), one);
  assert.equal(one.day, '2026-12-16');
  assert.equal(one.kind, 'crossword');
  assert.notDeepEqual(crosswordFor(pool(), day(17)).words.map((w) => w.id), one.words.map((w) => w.id));
});

test('words from the last puzzles wait while there are enough others, and so does the word shown on the same screen', () => {
  const one = crosswordFor(pool(), DAY);
  const next = crosswordFor(pool(), day(17), { recent: one.recent });
  assert.ok(!next.words.some((w) => one.words.some((o) => o.id === w.id)));
  assert.ok(one.words.every((w) => next.recent.includes(w.id)), 'they are remembered');
  assert.ok(!crosswordFor(pool(), DAY, { avoid: one.words[0].id }).words.some((w) => w.id === one.words[0].id));
  const few = HEADS.slice(0, 9).map((head) => word(head));
  const again = crosswordFor(few, day(17), { recent: few.map((e) => e.id) });
  assert.ok(again, 'with few words they come back');
});

test('squares are numbered in reading order, and words that start in one square share its number', () => {
  const { words } = crosswordFor(pool(), DAY);
  const starts = [...new Set([...words].sort((a, b) => a.row - b.row || a.col - b.col).map((w) => `${w.row},${w.col}`))];
  for (const w of words) assert.equal(w.number, starts.indexOf(`${w.row},${w.col}`) + 1);
});

// ---------- the clues ----------

test('a sentence is a clue only where it has the word in its own form, so the answer fits the gap', () => {
  const loggia = word('loggia', { forms: ['loggias'], examples: [{ text: 'Both loggias face the sea.', src: 'ai' }, { text: 'She slept in the loggia that night.', src: 'ai' }, { text: 'From loggia to loggia they called.', src: 'ai' }] });
  assert.deepEqual(cluesFor(loggia).filter((c) => c.kind === 'gap').map((c) => c.text), ['She slept in the ____ that night.']);
});

test('meanings and origins are clues with the word blanked out', () => {
  const halcyon = word('halcyon', { sense: { text: 'calm and happy, as halcyon days are' }, origin: { text: 'Latin halcyon (“kingfisher”)', src: 'wiktionary' } });
  const clues = cluesFor(halcyon);
  assert.deepEqual(clues.find((c) => c.kind === 'origin'), { kind: 'origin', text: 'Latin ____ (“kingfisher”)' });
  assert.equal(clues.find((c) => c.kind === 'meaning').text, 'calm and happy, as ____ days are');
});

test('an origin that spells the answer out in pieces is no clue', () => {
  const petrichor = word('petrichor', { origin: { text: 'From petr(o)- + ichor.', src: 'wiktionary' } });
  assert.deepEqual(cluesFor(petrichor).map((c) => c.kind), ['meaning']);
});

test('the clues of one puzzle are of different kinds where the words allow it', () => {
  const rich = HEADS.map((head) => word(head, { examples: [{ text: `They spoke of the ${head} for years.`, src: 'ai' }], origin: { text: 'From a long and winding Latin road, “of roads”', src: 'ai' } }));
  for (let d = 1; d <= 10; d += 1) {
    const kinds = crosswordFor(rich, day(d)).words.map((w) => w.clue.kind);
    assert.ok(new Set(kinds).size === 3, kinds.join());
    assert.ok(kinds.filter((k) => k === 'meaning').length <= Math.ceil(kinds.length / 2));
  }
});

test('a phrase says how its letters divide', () => {
  const phrases = ['rara avis', 'a fortiori', 'acme', 'adit', 'torii', 'orrery', 'loggia', 'koppie'].map((head) => word(head));
  const found = [];
  for (let d = 1; d <= 28; d += 1) found.push(...crosswordFor(phrases, day(d)).words);
  assert.equal(found.find((w) => w.head === 'rara avis').lengths, '4, 4');
  assert.equal(found.find((w) => w.head === 'acme').lengths, '4');
});

// ---------- solving it ----------

/** AB and AC crossing at A: two across, one down, small enough to follow by eye.  C A T / . D . / . O .  */
const small = () => ({
  kind: 'crossword', day: '2026-12-16', rows: 3, cols: 3, letters: {}, shown: [], solvedAt: null, recent: [],
  words: [
    { id: 'cat', head: 'cat', answer: 'CAT', row: 0, col: 0, dir: 'across', number: 1, clue: { kind: 'meaning', text: 'x' }, lengths: '3' },
    { id: 'ado', head: 'ado', answer: 'ADO', row: 0, col: 1, dir: 'down', number: 2, clue: { kind: 'meaning', text: 'y' }, lengths: '3' },
  ],
});
const enter = (puzzle, cursor, letters) => [...letters].reduce(([p, c], letter) => { const out = type(p, c, letter); return [out.puzzle, out.cursor]; }, [puzzle, cursor]);

test('typing fills the word, steps over filled squares, and goes on to the next unfinished word', () => {
  let [p, c] = enter(small(), startCursor(small()), 'ca');
  assert.deepEqual(p.letters, { '0,0': 'C', '0,1': 'A' });
  assert.deepEqual(c, { row: 0, col: 2, dir: 'across' });
  [p, c] = enter(p, c, 't');
  assert.deepEqual(c, { row: 1, col: 1, dir: 'down' }, 'the A of ADO is there already');
  [p, c] = enter(p, c, 'do');
  assert.equal(isFull(p), true);
  assert.equal(isSolved(p), true);
  assert.equal(filledCount(p), 5);
});

test('anything that is not one letter is ignored, and accents are dropped', () => {
  const p = small();
  for (const key of ['1', ' ', 'Enter', '']) assert.deepEqual(type(p, startCursor(p), key).puzzle.letters, {});
  assert.equal(type(p, startCursor(p), 'é').puzzle.letters['0,0'], 'E');
});

test('erase clears the square, or steps back and clears when it is empty', () => {
  let [p, c] = enter(small(), startCursor(small()), 'ca');
  ({ puzzle: p, cursor: c } = erase(p, c));
  assert.deepEqual(p.letters, { '0,0': 'C' });
  assert.deepEqual(c, { row: 0, col: 1, dir: 'across' });
  ({ puzzle: p, cursor: c } = erase(p, { row: 0, col: 0, dir: 'across' }));
  assert.deepEqual(p.letters, {});
  assert.deepEqual(erase(p, c).cursor, { row: 0, col: 0, dir: 'across' });
});

test('a tap picks the square, and a second tap on a crossing turns to the other word', () => {
  const p = small();
  let c = tap(p, startCursor(p), 0, 1);
  assert.equal(c.dir, 'across');
  c = tap(p, c, 0, 1);
  assert.equal(c.dir, 'down');
  assert.equal(wordAt(p, c).head, 'ado');
  c = tap(p, c, 0, 2);
  assert.equal(c.dir, 'across', 'the square has only one word');
  assert.deepEqual(tap(p, c, 2, 2), c, 'a black square does nothing');
});

test('arrows turn to the other word first, then move, and stop at the edge', () => {
  const p = small();
  const c = move(p, { row: 0, col: 1, dir: 'across' }, 1, 0);
  assert.deepEqual(c, { row: 0, col: 1, dir: 'down' });
  assert.deepEqual(move(p, c, 1, 0), { row: 1, col: 1, dir: 'down' });
  assert.deepEqual(move(p, { row: 2, col: 1, dir: 'down' }, 1, 0), { row: 2, col: 1, dir: 'down' });
  assert.deepEqual(stepWord(p, startCursor(p), 1), { row: 0, col: 1, dir: 'down' });
  assert.deepEqual(stepWord(p, startCursor(p), -1), { row: 0, col: 1, dir: 'down' }, 'it goes round');
});

test('a full grid with a wrong letter is not solved, and the check names that square only', () => {
  const [p] = enter(small(), startCursor(small()), 'cabdo');
  assert.equal(isFull(p), true);
  assert.equal(isSolved(p), false);
  assert.deepEqual(wrongCells(p), ['0,2']);
  assert.deepEqual(wrongCells(small()), [], 'an empty square is not wrong');
  const checked = check(p);
  assert.deepEqual(checked.marked, ['0,2']);
  assert.deepEqual(type(checked, { row: 0, col: 2, dir: 'across' }, 't').puzzle.marked, [], 'the mark goes when the letter changes');
});

test('a shown letter is right, is remembered as shown, and cannot be typed over or erased', () => {
  let p = small();
  let out = showLetter(p, { row: 0, col: 2, dir: 'across' });
  p = out.puzzle;
  assert.equal(p.letters['0,2'], 'T');
  assert.deepEqual(p.shown, ['0,2']);
  assert.equal(type(p, { row: 0, col: 2, dir: 'across' }, 'x').puzzle.letters['0,2'], 'T');
  assert.equal(erase(p, { row: 0, col: 2, dir: 'across' }).puzzle.letters['0,2'], 'T');
});
