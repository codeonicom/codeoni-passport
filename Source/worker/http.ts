// Pure helpers for addresses, cookies and page headers. Everything that decides where a
// sign-in may be sent lives here, so it is small and tested on its own.
import type { Env } from './env';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export function isLocal(url: URL): boolean {
  return LOCAL_HOSTS.includes(url.hostname);
}

// Development mode needs both the flag and a local host, so a stray flag can never switch it on live.
export function isDevMode(env: Pick<Env, 'DEV_MODE'>, url: URL): boolean {
  return env.DEV_MODE === 'yes' && isLocal(url);
}

// A client is a site that may ask for tickets under its own audience name. `origins` are whole origins;
// `makesGuests` says whether it may start a guest account or rename one (a game does, the main site never).
export interface Client {
  readonly origins: readonly string[];
  readonly makesGuests: boolean;
}

export const CLIENTS: Readonly<Record<string, Client>> = {
  bingo: { origins: ['https://bingo.codeoni.com'], makesGuests: true },
  site: { origins: ['https://codeoni.com'], makesGuests: false },
};

// Only an own property counts, so names such as "constructor" are not clients.
export function clientFor(audience: string): Client | null {
  return Object.hasOwn(CLIENTS, audience) ? CLIENTS[audience] : null;
}

function parse(input: string | null): URL | null {
  if (!input) return null;
  try {
    return new URL(input);
  } catch {
    return null;
  }
}

// Whole-origin comparison: the browser's Origin header is serialised, so a plain match is exact.
// An unknown audience is refused, in development mode too.
export function gameOriginAllowed(origin: string | null, audience: string, dev: boolean): boolean {
  const client = clientFor(audience);
  if (!origin || !client) return false;
  if (client.origins.includes(origin)) return true;
  if (!dev) return false;
  const url = parse(origin);
  return url !== null && url.protocol === 'http:' && isLocal(url) && url.origin === origin;
}

// Whether this origin may ask for any client's tickets: the check that runs before the body is read.
export function anyClientOriginAllowed(origin: string | null, dev: boolean): boolean {
  return Object.keys(CLIENTS).some((audience) => gameOriginAllowed(origin, audience, dev));
}

// How long a browser may remember the answer to a preflight request.
const PREFLIGHT_CACHE_SECONDS = '600';

export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': PREFLIGHT_CACHE_SECONDS,
    Vary: 'Origin',
  };
}

const FALLBACK_RETURN = '/account';
const MAX_RETURN_LENGTH = 2048;

// A return address is where we send a signed-in player, so it must stay on CodeOni. We parse it
// and judge the parsed parts; the value we hand back is the parsed form, never the raw input.
export function safeReturn(input: string | null, dev: boolean): string {
  if (input !== null && input.length > MAX_RETURN_LENGTH) return FALLBACK_RETURN;
  const url = parse(input);
  if (!url || url.username || url.password) return FALLBACK_RETURN;
  const live =
    url.protocol === 'https:' &&
    url.port === '' &&
    (url.hostname === 'codeoni.com' || url.hostname.endsWith('.codeoni.com'));
  const local = dev && url.protocol === 'http:' && isLocal(url);
  return live || local ? url.href : FALLBACK_RETURN;
}

type CookieBase = 'session' | 'oauth';

// __Host- needs https; local http uses a plain prefix.
export function cookieName(url: URL, base: CookieBase): string {
  return url.protocol === 'https:' ? `__Host-${base}` : `dev-${base}`;
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim() || null;
  }
  return null;
}

function cookie(url: URL, base: CookieBase, value: string, maxAgeSeconds: number): string {
  const secure = url.protocol === 'https:' ? ' Secure;' : '';
  return `${cookieName(url, base)}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly;${secure} SameSite=Lax`;
}

// Values are always hex made by this service; refusing anything else stops attribute injection via ';'.
export function setCookie(
  url: URL,
  base: CookieBase,
  value: string,
  maxAgeSeconds: number
): string {
  if (!/^[0-9a-f]+$/.test(value)) throw new Error('cookie value must be lowercase hex');
  return cookie(url, base, value, maxAgeSeconds);
}

export function clearCookie(url: URL, base: CookieBase): string {
  return cookie(url, base, '', 0);
}

// Sibling subdomains are same-site, so SameSite=Lax alone does not stop them posting here.
// The Origin must be this site. A browser may send no Origin, or the literal "null", on a form post that is
// still same-origin (it does under a no-referrer policy); Sec-Fetch-Site is set by the browser itself and
// cannot be set or forged by a page, so "same-origin" there stands in for the Origin. Any other Origin is
// refused whatever Sec-Fetch-Site says.
export function formPostAllowed(request: Request): boolean {
  if (request.method !== 'POST') return false;
  const origin = request.headers.get('Origin');
  if (origin === new URL(request.url).origin) return true;
  return (
    (origin === null || origin === 'null') &&
    request.headers.get('Sec-Fetch-Site') === 'same-origin'
  );
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'local';
}

// One person can hold a whole /64 of IPv6 addresses, so limits count that block, not the single address.
// IPv4 and anything that does not parse as IPv6 is returned unchanged.
export function ipLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip;
  const halves = ip.split('::');
  if (halves.length > 2) return ip;
  const groups = (part: string) => (part === '' ? [] : part.split(':'));
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return ip;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (!all.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return ip;
  return all
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':');
}

// A bare text reply for a refusal that needs no page.
export function plain(text: string, status: number): Response {
  return new Response(text, { status, headers: { 'X-Content-Type-Options': 'nosniff' } });
}

export function pageHeaders(dev: boolean): Record<string, string> {
  const local = dev ? ' http://localhost:* http://127.0.0.1:*' : '';
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://codeoni.com https://*.codeoni.com${local}; frame-ancestors 'none'; base-uri 'none'`,
    // A magic-link page must not leak its token in a Referer header: same-origin sends no referrer to any other
    // site. Do not use no-referrer: browsers then send "Origin: null" on this site's own form posts, which
    // would make every form fail the origin check.
    'Referrer-Policy': 'same-origin',
    // Every page is for one person (a link's address, a signed-in line), so nothing may keep a copy.
    'Cache-Control': 'no-store',
    // For the same reason no page belongs in a search engine, and each return address would be listed as its own page.
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
  };
}

// A browser opening a page, as against a call from a script or a game.
export function isPageRequest(request: Request): boolean {
  return (
    request.method === 'GET' &&
    !new URL(request.url).pathname.startsWith('/api/') &&
    (request.headers.get('Accept') ?? '').includes('text/html')
  );
}

// Reads a request body but never holds more than maxBytes: a length header can be missing, chunked or false,
// so the count is kept on the bytes actually read. Returns null when the body is over the cap.
export async function readBodyText(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get('Content-Length') ?? 0) > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

const MAX_FORM = 4096;

// The fields of a posted form and the return address that goes with them. A GET has no fields, so its
// return address comes from the query string. Null when a POST is not a urlencoded form or is over the cap.
export async function readForm(
  request: Request,
  url: URL,
  dev: boolean
): Promise<{ fields: URLSearchParams | null; returnTo: string } | null> {
  const post = request.method === 'POST';
  let fields: URLSearchParams | null = null;
  if (post) {
    const text = request.headers
      .get('Content-Type')
      ?.startsWith('application/x-www-form-urlencoded')
      ? await readBodyText(request, MAX_FORM)
      : null;
    if (text === null) return null;
    fields = new URLSearchParams(text);
  }
  const raw = post ? fields!.get('return') : url.searchParams.get('return');
  return { fields, returnTo: safeReturn(raw, dev) };
}
