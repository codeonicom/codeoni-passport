// The choose-a-username page and its form.
import type { Env } from './env';
import { cookieName, formPostAllowed, isDevMode, plain, readCookie, readForm } from './http';
import type { RouteDeps } from './index';
import {
  TO_ACCOUNT,
  chooseUsernamePage,
  messagePage,
  savedHref,
  usernameLockedPage,
} from './pages';
import { findSession } from './sessions';
import { handleLockedUntil, setHandle } from './usernames';

export async function usernameRoute(
  request: Request,
  env: Env,
  deps: RouteDeps
): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  if (url.pathname !== '/choose-username') return plain('Not found.', 404);
  const post = request.method === 'POST';
  if (post && !formPostAllowed(request)) return plain('Forbidden.', 403);

  const form = await readForm(request, url, dev);
  if (!form)
    return messagePage('Bad request', 'That form could not be read.', dev, 400, TO_ACCOUNT);
  const { fields, returnTo } = form;

  const session = await findSession(
    env.DB,
    readCookie(request, cookieName(url, 'session')),
    deps.now(),
    deps.onSlide
  );
  const account = session?.account;
  if (!account || account.kind !== 'full' || account.status !== 'active') {
    return new Response(null, {
      status: 303,
      headers: { Location: `/sign-in?return=${encodeURIComponent(returnTo)}` },
    });
  }
  const current = account.handle;
  const lockedUntil = handleLockedUntil(account, deps.now());
  if (current && lockedUntil !== null)
    return usernameLockedPage(current, lockedUntil, returnTo, dev, post ? 400 : 200);
  if (request.method === 'GET') return chooseUsernamePage({ returnTo, dev, current });
  if (!post) return plain('Not found.', 404);

  const typed = fields!.get('handle');
  const problem = await setHandle(env.DB, account, typed, deps.now());
  if (problem)
    return chooseUsernamePage({ returnTo, dev, current, problem, typed: typed ?? undefined });
  // A first choice goes on to where the person was headed; a change lands on the account page, which says so.
  const location = current ? savedHref('username', returnTo) : returnTo;
  return new Response(null, { status: 303, headers: { Location: location } });
}
