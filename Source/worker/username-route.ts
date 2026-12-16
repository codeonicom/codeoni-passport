// The choose-a-username page and its form.
import type { Env } from './env';
import { cookieName, formPostAllowed, isDevMode, readCookie, safeReturn } from './http';
import type { Deps } from './index';
import { chooseUsernamePage } from './pages';
import { findSession } from './sessions';
import { setHandle } from './usernames';

export async function usernameRoute(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const post = request.method === 'POST';
  if (post && !formPostAllowed(request)) return new Response('Forbidden.', { status: 403, headers: { 'X-Content-Type-Options': 'nosniff' } });

  const fields = post ? await request.formData() : null;
  const raw = post ? fields!.get('return') : url.searchParams.get('return');
  const returnTo = safeReturn(typeof raw === 'string' ? raw : null, dev);

  const session = await findSession(env.DB, readCookie(request, cookieName(url, 'session')), deps.now());
  const account = session?.account;
  if (!account || account.kind !== 'full' || account.status !== 'active') {
    return new Response(null, { status: 303, headers: { Location: `/sign-in?return=${encodeURIComponent(returnTo)}` } });
  }
  if (!post) return chooseUsernamePage(returnTo, dev);

  const problem = await setHandle(env.DB, account, fields!.get('handle'), deps.now());
  return problem ? chooseUsernamePage(returnTo, dev, problem) : new Response(null, { status: 303, headers: { Location: returnTo } });
}
