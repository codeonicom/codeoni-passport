import { expect, it } from 'vitest';
import {
  clearCookie,
  clientIp,
  cookieName,
  corsHeaders,
  formPostAllowed,
  anyClientOriginAllowed,
  gameOriginAllowed,
  ipLimitKey,
  isDevMode,
  isLocal,
  pageHeaders,
  readBodyText,
  readCookie,
  safeReturn,
  setCookie,
} from '../worker/http';
import { call } from './helpers';

it('takes only CodeOni https addresses as return addresses', () => {
  expect(safeReturn('https://bingo.codeoni.com/r/abc234', false)).toBe(
    'https://bingo.codeoni.com/r/abc234'
  );
  expect(safeReturn('https://codeoni.com/', false)).toBe('https://codeoni.com/');
  for (const bad of [
    'https://codeoni.com.evil.example/',
    '//evil.example',
    'https://evil.example/?a=.codeoni.com',
    'https://x@evil.example',
    'https://x:y@bingo.codeoni.com/',
    'javascript:alert(1)',
    'http://bingo.codeoni.com/',
    'http://127.0.0.1:8788/',
    '',
    null,
  ])
    expect(safeReturn(bad, false)).toBe('/account');
});
it('refuses look-alike hosts and relative paths', () => {
  for (const bad of [
    'https://evilcodeoni.com/',
    'https://notcodeoni.com/',
    'https://codeoni.com.evil.example\\@codeoni.com/',
    'https://evil.example\\.codeoni.com/',
    '/account/other',
    'bingo.codeoni.com',
    ' https://evil.example/',
    'https://evil.example#.codeoni.com',
  ])
    expect(safeReturn(bad, false)).toBe('/account');
});
it('takes local addresses only in development mode', () => {
  expect(safeReturn('http://127.0.0.1:8788/r/abc234', true)).toBe('http://127.0.0.1:8788/r/abc234');
  expect(safeReturn('http://evil.example/', true)).toBe('/account');
  expect(safeReturn('http://x:y@127.0.0.1:8788/', true)).toBe('/account');
});
it('allows only each game its own origin, plus local ones in development', () => {
  expect(gameOriginAllowed('https://bingo.codeoni.com', 'bingo', false)).toBe(true);
  expect(gameOriginAllowed('https://dink.codeoni.com', 'bingo', false)).toBe(false);
  expect(gameOriginAllowed('https://bingo.codeoni.com', 'dink', false)).toBe(false);
  expect(gameOriginAllowed(null, 'bingo', false)).toBe(false);
  expect(gameOriginAllowed('http://127.0.0.1:8788', 'bingo', false)).toBe(false);
  expect(gameOriginAllowed('http://127.0.0.1:8788', 'bingo', true)).toBe(true);
});
it('lets the main site ask as the site audience only, and no game ask as it', () => {
  expect(gameOriginAllowed('https://codeoni.com', 'site', false)).toBe(true);
  expect(gameOriginAllowed('https://codeoni.com', 'bingo', false)).toBe(false);
  expect(gameOriginAllowed('https://bingo.codeoni.com', 'site', false)).toBe(false);
  for (const bad of ['https://www.codeoni.com', 'https://codeoni.com:8443', 'http://codeoni.com'])
    expect(gameOriginAllowed(bad, 'site', false)).toBe(false);
});
it('refuses an unknown audience, in development mode too', () => {
  expect(gameOriginAllowed('http://127.0.0.1:4173', 'dink', true)).toBe(false);
  expect(gameOriginAllowed('http://127.0.0.1:4173', 'site', true)).toBe(true);
  expect(anyClientOriginAllowed('https://codeoni.com', false)).toBe(true);
  expect(anyClientOriginAllowed('https://evil.example', false)).toBe(false);
  expect(anyClientOriginAllowed(null, true)).toBe(false);
});
it('compares whole origins, not prefixes', () => {
  for (const bad of [
    'https://bingo.codeoni.com.evil.example',
    'https://bingo.codeoni.com/',
    'https://bingo.codeoni.com:8443',
    'http://bingo.codeoni.com',
    'null',
    'not a url',
    '',
  ])
    expect(gameOriginAllowed(bad, 'bingo', false)).toBe(false);
  expect(gameOriginAllowed('http://evil.example', 'bingo', true)).toBe(false);
  expect(gameOriginAllowed('https://bingo.codeoni.com', 'constructor', false)).toBe(false);
});
it('recognises local hosts', () => {
  for (const u of ['http://localhost:1/', 'http://127.0.0.1/', 'http://[::1]:8789/'])
    expect(isLocal(new URL(u))).toBe(true);
  for (const u of ['https://codeoni.com/', 'http://localhost.evil.example/'])
    expect(isLocal(new URL(u))).toBe(false);
});
it('is in development mode only when asked and local', () => {
  expect(isDevMode({ DEV_MODE: 'yes' }, new URL('http://127.0.0.1:8789/'))).toBe(true);
  expect(isDevMode({ DEV_MODE: 'yes' }, new URL('https://passport.codeoni.com/'))).toBe(false);
  expect(isDevMode({}, new URL('http://localhost:8789/'))).toBe(false);
});
it('answers cross-origin calls with credentials for that one origin', () => {
  expect(corsHeaders('https://bingo.codeoni.com')).toEqual({
    'Access-Control-Allow-Origin': 'https://bingo.codeoni.com',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  });
});
it('names and flags cookies by scheme', () => {
  const live = new URL('https://passport.codeoni.com/');
  expect(setCookie(live, 'session', 'abc', 34560000)).toBe(
    '__Host-session=abc; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax'
  );
  expect(setCookie(new URL('http://127.0.0.1:8789/'), 'session', 'abc', 10)).toBe(
    'dev-session=abc; Path=/; Max-Age=10; HttpOnly; SameSite=Lax'
  );
  expect(
    readCookie(
      new Request(live, { headers: { Cookie: 'a=1; __Host-session=abc' } }),
      '__Host-session'
    )
  ).toBe('abc');
});
it('names oauth cookies and clears cookies', () => {
  expect(cookieName(new URL('https://passport.codeoni.com/'), 'oauth')).toBe('__Host-oauth');
  expect(cookieName(new URL('http://localhost:8789/'), 'oauth')).toBe('dev-oauth');
  expect(clearCookie(new URL('https://passport.codeoni.com/'), 'session')).toBe(
    '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
  );
});
it('reads a missing or empty cookie as null, and keeps values containing =', () => {
  const live = new URL('https://passport.codeoni.com/');
  expect(readCookie(new Request(live), 'x')).toBeNull();
  expect(readCookie(new Request(live, { headers: { Cookie: 'a=1' } }), 'x')).toBeNull();
  expect(readCookie(new Request(live, { headers: { Cookie: 'x=; y=1' } }), 'x')).toBeNull();
  expect(readCookie(new Request(live, { headers: { Cookie: 'xa=1; x=a=b' } }), 'x')).toBe('a=b');
});
it('accepts a form post only from its own origin', () => {
  const post = (origin: string | null) =>
    new Request('https://passport.codeoni.com/sign-out', {
      method: 'POST',
      headers: origin ? { Origin: origin } : {},
    });
  expect(formPostAllowed(post('https://passport.codeoni.com'))).toBe(true);
  expect(formPostAllowed(post('https://bingo.codeoni.com'))).toBe(false);
  expect(formPostAllowed(post(null))).toBe(false);
  expect(
    formPostAllowed(
      new Request('https://passport.codeoni.com/x', {
        headers: { Origin: 'https://passport.codeoni.com' },
      })
    )
  ).toBe(false);
});
it("accepts the browser's own same-origin form post when Origin is absent or null", () => {
  const own = 'https://passport.codeoni.com';
  const post = (headers: Record<string, string>) =>
    new Request(own + '/sign-out', { method: 'POST', headers });
  expect(formPostAllowed(post({ Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }))).toBe(true);
  expect(formPostAllowed(post({ 'Sec-Fetch-Site': 'same-origin' }))).toBe(true);
  expect(
    formPostAllowed(post({ Origin: 'https://bingo.codeoni.com', 'Sec-Fetch-Site': 'same-origin' }))
  ).toBe(false);
  expect(
    formPostAllowed(post({ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'same-origin' }))
  ).toBe(false);
  for (const site of [undefined, 'same-site', 'cross-site', 'none']) {
    const extra: Record<string, string> = site ? { 'Sec-Fetch-Site': site } : {};
    expect(formPostAllowed(post({ Origin: 'null', ...extra }))).toBe(false);
    expect(formPostAllowed(post(extra))).toBe(false);
  }
  expect(
    formPostAllowed(post({ Origin: 'https://bingo.codeoni.com', 'Sec-Fetch-Site': 'cross-site' }))
  ).toBe(false);
});
it('reads the client address from Cloudflare, else "local"', () => {
  expect(clientIp(new Request('https://a/', { headers: { 'CF-Connecting-IP': '1.2.3.4' } }))).toBe(
    '1.2.3.4'
  );
  expect(clientIp(new Request('https://a/'))).toBe('local');
});
it('refuses a cookie value that is not lowercase hex', () => {
  const live = new URL('https://passport.codeoni.com/');
  expect(() => setCookie(live, 'session', 'abc; Domain=evil.example', 10)).toThrow();
  expect(() => setCookie(live, 'session', '', 10)).toThrow();
});
it('refuses return addresses with a port, or very long ones, unless local in development', () => {
  expect(safeReturn('https://codeoni.com:8443/', false)).toBe('/account');
  expect(safeReturn('https://bingo.codeoni.com:443/x', false)).toBe('https://bingo.codeoni.com/x');
  expect(safeReturn('http://localhost:9999/x', true)).toBe('http://localhost:9999/x');
  expect(safeReturn('https://codeoni.com/' + 'a'.repeat(2048), false)).toBe('/account');
});
it('lets a form send the player back to a game subdomain', () =>
  expect(pageHeaders(false)['Content-Security-Policy']).toContain(
    "form-action 'self' https://codeoni.com https://*.codeoni.com;"
  ));
it('adds local form targets only in development', () => {
  expect(pageHeaders(true)['Content-Security-Policy']).toContain(
    'https://*.codeoni.com http://localhost:* http://127.0.0.1:*;'
  );
  expect(pageHeaders(false)['Content-Security-Policy']).not.toContain('localhost');
  const h = pageHeaders(false);
  expect(h['Content-Type']).toBe('text/html; charset=utf-8');
  expect(h['Referrer-Policy']).toBe('same-origin');
  expect(h['X-Robots-Tag']).toBe('noindex');
  expect(h['X-Content-Type-Options']).toBe('nosniff');
  expect(h['Content-Security-Policy']).toBe(
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://codeoni.com https://*.codeoni.com; frame-ancestors 'none'; base-uri 'none'"
  );
});

const streamOf = (...chunks: Uint8Array[]) =>
  new Request('https://x.test/', {
    method: 'POST',
    body: new ReadableStream({
      start: (c) => {
        for (const k of chunks) c.enqueue(k);
        c.close();
      },
    }),
    duplex: 'half',
  } as RequestInit);

it('reads a body up to the byte cap and decodes it as UTF-8', async () => {
  expect(
    await readBodyText(new Request('https://x.test/', { method: 'POST', body: 'héllo' }), 6)
  ).toBe('héllo');
  expect(await readBodyText(new Request('https://x.test/', { method: 'POST' }), 10)).toBe('');
});
it('stops reading and returns null once a body passes the byte cap, however it announces its size', async () => {
  const chunk = new Uint8Array(1000).fill(97);
  expect(await readBodyText(streamOf(chunk, chunk, chunk), 2500)).toBeNull();
  expect(
    await readBodyText(new Request('https://x.test/', { method: 'POST', body: '😀'.repeat(3) }), 10)
  ).toBeNull();
  expect(
    await readBodyText(
      new Request('https://x.test/', {
        method: 'POST',
        body: 'abc',
        headers: { 'Content-Length': '99999' },
      }),
      2
    )
  ).toBeNull();
});
it('does not pull more of a body than it needs after the cap', async () => {
  let pulled = 0;
  const body = new ReadableStream<Uint8Array>({
    pull: (c) => {
      pulled++;
      c.enqueue(new Uint8Array(1000));
    },
  });
  expect(
    await readBodyText(
      new Request('https://x.test/', { method: 'POST', body, duplex: 'half' } as RequestInit),
      2500
    )
  ).toBeNull();
  expect(pulled).toBeLessThan(10);
});

it('keys an IPv6 client by its /64 and leaves everything else alone', () => {
  expect(ipLimitKey('2001:db8:1:2:3:4:5:6')).toBe(ipLimitKey('2001:db8:1:2::9'));
  expect(ipLimitKey('2001:db8:1:3::9')).not.toBe(ipLimitKey('2001:db8:1:2::9'));
  expect(ipLimitKey('::1')).toBe('0:0:0:0');
  expect(ipLimitKey('203.0.113.7')).toBe('203.0.113.7');
  expect(ipLimitKey('local')).toBe('local');
  expect(ipLimitKey('not an ip:')).toBe('not an ip:');
});

it('answers an unexpected throw with a plain page, logging only the error name', async () => {
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const db = {
      prepare: () => {
        throw new TypeError('secret detail');
      },
    } as unknown as D1Database;
    const response = await call('/account', {
      cookie: `__Host-session=${'a'.repeat(64)}`,
      env: { DB: db },
    });
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('<p>Try again in a moment.</p>');
    expect(logged).toEqual([['request failed:', 'TypeError']]);
  } finally {
    console.error = original;
  }
});
