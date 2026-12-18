// The daily crossword: its card on the opening screen, and the screen where he solves it (#puzzle).
// The rules are in src/core/crossword.js. The letters are kept on this device after every change, so he can leave
// and come back. The puzzle has its own letter keys on a touch screen, because the phone's keyboard would cover
// half the grid. On a computer the real keys work and the letter keys are not shown.
import { h, mount, icon, rerender } from './dom.js';
import { app, entryById, setMeta } from './state.js';
import { dayKey } from '../core/calendar.js';
import {
  answers, cellsOf, check, crosswordFor, erase, filledCount, goToWord, isFull, isSolved, move, showLetter, startCursor,
  stepWord, tap, type, wordAt,
} from '../core/crossword.js';

/** Today's crossword, made once and kept, so words saved later in the day do not change it. Null: too few words. */
function todays(now, avoid = null) {
  const kept = app.puzzle && app.puzzle.kind === 'crossword' ? app.puzzle : null;
  if (kept && kept.day === dayKey(now)) return kept;
  const made = crosswordFor(app.entries, now, { recent: (kept && kept.recent) || [], avoid });
  if (made) setMeta('puzzle', made).catch(() => {});
  return made;
}

const squares = (n) => `${n} ${n === 1 ? 'square' : 'squares'}`;

// ---------- the card on the opening screen ----------

export function crosswordCard(now, avoid) {
  const puzzle = todays(now, avoid);
  if (!puzzle) return null;
  const all = answers(puzzle);
  const filled = filledCount(puzzle);
  const small = h('div', { class: `cross mini${puzzle.solvedAt ? ' solved' : ''}`, 'aria-hidden': 'true', style: `--rows: ${puzzle.rows}; --cols: ${puzzle.cols}` },
    [...all.keys()].map((cell) => {
      const [row, col] = cell.split(',').map(Number);
      return h('i', { class: puzzle.letters[cell] ? 'full' : null, style: `grid-area: ${row + 1} / ${col + 1}` });
    }));
  const line = puzzle.solvedAt ? 'Solved. A new one comes tomorrow.'
    : filled ? `${filled} of ${squares(all.size)} filled.`
      : `${puzzle.words.length} of your words, and each one crosses another.`;
  return h('a', { class: 'feature ui-press ui-press--surface ui-focus', href: '#puzzle' },
    h('span', { class: 'minibox' }, small),
    h('div', {}, h('h2', { class: 'heading' }, 'Today\u2019s crossword'), h('p', {}, line),
      h('p', { class: 'go' }, puzzle.solvedAt ? 'See the words' : filled ? 'Continue' : 'Start')));
}

// ---------- the puzzle screen ----------

let view = { day: '', cursor: null, note: '', paint: null };
let justSolved = null; // the puzzle he finished a moment ago. A new day may have begun while he solved it.

/** Store a change and draw it. Finishing the grid draws the whole screen again with the result. */
function change(next) {
  const was = app.puzzle;
  let puzzle = next.puzzle;
  view.note = '';
  if (puzzle !== was) {
    if (isSolved(puzzle)) puzzle = { ...puzzle, solvedAt: new Date().toISOString() };
    else if (isFull(puzzle) && !isFull(was)) view.note = 'Every square is filled, but not every letter is right.';
    setMeta('puzzle', puzzle).catch(() => {});
  }
  view.cursor = next.cursor;
  if (puzzle.solvedAt) {
    justSolved = puzzle;
    rerender();
    const result = document.querySelector('[data-solved]');
    if (result) result.focus({ preventScroll: true });
    return;
  }
  view.paint();
}

const act = {
  letter: (key) => change(type(app.puzzle, view.cursor, key)),
  erase: () => change(erase(app.puzzle, view.cursor)),
  move: (down, right) => change({ puzzle: app.puzzle, cursor: move(app.puzzle, view.cursor, down, right) }),
  step: (by) => change({ puzzle: app.puzzle, cursor: stepWord(app.puzzle, view.cursor, by) }),
  go: (index) => change({ puzzle: app.puzzle, cursor: goToWord(app.puzzle, index) }),
  tap: (row, col) => change({ puzzle: app.puzzle, cursor: tap(app.puzzle, view.cursor, row, col) }),
  check: () => {
    const puzzle = check(app.puzzle);
    change({ puzzle, cursor: view.cursor });
    view.note = !filledCount(puzzle) ? 'Nothing is filled in yet.'
      : !puzzle.marked.length ? 'Every letter so far is right.'
        : `${puzzle.marked.length} wrong ${puzzle.marked.length === 1 ? 'letter is' : 'letters are'} crossed out.`;
    view.paint();
  },
  show: () => change(showLetter(app.puzzle, view.cursor)),
};

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
function onKey(event) {
  if (document.body.dataset.route !== 'puzzle' || !view.paint || !app.puzzle || app.puzzle.solvedAt) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  // Enter and Space belong to a focused button or link. In the grid they mean the next clue and the other direction.
  const inGrid = Boolean(event.target.closest && event.target.closest('.cross'));
  const onControl = !inGrid && Boolean(event.target.closest && event.target.closest('a, button'));
  if (ARROWS[event.key]) act.move(...ARROWS[event.key]);
  else if (event.key === 'Backspace' || event.key === 'Delete') act.erase();
  else if (event.key === 'Enter' && !onControl) act.step(event.shiftKey ? -1 : 1);
  else if (event.key === ' ' && !onControl) act.tap(view.cursor.row, view.cursor.col);
  else if (/^\p{L}$/u.test(event.key)) act.letter(event.key);
  else return;
  event.preventDefault();
}
if (typeof document !== 'undefined') document.addEventListener('keydown', onKey);

const DIRS = [['across', 'Across'], ['down', 'Down']];
const clueName = (word) => `${word.number} ${word.dir}`;
/** A clue as text, with its gap drawn and the number of letters after it. */
function clueText(word) {
  const parts = word.clue.text.split('____');
  return [
    word.clue.kind === 'origin' && h('span', { class: 'muted' }, 'Origin: '),
    parts.map((part, i) => [i > 0 && h('span', { class: 'gap short' }, h('span', { class: 'sr' }, 'blank')), part]),
    h('span', { class: 'muted' }, `\u00a0(${word.lengths})`),
  ];
}

/** The squares, as buttons, and a function that brings them up to date. */
function grid(puzzle) {
  const all = answers(puzzle);
  const numbers = new Map(puzzle.words.map((word) => [`${word.row},${word.col}`, word.number]));
  const cells = new Map();
  for (const cell of [...all.keys()].sort((a, b) => a.split(',')[0] - b.split(',')[0] || a.split(',')[1] - b.split(',')[1])) {
    const [row, col] = cell.split(',').map(Number);
    const letter = h('b');
    cells.set(cell, {
      letter,
      el: h('button', { type: 'button', class: 'cell', style: `grid-area: ${row + 1} / ${col + 1}; --wave: ${row + col}`, onClick: () => { if (!app.puzzle.solvedAt) act.tap(row, col); } },
        numbers.has(cell) && h('span', { class: 'num', 'aria-hidden': 'true' }, String(numbers.get(cell))), letter),
    });
  }
  const el = h('div', { class: 'cross', role: 'group', 'aria-label': `Crossword, ${puzzle.rows} rows by ${puzzle.cols} columns`, style: `--rows: ${puzzle.rows}; --cols: ${puzzle.cols}` },
    [...cells.values()].map((item) => item.el));
  const paint = () => {
    const now = app.puzzle;
    const at = view.cursor && !now.solvedAt ? `${view.cursor.row},${view.cursor.col}` : '';
    const word = at ? wordAt(now, view.cursor) : null;
    const inWord = new Set(word ? cellsOf(word) : []);
    for (const [cell, item] of cells) {
      const [row, col] = cell.split(',').map(Number);
      const wrong = (now.marked || []).includes(cell);
      const shown = now.shown.includes(cell);
      item.letter.textContent = now.letters[cell] || '';
      item.el.className = ['cell', inWord.has(cell) && 'inword', cell === at && 'here', wrong && 'wrong', shown && 'shown'].filter(Boolean).join(' ');
      item.el.tabIndex = cell === at ? 0 : -1;
      const names = now.words.filter((w) => cellsOf(w).includes(cell)).map((w) => `${clueName(w)}, letter ${cellsOf(w).indexOf(cell) + 1}`);
      item.el.setAttribute('aria-label', `Row ${row + 1}, column ${col + 1}. ${names.join('. ')}. ${now.letters[cell] || 'Empty'}${wrong ? ', wrong' : ''}${shown ? ', shown to you' : ''}`);
      if (cell === at && el.contains(document.activeElement) && document.activeElement !== item.el) item.el.focus({ preventScroll: true });
    }
  };
  return { el, paint };
}

const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
function keyboard() {
  const key = (label, run, cls = '', name = null) => h('button', {
    type: 'button', class: `key ui-press ui-press--surface ${cls}`, 'aria-label': name, tabindex: '-1',
    // The square keeps the focus, so a tap on a key does not move a screen reader or the page.
    onPointerdown: (event) => event.preventDefault(), onClick: run,
  }, label);
  return h('div', { class: 'keys', role: 'group', 'aria-label': 'Letters' }, KEYS.map((row, i) => h('div', {},
    [...row].map((letter) => key(letter, () => act.letter(letter))),
    i === 2 && key(icon('erase'), act.erase, 'wide', 'Erase'))));
}

function clueLists(puzzle) {
  const items = [];
  const el = h('div', { class: 'cluelists' }, DIRS.map(([dir, title]) => h('section', {},
    h('h2', { class: 'small day' }, title),
    h('ol', {}, puzzle.words.map((word, index) => ({ word, index })).filter(({ word }) => word.dir === dir).map(({ word, index }) => {
      const button = h('button', { type: 'button', class: 'clueline ui-dim ui-focus', onClick: () => act.go(index) },
        h('b', {}, String(word.number)), h('span', {}, clueText(word)));
      items.push({ word, button });
      return h('li', {}, button);
    })))));
  const paint = () => {
    const here = wordAt(app.puzzle, view.cursor);
    for (const { word, button } of items) {
      const full = cellsOf(word).every((cell) => app.puzzle.letters[cell]);
      button.classList.toggle('done', full);
      if (word.number === here.number && word.dir === here.dir) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  };
  return { el, paint };
}

function solvedPart(puzzle) {
  const n = puzzle.shown.length;
  return h('div', { class: 'stack entryin', 'data-solved': '1', tabindex: '-1' },
    h('div', { class: 'result' }, h('span', { class: 'badge' }, icon('check')), h('h1', { class: 'heading' }, 'Solved')),
    h('p', {}, n ? `You had ${n} ${n === 1 ? 'letter' : 'letters'} shown to you.` : 'You filled every square yourself.'),
    h('ul', { class: 'solvedwords' }, puzzle.words.map((word) => {
      const entry = entryById(word.id);
      return h('li', {}, entry ? h('a', { class: 'ui-link ui-focus', href: `#entry/${word.id}` }, word.head) : h('b', {}, word.head),
        entry && entry.sense && `: ${entry.sense.text}`);
    })),
    h('p', { class: 'small muted' }, 'This does not change when your words come back. A new crossword comes tomorrow.'),
    h('a', { class: 'btn primary ui-press ui-press--on-dark ui-focus', href: '#today' }, 'Done'));
}

export function renderCrossword(root) {
  const puzzle = justSolved || todays(new Date());
  justSolved = null;
  const back = h('a', { class: 'textbtn ui-dim ui-focus', href: '#today' }, icon('back'), 'Today');
  view.paint = null;
  if (!puzzle) {
    mount(root, h('header', { class: 'bar' }, back), h('div', { class: 'pad stack' },
      h('h1', { class: 'heading' }, 'No crossword yet'),
      h('p', {}, 'A crossword needs at least four words that you have met and that share letters. Study a few more first.')));
    return;
  }
  if (app.puzzle !== puzzle) app.puzzle = puzzle;
  if (view.day !== puzzle.day || !view.cursor) view = { day: puzzle.day, cursor: startCursor(puzzle), note: '', paint: null };
  const board = grid(puzzle);
  if (puzzle.solvedAt) {
    board.paint();
    board.el.classList.add('solved');
    mount(root, h('header', { class: 'bar' }, back), h('div', { class: 'pad stack' }, board.el, solvedPart(puzzle)));
    return;
  }
  const lists = clueLists(puzzle);
  const clue = h('div', { class: 'cluetext', 'aria-live': 'polite' });
  const arrow = (by, name, cls) => h('button', { type: 'button', class: `iconbtn ${cls} ui-press ui-press--surface ui-focus`, 'aria-label': name, onClick: () => act.step(by) }, icon('back'));
  mount(root,
    h('header', { class: 'bar' }, back, h('h1', { class: 'sr' }, 'Today\u2019s crossword'),
      h('div', { class: 'barbtns' },
        h('button', { type: 'button', class: 'textbtn ui-dim ui-focus', onClick: act.check }, 'Check'),
        h('button', { type: 'button', class: 'textbtn ui-dim ui-focus', onClick: act.show }, 'Show a letter'))),
    h('div', { class: 'crossplay' },
      board.el,
      h('div', { class: 'play' },
        h('div', { class: 'cluebar' }, arrow(-1, 'The clue before', 'before'), clue, arrow(1, 'The next clue', 'after')),
        keyboard()),
      lists.el));
  view.paint = () => {
    const word = wordAt(app.puzzle, view.cursor);
    board.paint();
    lists.paint();
    mount(clue, view.note ? h('p', {}, view.note) : h('p', {}, h('b', {}, `${clueName(word)} `), clueText(word)));
  };
  view.paint();
}
