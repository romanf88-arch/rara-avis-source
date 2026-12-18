// How two copies of the same thing become one when two devices have changed it. No DOM, no Firebase.
//
// An entry has two parts that change for different reasons:
//   content (the text, the picture, "I know this", and whether it exists) changes when he edits or saves;
//   study state (level, card, due date, review count) changes when he answers.
// Content comes from the copy edited later. Study state comes from the copy with more reviews.
// So an edit on one device and a study session on the other both survive.
// A deleted entry is a "tombstone": { id, gone: true, editedAt }.

export const STUDY_FIELDS = ['level', 'card', 'due', 'reviews', 'upStreak', 'seenRewards'];

const later = (a, b) => (a || '') > (b || '');
const max = (a, b) => (later(a, b) ? a : b) || null;

/** When the content last changed. Entries from before sync have no editedAt, so the best known time stands in. */
export function contentTime(entry) {
  if (!entry) return '';
  if (entry.editedAt) return entry.editedAt;
  if (entry.gone) return '';
  // Before sync existed, an edit only moved updatedAt, and so did an answer. For a word never studied,
  // updatedAt can only be an edit.
  if (!(entry.reviews > 0) && later(entry.updatedAt, entry.savedAt)) return entry.updatedAt;
  return entry.savedAt || entry.updatedAt || '';
}

/**
 * The edit time for something the app wrote into an entry by itself: one millisecond after the copy it was built
 * from. It replaces that copy everywhere, and any edit he made after that copy, on any device, still wins.
 */
export function justAfter(entry) {
  return new Date((Date.parse(contentTime(entry)) || 0) + 1).toISOString();
}

/** A text form that is the same for two values with the same content, whatever the order of their keys. */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
const same = (a, b) => stable(a) === stable(b);

/**
 * Merge this device's copy with the copy from the account. Either may be null or a tombstone.
 * Returns { entry, changedLocal, pushBack }:
 *   changedLocal: this device must store `entry` (or delete its copy when entry.gone).
 *   pushBack: the account's copy differs from `entry`, so `entry` must be sent.
 */
export function mergeEntry(local, remote) {
  if (!local && !remote) return { entry: null, changedLocal: false, pushBack: false };
  if (!local) return { entry: remote, changedLocal: true, pushBack: false };
  if (!remote) return { entry: local, changedLocal: false, pushBack: true };

  // Ties go to the account's copy, so two devices that merge the same pair agree.
  const contentFrom = later(contentTime(local), contentTime(remote)) ? local : remote;
  if (contentFrom.gone) {
    return { entry: contentFrom, changedLocal: !local.gone, pushBack: !remote.gone };
  }
  const other = contentFrom === local ? remote : local;
  let entry = contentFrom;
  if (!other.gone) {
    const a = local.reviews || 0;
    const b = remote.reviews || 0;
    const studyFrom = a > b ? local : b > a ? remote : later(local.updatedAt, remote.updatedAt) ? local : remote;
    entry = { ...contentFrom };
    for (const field of STUDY_FIELDS) {
      if (field in studyFrom) entry[field] = studyFrom[field];
    }
    entry.updatedAt = max(local.updatedAt, remote.updatedAt);
  }
  return { entry, changedLocal: !same(entry, local), pushBack: !same(entry, remote) };
}

/** The calendar from two devices: for each day the larger number of seconds, and each flag if either has it. */
export function mergeDays(a = {}, b = {}) {
  const out = {};
  for (const day of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[day] || {};
    const y = b[day] || {};
    // All three fields are always written, as the calendar writes them, so a day that came back
    // unchanged from the account compares equal to the day stored here.
    out[day] = {
      seconds: Math.max(x.seconds || 0, y.seconds || 0),
      finished: Boolean(x.finished || y.finished),
      repaired: Boolean(x.repaired || y.repaired),
    };
    // The day's word points (the place game) are written only when a side has them, so days from
    // before the game, and from a build without it, still compare equal.
    for (const field of ['words', 'goal']) {
      const values = [x[field], y[field]].filter((value) => typeof value === 'number');
      if (values.length) out[day][field] = Math.max(...values);
    }
  }
  return out;
}

/**
 * The place game from two devices: every purchase, restoring, and opening from either side (by id, in
 * time order), and every word's thing, where the earlier match wins when the two differ. Nothing is lost.
 */
export function mergePlace(a, b) {
  if (!a && !b) return null;
  const events = new Map();
  for (const event of [...((a && a.events) || []), ...((b && b.events) || [])]) if (!events.has(event.id)) events.set(event.id, event);
  const words = {};
  for (const side of [a, b]) {
    for (const [id, match] of Object.entries((side && side.words) || {})) {
      const have = words[id];
      if (!have || match.at < have.at || (match.at === have.at && match.item < have.item)) words[id] = match;
    }
  }
  const sorted = [...events.values()].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { events: sorted, words };
}

const PARTS = ['settings', 'pace', 'keys'];

/**
 * Merge settings, pace, pasted keys, and the calendar. Each of the first three follows its later stamp.
 * A profile is { settings, pace, keys, days, place, stamps }. `remote` is null when the account has none yet.
 */
export function mergeProfile(local, remote) {
  if (!remote) return { profile: local, changedLocal: false, pushBack: true };
  const localStamps = local.stamps || {};
  const remoteStamps = remote.stamps || {};
  const profile = { days: mergeDays(local.days, remote.days), stamps: {} };
  for (const part of PARTS) {
    const fromLocal = later(localStamps[part], remoteStamps[part]) || remote[part] === undefined;
    profile[part] = fromLocal ? local[part] : remote[part];
    const stamp = fromLocal ? localStamps[part] : remoteStamps[part];
    if (stamp) profile.stamps[part] = stamp;
  }
  const days = max(localStamps.days, remoteStamps.days);
  if (days) profile.stamps.days = days;
  // The place is merged like the calendar, so a profile from a build without the game loses nothing.
  const place = mergePlace(local.place, remote.place);
  if (place) profile.place = place;
  const placeStamp = max(localStamps.place, remoteStamps.place);
  if (placeStamp) profile.stamps.place = placeStamp;
  const content = (p) => ({ settings: p.settings, pace: p.pace, keys: p.keys, days: p.days, place: p.place || null });
  return { profile, changedLocal: !same(content(profile), content(local)), pushBack: !same(content(profile), content(remote)) };
}
