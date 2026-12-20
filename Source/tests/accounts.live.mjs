// Walks through the service as two real browsers would, against a running copy:
// asking for tickets, becoming a guest, signing in (an upgrade, then a merge), a username,
// the data download, signing out and deleting the account.
//
//   npx wrangler d1 migrations apply codeonipassport --local   (in the repo's top folder, once)
//   npx wrangler dev --port 8789 --local-upstream 127.0.0.1:8789   (in the repo's top folder; needs .dev.vars)
//
// --local-upstream matters: without it wrangler hands the Worker the host of the route in wrangler.jsonc
// (passport.codeoni.com), and development mode, which needs a local host, stays off.
//   node tests/accounts.live.mjs                        (in Source; add an address to test another copy)
//
// Sign-in uses the development form (POST /auth/dev), so no email is needed. The email and username
// carry a random suffix, so the test can run again against the same local database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const site = process.argv[2] ?? 'http://127.0.0.1:8789';
// A game's page address. In development mode this local address counts as Bingo on the account page.
const game = 'http://127.0.0.1:8788';
const cookieName = new URL(site).protocol === 'https:' ? '__Host-session' : 'dev-session';
const publicKey = JSON.parse(
  readFileSync(new URL('./dev-ticket-key.json', import.meta.url), 'utf8')
).publicKey;
const suffix = crypto.randomUUID().slice(0, 8);
const email = `live-a-${suffix}@example.com`;
const handle = `live_a_${suffix.replace(/-/g, '')}`;

/** A browser: it only remembers the session cookie. */
const browser = () => ({ cookie: null });

function remember(who, response) {
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const at = pair.indexOf('=');
    if (pair.slice(0, at) !== cookieName) continue;
    who.cookie = pair.slice(at + 1) === '' ? null : pair.slice(at + 1);
  }
}

const cookieHeader = (who) => (who.cookie ? { Cookie: `${cookieName}=${who.cookie}` } : {});

/** Asks for a ticket the way a game's page does. */
async function ticket(who, body, origin = game) {
  const response = await fetch(site + '/api/ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...cookieHeader(who) },
    body: JSON.stringify({ aud: 'bingo', ...body }),
  });
  remember(who, response);
  return { response, reply: await response.json() };
}

/** Posts a form the way the service's own pages do. 303s and Set-Cookie are left for us to read. */
async function form(who, path, fields) {
  const response = await fetch(site + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: site,
      ...cookieHeader(who),
    },
    body: new URLSearchParams(fields).toString(),
  });
  remember(who, response);
  return response;
}

const base64Url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Checks a ticket against the dev public key, as a game would, and returns its claims. */
async function verify(text) {
  const [header, payload, signature] = text.split('.');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(base64Url(header))), {
    alg: 'EdDSA',
    typ: 'JWT',
  });
  const key = await crypto.subtle.importKey('jwk', publicKey, { name: 'Ed25519' }, false, [
    'verify',
  ]);
  assert.ok(
    await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      base64Url(signature),
      new TextEncoder().encode(`${header}.${payload}`)
    ),
    'the signature'
  );
  const claims = JSON.parse(new TextDecoder().decode(base64Url(payload)));
  assert.equal(claims.iss, 'https://passport.codeoni.com');
  assert.equal(claims.aud, 'bingo');
  assert.equal(claims.exp, claims.iat + 600);
  return claims;
}

const step = (text) => console.log('  ' + text);

// --- a page that only asks ---
const a = browser();
{
  const { response, reply } = await ticket(a, {});
  assert.equal(response.status, 200);
  assert.deepEqual(reply, { ticket: null, expires: null, account: null });
  assert.equal(a.cookie, null);
  step('asking without being asked to create gets no ticket and no cookie');
}

// --- a first game makes a guest ---
let guestA;
{
  const { response, reply } = await ticket(a, { create: true, name: 'Ann' });
  assert.equal(response.status, 200);
  const claims = await verify(reply.ticket);
  assert.equal(claims.kind, 'guest');
  assert.equal(claims.name, 'Ann');
  assert.equal(claims.handle, null);
  assert.equal(claims.merged_from, undefined);
  assert.match(a.cookie, /^[0-9a-f]{64}$/);
  assert.match(response.headers.getSetCookie().join('\n'), /HttpOnly/);
  guestA = claims.sub;
  step('creating makes a guest, a cookie, and a ticket that checks out against the public key');
}

// --- a browser's own form post ---
{
  const post = (extra) =>
    fetch(site + '/sign-out', {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...extra },
      body: '',
    });
  assert.notEqual((await post({ Origin: 'null', 'Sec-Fetch-Site': 'same-origin' })).status, 403);
  assert.equal((await post({ Origin: 'null' })).status, 403);
  step(
    'a form post with Origin: null is accepted when the browser says same-origin, and refused without that'
  );
}

// --- another site ---
{
  const stranger = browser();
  const { response } = await ticket(stranger, { create: true }, 'https://evil.example');
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(stranger.cookie, null);
  step('another site is refused, with no permission header and no guest made');
}

// --- signing in upgrades the guest ---
{
  const response = await form(a, '/auth/dev', { email });
  assert.equal(response.status, 303);
  assert.match(response.headers.get('Location'), /^\/choose-username/);
  const { reply } = await ticket(a, {});
  const claims = await verify(reply.ticket);
  assert.equal(claims.sub, guestA);
  assert.equal(claims.kind, 'full');
  step("signing in keeps the guest's account and makes it full, then asks for a username");
}

// --- picking a username ---
{
  const response = await form(a, '/choose-username', { handle });
  assert.equal(response.status, 303);
  const { reply } = await ticket(a, {});
  assert.equal((await verify(reply.ticket)).handle, handle);
  step('the chosen username shows in the next ticket');
}

// --- a second browser signs in as the same person ---
const b = browser();
let guestB;
{
  guestB = (await verify((await ticket(b, { create: true, name: 'Bea' })).reply.ticket)).sub;
  assert.notEqual(guestB, guestA);
  const response = await form(b, '/auth/dev', { email });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('Location'), '/account');
  const { reply } = await ticket(b, {});
  const claims = await verify(reply.ticket);
  assert.equal(claims.sub, guestA);
  assert.equal(claims.kind, 'full');
  assert.equal(claims.handle, handle);
  assert.equal(claims.merged_from, guestB);
  step(
    'a second browser signing in as the same email joins the account, and its ticket names the guest it was'
  );
}

// --- the account page, opened from a game ---
{
  const response = await fetch(`${site}/account?return=${encodeURIComponent(`${game}/play`)}`, {
    headers: cookieHeader(a),
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Back to Bingo/);
  assert.match(html, /aria-current="page">Bingo</);
  step('the account page opened from a game has a way back and the game tab first');
}

// --- the data download ---
{
  const response = await fetch(site + '/account/data', { headers: cookieHeader(a) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Disposition'), /attachment/);
  const data = await response.json();
  assert.equal(data.account.handle, handle);
  assert.equal(data.account.id, guestA);
  assert.equal(data.identities[0].email, email);
  step('the data download holds the username and the email');
}

// --- signing out ---
{
  const response = await form(a, '/sign-out', {});
  assert.equal(response.status, 303);
  assert.equal(a.cookie, null);
  const { reply } = await ticket(a, {});
  assert.deepEqual(reply, { ticket: null, expires: null, account: null });
  step('signing out clears the cookie, so the next ask gets no ticket');
}

// --- deleting the account ---
{
  const refused = await form(b, '/account/delete', { confirm: 'nope' });
  assert.equal(refused.status, 400);
  const response = await form(b, '/account/delete', { confirm: 'delete' });
  assert.equal(response.status, 200);
  assert.equal(b.cookie, null);
  const { reply } = await ticket(b, {});
  assert.deepEqual(reply, { ticket: null, expires: null, account: null });
  step('deleting needs the word delete, and afterwards the browser has no ticket');
}

// --- deleting never depends on a game answering ---
// True whether or not Bingo is running on 8788: the delete, the reply and the cleared cookie must not depend on it. If Bingo
// is down the notice waits for the next try; if it is up the notice is sent after the reply. The checks below hold either way.
{
  const c = browser();
  const { reply } = await ticket(c, { create: true });
  assert.ok(reply.ticket);
  await form(c, '/auth/dev', { email: `live-c-${suffix}@example.com` });
  const response = await form(c, '/account/delete', { confirm: 'delete' });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Deleted player/);
  assert.equal(c.cookie, null);
  step('deleting works whether or not a game can be told');
}

console.log('All checks passed.');
