import { env } from 'cloudflare:workers';
import { type Deps, makeHandler } from '../worker/index';

// The tests' clock; every test file uses it.
export const T = 1_800_000_000_000;

// Runs a request through the real router with the test database. The default fetch throws,
// so a test that reaches the network without injecting one fails loudly.
export function call(path: string, init: RequestInit & { cookie?: string; base?: string; env?: Partial<typeof env> } = {}, deps: Partial<Deps> = {}): Promise<Response> {
  const { cookie, base = 'https://accounts.codeoni.com', env: envOverride, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (cookie) headers.set('Cookie', cookie);
  const handler = makeHandler({
    fetch: () => {
      throw new Error('unexpected network call');
    },
    now: () => T,
    ...deps,
  });
  return handler.fetch!(new Request(new URL(path, base), { ...rest, headers }) as never, { ...env, ...envOverride }, {} as never) as Promise<Response>;
}

// The name=value pair to send back as a Cookie header.
export function sessionCookie(response: Response): string {
  return response.headers.get('Set-Cookie')!.split(';')[0];
}
