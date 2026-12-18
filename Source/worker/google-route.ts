// Sign in with Google: the redirect out, and the callback that finishes it.
import { TICKET_ISSUER } from '../shared/ticket-verify';
import type { Env } from './env';
import { clearCookie, cookieName, isDevMode, readCookie, safeReturn, setCookie } from './http';
import { exchangeGoogleCode, googleAuthUrl, pkceChallenge } from './google';
import type { RouteDeps } from './index';
import { messagePage } from './pages';
import { newSecret } from './sessions';
import { finishSignIn } from './sign-in';

const HEX64 = /^[0-9a-f]{64}$/;
const OAUTH_SECONDS = 600;
// Keeps the oauth cookie well under the 4,096-byte browser limit; game addresses are short.
const MAX_RETURN = 1000;
const TOO_SLOW = 'Sign-in took too long or was started elsewhere. Please try again.';

const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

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
  dev: boolean,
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

export async function googleRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  if (!env.GOOGLE_CLIENT_ID)
    return messagePage(
      'Google sign-in is not set up here',
      'Please use an email link instead.',
      dev,
      404,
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
          await pkceChallenge(verifier),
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
  // `error` means the person pressed Cancel at Google.
  if (!saved || !sameSecret(saved.state, state) || url.searchParams.has('error') || code === '')
    return done(messagePage('Please try again', TOO_SLOW, dev, 400));

  const profile = await exchangeGoogleCode(
    {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
      code,
      verifier: saved.verifier,
      redirectUri,
    },
    deps.fetch,
    deps.now(),
  );
  if (!profile)
    return done(
      messagePage(
        'Google sign-in failed',
        'Google did not confirm the sign-in. Please try again.',
        dev,
        502,
      ),
    );
  if (!profile.emailVerified)
    return done(
      messagePage(
        'Google sign-in failed',
        'Google has not confirmed this email address.',
        dev,
        403,
      ),
    );
  if (!profile.emailTrusted) {
    return done(
      messagePage(
        'Use the email link instead',
        'Google cannot confirm that this address still belongs to you. Sign in with a link sent to your email instead.',
        dev,
        403,
      ),
    );
  }
  try {
    return done(
      await finishSignIn(
        request,
        env,
        { provider: 'google', subject: profile.subject, email: profile.email, name: profile.name },
        saved.returnTo,
        deps.now(),
        deps.defer,
      ),
    );
  } catch (error) {
    // Name only: the error text could carry account details.
    console.error('google sign-in failed', error instanceof Error ? error.name : 'unknown');
    return done(
      messagePage('Something went wrong', 'Something went wrong. Please try again.', dev, 500),
    );
  }
}
