// Confirming a change of email from the new address, and undoing it from the old one.
import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';
import { deleteAccount, exportAccount, getAccount } from '../worker/accounts';
import { dailyCleanUp } from '../worker/clean-up';
import { createLoginToken, peekLoginToken } from '../worker/email';
import { DAY } from '../worker/limits';
import { completeSignIn } from '../worker/sign-in';
import { T, call } from './helpers';
import {
  addIdentity,
  ask,
  changed,
  cookieFor,
  count,
  identities,
  linkIn,
  person,
  post,
  requested,
  sender,
  sent,
} from './email-change-helpers';

afterEach(() => vi.restoreAllMocks());

const confirmPage = (token: string, cookie?: string) =>
  call(`/account/email/confirm?token=${token}`, { cookie });
const confirm = (token: string, cookie?: string, now = T) =>
  post('/account/email/confirm', { token }, cookie, { sendEmail: sender, now: () => now });
const undoPage = (token: string, now = T) =>
  call(`/account/email/undo?token=${token}`, {}, { now: () => now });
const undo = (token: string, now = T) =>
  post('/account/email/undo', { token }, undefined, { now: () => now });
const signIn = async (email: string) => {
  const result = await completeSignIn(
    env.DB,
    { provider: 'email', subject: email, email, name: null },
    null,
    T
  );
  return 'account' in result ? result.account.id : result.problem;
};

it('shows the confirm page only to the session of the account that asked', async () => {
  const who = await person();
  const other = await person();
  const token = await requested(who, who.next);
  for (const cookie of [undefined, other.cookie]) {
    for (const response of [await confirmPage(token, cookie), await confirm(token, cookie)]) {
      expect(response.status).toBe(403);
      expect(await response.text()).toContain(
        'Sign in to the account that asked for this change, then open the link in the email again. It still works until 15 minutes after the change was asked for.'
      );
    }
  }
  const page = await confirmPage(token, who.cookie);
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain(
    `Change your email to <span class="address">${who.next.replace('@', '@<wbr>')}?</span>`
  );
  expect(html).toContain(`<input type="hidden" name="token" value="${token}">`);
  expect(await identities(who.id)).toEqual([
    { provider: 'email', subject: who.email, email: who.email },
  ]);
});
it('rewrites every identity, keeps this session, ends the others and tells the old address', async () => {
  const who = await person(['google', 'email']);
  const elsewhere = await cookieFor(who.id);
  const token = await requested(who, who.next);
  const forOld = await createLoginToken(env.DB, who.email, T);
  const forNew = await createLoginToken(env.DB, who.next, T);
  const forOther = await createLoginToken(env.DB, 'bystander@example.com', T);

  const response = await confirm(token, who.cookie);
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('/account?tab=overview&saved=email');
  expect(await identities(who.id)).toEqual([
    { provider: 'email', subject: who.next, email: who.next },
    { provider: 'google', subject: `g-${who.email}`, email: who.next },
  ]);
  const page = await call('/account?tab=overview&saved=email', { cookie: who.cookie });
  expect(await page.text()).toContain(
    '<p class="notice" role="status">Email changed. Other browsers were signed out.</p>'
  );
  expect((await call('/account', { cookie: elsewhere })).status).toBe(303);
  expect(await peekLoginToken(env.DB, forOld, T)).toBeNull();
  expect(await peekLoginToken(env.DB, forNew, T)).toBeNull();
  expect(await peekLoginToken(env.DB, forOther, T)).toBe('bystander@example.com');

  const notice = sent.at(-1)!;
  expect(notice).toMatchObject({
    to: who.email,
    subject: 'Your CodeOni email address was changed',
  });
  expect(linkIn(notice).pathname).toBe('/account/email/undo');
  expect((await undoPage(linkIn(notice).searchParams.get('token')!)).status).toBe(200);
});
it('finds the account by the new address afterwards, and not by the old one', async () => {
  const who = await person();
  await changed(who, who.next);
  expect(await signIn(who.next)).toBe(who.id);
  expect(await signIn(who.email)).not.toBe(who.id);
});
it('confirms once, even when pressed twice at the same time, and not after 15 minutes', async () => {
  const who = await person();
  const token = await requested(who, who.next);
  const late = T + 15 * 60_000;
  expect((await confirm(token, who.cookie, late)).status).toBe(400);
  const before = sent.length;
  const both = await Promise.all([confirm(token, who.cookie), confirm(token, who.cookie)]);
  expect(both.map((r) => r.status).sort()).toEqual([303, 400]);
  expect(sent.length - before).toBe(1);
  expect((await confirm(token, who.cookie)).status).toBe(400);
  expect((await confirmPage(token, who.cookie)).status).toBe(400);
});
it('refuses a banned account at the confirm step', async () => {
  const who = await person();
  const token = await requested(who, who.next);
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(who.id).run();
  expect((await confirm(token, who.cookie)).status).toBe(403);
  expect((await identities(who.id))[0].email).toBe(who.email);
});
it('changes nothing when the address was taken meanwhile', async () => {
  const who = await person(['google', 'email']);
  const elsewhere = await cookieFor(who.id);
  const token = await requested(who, who.next);
  const login = await createLoginToken(env.DB, who.email, T);
  const taker = await person();
  await addIdentity(taker.id, 'google', who.next);
  const before = sent.length;

  const response = await confirm(token, who.cookie);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain(
    'It already signs in to another account. Your email has not changed.'
  );
  expect((await identities(who.id)).map((i) => i.email)).toEqual([who.email, who.email]);
  expect((await call('/account', { cookie: elsewhere })).status).toBe(200);
  expect(await peekLoginToken(env.DB, login, T)).toBe(who.email);
  expect(await count('email_changes', who.id)).toBe(0);
  expect(sent.length).toBe(before);
});
it('keeps the change when the notice cannot be sent', async () => {
  const who = await person();
  const token = await requested(who, who.next);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const response = await post('/account/email/confirm', { token }, who.cookie, {
    sendEmail: async () => {
      throw new TypeError('down');
    },
  });
  expect(response.status).toBe(303);
  expect((await identities(who.id))[0].email).toBe(who.next);
  expect(error).toHaveBeenCalledWith('email changed email failed:', 'TypeError');
});

it('undoes without a session: old address back, everyone signed out, no rows left, once', async () => {
  const who = await person(['google', 'email']);
  const token = await changed(who, who.next);
  await ask(who, `later-${who.next}`);
  const login = await createLoginToken(env.DB, who.next, T);
  const pendingLogin = await createLoginToken(env.DB, `later-${who.next}`, T);
  const page = await undoPage(token);
  expect(await page.text()).toContain(`puts the account's email back to ${who.email}`);

  const response = await undo(token);
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toBeNull();
  expect(await response.text()).toContain(`The account signs in with ${who.email} again.`);
  expect(await identities(who.id)).toEqual([
    { provider: 'email', subject: who.email, email: who.email },
    { provider: 'google', subject: `g-${who.email}`, email: who.email },
  ]);
  expect(await count('sessions', who.id)).toBe(0);
  expect(await count('email_changes', who.id)).toBe(0);
  expect(await peekLoginToken(env.DB, login, T)).toBeNull();
  expect(await peekLoginToken(env.DB, pendingLogin, T)).toBeNull();
  expect((await undo(token)).status).toBe(400);
  expect((await undoPage(token)).status).toBe(400);
});
it('removes a way in that was added after the change, so it does not survive the undo', async () => {
  const who = await person();
  const token = await changed(who, who.next);
  await addIdentity(who.id, 'google', who.next, T + 1000, 'intruder');
  expect((await undo(token)).status).toBe(200);
  expect(await identities(who.id)).toEqual([
    { provider: 'email', subject: who.email, email: who.email },
  ]);
});
it('undoes to before the first of two changes, and the later link dies with it', async () => {
  const who = await person();
  const first = await changed(who, who.next);
  const second = await changed(who, `again-${who.next}`);
  expect((await undo(first)).status).toBe(200);
  expect((await identities(who.id))[0].email).toBe(who.email);
  expect((await undo(second)).status).toBe(400);
});
it('can be undone for 7 days and no longer', async () => {
  const who = await person();
  const token = await changed(who, who.next);
  const end = T + 7 * DAY;
  for (const response of [await undoPage(token, end), await undo(token, end)]) {
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('more than 7 days old');
  }
  expect((await undo(token, end - 1)).status).toBe(200);
});
it('waits, keeping the link, while the old address belongs to another account', async () => {
  const who = await person();
  const token = await changed(who, who.next);
  const session = await cookieFor(who.id);
  const squatter = await signIn(who.email);
  const response = await undo(token);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain('Delete that account from its account page');
  expect((await identities(who.id))[0].email).toBe(who.next);
  expect((await call('/account', { cookie: session })).status).toBe(200);
  expect(await count('email_changes', who.id)).toBe(1);
  await deleteAccount(env.DB, squatter, T);
  expect((await undo(token)).status).toBe(200);
});

it('cleans up expired requests and finished undo windows, and nothing else', async () => {
  const waiting = await person();
  const done = await person();
  await env.DB.exec('DELETE FROM email_changes');
  await ask(waiting, waiting.next);
  await changed(done, done.next);
  const left = async (now: number) => {
    await dailyCleanUp({ DB: env.DB, BINGO: undefined }, now);
    return [await count('email_changes', waiting.id), await count('email_changes', done.id)];
  };
  expect(await left(T + 15 * 60_000 - 1)).toEqual([1, 1]);
  expect(await left(T + 15 * 60_000)).toEqual([0, 1]);
  expect(await left(T + 7 * DAY - 1)).toEqual([0, 1]);
  expect(await left(T + 7 * DAY)).toEqual([0, 0]);
});
it('lists confirmed changes in the download, without hashes, and deletes them with the account', async () => {
  const who = await person();
  await changed(who, who.next);
  await ask(who, `waiting-${who.next}`);
  const data = await exportAccount(env.DB, who.id, T);
  expect(data.emailChanges).toEqual([
    { old_email: who.email, new_email: who.next, created: T, confirmed: T },
  ]);
  expect(JSON.stringify(data)).not.toMatch(/token|hash|[0-9a-f]{64}/);
  await deleteAccount(env.DB, who.id, T);
  expect(await getAccount(env.DB, who.id)).toBeNull();
  expect(await count('email_changes', who.id)).toBe(0);
});
