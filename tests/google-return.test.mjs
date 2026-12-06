import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleUrl, readReturn, nonceOf, isStandalone, newNonce, returnAddress } from '../src/cloud/google-return.js';

const b64url = (object) => Buffer.from(JSON.stringify(object)).toString('base64url');
const token = (payload) => `${b64url({ alg: 'RS256' })}.${b64url(payload)}.signature`;

test('the address asks Google for an id token with the nonce and comes back to the app', () => {
  const url = new URL(googleUrl({ clientId: 'abc.apps.googleusercontent.com', redirectUri: 'https://example.github.io/rara-avis/', nonce: 'n-1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.github.io/rara-avis/');
  assert.equal(url.searchParams.get('response_type'), 'id_token');
  assert.equal(url.searchParams.get('nonce'), 'n-1');
  assert.ok(url.searchParams.get('scope').split(' ').includes('openid'));
});

test('a return with a token is read', () => {
  assert.deepEqual(readReturn('#id_token=aaa.bbb.ccc&authuser=0&prompt=none'), { idToken: 'aaa.bbb.ccc' });
  assert.deepEqual(readReturn('#state=x&id_token=aaa.bbb.ccc'), { idToken: 'aaa.bbb.ccc' });
});

test('a return with an error is read', () => {
  assert.deepEqual(readReturn('#error=access_denied'), { error: 'access_denied' });
});

test('an ordinary route is not a return', () => {
  for (const hash of ['', '#today', '#lookup/error=1', '#lookup/id_token=abc', '#entry/id_token', '#settings']) {
    assert.equal(readReturn(hash), null, hash);
  }
});

test('the nonce is read from the token', () => {
  assert.equal(nonceOf(token({ sub: '1', nonce: 'n-1', name: 'Zoë' })), 'n-1');
  assert.equal(nonceOf(token({ sub: '1' })), null);
});

test('a token that is not three parts or not JSON gives null', () => {
  assert.equal(nonceOf('abc'), null);
  assert.equal(nonceOf('a.b.c'), null);
  assert.equal(nonceOf(null), null);
});

test('a nonce is long, and two are different', () => {
  const a = newNonce();
  assert.ok(/^[0-9a-f]{32}$/.test(a));
  assert.notEqual(a, newNonce());
});

test('the home-screen app is detected from either signal', () => {
  assert.equal(isStandalone({ navigator: { standalone: true } }), true);
  assert.equal(isStandalone({ navigator: {}, matchMedia: () => ({ matches: true }) }), true);
  assert.equal(isStandalone({ navigator: {}, matchMedia: () => ({ matches: false }) }), false);
});

test('the return address is the app folder, without index.html or anything after it', () => {
  assert.equal(returnAddress({ origin: 'https://x.github.io', pathname: '/rara-avis/' }), 'https://x.github.io/rara-avis/');
  assert.equal(returnAddress({ origin: 'https://x.github.io', pathname: '/rara-avis/index.html' }), 'https://x.github.io/rara-avis/');
  assert.equal(returnAddress({ origin: 'http://localhost:8833', pathname: '/' }), 'http://localhost:8833/');
});
