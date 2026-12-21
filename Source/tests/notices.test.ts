import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { type AccountRow, createGuest, deleteAccount } from '../worker/accounts';
import type { GamesBinding } from '../worker/env';
import { deliverNotices } from '../worker/notices';
import { createSession } from '../worker/sessions';
import { type Identity, completeSignIn } from '../worker/sign-in';
import { T, call, fakeBingo, fullAccount } from './helpers';

const email = (address: string): Identity => ({
  provider: 'email',
  subject: address,
  email: address,
  name: null,
});
const accountOf = async (identity: Identity, current: AccountRow | null = null) =>
  ((await completeSignIn(env.DB, identity, current, T)) as { account: AccountRow }).account;
const notices = async () =>
  (await env.DB.prepare('SELECT kind, account_id, to_id FROM game_notices ORDER BY id').all())
    .results;
const waiting = () => env.DB.prepare('SELECT COUNT(*) AS n FROM game_notices').first<number>('n');
const clear = async () => {
  await env.DB.exec('DELETE FROM game_notices');
};

it('writes a forget notice with a deletion, and sends it', async () => {
  await clear();
  const account = await fullAccount();
  await deleteAccount(env.DB, account.id, T);
  expect(await notices()).toEqual([{ kind: 'forget', account_id: account.id, to_id: null }]);
  const log: string[] = [];
  expect(await deliverNotices({ DB: env.DB, BINGO: fakeBingo(log) })).toBe(1);
  expect(log).toEqual(['forget ' + account.id]);
  expect(await waiting()).toBe(0);
});
it('writes a merge notice when a guest signs into an existing account, and none for an upgrade or a switch', async () => {
  await clear();
  const existing = await accountOf(email('m2@example.com'));
  const guest = await createGuest(env.DB, 'Gus', T);
  await completeSignIn(env.DB, email('m2@example.com'), guest, T);
  expect(await notices()).toEqual([{ kind: 'merge', account_id: guest.id, to_id: existing.id }]);

  await clear();
  const upgrading = await createGuest(env.DB, 'Up', T);
  await completeSignIn(env.DB, email('m2-new@example.com'), upgrading, T);
  const first = await accountOf(email('m2-a@example.com'));
  await completeSignIn(env.DB, email('m2-b@example.com'), first, T);
  expect(await notices()).toEqual([]);
});
it('lets the deletion succeed when Bingo cannot be reached, and sends the notices later in order', async () => {
  await clear();
  const target = await accountOf(email('m3@example.com'));
  const guest = await createGuest(env.DB, 'Gus', T);
  await completeSignIn(env.DB, email('m3@example.com'), guest, T);
  const cookie = `__Host-session=${await createSession(env.DB, target.id, T)}`;
  const response = await call('/account/delete', {
    method: 'POST',
    body: new URLSearchParams({ confirm: 'delete' }),
    headers: { Origin: 'https://passport.codeoni.com' },
    cookie,
    env: { BINGO: fakeBingo([], true) },
  });
  expect(response.status).toBe(200);
  expect(await waiting()).toBe(2);
  const log: string[] = [];
  expect(await deliverNotices({ DB: env.DB, BINGO: fakeBingo(log) })).toBe(2);
  expect(log).toEqual([`merge ${guest.id} ${target.id}`, `forget ${target.id}`]);
});
it('stops at the first failure so later notices keep their place', async () => {
  await clear();
  const a = await fullAccount();
  const b = await fullAccount();
  await deleteAccount(env.DB, a.id, T);
  await deleteAccount(env.DB, b.id, T);
  expect(await deliverNotices({ DB: env.DB, BINGO: fakeBingo([], true) })).toBe(0);
  expect(await waiting()).toBe(2);
});
it('leaves notices waiting where there is no Bingo', async () => {
  await clear();
  const account = await fullAccount();
  await deleteAccount(env.DB, account.id, T);
  expect(await deliverNotices({ DB: env.DB, BINGO: undefined })).toBe(0);
  expect(await waiting()).toBe(1);
});

const never = (): GamesBinding => ({
  ...fakeBingo([]),
  forgetAccount: () => new Promise<void>(() => {}),
  mergeAccount: () => new Promise<void>(() => {}),
});
it('answers a deletion without waiting for Bingo, and hands delivery to waitUntil', async () => {
  await clear();
  const account = await fullAccount();
  const waits: Promise<unknown>[] = [];
  const response = await call('/account/delete', {
    method: 'POST',
    body: new URLSearchParams({ confirm: 'delete' }),
    headers: { Origin: 'https://passport.codeoni.com' },
    cookie: `__Host-session=${await createSession(env.DB, account.id, T)}`,
    env: { BINGO: never() },
    ctx: { waitUntil: (work) => void waits.push(work) },
  });
  expect(response.status).toBe(200);
  expect(waits).toHaveLength(1);
  expect(await waiting()).toBe(1);
});
it('answers a sign-in merge without waiting for Bingo, and hands delivery to waitUntil', async () => {
  await clear();
  const waits: Promise<unknown>[] = [];
  const existing = await accountOf(email('defer@example.com'));
  const guest = await createGuest(env.DB, 'Gus', T);
  const { finishSignIn } = await import('../worker/sign-in');
  const response = await finishSignIn(
    new Request('https://passport.codeoni.com/x', {
      headers: { Cookie: `__Host-session=${await createSession(env.DB, guest.id, T, null, true)}` },
    }),
    { ...env, BINGO: never() },
    email('defer@example.com'),
    '/account',
    T,
    (work) => void waits.push(work)
  );
  expect(response.status).toBe(303);
  expect(waits).toHaveLength(1);
  expect(await notices()).toEqual([{ kind: 'merge', account_id: guest.id, to_id: existing.id }]);
});
