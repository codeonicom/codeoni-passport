// Sign in by email link: the sign-in page, asking for a link, confirming it, and the development shortcut.
import { TICKET_ISSUER } from '../shared/ticket-verify';
import {
  checkEmail,
  createLoginToken,
  peekLoginToken,
  sendMagicLink,
  useLoginToken,
} from './email';
import type { Env } from './env';
import {
  clientIp,
  cookieName,
  formPostAllowed,
  ipLimitKey,
  isDevMode,
  readBodyText,
  readCookie,
  safeReturn,
} from './http';
import type { RouteDeps } from './index';
import { LIMITS, hit, sha256Hex } from './limits';
import { checkEmailPage, confirmEmailPage, messagePage, signInPage } from './pages';
import { findSession } from './sessions';
import { finishSignIn } from './sign-in';

const MAX_FORM = 4096;
const TOO_MANY = 'Too many sign-in emails. Try again later, or continue with Google.';
const EXPIRED = [
  'This link has expired',
  'It was already used, or is more than 15 minutes old. Ask for a new one.',
] as const;
const NOT_SENT = 'We could not send the email just now. Try again later, or continue with Google.';

export async function emailRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const path = url.pathname;
  const post = request.method === 'POST';
  if (path === '/auth/dev' && !dev)
    return new Response('Not found.', {
      status: 404,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });
  if (post && !formPostAllowed(request))
    return new Response('Forbidden.', {
      status: 403,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });

  // Read the form the same way as the username form: capped, and a wrong content type is a 400.
  let fields: URLSearchParams | null = null;
  if (post) {
    const text = request.headers
      .get('Content-Type')
      ?.startsWith('application/x-www-form-urlencoded')
      ? await readBodyText(request, MAX_FORM)
      : null;
    if (text === null) return messagePage('Bad request', 'That form could not be read.', dev, 400);
    fields = new URLSearchParams(text);
  }
  const raw = post ? fields!.get('return') : url.searchParams.get('return');
  const returnTo = safeReturn(raw, dev);

  const session = () =>
    findSession(env.DB, readCookie(request, cookieName(url, 'session')), deps.now());
  if (!post && path === '/sign-in')
    return signInPage({
      returnTo,
      dev,
      googleEnabled: !!env.GOOGLE_CLIENT_ID,
      current: (await session())?.account ?? null,
    });
  if (!post) {
    if (path !== '/auth/email/confirm')
      return new Response('Not found.', {
        status: 404,
        headers: { 'X-Content-Type-Options': 'nosniff' },
      });
    const token = url.searchParams.get('token') ?? '';
    const email = await peekLoginToken(env.DB, token, deps.now());
    if (email === null) return messagePage(...EXPIRED, dev, 400);
    return confirmEmailPage(
      token,
      returnTo,
      email,
      (await session())?.account.kind === 'guest',
      dev,
    );
  }

  if (path === '/auth/email/confirm') {
    const email = await useLoginToken(env.DB, fields!.get('token') ?? '', deps.now());
    if (email === null) return messagePage(...EXPIRED, dev, 400);
    // The email comes from the used token, never from the request, so it is proven.
    return finishSignIn(
      request,
      env,
      { provider: 'email', subject: email, email, name: null },
      returnTo,
      deps.now(),
      deps.defer,
    );
  }

  if (path !== '/auth/email' && path !== '/auth/dev')
    return new Response('Not found.', {
      status: 404,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });
  const email = checkEmail(fields!.get('email'));
  const again = async (problem: string, status: number) =>
    signInPage({
      returnTo,
      dev,
      googleEnabled: !!env.GOOGLE_CLIENT_ID,
      current: (await session())?.account ?? null,
      problem,
      status,
    });
  if (!email) return again('That does not look like an email address.', 400);

  if (path === '/auth/dev')
    return finishSignIn(
      request,
      env,
      { provider: 'email', subject: email, email, name: null },
      returnTo,
      deps.now(),
      deps.defer,
    );

  const now = deps.now();
  // The IP counts first: someone over their own limit must not use up another person's links for an address.
  const allowed =
    (await hit(
      env.DB,
      `magic-ip:${await sha256Hex(ipLimitKey(clientIp(request)))}`,
      LIMITS.magicPerIp,
      now,
    )) &&
    (await hit(env.DB, `magic-email:${await sha256Hex(email)}`, LIMITS.magicPerEmail, now)) &&
    (await hit(env.DB, 'magic-all', LIMITS.magicPerDay, now));
  if (!allowed) return again(TOO_MANY, 429);

  const token = await createLoginToken(env.DB, email, now);
  const link = `${dev ? url.origin : TICKET_ISSUER}/auth/email/confirm?token=${token}&return=${encodeURIComponent(returnTo)}`;
  if (!(await sendMagicLink(env, email, link, dev, deps.sendEmail))) return again(NOT_SENT, 503);
  return checkEmailPage(dev);
}
