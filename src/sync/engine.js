// Keeps this device's database and the account's copy the same. No DOM, no Firebase.
//
// It needs a tracked store (sync/tracked.js) and a "remote" with two methods:
//   remote.listen({ cursor, onBatch, onError }) -> stop()
//     onBatch({ entries, log, profile, cursor, ready }) is called with what changed in the account since
//     `cursor`, and again whenever any device writes. A batch may hold any of the three parts.
//     `profile` is null when the account has none and is left out when it did not change.
//     `ready` is true once everything since the cursor has arrived.
//   remote.push({ entries, gone, log, profile }) -> a promise that resolves when the account holds the data.
//
// Order: download and merge first, send second. Nothing is sent before the first complete download,
// so a device that was offline cannot overwrite newer work with its old copy.
//
// Each "read this device's copy, merge, write" step runs inside store.exclusive(), so a save or an
// answer made at the same moment waits for the step and is never overwritten by it.
import { mergeEntry, mergeProfile } from './merge.js';
import { replay } from '../core/schedule.js';
import { endOfDay } from '../core/calendar.js';

const CURSOR = 'sync:cursor';
const UID = 'sync:uid';
const PROFILE_KEYS = ['settings', 'pace', 'keys', 'days', 'place'];
const GRADES = ['again', 'hard', 'good', 'easy'];

export function createSync({ store, remote, uid, retention = () => 0.9, onApplied = () => {}, onStatus = () => {}, delayMs = 1500, retryMs = 30000, now = () => new Date() }) {
  const raw = store.raw;
  let state = 'starting';
  let ready = false; // the first complete download has been merged
  let stopped = false;
  let broken = false; // a batch could not be merged; later ones are ignored until listening starts again
  let stopListening = null;
  let stopWatching = null;
  let chain = Promise.resolve(); // batches are merged one at a time, in order
  let waiting = 0;
  let flushing = null;
  let again = false;
  let timer = null;
  let retry = null;
  let relisten = null;
  // Profile batches close together that this device had to answer with its own copy. A device on an older
  // build drops parts it does not know (the place game) and writes its copy back each time, so the answers
  // are spaced out: 1 s, 2 s, 4 s, up to a minute.
  let echoes = 0;
  let echoTimer = null;
  let holdUntil = 0; // the profile is not sent before this time
  let lastEcho = 0;
  // While the profile is held, the rest of the outbox is still sent.
  const workOf = (box) => (Date.now() < holdUntil ? { ...box, profile: false } : box);
  // Words whose schedule must be checked against their answer records once the first download is complete.
  const toCheck = new Set();

  const set = (next) => {
    if (state !== next) {
      state = next;
      onStatus(next);
    }
  };
  const fail = (error) => set(error && error.code === 'permission-denied' ? 'denied' : 'error');

  async function readProfile() {
    const [settings, pace, keys, days, place] = await Promise.all([
      raw.getMeta('settings', null), raw.getMeta('pace', null), raw.getMeta('keys', null), raw.getMeta('days', {}), raw.getMeta('place', null),
    ]);
    return { settings, pace, keys, days, place, stamps: store.stamps() };
  }

  /** If the answer records for a word outnumber the reviews its schedule has counted, rebuild the schedule from the records. */
  const rebuild = (entryId) => store.exclusive(async (direct) => {
    const entry = await raw.getEntry(entryId);
    if (!entry) return false;
    // A record that cannot be replayed is kept in the log and left out here.
    const records = (await raw.logFor(entryId)).filter((record) => GRADES.includes(record.grade) && !Number.isNaN(new Date(record.at).getTime()));
    if (records.length <= (entry.reviews || 0)) return false;
    let out;
    try {
      out = replay(records, retention());
    } catch {
      return false;
    }
    // Same rule as a live answer: a word answered on a day is not due again before the next study day.
    const floor = endOfDay(new Date(records[records.length - 1].at));
    const due = out.due < floor ? floor : out.due;
    // updatedAt is left as it is. If the other device's copy with the same number of reviews arrives
    // a moment later, that copy holds the real result of the last answer and wins the tie.
    await raw.putEntry({ ...entry, card: out.card, due: due.toISOString(), reviews: out.reviews });
    await direct.queueEntry(entryId);
    return true;
  });

  async function applyBatch(batch) {
    const changed = { entries: [], log: false, profile: false };
    const note = (id) => {
      if (!changed.entries.includes(id)) changed.entries.push(id);
    };

    for (const theirs of batch.entries || []) {
      const changedHere = await store.exclusive(async (direct) => {
        const stored = await raw.getEntry(theirs.id);
        const deletedAt = store.outbox().gone[theirs.id];
        const mine = stored || (deletedAt ? { id: theirs.id, gone: true, editedAt: deletedAt } : null);
        const out = mergeEntry(mine, theirs);
        if (out.changedLocal) {
          if (out.entry.gone) await raw.deleteEntry(theirs.id);
          else await raw.putEntry(out.entry);
        }
        // A local delete that won keeps its mark. Anything equal to the account's copy has nothing to send.
        if (!out.pushBack) await direct.unqueueEntry(theirs.id);
        else if (!out.entry.gone) await direct.queueEntry(theirs.id);
        return out.changedLocal;
      });
      if (changedHere) note(theirs.id);
    }

    const records = batch.log || [];
    const touched = new Set((batch.entries || []).filter((entry) => !entry.gone).map((entry) => entry.id));
    if (records.length) {
      const have = new Set((await raw.logByIds(records.map((record) => record.id))).map((record) => record.id));
      const fresh = records.filter((record) => record && record.id && record.entryId && !have.has(record.id));
      for (const record of fresh) await raw.addLog(record);
      if (fresh.length) changed.log = true;
      fresh.forEach((record) => touched.add(record.entryId));
    }
    // Records and entries come from separate listeners, in either order. During the first download the
    // check waits until both have arrived, so the result does not depend on which came first.
    touched.forEach((entryId) => toCheck.add(entryId));
    if (ready || batch.ready) {
      for (const entryId of [...toCheck]) {
        toCheck.delete(entryId);
        if (await rebuild(entryId)) note(entryId);
      }
    }

    if (batch.profile !== undefined) {
      const changedHere = await store.exclusive(async (direct) => {
        const out = mergeProfile(await readProfile(), batch.profile);
        if (out.changedLocal) {
          for (const key of PROFILE_KEYS) {
            if (out.profile[key] != null) await raw.setMeta(key, out.profile[key]);
          }
          await direct.setStamps(out.profile.stamps);
        }
        if (out.pushBack) await direct.queueProfile();
        else await direct.unqueueProfile();
        if (out.pushBack) {
          // This device's own push comes back too and needs no answer, so it does not end a run;
          // a run ends when 30 seconds pass without a batch that needs an answer.
          const at = Date.now();
          echoes = at - lastEcho < 30000 ? echoes + 1 : 1;
          lastEcho = at;
        }
        if (echoes > 1) {
          const wait = Math.min(60000, 1000 * 2 ** (echoes - 2));
          holdUntil = Date.now() + wait;
          clearTimeout(echoTimer);
          echoTimer = setTimeout(() => {
            echoTimer = null;
            flush();
          }, wait + 10);
        }
        return out.changedLocal;
      });
      if (changedHere) changed.profile = true;
    }

    // The cursor moves only after everything in the batch is stored.
    if (batch.cursor) await raw.setMeta(CURSOR, { ...((await raw.getMeta(CURSOR, null)) || {}), ...batch.cursor });
    if (batch.ready) ready = true;
    if (changed.entries.length || changed.log || changed.profile) onApplied(changed);
  }

  const hasWork = (box) => box.entries.length > 0 || Object.keys(box.gone).length > 0 || box.log.length > 0 || box.profile;

  /** Send what the outbox holds. One push runs at a time; a call during a push runs another when it ends. */
  function flush() {
    if (!ready || stopped || state === 'denied') return Promise.resolve();
    if (flushing) {
      again = true;
      return flushing;
    }
    clearTimeout(retry);
    flushing = (async () => {
      do {
        again = false;
        const taken = workOf(store.take());
        if (!hasWork(taken)) break;
        set('sending');
        const entries = (await Promise.all(taken.entries.map((id) => raw.getEntry(id)))).filter(Boolean);
        const gone = Object.entries(taken.gone).map(([id, editedAt]) => ({ id, gone: true, editedAt }));
        const log = await raw.logByIds(taken.log);
        const profile = taken.profile ? await readProfile() : null;
        await remote.push({ entries, gone, log, profile });
        await store.settle(taken);
      } while (!stopped && (again || hasWork(workOf(store.outbox()))));
      if (!stopped && !broken) set('synced');
    })().catch((error) => {
      fail(error);
      if (!stopped && state === 'error') retry = setTimeout(flush, retryMs);
    }).finally(() => {
      flushing = null;
    });
    return flushing;
  }

  function flushSoon() {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delayMs);
  }

  /** Start listening from the last saved cursor. Used at the start and again after a failure. */
  async function listen() {
    if (stopped) return;
    if (stopListening) stopListening();
    broken = false;
    const cursor = await raw.getMeta(CURSOR, null);
    if (stopped) return;
    stopListening = remote.listen({
      cursor,
      onBatch: (batch) => {
        if (stopped || broken) return;
        waiting += 1;
        chain = chain
          .then(async () => {
            if (broken) return;
            await applyBatch(batch);
            if (state === 'error') set(flushing ? 'sending' : 'synced');
            // The push is started and not waited for: while offline it does not finish, and downloads must still be merged.
            flush();
          })
          .catch((error) => {
            // The cursor was not moved for this batch. Later batches are ignored, so it cannot be skipped,
            // and listening starts again from the saved cursor.
            broken = true;
            fail(error);
            listenAgainLater();
          })
          .finally(() => {
            waiting -= 1;
          });
      },
      onError: (error) => {
        // A listener that reports an error has ended.
        fail(error);
        listenAgainLater();
      },
    });
  }

  function listenAgainLater() {
    if (stopped || state === 'denied' || relisten) return;
    relisten = setTimeout(() => {
      relisten = null;
      listen();
    }, retryMs);
  }

  return {
    async start() {
      // The first sync with an account sends everything this device holds and downloads everything the account holds.
      if ((await raw.getMeta(UID, null)) !== uid) {
        await raw.setMeta(CURSOR, null);
        await store.queueAll();
        await raw.setMeta(UID, uid);
      }
      stopWatching = store.onLocalChange(flushSoon);
      await listen();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(echoTimer);
      clearTimeout(retry);
      clearTimeout(relisten);
      timer = null;
      relisten = null;
      if (stopListening) stopListening();
      if (stopWatching) stopWatching();
    },
    flushSoon,
    flushNow: flush,
    status: () => state,
    /** Resolves when nothing is being merged or sent and no restart is pending. For tests. */
    async idle() {
      for (let i = 0; i < 400; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        if (!waiting && !flushing && !timer && !relisten) return;
      }
    },
  };
}
