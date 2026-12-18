// The opening screen: lookup, today's session, one thing to read, today's crossword, and his last five words.
import { h, mount, icon } from './dom.js';
import { app, currentAdjust, setMeta } from './state.js';
import { tile } from './library.js';
import { buildSession } from '../core/session.js';
import { dayKey } from '../core/calendar.js';
import { isKnown } from '../core/entry.js';
import { latestWords } from '../core/list.js';
import { crosswordCard } from './crossword.js';

/** The lookup form, used at the top of the opening screen and the library. */
export function lookupForm() {
  const input = h('input', { type: 'search', name: 'q', 'aria-label': 'Look up a word or phrase', placeholder: 'Look up a word or phrase', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search' });
  const sentence = h('textarea', { class: 'textarea ui-field', id: 'lk-sentence', rows: '2' });
  const source = h('input', { class: 'input ui-field', id: 'lk-source', type: 'text', value: app.lastSource });
  const hint = h('p', { class: 'small muted', role: 'status' });
  const form = h('form', { class: 'more', role: 'search', onSubmit: async (event) => {
    event.preventDefault();
    const word = input.value.trim();
    if (!word) {
      hint.textContent = 'Type a word or phrase first.';
      input.focus();
      return;
    }
    hint.textContent = '';
    app.pendingContext = { sentence: sentence.value.trim(), source: source.value.trim() };
    if (source.value.trim() !== app.lastSource) await setMeta('lastSource', source.value.trim());
    location.hash = `lookup/${encodeURIComponent(word)}`;
  } },
    h('div', { class: 'field' }, icon('search'), input),
    // A form with two text boxes and no submit button ignores the Enter key, and so does the Search key
    // on a phone's keyboard. This button is not shown and is not a tab stop. It is here so Enter works.
    h('button', { type: 'submit', class: 'sr', tabindex: '-1' }, 'Look up'),
    hint,
    h('details', { class: 'ui-disclosure small' },
      h('summary', { class: 'ui-dim ui-focus textbtn' }, 'Add the sentence you read it in'),
      h('div', { class: 'stack', style: 'padding-top: 8px' },
        h('div', {}, h('label', { class: 'lab small muted', for: 'lk-sentence' }, 'Sentence'), sentence),
        h('div', {}, h('label', { class: 'lab small muted', for: 'lk-source' }, 'Book or article'), source))));
  return form;
}

function sessionPanel(now) {
  const minutes = app.settings.dailyMinutes;
  const today = app.days[dayKey(now)];
  const flow = app.flow && app.flow.day === dayKey(now) && !app.flow.finishedAt ? app.flow : null;
  if (flow) {
    return h('div', { class: 'panel' },
      h('h1', { class: 'heading' }, 'Your session is open'),
      h('p', {}, 'Pick up where you stopped.'),
      h('a', { class: 'btn onpanel ui-press ui-focus', href: '#study' }, 'Continue'));
  }
  if (today && today.finished) {
    return h('div', { class: 'panel' },
      h('h1', { class: 'heading' }, 'Done for today'),
      h('p', {}, Math.round(today.seconds / 60) <= 1 ? 'You studied 1 minute.' : `You studied ${Math.round(today.seconds / 60)} minutes.`),
      h('a', { class: 'btn onpanel ui-press ui-focus', href: '#study/more' }, '5 more minutes'));
  }
  const session = buildSession({ entries: app.entries, now, budgetSec: minutes * 60, pace: app.pace, adjust: currentAdjust() });
  const reviews = session.items.filter((item) => !item.isNew);
  const fresh = session.items.filter((item) => item.exercise === 'meet' && item.isNew).length;
  if (!session.items.length) {
    return h('div', { class: 'panel' },
      h('h1', { class: 'heading' }, 'Nothing is due today'),
      h('p', {}, 'Look up a word to add it, or review a few words early.'),
      h('a', { class: 'btn onpanel ui-press ui-focus', href: '#study/more' }, 'Review early'));
  }
  const parts = [];
  if (reviews.length) parts.push(`${reviews.length} ${reviews.length === 1 ? 'word' : 'words'} to review`);
  if (fresh) parts.push(reviews.length ? `${fresh} new ${fresh === 1 ? 'one' : 'ones'}` : `${fresh} new ${fresh === 1 ? 'word' : 'words'} to meet`);
  const slipping = reviews.slice(0, 2).map((item) => app.entries.find((e) => e.id === item.entryId).head);
  const line = `${parts.join(' and ')}.${slipping.length ? ` Most likely to slip: ${slipping.join(' and ')}.` : ''}`;
  return h('div', { class: 'panel' },
    h('h1', { class: 'heading' }, `${minutes} minutes today`),
    h('p', {}, line.charAt(0).toUpperCase() + line.slice(1)),
    h('a', { class: 'btn onpanel ui-press ui-focus', href: '#study' }, 'Start'));
}

/** The saved word with a fact shown today, and the fact: { entry, fact }, or null. It changes once a day. */
function featured(now) {
  const withFacts = app.entries.filter((entry) => !entry.retired && entry.facts && entry.facts.length);
  if (!withFacts.length) return null;
  const key = dayKey(now);
  const seedNumber = [...key].reduce((sum, ch) => sum * 31 + ch.charCodeAt(0), 7) >>> 0;
  const entry = withFacts[seedNumber % withFacts.length];
  return { entry, fact: entry.facts[seedNumber % entry.facts.length] };
}

function feature(shown) {
  if (!shown) return null;
  const { entry, fact } = shown;
  return h('a', { class: 'feature ui-press ui-press--surface ui-focus', href: `#entry/${entry.id}` },
    tile(entry, { plain: true }),
    h('div', {}, h('h2', { class: 'heading' }, entry.head), h('p', {}, fact.text)));
}

function levelText(entry) {
  if (entry.retired) return 'Known';
  if (!(entry.level >= 1)) return 'New';
  return isKnown(entry) ? 'Known' : `Level ${entry.level}`;
}

const shorten = (text) => (text.length > 64 ? `${text.slice(0, 61).replace(/\s+\S*$/, '')}...` : text);

// ---------- his last five words ----------

function recentWords() {
  const words = latestWords(app.entries, app.recent, 5);
  if (!words.length) return null;
  return [
    h('h2', { class: 'day small' }, 'Your last words'),
    h('ul', { class: 'rows' }, words.map(({ entry, word }) => h('li', {}, entry
      ? h('a', { class: 'row ui-press ui-press--surface ui-focus', href: `#entry/${entry.id}` },
        tile(entry, { plain: true }),
        h('div', {}, h('b', {}, entry.head), h('span', { class: 'small muted' }, entry.sense ? shorten(entry.sense.text) : 'No meaning yet')),
        h('span', { class: 'small muted' }, levelText(entry)))
      : h('a', { class: 'row ui-press ui-press--surface ui-focus', href: `#lookup/${encodeURIComponent(word)}` },
        h('span', { class: 'tile blank' }),
        h('div', {}, h('b', {}, word), h('span', { class: 'small muted' }, 'Looked up, not saved')),
        h('span', { class: 'small' }, 'Open'))))),
  ];
}

export function renderToday(root) {
  const now = new Date();
  const shown = featured(now);
  mount(root,
    h('header', { class: 'bar' },
      h('span', { class: 'wordmark' }, 'Rara Avis'),
      h('a', { class: 'iconbtn ui-press ui-press--surface ui-focus', href: '#settings', 'aria-label': 'Settings' }, icon('gear'))),
    h('div', { class: 'pad stack' },
      lookupForm(),
      app.store.temporary && h('div', { class: 'notice small' }, 'This browser is not saving data, so words you add will be gone when you close it. A private window does this.'),
      sessionPanel(now),
      feature(shown),
      crosswordCard(now, shown && shown.entry.id)),
    h('div', { class: 'pad' }, recentWords()));
}
