// The choose-a-username page and its form.
import type { Env } from './env';
import { cookieName, formPostAllowed, isDevMode, readCookie, readForm } from './http';
import type { Deps } from './index';
import { chooseUsernamePage, messagePage } from './pages';
import { findSession } from './sessions';
import { setHandle } from './usernames';

export async function usernameRoute(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  if (url.pathname !== '/choose-username')
    return new Response('Not found.', {
      status: 404,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });
  const post = request.method === 'POST';
  if (post && !formPostAllowed(request))
    return new Response('Forbidden.', {
      status: 403,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });

  const form = await readForm(request, url, dev);
  if (!form) return messagePage('Bad request', 'That form could not be read.', dev, 400);
  const { fields, returnTo } = form;

  const session = await findSession(
    env.DB,
    readCookie(request, cookieName(url, 'session')),
    deps.now(),
  );
  const account = session?.account;
  if (!account || account.kind !== 'full' || account.status !== 'active') {
    return new Response(null, {
      status: 303,
      headers: { Location: `/sign-in?return=${encodeURIComponent(returnTo)}` },
    });
  }
  if (request.method === 'GET') return chooseUsernamePage(returnTo, dev);
  if (!post)
    return new Response('Not found.', {
      status: 404,
      headers: { 'X-Content-Type-Options': 'nosniff' },
    });

  const problem = await setHandle(env.DB, account, fields!.get('handle'), deps.now());
  return problem
    ? chooseUsernamePage(returnTo, dev, problem)
    : new Response(null, { status: 303, headers: { Location: returnTo } });
}
