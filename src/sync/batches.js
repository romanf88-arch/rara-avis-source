// Cuts a list of uploads into batches. No DOM, no Firebase.
// Firestore takes at most 500 writes and 10 MiB in one request, and an entry with his own photo is large.

/** Batches of at most `count` items and about `bytes` in total. An item larger than `bytes` goes alone. */
export function inBatches(items, { count, bytes, size }) {
  const batches = [];
  let current = [];
  let total = 0;
  for (const item of items) {
    const weight = size(item);
    if (current.length && (current.length >= count || total + weight > bytes)) {
      batches.push(current);
      current = [];
      total = 0;
    }
    current.push(item);
    total += weight;
  }
  if (current.length) batches.push(current);
  return batches;
}
