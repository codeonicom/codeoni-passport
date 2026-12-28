import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { withSlidCookie } from '../worker/index';
import { createSession } from '../worker/sessions';
import { DAY } from '../worker/time';
import { T, call, fullAccount } from './helpers';

const TOKEN = 'a'.repeat(64);
const MAX_AGE = 2_592_000;
const SLID = `__Host-session=${TOKEN}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
const request = new Request('https://passport.codeoni.com/account', {
  headers: { Cookie: `__Host-session=${TOKEN}` },
});
const setting = (...cookies: string[]) => {
  const headers = new Headers();
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return withSlidCookie(request, new Response(null, { headers }), MAX_AGE).headers.getSetCookie();
};

it('re-sends a slid session cookie beside a cookie with another name', () => {
  const others = [
    '__Host-oauth=; Path=/; Max-Age=0',
    'x__Host-session=1; Path=/',
    'note=__Host-session=1; Path=/',
  ];
  expect(setting(...others)).toEqual([...others, SLID]);
  expect(setting()).toEqual([SLID]);
});

it('leaves a response that sets or clears the session cookie alone', () => {
  for (const own of [
    `__Host-session=${'b'.repeat(64)}; Path=/; Max-Age=60`,
    '__Host-session=; Path=/; Max-Age=0',
  ]) {
    expect(setting(own)).toEqual([own]);
    expect(setting('__Host-oauth=; Path=/; Max-Age=0', own)).toHaveLength(2);
  }
});

it('re-sends the slid cookie when Cancel at Google also clears the oauth cookie', async () => {
  const account = await fullAccount();
  const token = await createSession(env.DB, account.id, T - 2 * DAY);
  const googleEnv = { ...env, GOOGLE_CLIENT_ID: 'client-1' };
  const started = await call('/auth/google', { env: googleEnv });
  const state = new URL(started.headers.get('Location')!).searchParams.get('state');
  const oauth = started.headers.get('Set-Cookie')!.split(';')[0];
  const response = await call(`/auth/google/callback?error=access_denied&state=${state}`, {
    env: googleEnv,
    cookie: `${oauth}; __Host-session=${token}`,
  });
  expect(response.headers.getSetCookie()).toEqual([
    expect.stringMatching(/^__Host-oauth=; Path=\/; Max-Age=0;/),
    SLID.replace(TOKEN, token),
  ]);
});
