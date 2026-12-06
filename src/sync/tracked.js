// Records what changed on this device, so sync knows what to send. No DOM, no Firebase.
//
// tracked(store) returns a store with the same methods. Each write also adds a mark to an "outbox"
// kept in the same database. The sync engine reads the outbox, sends those items, and settles them.
// Writes made through `.raw` leave no mark. The engine uses `.raw` for what it downloads.
//
// Outbox: { entries: [id], gone: { id: time deleted }, log: [record id], profile: boolean }
// Profile means the settings, pace, calendar, pasted keys, and the place game, which are stored under SYNCED_META.
//
// Two rules keep marks from being lost:
// 1. Every write and every change to the outbox takes its turn in one queue. A database call takes a few
//    milliseconds, and without the queue two steps that overlap would each write back an outbox that
//    lacks the other's mark.
// 2. The sync engine does each "read, merge, write" step inside exclusive(), which is a turn in the same
//    queue, so a save can never land in the middle of a merge.
//
// Until a device has synced once, only deletions and the times of settings changes are noted. The first
// sync queues everything anyway, and a list of every answer ever given would grow for no use.

export const SYNCED_META = ['settings', 'pace', 'days', 'keys', 'place'];
const OUTBOX = 'sync:outbox';
const STAMPS = 'sync:stamps';
const UID = 'sync:uid';

const empty = () => ({ entries: [], gone: {}, log: [], profile: false });
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
const plus = (list, item) => (list.includes(item) ? list : [...list, item]);
let counter = 0;
const newId = () =>
  globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : `r${Date.now()}-${(counter += 1)}`;

export async function tracked(inner, { now = () => new Date(), on = false } = {}) {
  // Another tab may have written the outbox, so each turn reads it again.
  const read = async () => ({ ...empty(), ...((await inner.getMeta(OUTBOX, null)) || {}) });
  let box = await read();
  let stamps = await inner.getMeta(STAMPS, {});
  let enabled = on || Boolean(await inner.getMeta(UID, null));

  // A counter that rises with every local change. take() notes it, and settle() removes only
  // the items that have not changed since, so a change made while a push is under way stays queued.
  let tick = 0;
  const changedAt = new Map();
  const touch = (key) => changedAt.set(key, (tick += 1));

  const listeners = new Set();
  const announce = () => listeners.forEach((fn) => fn());

  let queue = Promise.resolve();
  /** Run fn when every earlier turn has finished, whether it worked or failed. */
  const inTurn = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.then(() => {}, () => {});
    return run;
  };

  const write = async (next) => {
    box = next;
    await inner.setMeta(OUTBOX, box);
  };

  // These change the outbox directly. They must only run inside a turn.
  const direct = {
    async queueEntry(id) {
      const fresh = await read();
      touch(`e:${id}`);
      await write({ ...fresh, entries: plus(fresh.entries, id), gone: without(fresh.gone, id) });
    },
    async unqueueEntry(id) {
      const fresh = await read();
      if (!fresh.entries.includes(id) && !(id in fresh.gone)) return;
      await write({ ...fresh, entries: fresh.entries.filter((other) => other !== id), gone: without(fresh.gone, id) });
    },
    async queueProfile() {
      const fresh = await read();
      touch('profile');
      await write({ ...fresh, profile: true });
    },
    async unqueueProfile() {
      const fresh = await read();
      if (fresh.profile) await write({ ...fresh, profile: false });
    },
    async setStamps(next) {
      stamps = { ...next };
      await inner.setMeta(STAMPS, stamps);
    },
  };

  return {
    ...inner,
    raw: inner,

    putEntry: (entry) => inTurn(async () => {
      touch(`e:${entry.id}`);
      const fresh = await read();
      // The mark is written first. If the tab closes before the entry is written, the push sends the old entry again, which is harmless.
      if (enabled) await write({ ...fresh, entries: plus(fresh.entries, entry.id), gone: without(fresh.gone, entry.id) });
      else if (entry.id in fresh.gone) await write({ ...fresh, gone: without(fresh.gone, entry.id) });
      await inner.putEntry(entry);
    }).then(announce),

    deleteEntry: (id) => inTurn(async () => {
      touch(`e:${id}`);
      const fresh = await read();
      await write({ ...fresh, entries: fresh.entries.filter((other) => other !== id), gone: { ...fresh.gone, [id]: now().toISOString() } });
      await inner.deleteEntry(id);
    }).then(announce),

    addLog: (record) => inTurn(async () => {
      const id = record.id || newId();
      if (enabled) {
        const fresh = await read();
        await write({ ...fresh, log: plus(fresh.log, id) });
      }
      return inner.addLog({ ...record, id });
    }).then((saved) => {
      announce();
      return saved;
    }),

    setMeta: (key, value) => {
      if (!SYNCED_META.includes(key)) return inner.setMeta(key, value);
      return inTurn(async () => {
        touch('profile');
        stamps = { ...stamps, [key]: now().toISOString() };
        await inner.setMeta(STAMPS, stamps);
        if (enabled) await write({ ...(await read()), profile: true });
        await inner.setMeta(key, value);
      }).then(announce);
    },

    /** One study answer: the entry, the record, the meta changes, and their marks are saved together. */
    applyAnswer: ({ entry, record, meta = {} }) => inTurn(async () => {
      const fresh = await read();
      const withId = record ? { ...record, id: record.id || newId() } : null;
      const synced = Object.keys(meta).filter((key) => SYNCED_META.includes(key));
      let next = { ...fresh, gone: without(fresh.gone, entry.id) };
      if (enabled) {
        next = { ...next, entries: plus(next.entries, entry.id) };
        if (withId) next = { ...next, log: plus(next.log, withId.id) };
        if (synced.length) next = { ...next, profile: true };
      }
      let nextStamps = stamps;
      if (synced.length) {
        const at = now().toISOString();
        nextStamps = { ...stamps, ...Object.fromEntries(synced.map((key) => [key, at])) };
      }
      const changes = { ...meta, [STAMPS]: nextStamps };
      if (enabled || entry.id in fresh.gone) changes[OUTBOX] = next;
      touch(`e:${entry.id}`);
      if (synced.length) touch('profile');
      const saved = await inner.applyAnswer({ entry, record: withId, meta: changes });
      if (OUTBOX in changes) box = next;
      stamps = nextStamps;
      return saved;
    }).then((saved) => {
      announce();
      return saved;
    }),

    outbox: () => structuredClone(box),
    stamps: () => ({ ...stamps }),

    /** The outbox as it is now, with a mark of when it was taken. Pass the result to settle() after a push. */
    take: () => ({ ...structuredClone(box), tick }),

    /** Remove from the outbox what a push sent, except what changed after take(). */
    settle: (taken) => inTurn(async () => {
      const fresh = await read();
      const unchanged = (key) => (changedAt.get(key) || 0) <= taken.tick;
      await write({
        entries: fresh.entries.filter((id) => !(taken.entries.includes(id) && unchanged(`e:${id}`))),
        gone: Object.fromEntries(Object.entries(fresh.gone).filter(([id]) => !(id in taken.gone && unchanged(`e:${id}`)))),
        log: fresh.log.filter((id) => !taken.log.includes(id)),
        profile: fresh.profile && !(taken.profile && unchanged('profile')),
      });
    }),

    /** Queue everything and note changes from now on. Used the first time this device syncs with an account. */
    queueAll: () => inTurn(async () => {
      enabled = true;
      const [entries, log] = await Promise.all([inner.allEntries(), inner.allLog()]);
      const fresh = await read();
      touch('profile');
      entries.forEach((entry) => touch(`e:${entry.id}`));
      const ids = entries.map((entry) => entry.id);
      await write({ ...fresh, entries: ids, gone: Object.fromEntries(Object.entries(fresh.gone).filter(([id]) => !ids.includes(id))), log: log.map((record) => record.id), profile: true });
    }),

    /**
     * Run a "read, merge, write" step with nothing else in between. No save, answer, or other step can
     * run until fn has finished. fn gets the direct outbox functions: queueEntry, unqueueEntry,
     * queueProfile, unqueueProfile, setStamps. Inside fn, use those and `.raw`, never the queued methods.
     */
    exclusive: (fn) => inTurn(() => fn(direct)),

    /** Queue one entry, so the stored copy is sent. */
    queueEntry: (id) => inTurn(() => direct.queueEntry(id)),

    onLocalChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
