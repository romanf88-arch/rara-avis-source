// Daily time, the remember rate, what an entry shows, the backup download, and the sources.
import { h, mount, icon, toast, rerender } from './dom.js';
import { app, saveSettings, setMeta, fillListed } from './state.js';
import { parseList, listedEntry } from '../core/list.js';
import { saveEntry } from '../sources/lookup.js';
import { toCsv } from '../core/sort.js';
import { cloud, signIn, signOut } from '../cloud/index.js';
import { versionOf } from '../core/update.js';

const SHOW = [
  ['picture', 'Picture'], ['audio', 'Audio'], ['origin', 'Origin'], ['facts', 'Facts'], ['examples', 'Examples'], ['otherSenses', 'Other senses'],
];

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function toggle(key, label) {
  const on = app.settings.show[key];
  const id = `sw-${key}`;
  return h('div', { class: 'setrow' },
    h('span', { id }, label),
    h('button', { type: 'button', class: 'ui-switch ui-focus', role: 'switch', 'aria-checked': String(on), 'aria-labelledby': id, onClick: async (event) => {
      const next = event.currentTarget.getAttribute('aria-checked') !== 'true';
      event.currentTarget.setAttribute('aria-checked', String(next));
      await saveSettings({ show: { [key]: next } });
    } }));
}

const SYNC_TEXT = {
  starting: 'Checking your account.',
  sending: 'Sending your changes.',
  synced: 'Your words are up to date in this account.',
  denied: 'This Google account is not allowed to sync with this app. Your words stay on this device.',
  error: 'Sync did not work just now. It will try again.',
  paused: 'Sync is off, because this browser holds words from another account.',
  off: '',
};

/** Sign-in, the state of sync in words, and what goes to Google. Not shown until a Firebase project is set up. */
function account() {
  if (cloud.demo) {
    return h('section', { class: 'stack' }, h('h2', { class: 'heading' }, 'Sync and AI'),
      h('p', {}, 'This is a demo copy of Rara Avis. Sign-in, sync, and AI are switched off, so entries come only from the free dictionaries, and your words stay in this browser.'));
  }
  if (!cloud.configured) return null;
  const sent = h('p', { class: 'small muted' },
    'When you are signed in, your words, study records, and settings are stored with Google under your account. ',
    'Each new word, with the sentence and source you typed, is sent to Google’s Gemini to write the entry. Then the word and its meaning are sent again to write its example sentences and to choose its picture from pictures on Wikimedia Commons and Wikipedia. Words you saved before are sent again when the app rewrites their sentences and pictures, and a few saved words a day are sent to write the daily passage. A word that has no recorded pronunciation is also sent to Gemini to be spoken. Sentences you write in a study session are sent to Gemini to be checked. When a word becomes known, the word and its meaning are sent to Gemini to pick its picture in your place. ',
    'On Google’s free plan, Google may use these requests to improve its products, and its reviewers may read them. Do not type private information.');
  let body;
  if (cloud.problem === 'load') {
    body = [h('div', { class: 'notice' }, h('p', {}, 'Sync could not start. Check your connection, then close the app and open it again.'))];
  } else if (!cloud.ready) {
    body = [h('p', { class: 'muted', role: 'status' }, 'Connecting.')];
  } else if (!cloud.user) {
    body = [
      h('p', {}, 'Sign in with Google to keep your words the same on your phone and your computer, and to have a full entry written for each new word.'),
      cloud.problem === 'signin' && h('div', { class: 'notice', role: 'alert' }, h('p', {}, 'The sign-in did not finish. Try it again.')),
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', disabled: cloud.busy, 'aria-busy': cloud.busy ? 'true' : null, onClick: () => signIn() },
        cloud.busy ? 'Waiting for Google' : 'Sign in with Google'),
    ];
  } else {
    const waiting = cloud.sync === 'sending' && navigator.onLine === false;
    body = [
      h('div', { class: 'setrow' }, h('span', {}, 'Signed in as'), h('span', { class: 'muted', style: 'text-align: right; overflow-wrap: anywhere' }, cloud.user.email || cloud.user.name || 'your Google account')),
      h('p', { role: 'status' }, waiting ? 'Waiting for a connection. Your changes are kept on this device until then.' : SYNC_TEXT[cloud.sync] || ''),
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: async () => {
        await signOut();
        toast('Signed out. Your words are still on this device.');
      } }, 'Sign out'),
    ];
  }
  return h('section', { class: 'stack' }, h('h2', { class: 'heading' }, 'Sync and AI'), body, sent);
}

/** On the local preview only: copy the App Check debug token, so it can be registered in the Firebase console by hand. */
function previewToken() {
  if (!cloud.configured || !['localhost', '127.0.0.1'].includes(location.hostname)) return null;
  const read = () => new Promise((resolve) => {
    const open = indexedDB.open('firebase-app-check-database');
    open.onerror = () => resolve('');
    open.onsuccess = () => {
      try {
        const get = open.result.transaction('firebase-app-check-store').objectStore('firebase-app-check-store').get('debug-token');
        get.onsuccess = () => resolve((get.result && get.result.value) || '');
        get.onerror = () => resolve('');
      } catch {
        resolve('');
      }
    };
  });
  return h('section', { class: 'stack' },
    h('h2', { class: 'heading' }, 'Preview only'),
    h('p', { class: 'small muted' }, 'This section shows on this computer’s preview and not on the published site. Gemini answers the preview only after its App Check debug token is registered in the Firebase console, under App Check, Apps, Manage debug tokens.'),
    h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: async () => {
      const token = await read();
      if (!token) {
        toast('No debug token yet. Sign in first, then try again.');
        return;
      }
      try {
        await navigator.clipboard.writeText(token);
        toast('The debug token is copied. Paste it in the Firebase console.');
      } catch {
        toast('The browser did not allow copying.');
      }
    } }, 'Copy the App Check debug token'));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
let adding = false;
// The text in the box. It is kept here because the screen is redrawn while words are looked up.
let draft = '';

/** A box to paste or open a list of words. Each new word is saved at once and looked up later, a few a minute. */
function wordList() {
  const area = h('textarea', { class: 'textarea ui-field', id: 'set-list', rows: '6', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
    onInput: (event) => { draft = event.target.value; } }, draft);
  const file = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true, onChange: async (event) => {
    const picked = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!picked) return;
    try {
      draft = await picked.text();
      const shown = document.getElementById('set-list');
      if (shown) shown.value = draft;
    } catch {
      toast('The file could not be read.');
    }
  } });
  const add = h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: async (event) => {
    if (adding) return;
    const { words, already } = parseList(draft, app.entries);
    if (!words.length && !already) {
      (document.getElementById('set-list') || area).focus();
      return;
    }
    adding = true;
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = 'Adding the words';
    try {
      const now = new Date();
      for (const head of words) {
        const stored = await saveEntry(listedEntry({ head, now, order: Math.random() }), app.store, now);
        app.entries.push(stored);
      }
      draft = '';
      const shown = document.getElementById('set-list');
      if (shown) shown.value = '';
      const added = words.length ? `${plural(words.length, 'word', 'words')} added.` : 'No new words.';
      const skipped = already ? ` ${already} ${already === 1 ? 'was' : 'were'} already saved.` : '';
      toast(`${added}${skipped}`);
    } catch {
      toast('The words could not all be saved. Add the list again to save the rest.');
    } finally {
      adding = false;
      button.disabled = false;
      button.textContent = 'Add these words';
    }
    fillListed();
  } }, 'Add these words');
  return h('section', { class: 'stack' },
    h('h2', { class: 'heading' }, 'Add a list of words'),
    h('div', {}, h('label', { class: 'lab', for: 'set-list' }, 'Words, one per line'), area),
    file,
    h('div', { class: 'even' },
      h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => file.click() }, 'Open a file'),
      add),
    h('p', { class: 'small muted' }, 'Each word is looked up while the app is open, a few a minute. Words you save yourself always come first.'));
}

export function renderSettings(root) {
  const minutes = h('select', { class: 'select ui-field', id: 'set-minutes', onChange: async (event) => {
    await saveSettings({ dailyMinutes: Number(event.target.value) });
    toast(`Your next session will be ${event.target.value} minutes.`);
  } }, [5, 10, 15, 20, 30].map((n) => h('option', { value: String(n), selected: n === app.settings.dailyMinutes }, `${n} minutes`)));
  const rate = h('select', { class: 'select ui-field', id: 'set-rate', onChange: async (event) => {
    await saveSettings({ retention: Number(event.target.value) });
    rerender();
  } }, [0.8, 0.85, 0.9, 0.95].map((r) => h('option', { value: String(r), selected: Math.abs(r - app.settings.retention) < 0.001 }, `${Math.round(r * 100)}%`)));
  const today = new Date().toISOString().slice(0, 10);
  const hasKey = Boolean(app.keys.wordnik);
  const keyInput = h('input', { class: 'input ui-field', id: 'set-wordnik', type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: hasKey ? 'A key is saved. Paste a new one to replace it.' : 'Paste your key here' });
  const keyForm = h('form', { class: 'stack', onSubmit: async (event) => {
    event.preventDefault();
    const value = keyInput.value.trim();
    if (!value) {
      keyInput.focus();
      return;
    }
    await setMeta('keys', { ...app.keys, wordnik: value });
    toast(cloud.user ? 'The Wordnik key is saved with your account.' : 'The Wordnik key is saved in this browser.');
    rerender();
  } },
    h('label', { class: 'lab', for: 'set-wordnik' }, 'Wordnik key'),
    keyInput,
    h('div', { class: hasKey ? 'even' : '' },
      h('button', { type: 'submit', class: 'btn secondary ui-press ui-press--surface ui-focus' }, hasKey ? 'Replace key' : 'Save key'),
      hasKey && h('button', { type: 'button', class: 'btn danger ui-press ui-press--surface ui-focus', onClick: async () => {
        await setMeta('keys', { ...app.keys, wordnik: '' });
        toast('The Wordnik key was removed.');
        rerender();
      } }, 'Remove key')),
    h('p', { class: 'small muted' }, 'With a key, each entry shows Wordnik\u2019s example sentences while you are online. Wordnik\u2019s terms do not allow saving them, so they are fetched each time. '
      + (cloud.user ? 'The key is stored with your account, so your other devices get it too, and it is sent only to Wordnik.' : 'The key is stored in this browser only and is sent only to Wordnik.')));

  mount(root,
    h('header', { class: 'bar' },
      h('h1', { class: 'heading' }, 'Settings'),
      h('a', { class: 'textbtn ui-dim ui-focus', href: `#${app.listRoute}` }, icon('back'), 'Back')),
    h('div', { class: 'pad stack' },
      h('section', {},
        h('div', { class: 'setrow' }, h('label', { for: 'set-minutes' }, 'Daily study time'), minutes),
        h('div', { class: 'setrow' }, h('label', { for: 'set-rate' }, 'Share of words to remember'), rate),
        h('p', { class: 'small muted' }, 'A higher share brings each word back sooner, so a session of the same length covers fewer words.')),
      account(),
      previewToken(),
      h('section', {},
        h('h2', { class: 'heading' }, 'Shown on each entry'),
        SHOW.map(([key, label]) => toggle(key, label))),
      h('section', { class: 'stack' },
        h('h2', { class: 'heading' }, 'Wordnik examples'),
        keyForm),
      wordList(),
      h('section', { class: 'stack' },
        h('h2', { class: 'heading' }, 'Backup'),
        h('div', { class: 'even' },
          h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: async () => download(`rara-avis-${today}.json`, JSON.stringify(await app.store.exportAll(), null, 1), 'application/json') }, 'Download all data'),
          h('button', { type: 'button', class: 'btn secondary ui-press ui-press--surface ui-focus', onClick: () => download(`rara-avis-words-${today}.csv`, toCsv(app.entries), 'text/csv') }, 'Download word list')),
        h('p', { class: 'small muted' }, cloud.user && cloud.sync !== 'denied' && cloud.sync !== 'paused'
          ? 'Your words and study records are stored in this browser and in your account. A download is one more copy that you hold yourself.'
          : 'Your words and study records are stored in this browser on this device only. Clearing the browser’s site data removes them, so keep a download.')),
      h('section', { class: 'stack' },
        h('h2', { class: 'heading' }, 'Sources'),
        h('ul', { class: 'stack' },
          h('li', {}, h('a', { class: 'ui-link ui-focus', href: 'https://en.wiktionary.org/', target: '_blank', rel: 'noopener' }, 'Wiktionary'), ': origins and meanings. License CC BY-SA 4.0.'),
          h('li', {}, h('a', { class: 'ui-link ui-focus', href: 'https://dictionaryapi.dev/', target: '_blank', rel: 'noopener' }, 'Free Dictionary API'), ': meanings and pronunciation, drawn from Wiktionary. License CC BY-SA 3.0.'),
          h('li', {}, h('a', { class: 'ui-link ui-focus', href: 'https://commons.wikimedia.org/', target: '_blank', rel: 'noopener' }, 'Wikimedia Commons'), ': pictures and recorded pronunciations. Each one shows its own author and license.'),
          h('li', {}, h('a', { class: 'ui-link ui-focus', href: 'https://www.wordnik.com/', target: '_blank', rel: 'noopener' }, 'Wordnik'), ': example sentences, shown live when you have added a key. They are not saved.'),
          h('li', {}, 'Merriam-Webster: the years of first known use in the ten starting entries were read on merriam-webster.com.'),
          h('li', {}, 'Parts marked "Written by AI" are not checked against a source. Claude wrote them in the ten starting entries. Google’s Gemini writes them for words you add while signed in.')),
        h('p', { class: 'small muted' }, 'When you look up a word, the word is sent to the Free Dictionary API, Wiktionary, and Wikimedia Commons. With a Wordnik key, opening an entry also sends its word and your key to Wordnik. The typeface is loaded from Google Fonts. '
          + (cloud.configured ? 'What goes to Google when you are signed in is listed under Sync and AI above. Nothing else leaves this device.' : 'Nothing else leaves this device.')),
        version() && h('p', { class: 'small muted' }, `Version ${version()}`))));
}

/** The version of the app that is running, so that he and the person who maintains it can name it. */
function version() {
  const script = document.querySelector('script[src*="app.js"]');
  return versionOf(script && script.src);
}
