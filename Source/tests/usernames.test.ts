import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { createGuest, getAccount } from '../worker/accounts';
import { DAY } from '../worker/limits';
import { createSession } from '../worker/sessions';
import { chooseUsernamePage } from '../worker/pages';
import { BLOCKED_WORDS, checkHandle, setHandle } from '../worker/usernames';
import { T, call, fullAccount, signedInCookie } from './helpers';

const NOT_AVAILABLE = 'That username is not available.';
const form = (fields: Record<string, string>) => new URLSearchParams(fields);
const post = (
  fields: Record<string, string>,
  cookie?: string,
  origin = 'https://passport.codeoni.com'
) =>
  call('/choose-username', {
    method: 'POST',
    body: form(fields),
    headers: { Origin: origin },
    cookie,
  });

it('accepts 3 to 20 of a-z, 0-9 and _, lowercased', () => {
  expect(checkHandle(' Ann_99 ')).toEqual({ handle: 'ann_99' });
  for (const bad of ['ab', 'a'.repeat(21), 'ann-b', 'änn', 'a b', 42])
    expect(checkHandle(bad)).toHaveProperty('problem');
});
it('refuses reserved names and blocked words', () => {
  expect(checkHandle('Admin')).toEqual({ problem: NOT_AVAILABLE });
  expect(checkHandle('former_guest')).toHaveProperty('problem');
  for (const word of BLOCKED_WORDS)
    expect(checkHandle(`x${word}x`)).toEqual({ problem: NOT_AVAILABLE });
});
it('sets a handle once, refuses one taken in another case, and a change within 30 days', async () => {
  const ann = await fullAccount();
  const bob = await fullAccount();
  expect(await setHandle(env.DB, ann, 'ann', T)).toBeNull();
  expect(await setHandle(env.DB, bob, 'ANN', T)).toBe(NOT_AVAILABLE);
  const annNow = (await getAccount(env.DB, ann.id))!;
  expect(await setHandle(env.DB, annNow, 'ann2', T + 29 * DAY)).toBe(
    'You can change your username once every 30 days.'
  );
  expect(await setHandle(env.DB, annNow, 'ann2', T + 30 * DAY)).toBeNull();
});
it('refuses a guest and a held handle', async () => {
  expect(await setHandle(env.DB, await createGuest(env.DB, 'G', T), 'gee', T)).toBe(
    'Sign in before choosing a username.'
  );
  await env.DB.prepare('INSERT INTO held_handles (handle, until) VALUES (?, ?)')
    .bind('held', T + DAY)
    .run();
  expect(await setHandle(env.DB, await fullAccount(), 'held', T)).toBe(NOT_AVAILABLE);
  expect(await setHandle(env.DB, await fullAccount(), 'held', T + DAY)).toBeNull();
});
it('takes a username through the form and sends the player back', async () => {
  const cookie = await signedInCookie();
  const fields = { handle: 'cat', return: 'https://bingo.codeoni.com/' };
  const response = await post(fields, cookie);
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('https://bingo.codeoni.com/');
  expect((await post(fields, cookie, 'https://bingo.codeoni.com')).status).toBe(403);
});
it('shows the form again with the problem, escaped, and keeps the return address', async () => {
  const cookie = await signedInCookie();
  const response = await post(
    { handle: '<b>', return: 'https://bingo.codeoni.com/?a="x"' },
    cookie
  );
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain('A username is 3 to 20 characters');
  expect(html).not.toContain('<b>');
  expect(html).toContain('value="https://bingo.codeoni.com/?a=%22x%22"');
});
it('sends someone who is not signed in to the sign-in page', async () => {
  const response = await call('/choose-username?return=https%3A%2F%2Fbingo.codeoni.com%2F');
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(
    '/sign-in?return=https%3A%2F%2Fbingo.codeoni.com%2F'
  );
  const guest = await createGuest(env.DB, 'G', T);
  const guestCookie = `__Host-session=${await createSession(env.DB, guest.id, T)}`;
  expect((await call('/choose-username', { cookie: guestCookie })).status).toBe(303);
});
it('shows the page to a full account, with page headers', async () => {
  const response = await call('/choose-username?return=https%3A%2F%2Fbingo.codeoni.com%2F', {
    cookie: await signedInCookie(),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
  const html = await response.text();
  expect(html).toContain('name="handle"');
  expect(html).toContain('value="https://bingo.codeoni.com/"');
});

it('refuses a second change made with a stale copy of the account', async () => {
  const ann = await fullAccount();
  expect(await setHandle(env.DB, ann, 'stale_a', T)).toBeNull();
  expect(await setHandle(env.DB, ann, 'stale_b', T + 1)).toBe(
    'You can change your username once every 30 days.'
  );
  const row = await env.DB.prepare('SELECT handle FROM accounts WHERE id = ?')
    .bind(ann.id)
    .first<{ handle: string }>();
  expect(row!.handle).toBe('stale_a');
});
it('says a name is not available when it was taken after the account was loaded', async () => {
  const ann = await fullAccount();
  const bob = await fullAccount();
  expect(await setHandle(env.DB, bob, 'between', T)).toBeNull();
  expect(await setHandle(env.DB, ann, 'between', T)).toBe(NOT_AVAILABLE);
});
it('lets a database error other than a taken name through', async () => {
  const ann = await fullAccount();
  const broken = {
    prepare: () => ({
      bind: () => ({
        first: async () => null,
        run: async () => {
          throw new Error('disk on fire');
        },
      }),
    }),
  } as unknown as D1Database;
  await expect(setHandle(broken, ann, 'fine_name', T)).rejects.toThrow('disk on fire');
});
it('turns back an unreadable form with a 400 page', async () => {
  const cookie = await signedInCookie();
  const wrongType = await call('/choose-username', {
    method: 'POST',
    body: 'handle=cat',
    headers: { Origin: 'https://passport.codeoni.com', 'Content-Type': 'text/plain' },
    cookie,
  });
  expect(wrongType.status).toBe(400);
  expect(wrongType.headers.get('Content-Type')).toContain('text/html');
  expect((await post({ handle: 'a'.repeat(5000) }, cookie)).status).toBe(400);
});
it('escapes every dynamic field of the username page', () => {
  const evil = '"><script>alert(1)</script>';
  return chooseUsernamePage({
    returnTo: evil,
    dev: false,
    current: evil,
    problem: evil,
    typed: evil,
  })
    .text()
    .then((html) => {
      expect(html).not.toContain('<script');
      expect(html).not.toContain('">alert');
      expect(html).toContain('&#34;&#62;&#60;script');
    });
});
it('turns a banned full account away on both methods', async () => {
  const account = await fullAccount();
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(account.id).run();
  const cookie = `__Host-session=${await createSession(env.DB, account.id, T)}`;
  expect((await call('/choose-username', { cookie })).status).toBe(303);
  const posted = await post({ handle: 'banned_one' }, cookie);
  expect(posted.status).toBe(303);
  expect(posted.headers.get('Location')).toMatch(/^\/sign-in/);
  const row = await env.DB.prepare('SELECT handle FROM accounts WHERE id = ?')
    .bind(account.id)
    .first<{ handle: string | null }>();
  expect(row!.handle).toBeNull();
});
it('stores the handle after a successful post', async () => {
  const account = await fullAccount();
  const cookie = `__Host-session=${await createSession(env.DB, account.id, T)}`;
  expect(
    (await post({ handle: 'Stored_Cat', return: 'https://bingo.codeoni.com/' }, cookie)).status
  ).toBe(303);
  const row = await env.DB.prepare('SELECT handle, handle_changed FROM accounts WHERE id = ?')
    .bind(account.id)
    .first();
  expect(row).toEqual({ handle: 'stored_cat', handle_changed: T });
});
