// Has sync merged the account's copy, so background work may change entries and the place? No DOM.
// A change made before then gets a new edit time, which would replace a newer edit made on another
// device. The app must also have heard whether anyone is signed in: until then it cannot tell whether
// Gemini can be asked, and work that falls back without Gemini (a word's picture in the place) would
// take the fallback for good.

/** `cloud` is the shared cloud state from src/cloud/index.js. */
export function isSettled(cloud) {
  if (!cloud.configured) return true;
  if (!cloud.ready || !cloud.known) return false;
  return !cloud.user || cloud.sync === 'synced' || cloud.sync === 'denied';
}
