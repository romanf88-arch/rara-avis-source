// A stand-in for the account's storage, with the same two methods the real one has.
// Like the real one, it tells listeners about every write, including this device's own.
export function fakeRemote() {
  const entries = new Map();
  const log = new Map();
  let profile = null;
  let n = 0;
  const listeners = new Set();
  const tell = (batch) => listeners.forEach((fn) => fn(structuredClone(batch)));

  const api = {
    denied: false,
    split: false, // deliver records, entries, and the profile as three batches, as the real one does
    failListens: 0, // how many times listen should fail before it works
    listens: 0,
    gate: null, // a promise a test can set to hold a push open
    pushes: [],
    lastCursor: undefined,
    entry: (id) => (entries.has(id) ? structuredClone(entries.get(id).data) : null),
    logIds: () => [...log.keys()],
    profile: () => (profile ? structuredClone(profile.data) : null),

    listen({ cursor, onBatch, onError }) {
      api.lastCursor = cursor;
      api.listens += 1;
      if (api.failListens > 0) {
        api.failListens -= 1;
        queueMicrotask(() => onError(Object.assign(new Error('The service is unavailable.'), { code: 'unavailable' })));
        return () => {};
      }
      if (api.denied) {
        queueMicrotask(() => onError(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })));
        return () => {};
      }
      const since = (cursor && cursor.n) || 0;
      const first = {
        entries: [...entries.values()].filter((d) => d.n > since).map((d) => d.data),
        log: [...log.values()].filter((d) => d.n > since).map((d) => d.data),
        profile: profile ? profile.data : null,
        cursor: { n },
        ready: true,
      };
      if (api.split) {
        queueMicrotask(() => onBatch(structuredClone({ log: first.log, cursor: first.cursor })));
        queueMicrotask(() => onBatch(structuredClone({ entries: first.entries, cursor: first.cursor })));
        queueMicrotask(() => onBatch(structuredClone({ profile: first.profile, ready: true })));
      } else {
        queueMicrotask(() => onBatch(structuredClone(first)));
      }
      listeners.add(onBatch);
      return () => listeners.delete(onBatch);
    },

    async push({ entries: sent = [], gone = [], log: records = [], profile: sentProfile = null }) {
      api.pushes.push(structuredClone({ entries: sent, gone, log: records, profile: sentProfile }));
      if (api.gate) await api.gate;
      api.write({ entries: [...sent, ...gone], log: records, profile: sentProfile });
    },

    /** A write from this or any other device. */
    write({ entries: sent = [], log: records = [], profile: sentProfile = null }) {
      n += 1;
      for (const entry of sent) entries.set(entry.id, { n, data: structuredClone(entry) });
      for (const record of records) log.set(record.id, { n, data: structuredClone(record) });
      if (sentProfile) profile = { n, data: structuredClone(sentProfile) };
      const batch = { entries: sent, log: records, cursor: { n } };
      if (sentProfile) batch.profile = sentProfile;
      tell(batch);
    },
  };
  return api;
}
