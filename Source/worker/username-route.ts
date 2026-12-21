// The choose-a-username page and its form.
import type { Env } from './env';
import { cookieName, formPostAllowed, isDevMode, plain, readCookie, readForm } from './http';
import type { RouteDeps } from './index';
import { chooseUsernamePage, messagePage } from './pages';
import { findSession } from './sessions';
import { setHandle } from './usernames';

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
  if (!form) return messagePage('Bad request', 'That form could not be read.', dev, 400);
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
  if (request.method === 'GET') return chooseUsernamePage(returnTo, dev);
  if (!post) return plain('Not found.', 404);

  const problem = await setHandle(env.DB, account, fields!.get('handle'), deps.now());
  return problem
    ? chooseUsernamePage(returnTo, dev, problem)
    : new Response(null, { status: 303, headers: { Location: returnTo } });
}
