import { accountRoute } from './account-route';
import { emailRoute } from './email-route';
import type { MailMessage } from './email';
import { sendWithCloudflare } from './email';
import type { Env } from './env';
import { googleRoute } from './google-route';
import { ticketRoute } from './ticket-route';
import { usernameRoute } from './username-route';

// What routes may use from outside; tests swap these for fakes.
export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  sendEmail: (env: Env, message: MailMessage) => Promise<void>;
}

type Route = (request: Request, env: Env, deps: Deps) => Promise<Response>;

// One row per method and exact path; later tasks add rows.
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
    async fetch(request, env) {
      const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
      return route ? route(request, env, deps) : new Response('Not found.', { status: 404, headers: { 'X-Content-Type-Options': 'nosniff' } });
    },
  };
}

export default makeHandler({ fetch: (input, init) => fetch(input, init), now: Date.now, sendEmail: sendWithCloudflare });
