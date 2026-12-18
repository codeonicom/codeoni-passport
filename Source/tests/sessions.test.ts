import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { cleanDisplayName, createGuest, getAccount } from '../worker/accounts';
import { DAY, sha256Hex } from '../worker/limits';
import {
  SESSION_DAYS,
  createSession,
  endSession,
  findSession,
  newSecret,
} from '../worker/sessions';

const T = 1_800_000_000_000;

it('makes a guest with a cleaned display name', async () => {
  const guest = await createGuest(env.DB, '  Ann  ', T);
  expect(guest).toMatchObject({
    kind: 'guest',
    handle: null,
    display_name: 'Ann',
    created: T,
    last_seen: T,
    status: 'active',
  });
  expect((await createGuest(env.DB, '', T)).display_name).toBe('Player');
  expect((await createGuest(env.DB, 'x'.repeat(250), T)).display_name).toHaveLength(200);
});
it('finds a session by its token and stores only a hash', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const token = await createSession(env.DB, guest.id, T);
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  expect((await findSession(env.DB, token, T + 1))!.account.id).toBe(guest.id);
  const stored = await env.DB.prepare('SELECT token_hash FROM sessions WHERE account_id = ?')
    .bind(guest.id)
    .first('token_hash');
  expect(stored).toBe(await sha256Hex(token));
});
it('finds nothing for no token, a wrong token, an expired session or an ended one', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const token = await createSession(env.DB, guest.id, T);
  expect(await findSession(env.DB, null, T)).toBeNull();
  expect(await findSession(env.DB, newSecret(), T)).toBeNull();
  expect(await findSession(env.DB, token, T + SESSION_DAYS * DAY)).toBeNull();
  await endSession(env.DB, token);
  expect(await findSession(env.DB, token, T)).toBeNull();
});
it('carries the guest a session replaced', async () => {
  const full = await createGuest(env.DB, 'F', T);
  const token = await createSession(env.DB, full.id, T, 'old-guest');
  expect((await findSession(env.DB, token, T))!.mergedFrom).toBe('old-guest');
});
it('writes last_seen at most once a day', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const token = await createSession(env.DB, guest.id, T);
  await findSession(env.DB, token, T + DAY - 1);
  expect((await getAccount(env.DB, guest.id))!.last_seen).toBe(T);
  await findSession(env.DB, token, T + DAY);
  expect((await getAccount(env.DB, guest.id))!.last_seen).toBe(T + DAY);
});
it('writes the session row last_seen at most once a day', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const token = await createSession(env.DB, guest.id, T);
  const stored = () =>
    env.DB.prepare('SELECT last_seen FROM sessions WHERE account_id = ?')
      .bind(guest.id)
      .first('last_seen');
  await findSession(env.DB, token, T + DAY - 1);
  expect(await stored()).toBe(T);
  await findSession(env.DB, token, T + DAY);
  expect(await stored()).toBe(T + DAY);
});
it('refuses malformed or oversized tokens', async () => {
  expect(await findSession(env.DB, 'not-a-token', T)).toBeNull();
  expect(await findSession(env.DB, 'A'.repeat(64), T)).toBeNull();
  expect(await findSession(env.DB, 'a'.repeat(1_000_000), T)).toBeNull();
});
it('removes control characters from display names', () => {
  expect(cleanDisplayName('A\nB\tC')).toBe('ABC');
  expect(cleanDisplayName('\n\t')).toBe('Player');
});
it('cuts display names by character, keeping an emoji whole', () => {
  const name = 'a'.repeat(199) + '\u{1F600}';
  expect(cleanDisplayName(name)).toBe(name);
  expect([...cleanDisplayName(name + 'zzz')]).toHaveLength(200);
});
it('gives Player for a name that is not a string', () => {
  expect(cleanDisplayName(42)).toBe('Player');
  expect(cleanDisplayName(null)).toBe('Player');
});
it('removes characters that can spoof or reorder a name, but keeps an emoji joiner', () => {
  for (const mark of ['\u202E', '\u2066', '\u200B', '\uFEFF', '\u2028', '\u2029'])
    expect(cleanDisplayName(`A${mark}B`)).toBe('AB');
  expect(cleanDisplayName('\u202E\u200B')).toBe('Player');
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  expect(cleanDisplayName(family)).toBe(family);
});
