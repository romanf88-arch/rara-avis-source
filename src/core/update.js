// When a new version of the app may replace the one on screen. No DOM.
//
// A phone resumes a home-screen app instead of loading it again, so the app itself asks for a new
// version each time it comes to the front (src/main.js). The new version is loaded at a moment when
// nothing he is doing can be lost.

/**
 * May the page load the new version now?
 *   route: the screen that is open. typing: a text box with text in it has the cursor.
 *   busy: something is being saved.
 * A study session and an edit form hold work that is not saved yet. A lookup would be sent again.
 */
export function safeToReload({ route, typing, busy }) {
  if (typing || busy) return false;
  return !['study', 'edit', 'lookup'].includes(route);
}

/** The version of the running app, read from the address of its script ("app.js?v=05dbad70aa"). */
export function versionOf(scriptAddress) {
  const hit = String(scriptAddress || '').match(/[?&]v=([0-9a-z]+)/i);
  return hit ? hit[1] : '';
}
