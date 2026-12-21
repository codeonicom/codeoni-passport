// How a game learns who a browser is: the browser asks, and gets a short-lived signed ticket
// to hand to the game's server. Opening a page never makes an account; starting a game does.
import { type AccountRow, cleanDisplayName, createGuest, setDisplayName } from './accounts';
import type { Env } from './env';
import {
  anyClientOriginAllowed,
  clientFor,
  clientIp,
  cookieName,
  corsHeaders,
  gameOriginAllowed,
  ipLimitKey,
  isDevMode,
  readBodyText,
  readCookie,
  setCookie,
} from './http';
import type { RouteDeps } from './index';
import { sha256Hex } from './hash';
import { LIMITS, hit } from './limits';
import { GUEST_SESSION_DAYS, createSession, findSession } from './sessions';
import { checkSigningKey, signTicket, ticketClaims } from './ticket-sign';

interface TicketReply {
  ticket: string | null;
  expires: number | null;
  account: { id: string; kind: 'guest' | 'full'; name: string; handle: string | null } | null;
}

const json = (
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
  cookie?: string
): Response => {
  const response = Response.json(body, {
    status,
    headers: { ...headers, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
  if (cookie) response.headers.append('Set-Cookie', cookie);
  return response;
};

const MAX_BODY = 4096;

export async function ticketRoute(request: Request, env: Env, deps: RouteDeps): Promise<Response> {
  const url = new URL(request.url);
  const dev = isDevMode(env, url);
  const origin = request.headers.get('Origin');

  if (request.method === 'OPTIONS') {
    return origin !== null && anyClientOriginAllowed(origin, dev)
      ? new Response(null, { status: 204, headers: corsHeaders(origin) })
      : new Response(null, { status: 403, headers: { Vary: 'Origin' } });
  }

  // Judge the origin before reading anything, so a stranger's request costs us nothing.
  const sameOrigin = { Vary: 'Origin' };
  if (origin === null || !anyClientOriginAllowed(origin, dev)) {
    return json({ error: 'This site may not ask for tickets.' }, 403, sameOrigin);
  }

  // A ticket request is a few dozen bytes; the read itself stops at the cap. The audience is not known
  // yet, so a failure here cannot carry CORS headers.
  let text: string | null;
  try {
    text = await readBodyText(request, MAX_BODY);
  } catch {
    return json({ error: 'Bad request.' }, 400, sameOrigin);
  }
  if (text === null) return json({ error: 'Bad request.' }, 400, sameOrigin);
  let body: { aud?: unknown; create?: unknown; name?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Bad request.' }, 400, sameOrigin);
  }
  if (typeof body !== 'object' || body === null || typeof body.aud !== 'string')
    return json({ error: 'Bad request.' }, 400, sameOrigin);
  const audience = body.aud;
  // Only a page on this game's own origin may read the reply; nothing else gets CORS headers.
  if (!gameOriginAllowed(origin, audience, dev))
    return json({ error: 'This site may not ask for tickets.' }, 403, sameOrigin);
  const cors = corsHeaders(origin);

  try {
    return await issue(request, env, deps, url, body, audience, cors);
  } catch (error) {
    // The name only: a message could quote the key, and the request carries cookies.
    console.error('ticket route failed:', error instanceof Error ? error.name : 'unknown error');
    return json({ error: 'Something went wrong. Please try again.' }, 500, cors);
  }
}

async function issue(
  request: Request,
  env: Env,
  deps: RouteDeps,
  url: URL,
  body: { create?: unknown; name?: unknown },
  audience: string,
  cors: Record<string, string>
): Promise<Response> {
  const now = deps.now();
  // A client that does not make guests never creates or renames one, whatever the page sends.
  const makesGuests = clientFor(audience)?.makesGuests === true;
  const create = makesGuests && body.create === true;
  const name = makesGuests ? body.name : undefined;
  // A bad or missing key fails here, before a guest or session is made that no ticket could ever go with.
  if (create || readCookie(request, cookieName(url, 'session')))
    await checkSigningKey(env.TICKET_PRIVATE_KEY, isDevMode(env, url));
  const existing = await findSession(
    env.DB,
    readCookie(request, cookieName(url, 'session')),
    now,
    deps.onSlide
  );
  let account: AccountRow;
  let mergedFrom: string | null;
  let cookie: string | undefined;

  if (existing) {
    account = existing.account;
    mergedFrom = existing.mergedFrom;
    if (account.status === 'banned') return json({ error: 'This account cannot play.' }, 403, cors);
  } else if (create) {
    // Without CF-Connecting-IP (only possible off Cloudflare) all callers share one bucket.
    if (
      !(await hit(
        env.DB,
        `guests:${await sha256Hex(ipLimitKey(clientIp(request)))}`,
        LIMITS.guestsPerIp,
        now
      ))
    ) {
      return json({ error: 'Too many new players from here. Try again later.' }, 429, cors);
    }
    account = await createGuest(env.DB, name, now);
    mergedFrom = null;
    cookie = setCookie(
      url,
      'session',
      await createSession(env.DB, account.id, now, null, true),
      GUEST_SESSION_DAYS * 86_400
    );
  } else {
    return json({ ticket: null, expires: null, account: null } satisfies TicketReply, 200, cors);
  }

  // Every ticket counts, the first one included. Each audience has its own allowance, so asking as one
  // client cannot use up what another needs.
  if (!(await hit(env.DB, `tickets:${audience}:${account.id}`, LIMITS.ticketsPerAccount, now))) {
    return json({ error: 'Too many requests. Try again in a while.' }, 429, cors, cookie);
  }

  // A guest's name is whatever its game last said; a full account keeps the name it chose.
  if (account.kind === 'guest' && typeof name === 'string') {
    const clean = cleanDisplayName(name);
    if (clean !== account.display_name) {
      await setDisplayName(env.DB, account.id, clean);
      account.display_name = clean;
    }
  }

  const claims = ticketClaims(account, audience, now, mergedFrom);
  const reply: TicketReply = {
    ticket: await signTicket(claims, env.TICKET_PRIVATE_KEY),
    expires: claims.exp * 1000,
    account: {
      id: account.id,
      kind: account.kind,
      name: account.display_name,
      handle: account.handle,
    },
  };
  return json(reply, 200, cors, cookie);
}
