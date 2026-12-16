import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';
import { type EmailBinding } from '../worker/env';
import { type MailMessage, checkEmail, createLoginToken, magicLinkMessage, sendMagicLink, sendWithCloudflare, useLoginToken } from '../worker/email';
import type { Deps } from '../worker/index';
import { escapeHtml } from '../worker/pages';
import { T, call } from './helpers';

const sent: MailMessage[] = [];
const sender: Deps['sendEmail'] = async (_env, message) => {
  sent.push(message);
};
const ORIGIN = { Origin: 'https://accounts.codeoni.com' };
const ask = (email: string, ip: string, deps: Partial<Deps> = { sendEmail: sender }) =>
  call('/auth/email', { method: 'POST', body: new URLSearchParams({ email, return: 'https://bingo.codeoni.com/' }), headers: { ...ORIGIN, 'CF-Connecting-IP': ip } }, deps);

afterEach(() => vi.restoreAllMocks());

it('sends one email with a link that signs in once', async () => {
  const form = new URLSearchParams({ email: 'Link@Example.com', return: 'https://bingo.codeoni.com/' });
  const asked = await call('/auth/email', { method: 'POST', body: form, headers: { Origin: 'https://accounts.codeoni.com' } }, { sendEmail: sender });
  expect(asked.status).toBe(200);
  const mail = sent.at(-1)!;
  expect(mail).toMatchObject({ to: 'link@example.com', subject: 'Sign in to CodeOni' });
  const link = new URL(mail.text.match(/https:\/\/\S+/)![0]);
  expect(mail.html).toContain(`href="${escapeHtml(link.href)}"`);
  expect(link.pathname).toBe('/auth/email/confirm');

  expect((await call(link.pathname + link.search)).status).toBe(200); // a scanner's GET uses nothing
  const confirm = () =>
    call('/auth/email/confirm', {
      method: 'POST',
      headers: { Origin: 'https://accounts.codeoni.com' },
      body: new URLSearchParams({ token: link.searchParams.get('token')!, return: link.searchParams.get('return')! }),
    });
  const first = await confirm();
  expect(first.status).toBe(303);
  expect(first.headers.get('Set-Cookie')).toMatch(/^__Host-session=/);
  expect((await confirm()).status).toBe(400);
});
it('refuses a fourth email to one address within the hour', async () => {
  const before = sent.length;
  for (let i = 0; i < 3; i++) expect((await ask('three@example.com', `10.0.1.${i}`)).status).toBe(200);
  expect((await ask('three@example.com', '10.0.1.9')).status).toBe(429);
  expect(sent.length - before).toBe(3);
});
it('refuses an eleventh email from one address within the hour', async () => {
  for (let i = 0; i < 10; i++) expect((await ask(`ip${i}@example.com`, '10.0.2.1')).status).toBe(200);
  expect((await ask('ip10@example.com', '10.0.2.1')).status).toBe(429);
});
it('answers the same whether or not an account exists for the address', async () => {
  await call('/auth/dev', { base: 'http://127.0.0.1:8789', method: 'POST', headers: { Origin: 'http://127.0.0.1:8789' }, body: new URLSearchParams({ email: 'known@example.com' }) });
  const known = await ask('known@example.com', '10.0.3.1');
  const unknown = await ask('unknown@example.com', '10.0.3.2');
  expect(known.status).toBe(unknown.status);
  expect(await known.text()).toBe(await unknown.text());
});
it('refuses a link older than 15 minutes', async () => {
  const token = await createLoginToken(env.DB, 'old@example.com', T);
  expect(await useLoginToken(env.DB, token, T + 15 * 60_000)).toBeNull();
});
it('uses a fresh link once and returns the stored email', async () => {
  const token = await createLoginToken(env.DB, 'fresh@example.com', T);
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  expect(await useLoginToken(env.DB, token, T + 1000)).toBe('fresh@example.com');
  expect(await useLoginToken(env.DB, token, T + 2000)).toBeNull();
});
it('says it could not send when sending throws', async () => {
  const failing: Deps['sendEmail'] = async () => {
    throw Object.assign(new Error('x'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
  };
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const response = await ask('fail@example.com', '10.0.4.1', { sendEmail: failing });
  expect(response.status).toBe(503);
  expect(error).toHaveBeenCalledWith(expect.any(String), 'E_DAILY_LIMIT_EXCEEDED');
  expect(JSON.stringify(error.mock.calls)).not.toContain('fail@example.com');
});
it('hands Cloudflare the sender, the recipient and both bodies, and refuses without a binding', async () => {
  const seen: unknown[] = [];
  const EMAIL: EmailBinding = {
    send: async (m) => {
      seen.push(m);
      return { messageId: 'm1' };
    },
  };
  const message = magicLinkMessage('a@example.com', 'https://accounts.codeoni.com/auth/email/confirm?token=ab');
  await sendWithCloudflare({ ...env, EMAIL }, message);
  expect(seen).toEqual([{ from: { email: env.MAIL_FROM, name: 'CodeOni' }, ...message }]);
  await expect(sendWithCloudflare({ ...env, EMAIL: undefined }, message)).rejects.toThrow();
});
it('writes the email text and html exactly', () => {
  const m = magicLinkMessage('a@example.com', 'https://x.test/?a=1&b=2');
  expect(m.text).toBe('Press the link to sign in to CodeOni. It works once, within 15 minutes.\n\nhttps://x.test/?a=1&b=2\n\nIf you did not ask for this, you can ignore this email.');
  expect(m.html).toBe(
    '<p>Press the link to sign in to CodeOni. It works once, within 15 minutes.</p><p><a href="https://x.test/?a=1&#38;b=2">Sign in to CodeOni</a></p><p>If you did not ask for this, you can ignore this email.</p>',
  );
});
it('prints the link instead of sending in development mode', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const base = 'http://127.0.0.1:8789';
  const response = await call('/auth/email', {
    base,
    method: 'POST',
    headers: { Origin: base, 'CF-Connecting-IP': '10.0.5.1' },
    body: new URLSearchParams({ email: 'devlink@example.com', return: 'http://127.0.0.1:8788/' }),
  });
  expect(response.status).toBe(200);
  expect(log).toHaveBeenCalledWith(expect.stringContaining('/auth/email/confirm?token='));
});
it('never logs a link or address outside development mode when sending succeeds or fails', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await ask('quiet@example.com', '10.0.6.1');
  expect(log).not.toHaveBeenCalled();
  expect(await sendMagicLink(env, 'q@example.com', 'https://l', false, async () => {})).toBe(true);
});
it('signs in without email only in development mode', async () => {
  const form = new URLSearchParams({ email: 'dev@example.com', return: 'http://127.0.0.1:8788/' });
  const dev = await call('/auth/dev', { base: 'http://127.0.0.1:8789', method: 'POST', headers: { Origin: 'http://127.0.0.1:8789' }, body: form });
  expect(dev.status).toBe(303);
  expect(dev.headers.get('Set-Cookie')).toMatch(/^dev-session=/);
  expect((await call('/auth/dev', { method: 'POST', headers: { Origin: 'https://accounts.codeoni.com' }, body: form })).status).toBe(404);
});
it('refuses a bad address, a foreign origin and an unreadable form', async () => {
  expect((await ask('nope', '10.0.7.1')).status).toBe(400);
  const foreign = await call('/auth/email', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: new URLSearchParams({ email: 'a@example.com' }) });
  expect(foreign.status).toBe(403);
  const wrongType = await call('/auth/email', { method: 'POST', headers: { ...ORIGIN, 'Content-Type': 'text/plain' }, body: 'email=a@example.com' });
  expect(wrongType.status).toBe(400);
});
it('shows the sign-in page, with Google only when it is set up', async () => {
  const plain = await (await call('/sign-in?return=https://bingo.codeoni.com/')).text();
  expect(plain).toContain('action="/auth/email"');
  expect(plain).not.toContain('/auth/google');
  expect(plain).not.toContain('/auth/dev');
  const withGoogle = await (await call('/sign-in', { env: { GOOGLE_CLIENT_ID: 'id' } })).text();
  expect(withGoogle).toContain('/auth/google?return=');
  expect(await (await call('/sign-in', { base: 'http://127.0.0.1:8789' })).text()).toContain('action="/auth/dev"');
});
it('answers an expired confirm with a message and a bad token without signing in', async () => {
  const response = await call('/auth/email/confirm', { method: 'POST', headers: ORIGIN, body: new URLSearchParams({ token: 'zz', return: '/' }) });
  expect(response.status).toBe(400);
  expect(response.headers.get('Set-Cookie')).toBeNull();
});
it('checks email addresses', () => {
  expect(checkEmail(' Ann@Example.COM ')).toBe('ann@example.com');
  for (const bad of ['', 'ann', 'ann@', 'a b@c.d', 'x'.repeat(250) + '@e.com', null]) expect(checkEmail(bad)).toBeNull();
});
