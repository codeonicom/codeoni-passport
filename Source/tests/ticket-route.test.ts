import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { verifyTicket } from '../shared/ticket-verify';
import devKey from './dev-ticket-key.json' with { type: 'json' };
import { call, sessionCookie } from './helpers';

interface TicketReply {
  ticket: string | null;
  expires: number | null;
  account: { id: string; kind: 'guest' | 'full'; name: string; handle: string | null } | null;
}

const BINGO = 'https://bingo.codeoni.com';
const ask = (body: object, cookie?: string, origin = BINGO) =>
  call('/api/ticket', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cookie });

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
  expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-session=[0-9a-f]{64}; Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax$/);
  const claims = await verifyTicket(reply.ticket, JSON.stringify(devKey.publicKey), 'bingo', 1_800_000_000_000);
  expect(claims).toMatchObject({ sub: reply.account!.id, kind: 'guest', name: 'Ann' });
  expect(reply.expires).toBe(claims!.exp * 1000);
});
it('gives the same account on the next request with the cookie, and follows a new guest name', async () => {
  const first = await ask({ aud: 'bingo', create: true, name: 'Ann' });
  const cookie = sessionCookie(first);
  const again = await (await ask({ aud: 'bingo', name: 'Annie' }, cookie)).json<TicketReply>();
  expect(again.account).toMatchObject({ id: (await first.json<TicketReply>()).account!.id, name: 'Annie' });
});
it('refuses other sites and other games, with no CORS headers', async () => {
  for (const [origin, aud] of [['https://evil.example', 'bingo'], ['https://dink.codeoni.com', 'bingo'], [BINGO, 'dink']]) {
    const response = await ask({ aud, create: true }, undefined, origin);
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  }
});
it('answers the preflight for allowed origins only', async () => {
  const pre = (origin: string) => call('/api/ticket', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
  expect((await pre(BINGO)).status).toBe(204);
  expect((await pre('https://evil.example')).status).toBe(403);
});
it('accepts a local game in development mode', async () => {
  const response = await call('/api/ticket', { base: 'http://127.0.0.1:8789', method: 'POST', headers: { Origin: 'http://127.0.0.1:8788', 'Content-Type': 'application/json' }, body: '{"aud":"bingo","create":true}' });
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toMatch(/^dev-session=/);
});
it('gives a banned account no ticket', async () => {
  const first = await ask({ aud: 'bingo', create: true });
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind((await first.clone().json<TicketReply>()).account!.id).run();
  expect((await ask({ aud: 'bingo' }, sessionCookie(first))).status).toBe(403);
});
it('stops after 120 tickets an hour for one account', async () => {
  const cookie = sessionCookie(await ask({ aud: 'bingo', create: true }));
  for (let i = 0; i < 119; i++) await ask({ aud: 'bingo' }, cookie);
  expect((await ask({ aud: 'bingo' }, cookie)).status).toBe(429);
});
