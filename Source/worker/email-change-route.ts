// Changing the email address: asking from the account page, confirming from the new address, and undoing from
// the old one.
import { TICKET_ISSUER } from '../shared/ticket-verify';
import { identitiesOf, accountView } from './account-view';
import type { AccountRow } from './accounts';
import {
  EMAIL_UNDO_DAYS,
  LINK_MINUTES,
  checkEmail,
  sendEmailChangeNotice,
  sendEmailConfirm,
} from './email';
import {
  canChangeEmail,
  confirmChange,
  createChange,
  dropChange,
  peekChange,
  peekUndo,
  undoChange,
} from './email-change';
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
import { TO_ACCOUNT, accountHref, messagePage, savedHref, signInHref } from './pages';
import { type Session, findSession } from './sessions';
import { confirmEmailChangePage, undoEmailChangePage } from './sign-in-pages';

interface Context {
  request: Request;
  env: Env;
  deps: RouteDeps;
  url: URL;
  dev: boolean;
  returnTo: string;
  session: Session | null;
}

const linkBase = ({ dev, url }: Context) => (dev ? url.origin : TICKET_ISSUER);

const expired = (dev: boolean) =>
  messagePage(
    'This link has expired',
    `It was already used, or is more than ${LINK_MINUTES} minutes old. Ask for a new one from your account page.`,
    dev,
    400,
    TO_ACCOUNT
  );
const undoExpired = (dev: boolean) =>
  messagePage(
    'This link has expired',
    `It was already used, or is more than ${EMAIL_UNDO_DAYS} days old.`,
    dev,
    400,
    TO_ACCOUNT
  );

// The limits, the IP before the address for the same reason as for sign-in links. A sign-in link and a
// confirm link to one address share its allowance.
async function fullLimit(
  c: Context,
  accountId: string,
  email: string
): Promise<{ window: number } | null> {
  const { DB } = c.env;
  const now = c.deps.now();
  const withinHour =
    (await hit(DB, `email-change:${accountId}`, LIMITS.emailChangePerAccount, now)) &&
    (await hit(
      DB,
      `magic-ip:${await sha256Hex(ipLimitKey(clientIp(c.request)))}`,
      LIMITS.magicPerIp,
      now
    )) &&
    (await hit(DB, `magic-email:${await sha256Hex(email)}`, LIMITS.magicPerEmail, now));
  if (!withinHour) return LIMITS.emailChangePerAccount;
  return (await hit(DB, 'magic-all', LIMITS.magicPerDay, now)) ? null : LIMITS.magicPerDay;
}

async function askForChange(c: Context, account: AccountRow, input: unknown): Promise<Response> {
  const { env, deps, dev, returnTo } = c;
  const { providers, emails } = await identitiesOf(env.DB, account.id);
  if (!canChangeEmail(providers, emails))
    return messagePage(
      'Email cannot be changed here',
      providers.includes('email')
        ? 'This account has more than one address.'
        : 'This account signs in with Google only, so its address comes from Google.',
      dev,
      403,
      TO_ACCOUNT
    );
  const typed = typeof input === 'string' ? input : '';
  const again = (problem: string, status?: number) =>
    accountView({
      env,
      account,
      returnTo,
      tab: null,
      statsTimeout: deps.statsTimeout,
      dev,
      problem,
      status,
      open: 'email',
      typed,
    });
  const email = checkEmail(input);
  if (!email) return again('That does not look like an email address.');
  if (email === emails[0]) return again('That is already your email address.');
  const limit = await fullLimit(c, account.id, email);
  if (limit) return again(`Too many email changes. Try again ${retryIn(limit)}.`, 429);

  const token = await createChange(env.DB, account.id, emails[0], email, deps.now());
  if (token !== null) {
    const link = `${linkBase(c)}/account/email/confirm?token=${token}`;
    if (!(await sendEmailConfirm(env, email, link, dev, deps.sendEmail))) {
      await dropChange(env.DB, token);
      return again('We could not send the email just now. Try again later.', 503);
    }
  }
  // One reply whether or not the address is another account's, so it never tells which addresses have one.
  return messagePage(
    'Check your new address',
    `If that address can be used, a link is on its way to it. Open it in this browser. It works once, within ${LINK_MINUTES} minutes. Nothing changes until you confirm.`,
    dev,
    200,
    { href: accountHref(returnTo), label: TO_ACCOUNT.label }
  );
}

// Both the confirm page and its button need the session of the account that asked: the link alone, in the
// wrong hands (a mistyped address), must change nothing.
async function confirm(c: Context, token: string): Promise<Response> {
  const { env, deps, dev, session } = c;
  const change = await peekChange(env.DB, token, deps.now());
  if (!change) return expired(dev);
  if (session?.account.id !== change.account_id)
    // The way to sign in leads to the account page only: the change's token goes nowhere from here.
    return messagePage(
      'Sign in first',
      `Sign in to the account that asked for this change, then open the link in the email again. It still works until ${LINK_MINUTES} minutes after the change was asked for.`,
      dev,
      403,
      { href: signInHref('/account'), label: 'Sign in' }
    );
  if (session.account.status !== 'active')
    return messagePage(
      'Not allowed',
      'This account cannot change its email.',
      dev,
      403,
      TO_ACCOUNT
    );
  if (c.request.method !== 'POST')
    return confirmEmailChangePage(token, change.new_email, c.returnTo, dev);

  const result = await confirmChange(env.DB, token, change, session.tokenHash, deps.now());
  if (result === 'gone') return expired(dev);
  if (result === 'taken')
    return messagePage(
      'That address cannot be used',
      'It already signs in to another account. Your email has not changed.',
      dev,
      409,
      TO_ACCOUNT
    );
  // A notice that cannot be sent is logged and does not take the change back.
  const link = `${linkBase(c)}/account/email/undo?token=${result.undoToken}`;
  await sendEmailChangeNotice(env, change.old_email, change.new_email, link, dev, deps.sendEmail);
  return new Response(null, {
    status: 303,
    headers: { Location: savedHref('email', c.returnTo) },
  });
}

// No session is asked for: the owner of the old address may be locked out, and the link is the proof.
async function undo(c: Context, token: string): Promise<Response> {
  const { env, deps, dev } = c;
  const change = await peekUndo(env.DB, token, deps.now());
  if (!change) return undoExpired(dev);
  if (c.request.method !== 'POST') return undoEmailChangePage(token, change.old_email, dev);

  const result = await undoChange(env.DB, token, change, deps.now());
  if (result === 'gone') return undoExpired(dev);
  if (result === 'taken')
    return messagePage(
      'That address cannot be put back yet',
      'It now signs in to another account. Delete that account from its account page, then open this link again.',
      dev,
      409,
      { href: '/sign-in', label: 'Sign in' }
    );
  return messagePage(
    'Your email is back',
    `The account signs in with ${change.old_email} again. Every browser was signed out. Sign in with a link to that address.`,
    dev,
    200,
    { href: '/sign-in', label: 'Sign in' }
  );
}

export async function emailChangeRoute(
  request: Request,
  env: Env,
  deps: RouteDeps
): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const path = url.pathname;
  const post = request.method === 'POST';
  if (post && !formPostAllowed(request)) return plain('Forbidden.', 403);

  const form = await readForm(request, url, dev);
  if (!form)
    return messagePage('Bad request', 'That form could not be read.', dev, 400, TO_ACCOUNT);
  const { fields, returnTo } = form;
  const token = (post ? fields!.get('token') : url.searchParams.get('token')) ?? '';
  const context = { request, env, deps, url, dev, returnTo, session: null };

  if (path === '/account/email/undo') return undo(context, token);
  const session = await findSession(
    env.DB,
    readCookie(request, cookieName(url, 'session')),
    deps.now(),
    deps.onSlide
  );
  if (path === '/account/email/confirm') return confirm({ ...context, session }, token);

  if (!session)
    return new Response(null, {
      status: 303,
      headers: { Location: `/sign-in?return=${encodeURIComponent(returnTo)}` },
    });
  const { account } = session;
  if (account.kind !== 'full' || account.status !== 'active')
    return messagePage(
      'Not allowed',
      'This account cannot change its email.',
      dev,
      403,
      TO_ACCOUNT
    );
  return askForChange({ ...context, session }, account, fields!.get('email'));
}
