import { accountRoute } from './account-route';
import { dailyCleanUp } from './clean-up';
import { emailRoute } from './email-route';
import type { MailMessage } from './email';
import { sendWithCloudflare } from './email';
import type { Env } from './env';
import { googleRoute } from './google-route';
import { isDevMode, plain } from './http';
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
  'GET /account/data': accountRoute,
  'POST /account/delete': accountRoute,
  'GET /sign-out': accountRoute,
  'POST /sign-out': accountRoute,
  'GET /privacy': accountRoute,
};

export function makeHandler(deps: Deps): ExportedHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      const path = new URL(request.url).pathname;
      const route = ROUTES[`${request.method} ${path}`];
      if (!route) return plain('Not found.', 404);
      try {
        return await route(request, env, { ...deps, defer: (work) => ctx.waitUntil(work) });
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
