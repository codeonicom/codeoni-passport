import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';
import { type EmailBinding } from '../worker/env';
import {
  type MailMessage,
  checkEmail,
  createLoginToken,
  magicLinkMessage,
  sendMagicLink,
  peekLoginToken,
  sendWithCloudflare,
  useLoginToken,
} from '../worker/email';
import type { Deps } from '../worker/index';
import { escapeHtml } from '../worker/pages';
import { createGuest } from '../worker/accounts';
import { createSession } from '../worker/sessions';
import { T, call, signedInCookie } from './helpers';

const sent: MailMessage[] = [];
const sender: Deps['sendEmail'] = async (_env, message) => {
  sent.push(message);
};
const ORIGIN = { Origin: 'https://passport.codeoni.com' };
const ask = (email: string, ip: string, deps: Partial<Deps> = { sendEmail: sender }) =>
  call(
    '/auth/email',
    {
      method: 'POST',
      body: new URLSearchParams({ email, return: 'https://bingo.codeoni.com/' }),
      headers: { ...ORIGIN, 'CF-Connecting-IP': ip },
    },
    deps
  );

afterEach(() => vi.restoreAllMocks());

it('sends one email with a link that signs in once', async () => {
  const form = new URLSearchParams({
    email: 'Link@Example.com',
    return: 'https://bingo.codeoni.com/',
  });
  const asked = await call(
    '/auth/email',
    { method: 'POST', body: form, headers: { Origin: 'https://passport.codeoni.com' } },
    { sendEmail: sender }
  );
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
      headers: { Origin: 'https://passport.codeoni.com' },
      body: new URLSearchParams({
        token: link.searchParams.get('token')!,
        return: link.searchParams.get('return')!,
      }),
    });
  const first = await confirm();
  expect(first.status).toBe(303);
  expect(first.headers.get('Set-Cookie')).toMatch(/^__Host-session=/);
  expect((await confirm()).status).toBe(400);
});
it('refuses a fourth email to one address within the hour', async () => {
  const before = sent.length;
  for (let i = 0; i < 3; i++)
    expect((await ask('three@example.com', `10.0.1.${i}`)).status).toBe(200);
  expect((await ask('three@example.com', '10.0.1.9')).status).toBe(429);
  expect(sent.length - before).toBe(3);
});
it('refuses an eleventh email from one address within the hour', async () => {
  for (let i = 0; i < 10; i++)
    expect((await ask(`ip${i}@example.com`, '10.0.2.1')).status).toBe(200);
  expect((await ask('ip10@example.com', '10.0.2.1')).status).toBe(429);
});
it('answers the same whether or not an account exists for the address', async () => {
  await call('/auth/dev', {
    base: 'http://127.0.0.1:8789',
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:8789' },
    body: new URLSearchParams({ email: 'known@example.com' }),
  });
  const known = await ask('known@example.com', '10.0.3.1');
  const unknown = await ask('unknown@example.com', '10.0.3.2');
  expect(known.status).toBe(unknown.status);
  const anon = async (r: Response, name: string) =>
    (await r.text()).replaceAll(`${name}@<wbr>`, '@<wbr>').replaceAll(`${name}@`, '@');
  expect(await anon(known, 'known')).toBe(await anon(unknown, 'unknown'));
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
  const message = magicLinkMessage(
    'a@example.com',
    'https://passport.codeoni.com/auth/email/confirm?token=ab'
  );
  await sendWithCloudflare({ ...env, EMAIL }, message);
  expect(seen).toEqual([{ from: { email: env.MAIL_FROM, name: 'CodeOni' }, ...message }]);
  await expect(sendWithCloudflare({ ...env, EMAIL: undefined }, message)).rejects.toThrow();
});
it('writes the sign-in email text and html exactly, without the address', () => {
  const m = magicLinkMessage('a<b>@example.com', 'https://x.test/?a=1&b=2');
  // The typed address is never repeated: a link can be asked for any address, with any words before the "@".
  const lead = 'Press the link to sign in to CodeOni. It works once, within 15 minutes.';
  const where = 'Open the link in the same browser you played in, so your games come with you.';
  const ignore = 'If you did not ask for this, you can ignore this email.';
  expect(m.text).toBe(`${lead}\n\n${where}\n\nhttps://x.test/?a=1&b=2\n\n${ignore}`);
  expect(m.html).toBe(
    `<p>${lead}</p><p>${where}</p><p><a href="https://x.test/?a=1&#38;b=2">Sign in to CodeOni</a></p><p>${ignore}</p>`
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
  const dev = await call('/auth/dev', {
    base: 'http://127.0.0.1:8789',
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:8789' },
    body: form,
  });
  expect(dev.status).toBe(303);
  expect(dev.headers.get('Set-Cookie')).toMatch(/^dev-session=/);
  expect(
    (
      await call('/auth/dev', {
        method: 'POST',
        headers: { Origin: 'https://passport.codeoni.com' },
        body: form,
      })
    ).status
  ).toBe(404);
});
it('refuses a bad address, a foreign origin and an unreadable form', async () => {
  expect((await ask('nope', '10.0.7.1')).status).toBe(400);
  const foreign = await call('/auth/email', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: new URLSearchParams({ email: 'a@example.com' }),
  });
  expect(foreign.status).toBe(403);
  const wrongType = await call('/auth/email', {
    method: 'POST',
    headers: { ...ORIGIN, 'Content-Type': 'text/plain' },
    body: 'email=a@example.com',
  });
  expect(wrongType.status).toBe(400);
});
it('accepts a form from a browser that sends Origin: null only when it says same-origin', async () => {
  const send = (site: string) =>
    call(
      '/auth/email',
      {
        method: 'POST',
        headers: { Origin: 'null', 'Sec-Fetch-Site': site, 'CF-Connecting-IP': '10.0.9.1' },
        body: new URLSearchParams({ email: 'null-origin@example.com' }),
      },
      { sendEmail: sender }
    );
  expect((await send('same-origin')).status).toBe(200);
  expect((await send('cross-site')).status).toBe(403);
});
it('shows the sign-in page, with Google only when it is set up', async () => {
  const plain = await (await call('/sign-in?return=https://bingo.codeoni.com/')).text();
  expect(plain).toContain('action="/auth/email"');
  expect(plain).not.toContain('/auth/google');
  expect(plain).not.toContain('/auth/dev');
  const withGoogle = await (await call('/sign-in', { env: { GOOGLE_CLIENT_ID: 'id' } })).text();
  expect(withGoogle).toContain('/auth/google?return=');
  expect(await (await call('/sign-in', { base: 'http://127.0.0.1:8789' })).text()).toContain(
    'action="/auth/dev"'
  );
});
it('answers an expired confirm with a message and a bad token without signing in', async () => {
  const response = await call('/auth/email/confirm', {
    method: 'POST',
    headers: ORIGIN,
    body: new URLSearchParams({ token: 'zz', return: '/' }),
  });
  expect(response.status).toBe(400);
  expect(response.headers.get('Set-Cookie')).toBeNull();
});
it('checks email addresses', () => {
  expect(checkEmail(' Ann@Example.COM ')).toBe('ann@example.com');
  for (const bad of ['', 'ann', 'ann@', 'a b@c.d', 'x'.repeat(250) + '@e.com', null])
    expect(checkEmail(bad)).toBeNull();
});

const confirmGet = (token: string, init: Parameters<typeof call>[1] = {}) =>
  call(`/auth/email/confirm?token=${token}&return=https://bingo.codeoni.com/`, init);
it('shows whose email a link is for and leaves the token usable', async () => {
  const token = await createLoginToken(env.DB, 'whose@example.com', T);
  const response = await confirmGet(token);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain(
    'Sign in to CodeOni as <span class="address">whose@<wbr>example.com?</span>'
  );
  expect(html).toContain(
    'Only continue if this is your email address and you asked for this link.'
  );
  expect(html).not.toContain('will move');
  expect(await peekLoginToken(env.DB, token, T)).toBe('whose@example.com');
  expect(await useLoginToken(env.DB, token, T)).toBe('whose@example.com');
});
it('escapes the address on the confirm page', async () => {
  const token = await createLoginToken(env.DB, '"><script>x</script>@example.com', T);
  const html = await (await confirmGet(token)).text();
  expect(html).not.toContain('<script>');
  expect(html).toContain('&#60;script&#62;');
});
it('answers a used, expired or unknown link with the expired page straight away', async () => {
  const used = await createLoginToken(env.DB, 'usedget@example.com', T);
  await useLoginToken(env.DB, used, T);
  const old = await createLoginToken(env.DB, 'oldget@example.com', T - 16 * 60_000);
  for (const token of [used, old, 'nope']) {
    const response = await confirmGet(token);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('This link has expired');
  }
});
it('mentions moving guest games only when the browser has a guest session', async () => {
  const token = await createLoginToken(env.DB, 'guestline@example.com', T);
  const guest = await createGuest(env.DB, 'G', T);
  const cookie = `__Host-session=${await createSession(env.DB, guest.id, T)}`;
  expect(await (await confirmGet(token, { cookie })).text()).toContain(
    'The games you have played as a guest on this device will move to this account.'
  );
  expect(await (await confirmGet(token)).text()).not.toContain('will move');
});
it('sets no-store on pages', async () => {
  expect((await call('/sign-in')).headers.get('Cache-Control')).toBe('no-store');
});
it('logs only the name of an error with no code', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing: Deps['sendEmail'] = async () => {
    throw new TypeError('bad address leak@example.com');
  };
  expect(await sendMagicLink(env, 'leak@example.com', 'https://l', false, failing)).toBe(false);
  expect(JSON.stringify(error.mock.calls)).toContain('TypeError');
  expect(JSON.stringify(error.mock.calls)).not.toContain('leak@example.com');
});
it('builds the link from the fixed address outside development mode, and the request origin in it', async () => {
  const base = 'https://preview.example.workers.dev';
  await call(
    '/auth/email',
    {
      base,
      method: 'POST',
      headers: { Origin: base, 'CF-Connecting-IP': '10.0.8.1' },
      body: new URLSearchParams({ email: 'origin@example.com' }),
    },
    { sendEmail: sender }
  );
  expect(sent.at(-1)!.text).toContain('https://passport.codeoni.com/auth/email/confirm?token=');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const dev = 'http://127.0.0.1:8789';
  await call('/auth/email', {
    base: dev,
    method: 'POST',
    headers: { Origin: dev, 'CF-Connecting-IP': '10.0.8.2' },
    body: new URLSearchParams({ email: 'origin2@example.com' }),
  });
  expect(log).toHaveBeenCalledWith(expect.stringContaining(`${dev}/auth/email/confirm?token=`));
});
it('counts an IPv6 client by its /64 for magic links', async () => {
  for (let i = 0; i < 10; i++)
    expect((await ask(`v6-${i}@example.com`, `2001:db8:7:1::${i + 1}`)).status).toBe(200);
  expect((await ask('v6-x@example.com', '2001:db8:7:1:ffff::2')).status).toBe(429);
  expect((await ask('v6-y@example.com', '2001:db8:7:2::2')).status).toBe(200);
});
it('keeps the signed-in line when the sign-in page is shown again with a problem', async () => {
  const cookie = await signedInCookie();
  const response = await call('/auth/email', {
    method: 'POST',
    cookie,
    headers: { ...ORIGIN, 'CF-Connecting-IP': '10.0.9.1' },
    body: new URLSearchParams({ email: 'nope' }),
  });
  expect(response.status).toBe(400);
  expect(await response.text()).toContain('Signed in as Full');
});

it('deletes a sign-in link when it is used, so no address stays behind', async () => {
  const token = await createLoginToken(env.DB, 'gone@example.com', T);
  expect(await useLoginToken(env.DB, token, T + 1)).toBe('gone@example.com');
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM login_tokens WHERE email = 'gone@example.com'"
    ).first('n')
  ).toBe(0);
  expect(await useLoginToken(env.DB, token, T + 2)).toBeNull();
});
it('removes expired links for other addresses when a new link is made', async () => {
  await createLoginToken(env.DB, 'stale@example.com', T - 60 * 60_000);
  await createLoginToken(env.DB, 'current@example.com', T);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM login_tokens WHERE email = 'stale@example.com'"
    ).first('n')
  ).toBe(0);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM login_tokens WHERE email = 'current@example.com'"
    ).first('n')
  ).toBe(1);
});
it('does not spend an address allowance when the IP is already over its limit', async () => {
  for (let i = 0; i < 10; i++) await ask(`iplimit-${i}@example.com`, '10.0.20.1');
  expect((await ask('victim@example.com', '10.0.20.1')).status).toBe(429);
  for (let i = 0; i < 3; i++)
    expect((await ask('victim@example.com', `10.0.21.${i + 1}`)).status).toBe(200);
});
