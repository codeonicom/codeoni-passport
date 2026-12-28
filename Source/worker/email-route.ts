// Sign in by email link: the sign-in page, asking for a link, confirming it, and the development shortcut.
import { TICKET_ISSUER } from '../shared/ticket-verify';
import { identitiesOf } from './account-view';
import {
  LINK_MINUTES,
  checkEmail,
  createLoginToken,
  peekLoginToken,
  sendMagicLink,
  useLoginToken,
} from './email';
import type { Env } from './env';
import { sha256Hex } from './hash';
import {
  clientIp,
  cookieName,
  formPostAllowed,
  ipLimitKey,
  isDevMode,
  plain,
  readCookie,
  readForm,
} from './http';
import type { RouteDeps } from './index';
import { LIMITS, hit, retryIn } from './limits';
import { TO_ACCOUNT, messagePage, signInHref } from './pages';
import { findSession } from './sessions';
import { finishSignIn } from './sign-in';
import { checkEmailPage, confirmEmailPage, signInPage } from './sign-in-pages';

const EXPIRED = [
  'This link has expired',
  `It was already used, or is more than ${LINK_MINUTES} minutes old. Ask for a new one.`,
] as const;

const expired = (returnTo: string, dev: boolean) =>
  messagePage(...EXPIRED, dev, 400, { label: 'Get a new link', href: signInHref(returnTo) });

interface Context {
  request: Request;
  env: Env;
  deps: RouteDeps;
  url: URL;
  dev: boolean;
  returnTo: string;
}

const currentAccount = async ({ request, env, deps, url }: Context) =>
  (
    await findSession(
      env.DB,
      readCookie(request, cookieName(url, 'session')),
      deps.now(),
      deps.onSlide
    )
  )?.account ?? null;

// The page an emailed link opens: whose link it is, and what continuing would do to this browser.
async function showLink(c: Context): Promise<Response> {
  const { env, deps, url, dev, returnTo } = c;
  const token = url.searchParams.get('token') ?? '';
  const email = await peekLoginToken(env.DB, token, deps.now());
  if (email === null) return expired(returnTo, dev);
  const current = await currentAccount(c);
  const other =
    current?.kind === 'full' && !(await identitiesOf(env.DB, current.id)).emails.includes(email);
  return confirmEmailPage({
    token,
    returnTo,
    email,
    guest: current?.kind === 'guest',
    signedInAs: other ? (current.handle ? `@${current.handle}` : current.display_name) : null,
    dev,
  });
}

// The sign-in form again, with what went wrong. Google is offered as another way only where it is set up.
async function signInAgain(c: Context, problem: string, status: number, typed: string) {
  return signInPage({
    returnTo: c.returnTo,
    dev: c.dev,
    googleEnabled: !!c.env.GOOGLE_CLIENT_ID,
    current: await currentAccount(c),
    problem,
    status,
    typed,
  });
}

const orGoogle = (env: Env) => (env.GOOGLE_CLIENT_ID ? ', or continue with Google' : '');

// Makes the link and sends it. The reply is the same for every valid address, whatever account stands behind it.
async function sendSignInLink(
  c: Context,
  email: string,
  typed: string,
  again: boolean
): Promise<Response> {
  const { request, env, deps, url, dev, returnTo } = c;
  const now = deps.now();
  const tooMany = (limit: { window: number }) =>
    signInAgain(
      c,
      `Too many sign-in emails. Try again ${retryIn(limit)}${orGoogle(env)}.`,
      429,
      typed
    );
  // The IP counts first: someone over their own limit must not use up another person's links for an address.
  const withinHour =
    (await hit(
      env.DB,
      `magic-ip:${await sha256Hex(ipLimitKey(clientIp(request)))}`,
      LIMITS.magicPerIp,
      now
    )) && (await hit(env.DB, `magic-email:${await sha256Hex(email)}`, LIMITS.magicPerEmail, now));
  if (!withinHour) return tooMany(LIMITS.magicPerEmail);
  if (!(await hit(env.DB, 'magic-all', LIMITS.magicPerDay, now)))
    return tooMany(LIMITS.magicPerDay);

  const token = await createLoginToken(env.DB, email, now);
  const link = `${dev ? url.origin : TICKET_ISSUER}/auth/email/confirm?token=${token}&return=${encodeURIComponent(returnTo)}`;
  if (!(await sendMagicLink(env, email, link, dev, deps.sendEmail)))
    return signInAgain(
      c,
      `We could not send the email just now. Try again later${orGoogle(env)}.`,
      503,
      typed
    );
  return checkEmailPage({ email, returnTo, dev, again });
}

export async function emailRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const path = url.pathname;
  const post = request.method === 'POST';
  if (path === '/auth/dev' && !dev) return plain('Not found.', 404);
  if (post && !formPostAllowed(request)) return plain('Forbidden.', 403);

  const form = await readForm(request, url, dev);
  if (!form)
    return messagePage('Bad request', 'That form could not be read.', dev, 400, TO_ACCOUNT);
  const { fields, returnTo } = form;
  const c: Context = { request, env, deps, url, dev, returnTo };

  if (!post && path === '/sign-in')
    return signInPage({
      returnTo,
      dev,
      googleEnabled: !!env.GOOGLE_CLIENT_ID,
      current: await currentAccount(c),
    });
  if (!post) return path === '/auth/email/confirm' ? showLink(c) : plain('Not found.', 404);

  if (path === '/auth/email/confirm') {
    const email = await useLoginToken(env.DB, fields!.get('token') ?? '', deps.now());
    if (email === null) return expired(returnTo, dev);
    // The email comes from the used token, never from the request, so it is proven.
    return finishSignIn(
      request,
      env,
      { provider: 'email', subject: email, email, name: null },
      returnTo,
      deps.now(),
      deps.defer
    );
  }

  if (path !== '/auth/email' && path !== '/auth/dev') return plain('Not found.', 404);
  const typed = fields!.get('email') ?? '';
  const email = checkEmail(typed);
  if (!email) return signInAgain(c, 'That does not look like an email address.', 400, typed);

  if (path === '/auth/dev')
    return finishSignIn(
      request,
      env,
      { provider: 'email', subject: email, email, name: null },
      returnTo,
      deps.now(),
      deps.defer
    );

  return sendSignInLink(c, email, typed, fields!.has('again'));
}
