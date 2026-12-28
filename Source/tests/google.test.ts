import { env } from 'cloudflare:workers';
import { expect, it, vi } from 'vitest';
import { base64UrlEncode } from '../shared/ticket-verify';
import { GOOGLE_AUTH, GOOGLE_TOKEN, exchangeGoogleCode, pkceChallenge } from '../worker/google';
import { T, call } from './helpers';

const googleEnv = { ...env, GOOGLE_CLIENT_ID: 'client-1', GOOGLE_CLIENT_SECRET: 'secret-1' };
const idToken = (claims: object) =>
  ['e30', base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims))), 'sig'].join('.');
const fakeGoogle = (claims: object, seen: Request[] = []) =>
  (async (input: RequestInfo, init?: RequestInit) => {
    seen.push(new Request(input, init));
    return Response.json({ id_token: idToken(claims) });
  }) as typeof fetch;
const good = {
  iss: 'https://accounts.google.com',
  aud: 'client-1',
  sub: 'g-77',
  email: 'Gee@Example.com',
  email_verified: true,
  hd: 'example.com',
  name: 'Gee',
  exp: 1_800_000_600,
};
const RETURN = 'https://bingo.codeoni.com/';
const ORIGIN_CLEARED = /^__Host-oauth=; Path=\/; Max-Age=0;/;

// Starts a sign-in and returns what the browser would hold: the state, the challenge and the oauth cookie.
async function start(returnTo = RETURN) {
  const response = await call('/auth/google?return=' + encodeURIComponent(returnTo), {
    env: googleEnv,
  });
  const to = new URL(response.headers.get('Location')!);
  return {
    response,
    state: to.searchParams.get('state')!,
    challenge: to.searchParams.get('code_challenge')!,
    cookie: response.headers.get('Set-Cookie')!.split(';')[0],
  };
}
const back = (
  query: string,
  cookie: string | undefined,
  fetchImpl: typeof fetch = fakeGoogle(good)
) => call('/auth/google/callback?' + query, { env: googleEnv, cookie }, { fetch: fetchImpl });
const clearsOauth = (response: Response) =>
  expect(response.headers.getSetCookie().some((c) => ORIGIN_CLEARED.test(c))).toBe(true);

it('sends the player to Google with PKCE and remembers where to come back to', async () => {
  const { response } = await start();
  expect(response.status).toBe(302);
  const to = new URL(response.headers.get('Location')!);
  expect(to.origin + to.pathname).toBe(GOOGLE_AUTH);
  expect(Object.fromEntries(to.searchParams)).toMatchObject({
    client_id: 'client-1',
    redirect_uri: 'https://passport.codeoni.com/auth/google/callback',
    response_type: 'code',
    scope: 'openid email profile',
    code_challenge_method: 'S256',
  });
  expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-oauth=.+; Max-Age=600;/);
});

it('signs in on the way back and sends the player on', async () => {
  const { state, challenge, cookie } = await start();
  const seen: Request[] = [];
  const response = await back(`code=c1&state=${state}`, cookie, fakeGoogle(good, seen));
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(
    '/choose-username?return=' + encodeURIComponent(RETURN)
  );
  const cookies = response.headers.getSetCookie();
  expect(cookies.some((c) => c.startsWith('__Host-session='))).toBe(true);
  clearsOauth(response);
  expect(seen).toHaveLength(1);
  expect(seen[0].method).toBe('POST');
  expect(seen[0].url).toBe(GOOGLE_TOKEN);
  const form = new URLSearchParams(await seen[0].text());
  expect(form.get('code')).toBe('c1');
  expect(form.get('client_secret')).toBe('secret-1');
  expect(form.get('grant_type')).toBe('authorization_code');
  expect(form.get('redirect_uri')).toBe('https://passport.codeoni.com/auth/google/callback');
  expect(await pkceChallenge(form.get('code_verifier')!)).toBe(challenge);
});

it('refuses a wrong state, a token for another client, an expired one, and an unconfirmed email', async () => {
  const a = await start();
  const wrong = await back(`code=c1&state=${'0'.repeat(64)}`, a.cookie);
  expect(wrong.status).toBe(400);
  clearsOauth(wrong);
  const attempt = async (claims: object) => {
    const s = await start();
    return back(`code=c1&state=${s.state}`, s.cookie, fakeGoogle(claims));
  };
  const other = await attempt({ ...good, aud: 'other' });
  expect(other.status).toBe(502);
  clearsOauth(other);
  expect((await attempt({ ...good, exp: 1_799_999_999 })).status).toBe(502);
  const unverified = await attempt({ ...good, email_verified: false });
  expect(unverified.status).toBe(403);
  clearsOauth(unverified);
  expect(unverified.headers.getSetCookie().some((c) => c.startsWith('__Host-session='))).toBe(
    false
  );
});

it('says Google is not set up when there is no client id', async () =>
  expect((await call('/auth/google')).status).toBe(404));

it('treats a missing, short, odd or non-hex oauth cookie as a stale sign-in', async () => {
  const { state, cookie } = await start();
  for (const bad of [
    undefined,
    '__Host-oauth=' + 'a'.repeat(127),
    '__Host-oauth=' + 'a'.repeat(129),
    '__Host-oauth=' + 'G'.repeat(130),
  ]) {
    const response = await back(`code=c1&state=${state}`, bad);
    expect(response.status).toBe(400);
    clearsOauth(response);
  }
  // Hex whose return part is not UTF-8 is just as stale, and must not throw.
  expect((await back(`code=c1&state=${state}`, cookie.slice(0, 13 + 128) + 'ff')).status).toBe(400);
});

it('only compares a state made of 64 lowercase hex characters', async () => {
  const { state, cookie } = await start();
  expect((await back(`code=c1&state=${state.toUpperCase()}`, cookie)).status).toBe(400);
  expect((await back(`code=c1&state=${state.slice(0, 63)}`, cookie)).status).toBe(400);
  expect((await back(`code=c1`, cookie)).status).toBe(400);
});

it('answers Cancel at Google with the sign-in page, and a missing code with the try-again page', async () => {
  const s = await start();
  const cancelled = await back(`error=access_denied&state=${s.state}`, s.cookie, (() => {
    throw new Error('no call');
  }) as never);
  expect(cancelled.status).toBe(200);
  const html = await cancelled.text();
  expect(html).toContain('Google sign-in was cancelled.');
  expect(html).toContain(`name="return" value="${RETURN}"`);
  clearsOauth(cancelled);
  const forged = await start();
  const wrong = await back(`error=access_denied&state=${'0'.repeat(64)}`, forged.cookie);
  expect(wrong.status).toBe(400);
  expect(await wrong.text()).not.toContain('was cancelled');
  const none = await start();
  const missing = await back(`state=${none.state}`, none.cookie);
  expect(missing.status).toBe(400);
  clearsOauth(missing);
});

it('uses the dev origin for the callback address on a local host', async () => {
  const response = await call('/auth/google', {
    env: { ...googleEnv, DEV_MODE: 'yes' },
    base: 'http://localhost:8787',
  });
  expect(new URL(response.headers.get('Location')!).searchParams.get('redirect_uri')).toBe(
    'http://localhost:8787/auth/google/callback'
  );
  expect(response.headers.get('Set-Cookie')).toMatch(/^dev-oauth=/);
});

it('falls back to /account for a return address that is too long to keep in the cookie', async () => {
  const { state, cookie } = await start(RETURN + '?x=' + 'a'.repeat(1100));
  const response = await back(`code=c1&state=${state}`, cookie);
  expect(response.headers.get('Location')).toBe(
    '/choose-username?return=' + encodeURIComponent('/account')
  );
});

const profileFrom = (reply: () => Response | Promise<Response>) =>
  exchangeGoogleCode(
    { clientId: 'client-1', clientSecret: 's', code: 'c', verifier: 'v', redirectUri: 'r' },
    (async () => reply()) as typeof fetch,
    T
  );

it('returns null, never throws, for a bad token reply', async () => {
  expect(await profileFrom(() => new Response('not json'))).toBeNull();
  expect(
    await profileFrom(() => Response.json({ id_token: idToken(good) }, { status: 400 }))
  ).toBeNull();
  expect(await profileFrom(() => Response.json({}))).toBeNull();
  expect(await profileFrom(() => Response.json({ id_token: 'a.b' }))).toBeNull();
  expect(await profileFrom(() => Response.json({ id_token: 'e30.***.sig' }))).toBeNull();
  expect(await profileFrom(() => Response.json({ id_token: 'e30.bm90LWpzb24.sig' }))).toBeNull();
  expect(await profileFrom(() => Response.json(null))).toBeNull();
  expect(
    await exchangeGoogleCode(
      { clientId: 'client-1', clientSecret: 's', code: 'c', verifier: 'v', redirectUri: 'r' },
      (() => {
        throw new Error('down');
      }) as never,
      T
    )
  ).toBeNull();
  expect(
    await profileFrom(() =>
      Response.json({ id_token: idToken({ ...good, iss: 'https://evil.example' }) })
    )
  ).toBeNull();
});

it('returns null for a token with no sub or no email, and reads the accepted shapes', async () => {
  const reply = (claims: object) => () => Response.json({ id_token: idToken(claims) });
  expect(await profileFrom(reply({ ...good, sub: undefined }))).toBeNull();
  expect(await profileFrom(reply({ ...good, email: undefined }))).toBeNull();
  expect(await profileFrom(reply({ ...good, iss: 'accounts.google.com' }))).toMatchObject({
    subject: 'g-77',
    emailVerified: true,
  });
  expect(
    await profileFrom(reply({ ...good, email_verified: 'true', name: undefined }))
  ).toMatchObject({ emailVerified: true, name: null });
  expect((await profileFrom(reply({ ...good, email_verified: 'yes' })))!.emailVerified).toBe(false);
  expect((await profileFrom(reply({ ...good, email_verified: undefined })))!.emailVerified).toBe(
    false
  );
});

const trustOf = async (claims: object) =>
  (await profileFrom(() => Response.json({ id_token: idToken(claims) })))!.emailTrusted;

it('trusts a google email only for gmail and workspace accounts', async () => {
  const plain = { ...good, hd: undefined };
  expect(await trustOf({ ...plain, email: 'a@gmail.com' })).toBe(true);
  expect(await trustOf({ ...plain, email: 'Someone@GMAIL.com' })).toBe(true);
  expect(await trustOf({ ...plain, email: 'a@example.com', hd: 'example.com' })).toBe(true);
  expect(await trustOf({ ...plain, email: 'a@example.com' })).toBe(false);
  expect(await trustOf({ ...plain, email: 'a@example.com', hd: '' })).toBe(false);
  expect(await trustOf({ ...plain, email: 'a@example.com', hd: 5 })).toBe(false);
  expect(await trustOf({ ...plain, email: 'x@gmail.com.evil.example' })).toBe(false);
  expect(await trustOf({ ...plain, email: 'a@gmail.com', email_verified: false })).toBe(false);
});

it('refuses a verified google email that is neither gmail nor workspace, with no session', async () => {
  const s = await start();
  const response = await back(
    `code=c1&state=${s.state}`,
    s.cookie,
    fakeGoogle({ ...good, hd: undefined })
  );
  expect(response.status).toBe(403);
  expect(await response.text()).toContain('Use the email link instead');
  expect(response.headers.getSetCookie().some((c) => c.startsWith('__Host-session='))).toBe(false);
  clearsOauth(response);
  const g = await start();
  expect(
    (
      await back(
        `code=c1&state=${g.state}`,
        g.cookie,
        fakeGoogle({ ...good, hd: undefined, email: 'gee@gmail.com' })
      )
    ).status
  ).toBe(303);
});

it('never lets the token request follow a redirect, so the secret stays with Google', async () => {
  let init: RequestInit | undefined;
  await exchangeGoogleCode(
    { clientId: 'client-1', clientSecret: 's', code: 'c', verifier: 'v', redirectUri: 'r' },
    (async (_i: unknown, i?: RequestInit) => {
      init = i;
      return new Response('x');
    }) as typeof fetch,
    T
  );
  expect(init?.redirect).toBe('manual');
});

it('clears the oauth cookie and answers 500 when finishing the sign-in throws', async () => {
  const s = await start();
  const broken = {
    ...googleEnv,
    DB: {
      prepare: () => {
        throw new Error('db down');
      },
      batch: () => {
        throw new Error('db down');
      },
    } as never,
  };
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  const response = await call(
    `/auth/google/callback?code=c1&state=${s.state}`,
    { env: broken, cookie: s.cookie },
    { fetch: fakeGoogle(good) }
  );
  expect(response.status).toBe(500);
  clearsOauth(response);
  expect(spy).toHaveBeenCalledWith('google sign-in failed', 'Error');
  vi.restoreAllMocks();
});

it('never logs the code, the verifier, the id token or the secret', async () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
    vi.spyOn(console, m)
  );
  const { state, cookie } = await start();
  await back(`code=c1&state=${state}`, cookie);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
