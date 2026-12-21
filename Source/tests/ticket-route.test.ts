import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { DEV_TICKET_KEY_X, verifyTicket } from '../shared/ticket-verify';
import devKey from './dev-ticket-key.json' with { type: 'json' };
import { createSession } from '../worker/sessions';
import { T, call, fullAccount, sessionCookie } from './helpers';

interface TicketReply {
  ticket: string | null;
  expires: number | null;
  account: { id: string; kind: 'guest' | 'full'; name: string; handle: string | null } | null;
}

const BINGO = 'https://bingo.codeoni.com';
const SITE = 'https://codeoni.com';
const ask = (body: object, cookie?: string, origin = BINGO) =>
  call('/api/ticket', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cookie,
  });

it('makes nothing when the page only asks who this is', async () => {
  const response = await ask({ aud: 'bingo' });
  expect(await response.json()).toEqual({ ticket: null, expires: null, account: null });
  expect(response.headers.get('Set-Cookie')).toBeNull();
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(BINGO);
  expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
});
it('makes a guest and a session when a game starts, and the ticket checks out', async () => {
  const response = await ask({ aud: 'bingo', create: true, name: 'Ann' });
  const reply = await response.json<TicketReply>();
  expect(reply.account).toMatchObject({ kind: 'guest', name: 'Ann', handle: null });
  expect(response.headers.get('Set-Cookie')).toMatch(
    /^__Host-session=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/
  );
  const claims = await verifyTicket(
    reply.ticket,
    env.TEST_TICKET_PUBLIC_KEY,
    'bingo',
    1_800_000_000_000
  );
  expect(claims).toMatchObject({ sub: reply.account!.id, kind: 'guest', name: 'Ann' });
  expect(reply.expires).toBe(claims!.exp * 1000);
});
it('gives the same account on the next request with the cookie, and follows a new guest name', async () => {
  const first = await ask({ aud: 'bingo', create: true, name: 'Ann' });
  const cookie = sessionCookie(first);
  const again = await (await ask({ aud: 'bingo', name: 'Annie' }, cookie)).json<TicketReply>();
  expect(again.account).toMatchObject({
    id: (await first.json<TicketReply>()).account!.id,
    name: 'Annie',
  });
});
it('refuses other sites and other games, with no CORS headers', async () => {
  for (const [origin, aud] of [
    ['https://evil.example', 'bingo'],
    ['https://dink.codeoni.com', 'bingo'],
    [BINGO, 'dink'],
  ]) {
    const response = await ask({ aud, create: true }, undefined, origin);
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  }
});
it('answers the preflight for allowed origins only', async () => {
  const pre = (origin: string) =>
    call('/api/ticket', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
  expect((await pre(BINGO)).status).toBe(204);
  expect((await pre('https://evil.example')).status).toBe(403);
});
it('accepts a local game in development mode', async () => {
  const response = await call('/api/ticket', {
    base: 'http://127.0.0.1:8789',
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:8788', 'Content-Type': 'application/json' },
    body: '{"aud":"bingo","create":true}',
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toMatch(/^dev-session=/);
});
it('gives a banned account no ticket', async () => {
  const first = await ask({ aud: 'bingo', create: true });
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?")
    .bind((await first.clone().json<TicketReply>()).account!.id)
    .run();
  expect((await ask({ aud: 'bingo' }, sessionCookie(first))).status).toBe(403);
});
it('stops after 120 tickets an hour for one account', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true }));
  for (let i = 0; i < 119; i++) await ask({ aud: 'bingo' }, cookie);
  expect((await ask({ aud: 'bingo' }, cookie)).status).toBe(429);
});

it('refuses an origin that is allowed for no game before reading the body', async () => {
  const response = await call('/api/ticket', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: 'not json',
  });
  expect(response.status).toBe(403);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  expect(response.headers.get('Vary')).toBe('Origin');
});
it('refuses a body over 4096 bytes', async () => {
  const big = JSON.stringify({ aud: 'bingo', name: 'x'.repeat(5000) });
  const response = await call('/api/ticket', {
    method: 'POST',
    headers: { Origin: BINGO },
    body: big,
  });
  expect(response.status).toBe(400);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  expect(response.headers.get('Vary')).toBe('Origin');
});
it('refuses a big body that does not say its length', async () => {
  const big = JSON.stringify({ aud: 'bingo', name: 'x'.repeat(5000) });
  const response = await call('/api/ticket', {
    method: 'POST',
    headers: { Origin: BINGO },
    body: new Blob([big]).stream(),
    duplex: 'half',
  } as RequestInit);
  expect(response.status).toBe(400);
});
it('keeps a guest name when the page sends a null name', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true, name: 'Ann' }));
  const reply = await (await ask({ aud: 'bingo', name: null }, cookie)).json<TicketReply>();
  expect(reply.account!.name).toBe('Ann');
});
it('answers an unexpected failure as json with CORS headers and no secrets in the log', async () => {
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const response = await call('/api/ticket', {
      method: 'POST',
      headers: { Origin: BINGO },
      body: JSON.stringify({ aud: 'bingo', create: true }),
      env: { TICKET_PRIVATE_KEY: 'garbled' },
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Something went wrong. Please try again.' });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(BINGO);
    expect(logged).toEqual([['ticket route failed:', 'SyntaxError']]);
  } finally {
    console.error = original;
  }
});
it('never lets a ticket reply be cached, and marks the 404 nosniff', async () => {
  expect((await ask({ aud: 'bingo' })).headers.get('Cache-Control')).toBe('no-store');
  const missing = await call('/nope');
  expect(missing.status).toBe(404);
  expect(missing.headers.get('X-Content-Type-Options')).toBe('nosniff');
});

const raw = (body: BodyInit) =>
  call('/api/ticket', {
    method: 'POST',
    headers: { Origin: BINGO },
    body,
    duplex: 'half',
  } as RequestInit);
it('refuses 5000 streamed bytes that announce no length', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ aud: 'bingo', name: 'x'.repeat(5000) }));
  const response = await raw(new Blob([bytes]).stream());
  expect(response.status).toBe(400);
});
it('refuses 3000 two-byte characters, which are few UTF-16 units but over the byte cap', async () => {
  const response = await raw(
    new Blob([JSON.stringify({ aud: 'bingo', name: 'é'.repeat(3000) })]).stream()
  );
  expect(response.status).toBe(400);
});
it('still serves a normal streamed request', async () => {
  const response = await raw(new Blob([JSON.stringify({ aud: 'bingo' })]).stream());
  expect(response.status).toBe(200);
});

const guestCount = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first<{ n: number }>('n'))!;
const askFrom = (ip: string) =>
  call('/api/ticket', {
    method: 'POST',
    headers: { Origin: BINGO, 'CF-Connecting-IP': ip },
    body: JSON.stringify({ aud: 'bingo', create: true }),
  });
it('counts new guests per IPv6 /64, not per address', async () => {
  for (let i = 0; i < 20; i++) expect((await askFrom(`2001:db8:9:1::${i + 1}`)).status).toBe(200);
  expect((await askFrom('2001:db8:9:1:ffff::7')).status).toBe(429);
  expect((await askFrom('2001:db8:9:2::7')).status).toBe(200);
});
it('refuses to sign with the committed dev key outside development mode, and signs with it in development mode', async () => {
  expect(devKey.privateKey.x).toBe(DEV_TICKET_KEY_X);
  const log = console.error;
  console.error = () => {};
  try {
    const live = await call('/api/ticket', {
      method: 'POST',
      headers: { Origin: BINGO },
      body: JSON.stringify({ aud: 'bingo', create: true }),
      env: { TICKET_PRIVATE_KEY: JSON.stringify(devKey.privateKey) },
    });
    expect(live.status).toBe(500);
    expect(await live.json()).toEqual({ error: 'Something went wrong. Please try again.' });
  } finally {
    console.error = log;
  }
  const local = await call('/api/ticket', {
    base: 'http://127.0.0.1:8789',
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:8788' },
    body: JSON.stringify({ aud: 'bingo', create: true }),
    env: { TICKET_PRIVATE_KEY: JSON.stringify(devKey.privateKey) },
  });
  expect(local.status).toBe(200);
  expect((await local.json<TicketReply>()).ticket).toMatch(/^ey/);
});
it('makes no guest or session when the signing key is missing', async () => {
  const log = console.error;
  console.error = () => {};
  const before = [
    await guestCount(),
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>('n'))!,
  ];
  try {
    const response = await call('/api/ticket', {
      method: 'POST',
      headers: { Origin: BINGO },
      body: JSON.stringify({ aud: 'bingo', create: true }),
      env: { TICKET_PRIVATE_KEY: '' },
    });
    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
  } finally {
    console.error = log;
  }
  expect([
    await guestCount(),
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>('n'))!,
  ]).toEqual(before);
});
it('marks ticket replies nosniff, and varies the refused preflight by origin', async () => {
  expect((await ask({ aud: 'bingo' })).headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(
    (await ask({ aud: 'bingo' }, undefined, 'https://evil.example')).headers.get(
      'X-Content-Type-Options'
    )
  ).toBe('nosniff');
  const refused = await call('/api/ticket', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
  });
  expect(refused.status).toBe(403);
  expect(refused.headers.get('Vary')).toBe('Origin');
});

const askSite = (body: object, cookie?: string) => ask({ aud: 'site', ...body }, cookie, SITE);
const accountCount = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first<{ n: number }>('n'))!;

it('gives a visitor with no session nothing as the site, whatever the page asks', async () => {
  const before = await accountCount();
  const response = await askSite({ create: true, name: 'Ann' });
  expect(await response.json()).toEqual({ ticket: null, expires: null, account: null });
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toBeNull();
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
  expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  expect(await accountCount()).toBe(before);
});
it('gives a guest a site ticket without renaming the guest', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true, name: 'Ann' }));
  const response = await askSite({ create: true, name: 'Mallory' }, cookie);
  const reply = await response.json<TicketReply>();
  expect(reply.account).toMatchObject({ kind: 'guest', name: 'Ann' });
  expect(response.headers.get('Set-Cookie')).toBeNull();
  const kept = await (await ask({ aud: 'bingo' }, cookie)).json<TicketReply>();
  expect(kept.account!.name).toBe('Ann');
  const claims = await verifyTicket(reply.ticket, env.TEST_TICKET_PUBLIC_KEY, 'site', T);
  expect(claims).toMatchObject({ sub: reply.account!.id, aud: 'site' });
  expect(await verifyTicket(reply.ticket, env.TEST_TICKET_PUBLIC_KEY, 'bingo', T)).toBeNull();
});
it('gives a full account a site ticket', async () => {
  const first = await ask({ aud: 'bingo', create: true, name: 'Ann' });
  const cookie = sessionCookie(first);
  const id = (await first.json<TicketReply>()).account!.id;
  await env.DB.prepare("UPDATE accounts SET kind = 'full', handle = 'site_ann' WHERE id = ?")
    .bind(id)
    .run();
  const reply = await (await askSite({}, cookie)).json<TicketReply>();
  expect(reply.account).toMatchObject({ id, kind: 'full', handle: 'site_ann' });
  expect(reply.ticket).toMatch(/^ey/);
});
it('refuses each client asking for the other audience, with no CORS headers', async () => {
  for (const [origin, aud] of [
    [SITE, 'bingo'],
    [BINGO, 'site'],
    ['https://www.codeoni.com', 'site'],
    ['https://evil.example', 'site'],
    [SITE, 'dink'],
  ]) {
    const response = await ask({ aud, create: true }, undefined, origin);
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  }
});
it('answers the preflight for the main site too', async () => {
  const pre = (origin: string) =>
    call('/api/ticket', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
  const allowed = await pre(SITE);
  expect(allowed.status).toBe(204);
  expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
  expect((await pre('https://www.codeoni.com')).status).toBe(403);
});
it('counts tickets per audience, so the limit for the site leaves Bingo working', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true }));
  for (let i = 0; i < 120; i++) await askSite({}, cookie);
  expect((await askSite({}, cookie)).status).toBe(429);
  expect((await ask({ aud: 'bingo' }, cookie)).status).toBe(200);
});
it('counts site tickets apart from Bingo tickets the other way round too', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true }));
  for (let i = 0; i < 119; i++) await ask({ aud: 'bingo' }, cookie);
  expect((await ask({ aud: 'bingo' }, cookie)).status).toBe(429);
  expect((await askSite({}, cookie)).status).toBe(200);
});
it('accepts the main site running locally in development mode, still making no guest', async () => {
  const response = await call('/api/ticket', {
    base: 'http://127.0.0.1:8789',
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:4173', 'Content-Type': 'application/json' },
    body: '{"aud":"site","create":true}',
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ticket: null, expires: null, account: null });
  expect(response.headers.get('Set-Cookie')).toBeNull();
});

const DAYS = 86_400_000;
const askAt = (now: number, cookie: string) =>
  call(
    '/api/ticket',
    {
      method: 'POST',
      headers: { Origin: BINGO, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aud: 'bingo' }),
      cookie,
    },
    { now: () => now }
  );
it('re-sends the cookie with the same attributes when a ticket slides the session', async () => {
  const account = await fullAccount();
  const token = await createSession(env.DB, account.id, T);
  const cookie = `__Host-session=${token}`;
  const early = await askAt(T + 1000, cookie);
  expect(early.status).toBe(200);
  expect(early.headers.get('Set-Cookie')).toBeNull();
  const later = await askAt(T + 29 * DAYS, cookie);
  expect(later.headers.get('Set-Cookie')).toBe(
    `__Host-session=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`
  );
  const stored = await env.DB.prepare('SELECT expires FROM sessions WHERE account_id = ?')
    .bind(account.id)
    .first('expires');
  expect(stored).toBe(T + 59 * DAYS);
});
it('gives a guest the 30-day Max-Age when its session slides', async () => {
  const first = await ask({ aud: 'bingo', create: true });
  const cookie = sessionCookie(first);
  const later = await askAt(T + 2 * DAYS, cookie);
  expect(later.headers.get('Set-Cookie')).toBe(
    `${cookie}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`
  );
});
