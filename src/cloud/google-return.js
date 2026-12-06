// Sign-in without a popup: the whole page goes to Google and comes back with an ID token in the address.
// Used when the app runs from the phone's home screen, where popups are unreliable, and when a popup is blocked.
// These helpers build the address and read the return. They do not talk to Firebase.

/** Google's sign-in address. The nonce is a one-time value that the returned token must repeat. */
export function googleUrl({ clientId, redirectUri, nonce }) {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

/** Where Google sends the reader back: the app's folder. */
export function returnAddress({ origin, pathname }) {
  return origin + pathname.replace(/[^/]*$/, '');
}

/**
 * Read the part of the address after #. Returns { idToken }, { error }, or null when it is an ordinary route.
 * Routes look like "lookup/word", so only a value that starts the text or follows & counts.
 */
export function readReturn(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  if (!/(^|&)(id_token|error)=/.test(raw)) return null;
  const query = new URLSearchParams(raw);
  const idToken = query.get('id_token');
  if (idToken) return { idToken };
  return { error: query.get('error') || 'unknown' };
}

/** The nonce inside an ID token, or null. Firebase verifies the token itself; this only reads one field. */
export function nonceOf(idToken) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload.nonce === 'string' ? payload.nonce : null;
  } catch {
    return null;
  }
}

export function newNonce() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** True when the app was opened from the home screen. */
export function isStandalone(win) {
  return Boolean((win.navigator && win.navigator.standalone === true) || (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches));
}
