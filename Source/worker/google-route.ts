// Sign in with Google: the redirect out, and the callback that finishes it.
import { TICKET_ISSUER } from '../shared/ticket-verify';
import type { Env } from './env';
import { toHex } from './hash';
import { clearCookie, cookieName, isDevMode, readCookie, safeReturn, setCookie } from './http';
import { exchangeGoogleCode, googleAuthUrl, pkceChallenge } from './google';
import type { RouteDeps } from './index';
import { messagePage, signInHref } from './pages';
import { findSession, newSecret } from './sessions';
import { finishSignIn } from './sign-in';
import { signInPage } from './sign-in-pages';

const HEX64 = /^[0-9a-f]{64}$/;
const OAUTH_SECONDS = 600;
// Keeps the oauth cookie well under the 4,096-byte browser limit; game addresses are short.
const MAX_RETURN = 1000;
const TOO_SLOW = 'Sign-in took too long or was started elsewhere. Please try again.';

// Compared without stopping at the first difference. Both sides must already be 64 hex characters.
function sameSecret(a: string, b: string): boolean {
  if (!HEX64.test(a) || !HEX64.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The cookie is state, verifier, then the return address as hex; null when it is not exactly that.
function readOauthCookie(
  value: string | null,
  dev: boolean
): { state: string; verifier: string; returnTo: string } | null {
  if (value === null || value.length < 128 || value.length % 2 !== 0 || !/^[0-9a-f]+$/.test(value))
    return null;
  const pairs = value.slice(128).match(/../g) ?? [];
  const bytes = Uint8Array.from(pairs, (pair) => parseInt(pair, 16));
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
  return {
    state: value.slice(0, 64),
    verifier: value.slice(64, 128),
    returnTo: safeReturn(text, dev),
  };
}

interface Callback {
  request: Request;
  env: Env;
  deps: RouteDeps;
  url: URL;
  dev: boolean;
}

// The sign-in page again, saying so: pressing Cancel at Google is not a fault.
async function cancelled({ request, env, deps, url, dev }: Callback, returnTo: string) {
  const token = readCookie(request, cookieName(url, 'session'));
  const session = await findSession(env.DB, token, deps.now(), deps.onSlide);
  return signInPage({
    returnTo,
    dev,
    googleEnabled: true,
    current: session?.account ?? null,
    notice: 'Google sign-in was cancelled.',
  });
}

// What becomes of a profile Google has sent back: signed in, or a page saying why not.
async function signInWith(
  { request, env, deps, dev }: Callback,
  profile: Awaited<ReturnType<typeof exchangeGoogleCode>>,
  returnTo: string
): Promise<Response> {
  const again = { href: signInHref(returnTo), label: 'Try again' };
  const signIn = { href: signInHref(returnTo), label: 'Sign in' };
  if (!profile)
    return messagePage(
      'Google sign-in failed',
      'Google did not confirm the sign-in. Please try again.',
      dev,
      502,
      again
    );
  if (!profile.emailVerified)
    return messagePage(
      'Google sign-in failed',
      'Google has not confirmed this email address.',
      dev,
      403,
      signIn
    );
  if (!profile.emailTrusted)
    return messagePage(
      'Use the email link instead',
      'Google cannot confirm that this address still belongs to you. Sign in with a link sent to your email instead.',
      dev,
      403,
      signIn
    );
  try {
    return await finishSignIn(
      request,
      env,
      { provider: 'google', subject: profile.subject, email: profile.email, name: profile.name },
      returnTo,
      deps.now(),
      deps.defer
    );
  } catch (error) {
    // Name only: the error text could carry account details.
    console.error('google sign-in failed', error instanceof Error ? error.name : 'unknown');
    return messagePage('Something went wrong', 'Try again in a moment.', dev, 500, again);
  }
}

export async function googleRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  if (!env.GOOGLE_CLIENT_ID)
    return messagePage(
      'Google sign-in is not set up here',
      'Please use an email link instead.',
      dev,
      404,
      { href: '/sign-in', label: 'Sign in' }
    );
  const redirectUri = `${dev ? url.origin : TICKET_ISSUER}/auth/google/callback`;

  if (url.pathname === '/auth/google') {
    const state = newSecret();
    const verifier = newSecret();
    let returnTo = safeReturn(url.searchParams.get('return'), dev);
    if (returnTo.length > MAX_RETURN) returnTo = '/account';
    const cookie = state + verifier + toHex(new TextEncoder().encode(returnTo));
    return new Response(null, {
      status: 302,
      headers: {
        Location: googleAuthUrl(
          env.GOOGLE_CLIENT_ID,
          redirectUri,
          state,
          await pkceChallenge(verifier)
        ),
        'Set-Cookie': setCookie(url, 'oauth', cookie, OAUTH_SECONDS),
        'Cache-Control': 'no-store',
      },
    });
  }

  // Whatever happens next, the oauth cookie has done its job and goes.
  const done = (response: Response) => {
    response.headers.append('Set-Cookie', clearCookie(url, 'oauth'));
    return response;
  };
  const saved = readOauthCookie(readCookie(request, cookieName(url, 'oauth')), dev);
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  const ours = saved !== null && sameSecret(saved.state, state);
  // `access_denied` means the person pressed Cancel at Google.
  if (ours && url.searchParams.get('error') === 'access_denied')
    return done(await cancelled({ request, env, deps, url, dev }, saved.returnTo));
  if (!ours || url.searchParams.has('error') || code === '') {
    const again = { href: saved ? signInHref(saved.returnTo) : '/sign-in', label: 'Try again' };
    return done(messagePage('Please try again', TOO_SLOW, dev, 400, again));
  }

  const profile = await exchangeGoogleCode(
    {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
      code,
      verifier: saved.verifier,
      redirectUri,
    },
    deps.fetch,
    deps.now()
  );
  return done(await signInWith({ request, env, deps, url, dev }, profile, saved.returnTo));
}
