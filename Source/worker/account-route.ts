// The account page and what hangs off it: rename, sign out, download, delete, and the privacy page.
import type { OpenForm } from './account-page';
import { accountView } from './account-view';
import { deleteAccount, exportAccount, setDisplayName, visibleName } from './accounts';
import type { Env } from './env';
import {
  clearCookie,
  cookieName,
  formPostAllowed,
  isDevMode,
  isPageRequest,
  plain,
  readCookie,
  readForm,
} from './http';
import type { RouteDeps } from './index';
import { deliverNotices } from './notices';
import {
  TO_ACCOUNT,
  accountHref,
  deletedPage,
  guestSignOutPage,
  messagePage,
  savedHref,
  signInHref,
  signOutPage,
} from './pages';
import { privacyPage } from './privacy-page';
import { endSession, findSession } from './sessions';

const EXPORT_TIMEOUT = 8000;

// The games live in Bingo. A download must be whole or not given, so any failure, absence or delay is a refusal.
// First this account's own waiting merges go to Bingo (without them a merged guest's games would be missing), then the
// export is asked for, all inside one time limit. Other accounts' notices are not touched here.
async function gamesOf(env: Env, id: string, timeout: number): Promise<unknown[] | null> {
  const bingo = env.BINGO;
  if (!bingo) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const games = await Promise.race([
      (async () => {
        const { results } = await env.DB.prepare(
          "SELECT id, account_id FROM game_notices WHERE kind = 'merge' AND to_id = ? ORDER BY id"
        )
          .bind(id)
          .all<{ id: number; account_id: string }>();
        for (const notice of results) {
          await bingo.mergeAccount(notice.account_id, id);
          await env.DB.prepare('DELETE FROM game_notices WHERE id = ?').bind(notice.id).run();
        }
        const left = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM game_notices WHERE kind = 'merge' AND to_id = ?"
        )
          .bind(id)
          .first<number>('n');
        if (left) throw new Error('merge waiting');
        return bingo.exportAccount(id);
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeout);
      }),
    ]);
    return Array.isArray(games) ? games : null;
  } catch (error) {
    console.error('games not exported', error instanceof Error ? error.name : 'unknown');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const see = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: cookie ? { Location: location, 'Set-Cookie': cookie } : { Location: location },
  });

const deleteRefused = (dev: boolean) =>
  messagePage('Sign in first', 'Only a signed-in account can be deleted.', dev, 403, {
    href: '/sign-in',
    label: 'Sign in',
  });

// The whole of one account's data as a file, or a page saying why not yet.
async function download(env: Env, id: string, deps: RouteDeps, returnTo: string, dev: boolean) {
  const games = await gamesOf(env, id, deps.exportTimeout ?? EXPORT_TIMEOUT);
  if (!games)
    return messagePage(
      'Try again in a minute',
      'We could not gather your games just now, so the download would be incomplete. Please try again in a minute.',
      dev,
      503,
      { href: accountHref(returnTo), label: TO_ACCOUNT.label }
    );
  const data = { ...(await exportAccount(env.DB, id, deps.now())), games };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="codeoni-account.json"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const nameRefused = (dev: boolean) =>
  messagePage('Not allowed', 'This account cannot change its name.', dev, 403, TO_ACCOUNT);

// The page before signing out. A guest is told what goes with it.
async function askToSignOut(
  env: Env,
  deps: RouteDeps,
  token: string | null,
  returnTo: string,
  dev: boolean
) {
  const current = await findSession(env.DB, token, deps.now(), deps.onSlide);
  return current?.account.kind === 'guest'
    ? guestSignOutPage(returnTo, dev)
    : signOutPage(returnTo, dev);
}

export async function accountRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const path = url.pathname;
  const post = request.method === 'POST';
  if (post && !formPostAllowed(request)) return plain('Forbidden.', 403);

  if (path === '/') return see('/account');
  if (path === '/privacy') return privacyPage(dev);

  const form = await readForm(request, url, dev);
  if (!form)
    return messagePage('Bad request', 'That form could not be read.', dev, 400, TO_ACCOUNT);
  const { fields, returnTo } = form;
  const token = readCookie(request, cookieName(url, 'session'));
  const leave = () => see(returnTo, clearCookie(url, 'session'));

  // Signing out needs no account: it only ends whatever session this browser holds.
  if (path === '/sign-out') {
    if (!post) return askToSignOut(env, deps, token, returnTo, dev);
    await endSession(env.DB, token);
    return leave();
  }

  const session = await findSession(env.DB, token, deps.now(), deps.onSlide);
  const account = session?.account;
  // The download is a file, not a page: a browser with nobody signed in is sent to sign in, anything else is refused.
  if (!account && path === '/account/data')
    return isPageRequest(request) ? see(signInHref(returnTo)) : plain('Forbidden.', 403);
  if (!account && path === '/account/delete') return deleteRefused(dev);
  if (!account) return see(signInHref(returnTo));
  // A form is shown only when its link was followed, or when it is the one a problem is about.
  const asked = url.searchParams.get('open');
  const askedFor: OpenForm | undefined =
    asked === 'name' || asked === 'email' || asked === 'delete' ? asked : undefined;
  const done = post ? null : url.searchParams.get('saved');
  const view = (problem?: string, open = askedFor) =>
    accountView({
      env,
      account,
      returnTo,
      tab: url.searchParams.get('tab'),
      statsTimeout: deps.statsTimeout,
      dev,
      problem,
      open,
      saved: done === 'name' || done === 'email' || done === 'username' ? done : undefined,
    });
  // Banned accounts keep their own page, their data and the right to leave; they just cannot change what others see.
  const full = account.kind === 'full';

  if (path === '/account') return view();

  if (path === '/account/name') {
    if (!full || account.status !== 'active') return nameRefused(dev);
    const name = fields!.get('name');
    if (!visibleName(name)) return view('Type a name.', 'name');
    await setDisplayName(env.DB, account.id, name);
    // The name form is on the overview, so that is where the person lands, whichever tab they came from. `saved`
    // has the page say so.
    return see(savedHref('name', returnTo));
  }

  if (!full) return path === '/account/delete' ? deleteRefused(dev) : plain('Forbidden.', 403);

  if (path === '/account/data') return download(env, account.id, deps, returnTo, dev);

  if (path !== '/account/delete') return plain('Not found.', 404);
  if ((fields!.get('confirm') ?? '').trim().toLowerCase() !== 'delete')
    return view('Type the word delete to confirm.', 'delete');
  await deleteAccount(env.DB, account.id, deps.now());
  // After the reply: Bingo being slow or down must not hold the person up. The notice is already saved and waits for the next try.
  deps.defer(deliverNotices(env));
  const response = deletedPage(dev);
  response.headers.append('Set-Cookie', clearCookie(url, 'session'));
  return response;
}
