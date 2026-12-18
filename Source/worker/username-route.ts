// The choose-a-username page and its form.
import type { Env } from './env';
import {
  cookieName,
  formPostAllowed,
  isDevMode,
  readBodyText,
  readCookie,
  safeReturn,
} from './http';
import type { Deps } from './index';
import { chooseUsernamePage, messagePage } from './pages';
import { findSession } from './sessions';
import { setHandle } from './usernames';

const MAX_FORM = 4096;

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

  // Read the form ourselves so its size is capped and a wrong content type is a 400, not a crash.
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
  const returnTo = safeReturn(typeof raw === 'string' ? raw : null, dev);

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
