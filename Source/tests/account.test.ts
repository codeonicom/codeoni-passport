import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { createGuest, deleteAccount, exportAccount, getAccount } from '../worker/accounts';
import type { GamesBinding } from '../worker/env';
import { DAY } from '../worker/limits';
import { createSession } from '../worker/sessions';
import { setHandle } from '../worker/usernames';
import { T, call, fullAccount } from './helpers';

const OWN = 'https://passport.codeoni.com';
const GAME = 'https://bingo.codeoni.com';
const form = (fields: Record<string, string>) => new URLSearchParams(fields);
const post = (path: string, fields: Record<string, string>, cookie?: string, origin = OWN) =>
  call(path, { method: 'POST', body: form(fields), headers: { Origin: origin }, cookie });

async function signedIn(handle?: string, email?: string) {
  const account = await fullAccount();
  if (handle) await setHandle(env.DB, account, handle, T);
  if (email) {
    await env.DB.prepare(
      "INSERT INTO identities (provider, subject, account_id, email, created) VALUES ('email', ?, ?, ?, ?)",
    )
      .bind(email, account.id, email, T)
      .run();
  }
  return { id: account.id, cookie: `__Host-session=${await createSession(env.DB, account.id, T)}` };
}
async function guestIn() {
  const guest = await createGuest(env.DB, 'Gus', T);
  return { id: guest.id, cookie: `__Host-session=${await createSession(env.DB, guest.id, T)}` };
}
const bingoWith = (
  exportGames: GamesBinding['exportAccount'],
  log: string[] = [],
): GamesBinding => ({
  forgetAccount: async () => {},
  mergeAccount: async () => {
    log.push('merge');
  },
  exportAccount: exportGames,
});
const noGames = bingoWith(async () => []);
async function rows(table: string, column: string, id: string): Promise<number> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`)
    .bind(id)
    .first<{ n: number }>())!.n;
}

it('sends the front door to the account page', async () => {
  const response = await call('/');
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('/account');
});
it('sends someone with no session to sign in, keeping the return address', async () => {
  const response = await call(`/account?return=${encodeURIComponent(`${GAME}/`)}`);
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(
    `/sign-in?return=${encodeURIComponent(`${GAME}/`)}`,
  );
});
it('signs out and the next ticket request finds no one', async () => {
  const { cookie } = await signedIn();
  const response = await post('/sign-out', { return: `${GAME}/` }, cookie);
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(`${GAME}/`);
  expect(response.headers.get('Set-Cookie')).toContain('Max-Age=0');
  const ticket = await call('/api/ticket', {
    method: 'POST',
    body: JSON.stringify({ aud: 'bingo' }),
    headers: { Origin: GAME, 'Content-Type': 'application/json' },
    cookie,
  });
  expect(await ticket.json()).toEqual({ ticket: null, expires: null, account: null });
});
it('sends an unsafe sign-out return to the account page', async () => {
  const response = await post('/sign-out', { return: 'https://evil.example/' });
  expect(response.headers.get('Location')).toBe('/account');
});
it('refuses sign-out, name, delete and read of data from a game page', async () => {
  const { cookie } = await signedIn();
  expect((await post('/sign-out', {}, cookie, GAME)).status).toBe(403);
  expect((await post('/account/name', { name: 'X' }, cookie, GAME)).status).toBe(403);
  expect((await post('/account/delete', { confirm: 'delete' }, cookie, GAME)).status).toBe(403);
  expect(
    (await call('/account/name', { method: 'POST', body: form({ name: 'X' }), cookie })).status,
  ).toBe(403);
});
it('shows the sign-out page on GET and changes nothing', async () => {
  const { cookie } = await signedIn();
  const response = await call('/sign-out?return=https://bingo.codeoni.com/', { cookie });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('action="/sign-out"');
  expect((await call('/account', { cookie })).status).toBe(200);
});
it('downloads a full account as a JSON file, and refuses a guest', async () => {
  const { id, cookie } = await signedIn('dl_user', 'dl@example.com');
  const response = await call('/account/data', { cookie, env: { BINGO: noGames } });
  expect(response.status).toBe(200);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  expect(response.headers.get('Content-Disposition')).toBe(
    'attachment; filename="codeoni-account.json"',
  );
  expect(response.headers.get('Content-Type')).toContain('application/json');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const text = await response.text();
  const body = JSON.parse(text);
  expect(body.account.id).toBe(id);
  expect(body.account.handle).toBe('dl_user');
  expect(body.identities[0]).toEqual({ provider: 'email', email: 'dl@example.com', created: T });
  expect(body.sessions).toHaveLength(1);
  expect(Object.keys(body.sessions[0]).sort()).toEqual(['created', 'expires', 'last_seen']);
  expect(body.account).not.toHaveProperty('status');
  expect(text).not.toMatch(/token|status|[0-9a-f]{64}/);
  expect((await call('/account/data', { cookie: (await guestIn()).cookie })).status).toBe(403);
  expect((await call('/account/data')).status).toBe(403);
});
it('puts the games Bingo keeps into the download, after sending any waiting merge', async () => {
  const mine = await signedIn('games_a');
  await env.DB.exec('DELETE FROM game_notices');
  await env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, to_id, created) VALUES ('merge', 'old-guest', ?, ?)",
  )
    .bind(mine.id, T)
    .run();
  const calls: string[] = [];
  let asked = '';
  const BINGO = bingoWith(
    async (id) => (calls.push('export'), (asked = id), [{ id: 'g1', outcome: 'win' }]),
    calls,
  );
  const response = await call('/account/data', { cookie: mine.cookie, env: { BINGO } });
  expect(response.status).toBe(200);
  expect((await response.json<{ games: unknown[] }>()).games).toEqual([
    { id: 'g1', outcome: 'win' },
  ]);
  expect(calls).toEqual(['merge', 'export']);
  expect(asked).toBe(mine.id);
});
it('refuses an incomplete download when Bingo cannot be reached, is absent or is too slow', async () => {
  const mine = await signedIn('games_b');
  const down = bingoWith(async () => {
    throw new Error('down');
  });
  const slow = bingoWith(() => new Promise(() => {}));
  for (const BINGO of [down, undefined, slow]) {
    const response = await call(
      '/account/data',
      { cookie: mine.cookie, env: { BINGO } },
      { exportTimeout: 20 },
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Disposition')).toBeNull();
    expect(await response.text()).toContain('Try again in a minute');
  }
});
const addMerge = (from: string, to: string) =>
  env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, to_id, created) VALUES ('merge', ?, ?, ?)",
  )
    .bind(from, to, T)
    .run();
const waitingFor = (to: string) =>
  env.DB.prepare("SELECT COUNT(*) AS n FROM game_notices WHERE kind = 'merge' AND to_id = ?")
    .bind(to)
    .first<number>('n');
it("refuses the download when this account's merge call hangs, within the one time limit", async () => {
  const mine = await signedIn('merge_hang');
  await env.DB.exec('DELETE FROM game_notices');
  await addMerge('g-old', mine.id);
  const BINGO: GamesBinding = { ...noGames, mergeAccount: () => new Promise<void>(() => {}) };
  const started = Date.now();
  const response = await call(
    '/account/data',
    { cookie: mine.cookie, env: { BINGO } },
    { exportTimeout: 50 },
  );
  expect(response.status).toBe(503);
  expect(Date.now() - started).toBeLessThan(1000);
  expect(await waitingFor(mine.id)).toBe(1);
});
it("refuses the download and keeps the row when this account's merge fails", async () => {
  const mine = await signedIn('merge_fail');
  await env.DB.exec('DELETE FROM game_notices');
  await addMerge('g-old', mine.id);
  const BINGO: GamesBinding = {
    ...noGames,
    mergeAccount: async () => {
      throw new Error('down');
    },
  };
  expect((await call('/account/data', { cookie: mine.cookie, env: { BINGO } })).status).toBe(503);
  expect(await waitingFor(mine.id)).toBe(1);
  expect(
    (await call('/account/data', { cookie: mine.cookie, env: { BINGO: undefined } })).status,
  ).toBe(503);
});
it("neither waits on nor delivers another account's notices", async () => {
  const mine = await signedIn('merge_other');
  await env.DB.exec('DELETE FROM game_notices');
  await env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, created) VALUES ('forget', 'someone-else', ?)",
  )
    .bind(T)
    .run();
  await addMerge('g-theirs', 'another-account');
  const calls: string[] = [];
  const BINGO: GamesBinding = {
    forgetAccount: async () => {
      calls.push('forget');
      throw new Error('stuck');
    },
    mergeAccount: async (from) => {
      calls.push('merge ' + from);
    },
    exportAccount: async () => [],
  };
  expect((await call('/account/data', { cookie: mine.cookie, env: { BINGO } })).status).toBe(200);
  expect(calls).toEqual([]);
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM game_notices').first('n')).toBe(2);
});
it('keeps other accounts out of the download', async () => {
  const mine = await signedIn('mine_a', 'mine@example.com');
  await signedIn('other_b', 'other@example.com');
  const text = await (
    await call('/account/data', { cookie: mine.cookie, env: { BINGO: noGames } })
  ).text();
  expect(text).not.toContain('other_b');
  expect(text).not.toContain('other@example.com');
  const data = await exportAccount(env.DB, mine.id, T);
  expect(data.exported).toBe(new Date(T).toISOString());
});
it('deletes only after typing delete, removes everything, and holds the username 90 days', async () => {
  const { id, cookie } = await signedIn('gone_user', 'gone@example.com');
  expect((await post('/account/delete', { confirm: 'nope' }, cookie)).status).toBe(400);
  expect(await getAccount(env.DB, id)).not.toBeNull();
  const response = await post('/account/delete', { confirm: ' DELETE ' }, cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get('Set-Cookie')).toContain('Max-Age=0');
  expect(await response.text()).toContain('held for 90 days');
  expect(await getAccount(env.DB, id)).toBeNull();
  expect(await rows('identities', 'account_id', id)).toBe(0);
  expect(await rows('sessions', 'account_id', id)).toBe(0);
  const later = await fullAccount();
  expect(await setHandle(env.DB, later, 'gone_user', T)).toBe('That username is not available.');
  expect(await setHandle(env.DB, later, 'gone_user', T + 90 * DAY)).toBeNull();
});
it('holds nothing when the deleted account had no username, and refuses a guest', async () => {
  const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM held_handles').first<{
    n: number;
  }>())!.n;
  const { id } = await signedIn();
  await deleteAccount(env.DB, id, T);
  expect(
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM held_handles').first<{ n: number }>())!.n,
  ).toBe(before);
  const guest = await guestIn();
  const refused = await post('/account/delete', { confirm: 'delete' }, guest.cookie);
  expect(refused.status).toBe(403);
  expect(await refused.text()).toContain('Only a signed-in account can be deleted.');
  const nobody = await post('/account/delete', { confirm: 'delete' });
  expect(nobody.status).toBe(403);
  expect(await nobody.text()).toContain('Sign in first');
  expect(await getAccount(env.DB, guest.id)).not.toBeNull();
});
it('shows a guest how to sign in, and a full account its username', async () => {
  const guest = await call('/account', { cookie: (await guestIn()).cookie });
  expect(guest.status).toBe(200);
  const guestBody = await guest.text();
  expect(guestBody).toContain('guest');
  expect(guestBody).toContain('/sign-in');
  expect(guestBody).toContain('A guest not used for 3 months is removed.');
  const full = await call('/account', { cookie: (await signedIn('show_user')).cookie });
  const body = await full.text();
  expect(body).toContain('@show_user');
  expect(body).toContain('/account/data');
  expect(body).toContain('/choose-username');
});
it('escapes a hostile display name on the account page', async () => {
  const { id, cookie } = await signedIn();
  await env.DB.prepare('UPDATE accounts SET display_name = ? WHERE id = ?')
    .bind('<script>alert(1)</script>"x', id)
    .run();
  const body = await (await call('/account', { cookie })).text();
  expect(body).not.toContain('<script>alert');
  expect(body).toContain('&#60;script&#62;');
  const guest = await guestIn();
  await env.DB.prepare('UPDATE accounts SET display_name = ? WHERE id = ?')
    .bind('<img src=x>', guest.id)
    .run();
  expect(await (await call('/account', { cookie: guest.cookie })).text()).not.toContain(
    '<img src=x>',
  );
});
it('changes the display name through the form', async () => {
  const { id, cookie } = await signedIn();
  const response = await post('/account/name', { name: '  Ann  ' }, cookie);
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('/account');
  expect((await getAccount(env.DB, id))!.display_name).toBe('Ann');
});
it('shows Back to the game only for a game return address', async () => {
  const { cookie } = await signedIn();
  const withGame = await (
    await call(`/account?return=${encodeURIComponent(`${GAME}/play`)}`, { cookie })
  ).text();
  expect(withGame).toContain('Back to the game');
  expect(withGame).toContain(`href="${GAME}/play"`);
  expect(await (await call('/account', { cookie })).text()).not.toContain('Back to the game');
  expect(
    await (await call('/account?return=https://evil.example/', { cookie })).text(),
  ).not.toContain('Back to the game');
});
it('lets a banned account see its page, sign out, download and delete, but not rename', async () => {
  const banned = await signedIn('ban_me', 'ban@example.com');
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(banned.id).run();
  expect((await call('/account', { cookie: banned.cookie })).status).toBe(200);
  expect((await post('/account/name', { name: 'New' }, banned.cookie)).status).toBe(403);
  expect((await getAccount(env.DB, banned.id))!.display_name).toBe('Full');
  expect(
    (await call('/account/data', { cookie: banned.cookie, env: { BINGO: noGames } })).status,
  ).toBe(200);
  expect((await post('/sign-out', {}, banned.cookie)).status).toBe(303);
  const again = {
    id: banned.id,
    cookie: `__Host-session=${await createSession(env.DB, banned.id, T)}`,
  };
  expect((await post('/account/delete', { confirm: 'delete' }, again.cookie)).status).toBe(200);
  expect(await getAccount(env.DB, banned.id)).toBeNull();
});
it('serves the privacy page to anyone', async () => {
  const response = await call('/privacy');
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});
it('removes the sign-in links for the deleted address and leaves other people alone', async () => {
  const { id } = await signedIn('tok_user', 'Tok@Example.com');
  const insert = (hash: string, email: string, used: number | null) =>
    env.DB.prepare(
      'INSERT INTO login_tokens (token_hash, email, expires, used_at) VALUES (?, ?, ?, ?)',
    )
      .bind(hash, email, T + DAY, used)
      .run();
  await insert('tok-used', 'tok@example.com', T);
  await insert('tok-open', 'tok@example.com', null);
  await insert('tok-other', 'other-tok@example.com', null);
  await deleteAccount(env.DB, id, T);
  expect(await rows('login_tokens', 'lower(email)', 'tok@example.com')).toBe(0);
  expect(await rows('login_tokens', 'email', 'other-tok@example.com')).toBe(1);
});
it('says what happens to game records, and that the clean-up runs', async () => {
  const text = await (await call('/privacy')).text();
  for (const fact of ['Deleted player', 'Former guest', '3 months', 'download', 'every day'])
    expect(text).toContain(fact);
  expect(text).toContain('within two days');
  expect(text).toContain('one record linking your old account id to a new id');
  expect(text).not.toContain('not running yet');
  expect(text).not.toContain('does not yet remove');
  expect(text).not.toContain('full account');
  expect(text).toContain(
    'To stop abuse we keep short-lived counts tied to a scrambled form of your network address or email address. They are removed within two days.',
  );
});
