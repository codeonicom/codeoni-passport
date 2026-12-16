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

export const GAME_ORIGINS: Record<string, readonly string[]> = { bingo: ['https://bingo.codeoni.com'] };

function parse(input: string | null): URL | null {
  if (!input) return null;
  try {
    return new URL(input);
  } catch {
    return null;
  }
}

// Whole-origin comparison: the browser's Origin header is serialised, so a plain match is exact.
export function gameOriginAllowed(origin: string | null, audience: string, dev: boolean): boolean {
  if (!origin) return false;
  if (Object.hasOwn(GAME_ORIGINS, audience) && GAME_ORIGINS[audience].includes(origin)) return true;
  if (!dev) return false;
  const url = parse(origin);
  return url !== null && url.protocol === 'http:' && isLocal(url) && url.origin === origin;
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

const FALLBACK_RETURN = '/account';

// A return address is where we send a signed-in player, so it must stay on CodeOni. We parse it
// and judge the parsed parts; the value we hand back is the parsed form, never the raw input.
export function safeReturn(input: string | null, dev: boolean): string {
  const url = parse(input);
  if (!url || url.username || url.password) return FALLBACK_RETURN;
  const live = url.protocol === 'https:' && (url.hostname === 'codeoni.com' || url.hostname.endsWith('.codeoni.com'));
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
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function setCookie(url: URL, base: CookieBase, value: string, maxAgeSeconds: number): string {
  const secure = url.protocol === 'https:' ? ' Secure;' : '';
  return `${cookieName(url, base)}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly;${secure} SameSite=Lax`;
}

export function clearCookie(url: URL, base: CookieBase): string {
  return setCookie(url, base, '', 0);
}

// Sibling subdomains are same-site, so SameSite=Lax alone does not stop them posting here.
export function formPostAllowed(request: Request): boolean {
  return request.method === 'POST' && request.headers.get('Origin') === new URL(request.url).origin;
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'local';
}

export function pageHeaders(dev: boolean): Record<string, string> {
  const local = dev ? ' http://localhost:* http://127.0.0.1:*' : '';
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://codeoni.com https://*.codeoni.com${local}; frame-ancestors 'none'; base-uri 'none'`,
    // A magic-link page must not leak its token in a Referer header.
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
}
