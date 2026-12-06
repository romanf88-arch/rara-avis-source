// Today's passage: a short text Gemini wrote with a few of the day's words left out.
// He puts each word back. It is shown once a day at the end of a session and does not change any schedule.
import { h, rerender, sourceLine } from './dom.js';
import { setMeta } from './state.js';

/** `passage` is { day, parts, words, picks, checked }. A part is a text or { answer, shown }. */
export function passageBlock(passage) {
  const gaps = passage.parts.filter((part) => typeof part !== 'string');
  let n = 0;
  const text = h('p', {}, passage.parts.map((part) => {
    if (typeof part === 'string') return part;
    n += 1;
    if (passage.checked) return h('b', {}, part.shown);
    // The number and its gap stay on one line.
    return h('span', { style: 'white-space: nowrap' }, h('span', { class: 'small muted' }, `(${n}) `), h('span', { class: 'gap' }, h('span', { class: 'sr' }, `gap ${n}`)));
  }));
  const head = [
    h('h2', { class: 'heading' }, 'Today’s passage'),
    h('p', { class: 'small muted' }, passage.checked ? 'The words are back in their places.' : 'Choose the word for each gap. This does not change when your words come back.'),
  ];

  if (passage.checked) {
    const picks = passage.picks || {};
    const right = gaps.filter((gap, i) => picks[i] === gap.answer).length;
    const missed = gaps.map((gap, i) => (picks[i] === gap.answer ? null : `Gap ${i + 1} is ${gap.answer}. You chose ${picks[i] || 'no word'}.`)).filter(Boolean);
    return h('section', { class: 'sec' }, head, text,
      h('p', { role: 'status' }, `${right} of ${gaps.length} right.`),
      missed.length > 0 && h('ul', {}, missed.map((line) => h('li', {}, line))),
      sourceLine('ai'));
  }

  const rows = gaps.map((gap, i) => h('div', { class: 'setrow' },
    h('label', { for: `gap-${i}` }, `Gap ${i + 1}`),
    h('select', { class: 'select ui-field', id: `gap-${i}`, onChange: (event) => {
      passage.picks = { ...(passage.picks || {}), [i]: event.target.value };
    } },
      h('option', { value: '' }, 'Choose a word'),
      passage.words.map((word) => h('option', { value: word, selected: (passage.picks || {})[i] === word }, word)))));
  return h('section', { class: 'sec' }, head, text, h('div', {}, rows),
    h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: async () => {
      await setMeta('passage', { ...passage, checked: true });
      rerender();
    } }, 'Check the passage'),
    sourceLine('ai'));
}
