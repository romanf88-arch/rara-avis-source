// The one place the app talks to the network for dictionary data.

/** GET a URL and resolve to { status, json }. json is null when the body is not JSON. */
export async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}
