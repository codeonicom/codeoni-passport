// Asking to change the email address: who is offered it, what is refused, and what the reply gives away.
import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';
import { createGuest } from '../worker/accounts';
import {
  type MailMessage,
  emailChangedMessage,
  emailConfirmMessage,
  sendEmailChangeNotice,
  sendEmailConfirm,
} from '../worker/email';
import type { Deps } from '../worker/index';
import { DAY, HOUR, LIMITS, hit, sha256Hex } from '../worker/limits';
import { T, call, fullAccount } from './helpers';
import {
  addIdentity,
  ask,
  cookieFor,
  count,
  fresh,
  person,
  post,
  requested,
  sender,
  sent,
} from './email-change-helpers';

afterEach(() => vi.restoreAllMocks());

const at = async (query: string, cookie: string) =>
  (await call(`/account?tab=overview${query}`, { cookie })).text();
const PENCIL = 'aria-label="Change email"';
const FORM = 'action="/account/email"';

it('offers the pencil and the form for one address with an email link, never both at once', async () => {
  const who = await person(['email', 'google']);
  const closed = await at('', who.cookie);
  expect(closed).toContain(PENCIL);
  expect(closed).toContain('open=email');
  expect(closed).not.toContain(FORM);

  const open = await at('&open=email', who.cookie);
  expect(open).toContain(FORM);
  expect(open).toContain('maxlength="254" autocomplete="email" autofocus');
  expect(open).toContain('can undo the change for 7 days.');
  expect(open).toContain('<button type="submit">Send confirmation link</button>');
  expect(open).toContain('<a class="btn ghost" href="/account?tab=overview">Cancel</a>');
  expect(open).not.toContain(PENCIL);
  expect(open).not.toContain('action="/account/name"');
});
it('offers nothing to a guest, a Google-only account or an account with two addresses', async () => {
  const guest = await createGuest(env.DB, 'G', T);
  const google = await person(['google']);
  const two = await person();
  await addIdentity(two.id, 'google', 'other-address@example.com');
  for (const cookie of [await cookieFor(guest.id), google.cookie, two.cookie]) {
    const html = await at('&open=email', cookie);
    expect(html).not.toContain(PENCIL);
    expect(html).not.toContain(FORM);
  }
});
it('refuses the request of a Google-only account, a guest, a banned account and no one', async () => {
  const google = await person(['google']);
  const refused = await ask(google, 'x@example.com');
  expect(refused.status).toBe(403);
  expect(await refused.text()).toContain(
    'This account signs in with Google only, so its address comes from Google.'
  );
  const guest = await createGuest(env.DB, 'G', T);
  expect(
    (await ask({ cookie: await cookieFor(guest.id), ip: google.ip }, 'x@example.com')).status
  ).toBe(403);
  const banned = await person();
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(banned.id).run();
  expect((await ask(banned, banned.next)).status).toBe(403);
  const nobody = await post('/account/email', { email: 'x@example.com' });
  expect(nobody.status).toBe(303);
  expect(nobody.headers.get('Location')).toBe('/sign-in?return=%2Faccount');
  for (const account of [google.id, banned.id])
    expect(await count('email_changes', account)).toBe(0);
});
it('refuses a post from another origin on every form', async () => {
  for (const path of ['/account/email', '/account/email/confirm', '/account/email/undo']) {
    const response = await call(path, {
      method: 'POST',
      body: new URLSearchParams({ email: 'a@example.com', token: 'x' }),
      headers: { Origin: 'https://bingo.codeoni.com' },
    });
    expect(response.status).toBe(403);
  }
});
it('keeps the form open for a bad address and for the one it already has', async () => {
  const who = await person();
  for (const [email, problem] of [
    ['nope', 'That does not look like an email address.'],
    [` ${who.email.toUpperCase()} `, 'That is already your email address.'],
  ]) {
    const response = await ask(who, email);
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain(problem);
    expect(html).toContain(FORM);
  }
  expect(await count('email_changes', who.id)).toBe(0);
});
it('mails the new address one link, keeping only its hash, and replaces an earlier one', async () => {
  const who = await person();
  const first = await requested(who, 'first-choice@example.com');
  const before = sent.length;
  const response = await ask(who, ` ${who.next.toUpperCase()} `);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('If that address can be used, a link is on its way');
  expect(sent.length - before).toBe(1);
  const mail = sent.at(-1)!;
  expect(mail).toMatchObject({ to: who.next, subject: 'Confirm your new CodeOni email address' });
  expect(mail.text).toContain('https://passport.codeoni.com/account/email/confirm?token=');
  const { results } = await env.DB.prepare('SELECT * FROM email_changes WHERE account_id = ?')
    .bind(who.id)
    .all();
  expect(results).toEqual([
    expect.objectContaining({
      old_email: who.email,
      new_email: who.next,
      created: T,
      expires: T + 15 * 60_000,
      confirmed: null,
      undo_hash: null,
    }),
  ]);
  expect(JSON.stringify(results)).not.toContain(mail.text.match(/token=(\w+)/)![1]);
  const old = await call(`/account/email/confirm?token=${first}`, { cookie: who.cookie });
  expect(old.status).toBe(400);
});
it('gives the same reply for an address another account has, sending and storing nothing', async () => {
  const taken = await person();
  const who = await person();
  const free = await (await ask(who, who.next)).text();
  const earlier = sent.at(-1)!;
  const before = sent.length;
  const response = await ask(who, taken.email);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(free);
  expect(sent.length).toBe(before);
  expect(await count('email_changes', who.id)).toBe(0);
  // The earlier link dies as it would for a free address, so it cannot be used to tell them apart.
  const token = earlier.text.match(/token=(\w+)/)![1];
  expect((await call(`/account/email/confirm?token=${token}`, { cookie: who.cookie })).status).toBe(
    400
  );
});

const full = (key: string, limit: { max: number; window: number }) =>
  env.DB.prepare('INSERT OR REPLACE INTO limits (key, window_start, n) VALUES (?, ?, ?)')
    .bind(key, T - (T % limit.window), limit.max)
    .run();
it.each([
  ['the account', async (id: string) => `email-change:${id}`, LIMITS.emailChangePerAccount],
  [
    'the network address',
    async (_id: string, ip: string) => `magic-ip:${await sha256Hex(ip)}`,
    LIMITS.magicPerIp,
  ],
  [
    'the new address',
    async (_id: string, _ip: string, email: string) => `magic-email:${await sha256Hex(email)}`,
    LIMITS.magicPerEmail,
  ],
  ['everyone', async () => 'magic-all', LIMITS.magicPerDay],
])('refuses with 429 when the limit for %s is used up', async (_name, key, limit) => {
  const who = await person();
  const name = await key(who.id, who.ip, who.next);
  await full(name, limit);
  const response = await ask(who, who.next);
  // The day's ceiling is shared, so it is put back for the other tests.
  await env.DB.prepare('DELETE FROM limits WHERE key = ?').bind(name).run();
  expect(response.status).toBe(429);
  const html = await response.text();
  const when = limit.window === DAY ? 'tomorrow' : 'in about an hour';
  expect(html).toContain(`Too many email changes. Try again ${when}.`);
  expect(html).toContain(FORM);
  expect(await count('email_changes', who.id)).toBe(0);
});
it('allows three changes an hour, and checks the account before the network address', async () => {
  expect(LIMITS.emailChangePerAccount).toEqual({ max: 3, window: HOUR });
  const who = await person();
  for (let i = 0; i < 3; i++) expect((await ask(who, `n${i}-${who.next}`)).status).toBe(200);
  expect((await ask(who, who.next)).status).toBe(429);
  const ip = `magic-ip:${await sha256Hex(who.ip)}`;
  expect(await env.DB.prepare('SELECT n FROM limits WHERE key = ?').bind(ip).first('n')).toBe(3);
  // The fourth request counted nothing against the address it named.
  expect(
    await hit(env.DB, `magic-email:${await sha256Hex(who.next)}`, { max: 1, window: DAY }, T)
  ).toBe(true);
});
it('keeps no row and says so when the mail cannot be sent', async () => {
  const who = await person();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing: Deps['sendEmail'] = async () => {
    throw new TypeError(who.next);
  };
  const response = await ask(who, who.next, { sendEmail: failing });
  expect(response.status).toBe(503);
  const html = await response.text();
  expect(html).toContain('We could not send the email just now. Try again later.');
  expect(html).toContain(FORM);
  expect(await count('email_changes', who.id)).toBe(0);
  expect(error).toHaveBeenCalledWith('email confirm email failed:', 'TypeError');
});
it('writes the two mails exactly, escaping every address', () => {
  const link = 'https://x.test/?a=1&b=2';
  const href = 'href="https://x.test/?a=1&#38;b=2"';
  // The confirm mail goes to an address someone typed, so it does not repeat it.
  const lead =
    'Press the link to confirm this address as the email address of your CodeOni account. It works once, within 15 minutes.';
  const where = 'Open it in the browser where you asked for this change.';
  const ignore = 'If you did not ask for this, you can ignore this email.';
  expect(emailConfirmMessage('n<i>@example.com', link)).toEqual<MailMessage>({
    to: 'n<i>@example.com',
    subject: 'Confirm your new CodeOni email address',
    text: `${lead}\n\n${where}\n\n${link}\n\n${ignore}`,
    html: `<p>${lead}</p><p>${where}</p><p><a ${href}>Confirm this address</a></p><p>${ignore}</p>`,
  });
  const changed = (to: string) =>
    `The email address of your CodeOni account was changed from o@example.com to ${to}.`;
  const fine = 'If this was you, there is nothing to do.';
  const undo =
    'Was this not you? Undo the change within 7 days to put o@example.com back and sign out every browser.';
  expect(emailChangedMessage('o@example.com', 'a<b>@example.com', link)).toEqual<MailMessage>({
    to: 'o@example.com',
    subject: 'Your CodeOni email address was changed',
    text: `${changed('a<b>@example.com')}\n\n${fine}\n\n${undo}\n\n${link}`,
    html: `<p>${changed('a&#60;b&#62;@example.com')}</p><p>${fine}</p><p>${undo}</p><p><a ${href}>Undo the change</a></p>`,
  });
});
it('prints both links instead of sending them in development', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const never: Deps['sendEmail'] = async () => {
    throw new Error('sent');
  };
  expect(await sendEmailConfirm(env, 'n@example.com', 'https://c', true, never)).toBe(true);
  expect(
    await sendEmailChangeNotice(env, 'o@example.com', 'n@x.io', 'https://u', true, never)
  ).toBe(true);
  expect(log.mock.calls).toEqual([
    ['Email confirm link for n@example.com: https://c'],
    ['Email undo link for o@example.com: https://u'],
  ]);
});
it('builds the confirm link from the request origin in development only', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const base = 'http://127.0.0.1:8789';
  const { id } = await fullAccount();
  const who = fresh();
  await addIdentity(id, 'email', who.email);
  const cookie = await cookieFor(id);
  const response = await call(
    '/account/email',
    {
      base,
      method: 'POST',
      body: new URLSearchParams({ email: who.next }),
      headers: { Origin: base, Cookie: cookie.replace('__Host-session', 'dev-session') },
    },
    { sendEmail: sender }
  );
  expect(response.status).toBe(200);
  expect(log).toHaveBeenCalledWith(expect.stringContaining(`${base}/account/email/confirm?token=`));
});
