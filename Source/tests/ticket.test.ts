import { expect, it } from 'vitest';
import devKey from './dev-ticket-key.json';
import vector from '../shared/ticket-vector.json';
import { TICKET_ISSUER, base64UrlEncode, verifyTicket } from '../shared/ticket-verify';
import { signTicket, ticketClaims } from '../worker/ticket-sign';

const NOW = vector.now;
it('accepts the shared test vector', async () =>
  expect(await verifyTicket(vector.ticket, JSON.stringify(vector.publicKey), 'bingo', NOW)).toEqual(vector.claims));
it('signs the vector byte for byte (Ed25519 is deterministic, claim order is fixed)', async () =>
  expect(await signTicket(vector.claims as never, JSON.stringify(devKey.privateKey))).toBe(vector.ticket));
it('round-trips a guest with no merge, and leaves merged_from out', async () => {
  const claims = ticketClaims({ id: 'g1', kind: 'guest', display_name: 'Ann', handle: null }, 'bingo', NOW, null);
  expect(claims).toEqual({ iss: TICKET_ISSUER, aud: 'bingo', sub: 'g1', kind: 'guest', name: 'Ann', handle: null, iat: 1800000300, exp: 1800000900 });
  const ticket = await signTicket(claims, JSON.stringify(devKey.privateKey));
  expect(await verifyTicket(ticket, JSON.stringify(devKey.publicKey), 'bingo', NOW)).toEqual(claims);
});
it('refuses another game, an expired ticket, one from the future, and a tampered one', async () => {
  const key = JSON.stringify(vector.publicKey);
  expect(await verifyTicket(vector.ticket, key, 'dink', NOW)).toBeNull();
  expect(await verifyTicket(vector.ticket, key, 'bingo', 1800000600000)).toBeNull();
  expect(await verifyTicket(vector.ticket, key, 'bingo', 1800000000000 - 61000)).toBeNull();
  const [h, , s] = vector.ticket.split('.');
  const forged = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ ...vector.claims, sub: 'someone-else' })));
  expect(await verifyTicket([h, forged, s].join('.'), key, 'bingo', NOW)).toBeNull();
});
it('refuses junk without throwing', async () => {
  const key = JSON.stringify(vector.publicKey);
  for (const junk of [undefined, null, 42, '', 'a.b', 'a.b.c', 'x'.repeat(5000)]) expect(await verifyTicket(junk, key, 'bingo', NOW)).toBeNull();
  expect(await verifyTicket(vector.ticket, '', 'bingo', NOW)).toBeNull();
  expect(await verifyTicket(vector.ticket, undefined, 'bingo', NOW)).toBeNull();
});
it('refuses a ticket whose header names another algorithm', async () => {
  const [, p, s] = vector.ticket.split('.');
  const none = base64UrlEncode(new TextEncoder().encode('{"alg":"none","typ":"JWT"}'));
  expect(await verifyTicket([none, p, s].join('.'), JSON.stringify(vector.publicKey), 'bingo', NOW)).toBeNull();
});
// Not in the brief: validly signed tickets with a bad issuer, bad claim types or a bad typ must still be refused.
it('refuses validly signed tickets with the wrong issuer, wrong claim types or wrong typ', async () => {
  const priv = JSON.stringify(devKey.privateKey);
  const pub = JSON.stringify(devKey.publicKey);
  const good = ticketClaims({ id: 'g1', kind: 'guest', display_name: 'Ann', handle: null }, 'bingo', NOW, null);
  expect(await verifyTicket(await signTicket(good, priv), pub, 'bingo', NOW)).toEqual(good);
  const bad: Record<string, unknown>[] = [
    { iss: 'https://evil.example' },
    { sub: 7 },
    { kind: 'admin' },
    { name: null },
    { handle: 5 },
    { iat: '1800000300' },
    { exp: null },
    { merged_from: 3 },
  ];
  for (const change of bad) expect(await verifyTicket(await signTicket({ ...good, ...change } as never, priv), pub, 'bingo', NOW)).toBeNull();
  const [, p, s] = (await signTicket(good, priv)).split('.');
  const wrongTyp = base64UrlEncode(new TextEncoder().encode('{"alg":"EdDSA","typ":"JOSE"}'));
  expect(await verifyTicket([wrongTyp, p, s].join('.'), pub, 'bingo', NOW)).toBeNull();
});
