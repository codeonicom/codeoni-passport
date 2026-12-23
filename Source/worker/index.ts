import { accountRoute } from './account-route';
import { dailyCleanUp } from './clean-up';
import { emailChangeRoute } from './email-change-route';
import { emailRoute } from './email-route';
import type { MailMessage } from './email';
import { sendWithCloudflare } from './email';
import type { Env } from './env';
import { googleRoute } from './google-route';
import { cookieName, isDevMode, plain, readCookie, setCookie } from './http';
import { messagePage } from './pages';
import { ticketRoute } from './ticket-route';
import { usernameRoute } from './username-route';

// What routes may use from outside; tests swap these for fakes.
export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  sendEmail: (env: Env, message: MailMessage) => Promise<void>;
  /** How long the download waits for Bingo, in milliseconds. Tests shorten it. */
  exportTimeout?: number;
  /** How long the account page waits for Bingo's numbers, in milliseconds. Tests shorten it. */
  statsTimeout?: number;
}

// What a route gets: the shared deps, plus a way to let work finish after the response has gone.
export interface RouteDeps extends Deps {
  defer: (work: Promise<unknown>) => void;
  /** Called when a session was slid, with the cookie's new Max-Age; the handler then re-sends the cookie. */
  onSlide: (maxAgeSeconds: number) => void;
}

type Route = (request: Request, env: Env, deps: RouteDeps) => Promise<Response>;

// One row per method and exact path.
const ROUTES: Record<string, Route> = {
  'OPTIONS /api/ticket': ticketRoute,
  'POST /api/ticket': ticketRoute,
  'GET /choose-username': usernameRoute,
  'POST /choose-username': usernameRoute,
  'GET /sign-in': emailRoute,
  'POST /auth/email': emailRoute,
  'GET /auth/email/confirm': emailRoute,
  'POST /auth/email/confirm': emailRoute,
  'POST /auth/dev': emailRoute,
  'GET /auth/google': googleRoute,
  'GET /auth/google/callback': googleRoute,
  'GET /': accountRoute,
  'GET /account': accountRoute,
  'POST /account/name': accountRoute,
  'POST /account/email': emailChangeRoute,
  'GET /account/email/confirm': emailChangeRoute,
  'POST /account/email/confirm': emailChangeRoute,
  'GET /account/email/undo': emailChangeRoute,
  'POST /account/email/undo': emailChangeRoute,
  'GET /account/data': accountRoute,
  'POST /account/delete': accountRoute,
  'GET /sign-out': accountRoute,
  'POST /sign-out': accountRoute,
  'GET /privacy': accountRoute,
};

// A slid session gets its cookie re-sent so the browser's copy lasts as long as the row. A response that
// already sets a cookie (sign-in, sign-out, deleting the account) is left as it is.
function withSlidCookie(request: Request, response: Response, maxAge: number): Response {
  const url = new URL(request.url);
  const token = readCookie(request, cookieName(url, 'session'));
  if (!token || response.headers.has('Set-Cookie')) return response;
  const out = new Response(response.body, response);
  out.headers.append('Set-Cookie', setCookie(url, 'session', token, maxAge));
  return out;
}

export function makeHandler(deps: Deps): ExportedHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      const path = new URL(request.url).pathname;
      const route = ROUTES[`${request.method} ${path}`];
      if (!route) return plain('Not found.', 404);
      try {
        let slidTo: number | null = null;
        const response = await route(request, env, {
          ...deps,
          defer: (work) => ctx.waitUntil(work),
          onSlide: (maxAge) => (slidTo = maxAge),
        });
        return slidTo === null ? response : withSlidCookie(request, response, slidTo);
      } catch (error) {
        // The name only: a message or stack could hold an address or a token. Routes with their own handling never get here.
        console.error('request failed:', error instanceof Error ? error.name : 'unknown error');
        if (path.startsWith('/api/'))
          return Response.json(
            { error: 'Something went wrong. Please try again.' },
            {
              status: 500,
              headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
            }
          );
        return messagePage(
          'Something went wrong',
          'Something went wrong. Please try again.',
          isDevMode(env, new URL(request.url)),
          500
        );
      }
    },
    // Every day (see wrangler.jsonc). Kept alive until it finishes; it never throws.
    scheduled(_controller, env, ctx) {
      ctx.waitUntil(dailyCleanUp(env, deps.now()));
    },
  };
}

export default makeHandler({
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
  sendEmail: sendWithCloudflare,
});
