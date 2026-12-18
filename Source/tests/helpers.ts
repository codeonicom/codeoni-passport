import { env } from 'cloudflare:workers';
import { type AccountRow, getAccount } from '../worker/accounts';
import type { GamesBinding } from '../worker/env';
import { type Deps, makeHandler } from '../worker/index';
import { createSession } from '../worker/sessions';

// The tests' clock; every test file uses it.
export const T = 1_800_000_000_000;

// Runs a request through the real router with the test database. The default fetch and sendEmail throw,
// so a test that reaches the network or sends mail without injecting one fails loudly.
// Work a route hands to waitUntil is awaited before the response is returned, unless the test passes its own `ctx` to watch it.
export async function call(
  path: string,
  init: RequestInit & {
    cookie?: string;
    base?: string;
    env?: Partial<typeof env>;
    ctx?: { waitUntil(work: Promise<unknown>): void };
  } = {},
  deps: Partial<Deps> = {},
): Promise<Response> {
  const { cookie, base = 'https://passport.codeoni.com', env: envOverride, ctx, ...rest } = init;
  const waits: Promise<unknown>[] = [];
  const headers = new Headers(rest.headers);
  if (cookie) headers.set('Cookie', cookie);
  const handler = makeHandler({
    fetch: () => {
      throw new Error('unexpected network call');
    },
    now: () => T,
    sendEmail: () => {
      throw new Error('unexpected email');
    },
    ...deps,
  });
  const response = (await handler.fetch!(
    new Request(new URL(path, base), { ...rest, headers }) as never,
    { ...env, BINGO: undefined, ...envOverride },
    (ctx ?? { waitUntil: (work: Promise<unknown>) => waits.push(work) }) as never,
  )) as Response;
  await Promise.all(waits);
  return response;
}

// A stand-in for the Bingo Worker that writes what it was told to `log`. `failing` makes every call throw.
export const fakeBingo = (log: string[], failing = false): GamesBinding => ({
  forgetAccount: async (id) => {
    if (failing) throw new Error('down');
    log.push('forget ' + id);
  },
  mergeAccount: async (from, to) => {
    if (failing) throw new Error('down');
    log.push(`merge ${from} ${to}`);
  },
  exportAccount: async () => [],
});

// The name=value pair to send back as a Cookie header.
export function sessionCookie(response: Response): string {
  return response.headers.get('Set-Cookie')!.split(';')[0];
}

// A full account with no username yet.
export async function fullAccount(): Promise<AccountRow> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO accounts (id, kind, display_name, created, last_seen, upgraded) VALUES (?, 'full', 'Full', ?, ?, ?)",
  )
    .bind(id, T, T, T)
    .run();
  return (await getAccount(env.DB, id))!;
}

// A full account with a live session; returns the Cookie header pair for https requests.
export async function signedInCookie(): Promise<string> {
  const account = await fullAccount();
  return `__Host-session=${await createSession(env.DB, account.id, T)}`;
}
