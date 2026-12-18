// The daily crossword, made from words he has met. No DOM.
//
// The puzzle before this one was a single question with four choices, which is what study already does, so it
// felt like another flash card. In a crossword each answer gives letters of the others, so
// a word he is unsure of can be worked out. It counts for nothing in study. The grid is made here, with no
// request to anyone, and the same day always gives the same puzzle.
//
// A puzzle is { kind, day, rows, cols, words, letters, shown, marked, solvedAt, recent }. A word is
// { id, head, answer, row, col, dir, number, clue: { kind, text }, lengths }. Squares are named 'row,col'.
// A cursor is { row, col, dir }.
import { normalize, blank } from './text.js';
import { dayKey } from './calendar.js';
import { isListedWaiting, isUnmetListed } from './entry.js';
import { maskWord, originClue, seeded, shuffled } from './puzzle.js';

// Nine squares across leave 38 pixels for each on a 375-pixel phone, enough for a fingertip.
export const ROWS = 9;
export const COLS = 9;
const WANT = 7;
const FEWEST = 4;
const TRIES = 80;
const MAX_CLUE = 150;
const REMEMBER = 28;

// ---------- which words, and their clues ----------

/** The letters that go in the grid, or null for a word with other letters, or too short or too long. */
export function answerOf(head) {
  const letters = normalize(head).replace(/[\s'.-]+/g, '').toUpperCase();
  return /^[A-Z]+$/.test(letters) && letters.length >= 3 && letters.length <= COLS ? letters : null;
}

const lengthsOf = (head) => normalize(head).split(/[\s-]+/).map((part) => part.replace(/[^a-z]/g, '').length).filter(Boolean).join(', ');

const eligible = (entry) => Boolean(entry && entry.head && entry.sense && entry.sense.text)
  && !isListedWaiting(entry) && !isUnmetListed(entry) && Boolean(answerOf(entry.head));

/**
 * Every clue a word can have: [{ kind, text }]. A sentence is used only where it has the word exactly as the answer
 * is spelled, so "Both loggias face the sea" is no clue for LOGGIA.
 */
export function cluesFor(entry) {
  const drill = entry.drill || {};
  const sentences = [
    ...(entry.examples || []).filter((example) => !example.of || example.of === entry.sense.text).map((example) => example.text),
    ...(drill.models || []),
    ...(drill.uses || []).filter((use) => use.ok).map((use) => use.text),
  ];
  const clues = [];
  for (const sentence of new Set(sentences)) {
    const gap = blank(sentence, [entry.head]);
    if (gap && gap.length <= MAX_CLUE && maskWord(gap, entry.head) === gap) clues.push({ kind: 'gap', text: gap });
  }
  const origin = originClue(entry);
  // "From petr(o)- + ichor" spells PETRICHOR, with or without the letter in brackets.
  const spelled = origin ? [origin, origin.replace(/\([^)]*\)/g, '')].some((text) => normalize(text).replace(/[^a-z]/g, '').includes(answerOf(entry.head).toLowerCase())) : false;
  if (origin && !spelled && origin.length <= MAX_CLUE) clues.push({ kind: 'origin', text: origin });
  clues.push({ kind: 'meaning', text: maskWord(entry.sense.text, entry.head) });
  return clues;
}

/** One clue for each word, with the kinds spread out: the kind used least so far, and a sentence before the others. */
function spreadClues(entries, rand) {
  const order = ['gap', 'origin', 'meaning'];
  const count = { gap: 0, origin: 0, meaning: 0 };
  return entries.map((entry) => {
    const clues = cluesFor(entry);
    const kind = order.filter((k) => clues.some((clue) => clue.kind === k)).sort((a, b) => count[a] - count[b] || order.indexOf(a) - order.indexOf(b))[0];
    count[kind] += 1;
    const some = clues.filter((clue) => clue.kind === kind);
    return some[Math.floor(rand() * some.length)];
  });
}

// ---------- the grid ----------

const STEP = { across: [0, 1], down: [1, 0] };
const other = (dir) => (dir === 'across' ? 'down' : 'across');

/** The squares of a word, in order, as 'row,col'. */
export function cellsOf(word) {
  const [dr, dc] = STEP[word.dir];
  return Array.from({ length: word.answer.length }, (_, i) => `${word.row + dr * i},${word.col + dc * i}`);
}

function boxOf(words) {
  const box = { top: Infinity, left: Infinity, bottom: -Infinity, right: -Infinity };
  for (const word of words) {
    const [dr, dc] = STEP[word.dir];
    const last = word.answer.length - 1;
    box.top = Math.min(box.top, word.row);
    box.left = Math.min(box.left, word.col);
    box.bottom = Math.max(box.bottom, word.row + dr * last);
    box.right = Math.max(box.right, word.col + dc * last);
  }
  return { ...box, rows: box.bottom - box.top + 1, cols: box.right - box.left + 1 };
}

/** How many words this one would cross here, or 0 when it cannot stand here. */
function crossings(word, grid, placed) {
  const [dr, dc] = STEP[word.dir];
  const at = (row, col) => grid.get(`${row},${col}`);
  const last = word.answer.length;
  // The squares before its first letter and after its last must be empty, or it would join another word.
  if (at(word.row - dr, word.col - dc) || at(word.row + dr * last, word.col + dc * last)) return 0;
  let count = 0;
  for (let i = 0; i < last; i += 1) {
    const [row, col] = [word.row + dr * i, word.col + dc * i];
    const letter = at(row, col);
    if (letter) {
      if (letter !== word.answer[i]) return 0;
      count += 1;
    } else if (at(row + dc, col + dr) || at(row - dc, col - dr)) {
      return 0; // a letter beside it that it does not cross would make a word that is not one
    }
  }
  const box = boxOf([...placed, word]);
  return box.rows <= ROWS && box.cols <= COLS ? count : 0;
}

/** Lay the answers out in this order, each where it crosses the most. Words that fit nowhere are passed over. */
function layOut(items) {
  const grid = new Map();
  const placed = [];
  let crossed = 0;
  const put = (word) => {
    placed.push(word);
    cellsOf(word).forEach((cell, i) => grid.set(cell, word.answer[i]));
  };
  for (const item of items) {
    if (placed.length >= WANT) break;
    if (!placed.length) {
      put({ ...item, row: 0, col: 0, dir: 'across' });
      continue;
    }
    let best = null;
    let most = 0;
    for (const word of placed) {
      for (let i = 0; i < word.answer.length; i += 1) {
        for (let j = 0; j < item.answer.length; j += 1) {
          if (word.answer[i] !== item.answer[j]) continue;
          const dir = other(word.dir);
          const row = word.row + STEP[word.dir][0] * i - STEP[dir][0] * j;
          const col = word.col + STEP[word.dir][1] * i - STEP[dir][1] * j;
          const spot = { ...item, row, col, dir };
          const count = crossings(spot, grid, placed);
          if (count > most) {
            best = spot;
            most = count;
          }
        }
      }
    }
    if (best) {
      put(best);
      crossed += most;
    }
  }
  return { placed, crossed, box: placed.length ? boxOf(placed) : null };
}

/**
 * Today's crossword, or null when fewer than four of his words cross.
 * `recent`: ids from the last puzzles, left out while enough others are there. `avoid`: the id of a word shown on
 * the same screen as the puzzle.
 */
export function crosswordFor(entries, now, { recent = [], avoid = null } = {}) {
  const seen = new Set();
  const all = entries.filter(eligible).filter((entry) => entry.id !== avoid)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((entry) => !seen.has(answerOf(entry.head)) && seen.add(answerOf(entry.head)));
  const fresh = all.filter((entry) => !recent.includes(entry.id));
  const pool = fresh.length >= WANT + 3 ? fresh : all;
  if (pool.length < FEWEST) return null;
  const day = dayKey(now);
  const rand = seeded(`${day}:crossword`);
  const items = pool.map((entry) => ({ id: entry.id, head: entry.head, answer: answerOf(entry.head) }));
  let best = null;
  let bestScore = -1;
  for (let n = 0; n < TRIES; n += 1) {
    const made = layOut(shuffled(items, rand).slice(0, 24));
    const score = made.placed.length * 10 + made.crossed * 3 - made.box.rows * made.box.cols * 0.05;
    if (made.placed.length >= FEWEST && score > bestScore) {
      best = made;
      bestScore = score;
    }
  }
  if (!best) return null;
  const { top, left, rows, cols } = best.box;
  const words = best.placed.map((word) => ({ ...word, row: word.row - top, col: word.col - left }))
    .sort((a, b) => a.row - b.row || a.col - b.col || (a.dir === 'across' ? -1 : 1));
  const starts = [...new Set(words.map((word) => `${word.row},${word.col}`))];
  const clues = spreadClues(words.map((word) => pool.find((entry) => entry.id === word.id)), rand);
  return {
    kind: 'crossword', day, rows, cols,
    words: words.map((word, i) => ({ ...word, number: starts.indexOf(`${word.row},${word.col}`) + 1, clue: clues[i], lengths: lengthsOf(word.head) })),
    letters: {}, shown: [], marked: [], solvedAt: null,
    recent: [...words.map((word) => word.id), ...recent].slice(0, REMEMBER),
  };
}

// ---------- solving it ----------

const nameOf = (cursor) => `${cursor.row},${cursor.col}`;
const cursorAt = (cell, dir) => {
  const [row, col] = cell.split(',').map(Number);
  return { row, col, dir };
};
const through = (puzzle, cell, dir) => puzzle.words.find((word) => word.dir === dir && cellsOf(word).includes(cell)) || null;

/** The right letter for every square: 'row,col' to letter. */
export function answers(puzzle) {
  const map = new Map();
  for (const word of puzzle.words) cellsOf(word).forEach((cell, i) => map.set(cell, word.answer[i]));
  return map;
}

/** The word the cursor is in. */
export const wordAt = (puzzle, cursor) => through(puzzle, nameOf(cursor), cursor.dir);

const firstOpen = (puzzle, word) => cellsOf(word).find((cell) => !puzzle.letters[cell]);
/** Into a word: at its first empty square, or at its start when it is full. */
const into = (puzzle, word) => cursorAt(firstOpen(puzzle, word) || cellsOf(word)[0], word.dir);

export const startCursor = (puzzle) => into(puzzle, puzzle.words.find((word) => firstOpen(puzzle, word)) || puzzle.words[0]);
export const filledCount = (puzzle) => Object.keys(puzzle.letters).length;
export const isFull = (puzzle) => filledCount(puzzle) === answers(puzzle).size;
/** Filled squares with the wrong letter. */
export const wrongCells = (puzzle) => [...answers(puzzle)].filter(([cell, letter]) => puzzle.letters[cell] && puzzle.letters[cell] !== letter).map(([cell]) => cell);
export const isSolved = (puzzle) => isFull(puzzle) && !wrongCells(puzzle).length;

/** Mark the wrong letters. A mark goes away when its square changes. */
export const check = (puzzle) => ({ ...puzzle, marked: wrongCells(puzzle) });

const withLetter = (puzzle, cell, letter) => {
  const letters = { ...puzzle.letters };
  if (letter) letters[cell] = letter;
  else delete letters[cell];
  return { ...puzzle, letters, marked: (puzzle.marked || []).filter((item) => item !== cell) };
};

/** Where the cursor goes after a letter: the next square, past filled ones when this one was empty, then the next unfinished word. */
function onward(puzzle, cursor, wasEmpty) {
  const word = wordAt(puzzle, cursor);
  const cells = cellsOf(word);
  const at = cells.indexOf(nameOf(cursor));
  if (!wasEmpty && at + 1 < cells.length) return cursorAt(cells[at + 1], word.dir);
  const open = cells.slice(at + 1).find((cell) => !puzzle.letters[cell]) || firstOpen(puzzle, word);
  if (open) return cursorAt(open, word.dir);
  const from = puzzle.words.indexOf(word);
  const next = [...puzzle.words.slice(from + 1), ...puzzle.words.slice(0, from)].find((item) => firstOpen(puzzle, item));
  return next ? into(puzzle, next) : cursor;
}

/** Put one letter in. Anything else is ignored. A shown letter stays as it is. */
export function type(puzzle, cursor, key) {
  const letter = normalize(key).toUpperCase();
  if (!/^[A-Z]$/.test(letter)) return { puzzle, cursor };
  const cell = nameOf(cursor);
  const wasEmpty = !puzzle.letters[cell];
  const next = puzzle.shown.includes(cell) ? puzzle : withLetter(puzzle, cell, letter);
  return { puzzle: next, cursor: onward(next, cursor, wasEmpty) };
}

/** Clear this square, or the one before it when this one is empty. A shown letter stays. */
export function erase(puzzle, cursor) {
  const clear = (cell) => (puzzle.shown.includes(cell) ? puzzle : withLetter(puzzle, cell, null));
  if (puzzle.letters[nameOf(cursor)] && !puzzle.shown.includes(nameOf(cursor))) return { puzzle: clear(nameOf(cursor)), cursor };
  const cells = cellsOf(wordAt(puzzle, cursor));
  const at = cells.indexOf(nameOf(cursor));
  return at > 0 ? { puzzle: clear(cells[at - 1]), cursor: cursorAt(cells[at - 1], cursor.dir) } : { puzzle, cursor };
}

/** A tap on a square. A second tap on a square with two words turns to the other word. */
export function tap(puzzle, cursor, row, col) {
  const cell = `${row},${col}`;
  const here = ['across', 'down'].filter((dir) => through(puzzle, cell, dir));
  if (!here.length) return cursor;
  const again = cell === nameOf(cursor);
  const dir = again && here.length === 2 ? other(cursor.dir) : here.includes(cursor.dir) ? cursor.dir : here[0];
  return { row, col, dir };
}

/** An arrow key. Across the word's direction it first turns to the crossing word, when there is one. */
export function move(puzzle, cursor, down, right) {
  const dir = down ? 'down' : 'across';
  if (dir !== cursor.dir && through(puzzle, nameOf(cursor), dir)) return { ...cursor, dir };
  let { row, col } = cursor;
  for (row += down, col += right; row >= 0 && col >= 0 && row < puzzle.rows && col < puzzle.cols; row += down, col += right) {
    const cell = `${row},${col}`;
    if (through(puzzle, cell, dir)) return { row, col, dir };
    if (through(puzzle, cell, other(dir))) return { row, col, dir: other(dir) };
  }
  return cursor;
}

/** The next clue (1) or the one before (-1), going round at the ends. */
export function stepWord(puzzle, cursor, by) {
  const at = puzzle.words.indexOf(wordAt(puzzle, cursor));
  return into(puzzle, puzzle.words[(at + by + puzzle.words.length) % puzzle.words.length]);
}

/** Go to one word, from the list of clues. */
export const goToWord = (puzzle, index) => into(puzzle, puzzle.words[index]);

/** Show the right letter in this square. It is kept as shown, so the result can say how many were. */
export function showLetter(puzzle, cursor) {
  const cell = nameOf(cursor);
  if (puzzle.shown.includes(cell)) return { puzzle, cursor: onward(puzzle, cursor, false) };
  const next = { ...withLetter(puzzle, cell, answers(puzzle).get(cell)), shown: [...puzzle.shown, cell] };
  return { puzzle: next, cursor: onward(next, cursor, true) };
}
