// Where entries, answer records, and settings are kept.
// Views use only the Store methods, so a Firestore store with the same methods can replace this later.
//
// Store (every method returns a promise):
//   allEntries() getEntry(id) putEntry(entry) deleteEntry(id)
//   addLog(record) logFor(entryId) recentLog(n) allLog() logByIds(ids)
//   getMeta(key, fallback) setMeta(key, value) exportAll()
//   applyAnswer({ entry, record, meta })   saves one answer as a whole, or nothing

const copy = (value) => (value === undefined ? undefined : structuredClone(value));
const byTime = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
let counter = 0;
const newId = () =>
  globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : `r${Date.now()}-${(counter += 1)}`;

/** A store that lives in memory. Used in tests and when the browser gives no storage. */
export function memoryStore() {
  const entries = new Map();
  const log = [];
  const meta = new Map();
  return {
    temporary: false,
    async allEntries() { return [...entries.values()].map(copy); },
    async getEntry(id) { return entries.has(id) ? copy(entries.get(id)) : null; },
    async putEntry(entry) { entries.set(entry.id, copy(entry)); },
    async deleteEntry(id) { entries.delete(id); },
    async addLog(record) {
      const saved = { ...copy(record), id: record.id || newId() };
      log.push(saved);
      return copy(saved);
    },
    async logFor(entryId) { return log.filter((r) => r.entryId === entryId).sort(byTime).map(copy); },
    async recentLog(n) { return [...log].sort(byTime).slice(-n).map(copy); },
    async allLog() { return [...log].sort(byTime).map(copy); },
    async logByIds(ids) { return log.filter((r) => ids.includes(r.id)).sort(byTime).map(copy); },
    async getMeta(key, fallback) { return meta.has(key) ? copy(meta.get(key)) : fallback; },
    async setMeta(key, value) { meta.set(key, copy(value)); },
    async applyAnswer({ entry, record, meta: changes = {} }) {
      // Copy everything first, so a value that cannot be stored stops the save before anything changes.
      const entryCopy = copy(entry);
      const saved = record ? { ...copy(record), id: record.id || newId() } : null;
      const metaCopies = Object.entries(changes).map(([key, value]) => [key, copy(value)]);
      entries.set(entryCopy.id, entryCopy);
      if (saved) log.push(saved);
      for (const [key, value] of metaCopies) meta.set(key, value);
      return saved ? copy(saved) : null;
    },
    async exportAll() {
      return { entries: [...entries.values()].map(copy), log: [...log].sort(byTime).map(copy), meta: Object.fromEntries([...meta].map(([k, v]) => [k, copy(v)])) };
    },
  };
}

// A demo build (tools/build.mjs --demo) shares this site's browser storage with the real app, so it keeps
// its words in a database of its own and never opens the real one.
const DB_NAME = typeof __DEMO__ !== 'undefined' && __DEMO__ ? 'rara-demo-v1' : 'rara-avis-v1';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('entries', { keyPath: 'id' });
      const log = db.createObjectStore('log', { keyPath: 'id' });
      log.createIndex('entryId', 'entryId');
      log.createIndex('at', 'at');
      db.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('The database is open in another tab with an older version.'));
  });
}

/** Run one request in its own transaction and resolve with its result. */
function run(db, storeName, mode, makeRequest) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = makeRequest(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * The browser store, in IndexedDB. If the browser has none or refuses it (private windows do),
 * this resolves to a memory store marked `temporary`, so the app still works for the visit.
 */
export async function idbStore() {
  let db;
  try {
    if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB');
    db = await openDb();
  } catch {
    const store = memoryStore();
    store.temporary = true;
    return store;
  }
  return {
    temporary: false,
    allEntries: () => run(db, 'entries', 'readonly', (s) => s.getAll()),
    getEntry: async (id) => (await run(db, 'entries', 'readonly', (s) => s.get(id))) ?? null,
    putEntry: async (entry) => { await run(db, 'entries', 'readwrite', (s) => s.put(copy(entry))); },
    deleteEntry: async (id) => { await run(db, 'entries', 'readwrite', (s) => s.delete(id)); },
    addLog: async (record) => {
      const saved = { ...copy(record), id: record.id || newId() };
      await run(db, 'log', 'readwrite', (s) => s.put(saved));
      return saved;
    },
    logFor: async (entryId) => (await run(db, 'log', 'readonly', (s) => s.index('entryId').getAll(entryId))).sort(byTime),
    recentLog: async (n) => (await run(db, 'log', 'readonly', (s) => s.getAll())).sort(byTime).slice(-n),
    allLog: async () => (await run(db, 'log', 'readonly', (s) => s.getAll())).sort(byTime),
    logByIds: async (ids) => {
      if (!ids.length) return [];
      const wanted = new Set(ids);
      return (await run(db, 'log', 'readonly', (s) => s.getAll())).filter((r) => wanted.has(r.id)).sort(byTime);
    },
    getMeta: async (key, fallback) => {
      const value = await run(db, 'meta', 'readonly', (s) => s.get(key));
      return value === undefined ? fallback : value;
    },
    setMeta: async (key, value) => { await run(db, 'meta', 'readwrite', (s) => s.put(copy(value), key)); },
    // One transaction across the three stores: if the tab closes or a write fails, none of it is kept,
    // so an answer can never be half saved and then counted again.
    applyAnswer: ({ entry, record, meta: changes = {} }) => new Promise((resolve, reject) => {
      const tx = db.transaction(['entries', 'log', 'meta'], 'readwrite');
      const saved = record ? { ...copy(record), id: record.id || newId() } : null;
      tx.oncomplete = () => resolve(saved);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('The answer could not be saved.'));
      try {
        tx.objectStore('entries').put(copy(entry));
        if (saved) tx.objectStore('log').put(saved);
        for (const [key, value] of Object.entries(changes)) tx.objectStore('meta').put(copy(value), key);
      } catch (error) {
        try { tx.abort(); } catch { /* already aborted */ }
        reject(error);
      }
    }),
    exportAll: async () => {
      const [entries, log, keys, values] = await Promise.all([
        run(db, 'entries', 'readonly', (s) => s.getAll()),
        run(db, 'log', 'readonly', (s) => s.getAll()),
        run(db, 'meta', 'readonly', (s) => s.getAllKeys()),
        run(db, 'meta', 'readonly', (s) => s.getAll()),
      ]);
      return { entries, log: log.sort(byTime), meta: Object.fromEntries(keys.map((k, i) => [k, values[i]])) };
    },
  };
}
