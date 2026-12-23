import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { createGuest, getAccount } from '../worker/accounts';
import { GUEST_LAPSE_DAYS, dailyCleanUp } from '../worker/clean-up';
import { DAY } from '../worker/limits';
import { makeHandler } from '../worker/index';
import { createSession } from '../worker/sessions';
import { T, fakeBingo, fullAccount } from './helpers';

const guest = async (lastSeen: number) => {
  const g = await createGuest(env.DB, 'G', lastSeen);
  await createSession(env.DB, g.id, lastSeen);
  return g;
};
const count = (table: string) =>
  env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n');
const reset = () =>
  env.DB.exec(
    'DELETE FROM email_changes; DELETE FROM game_notices; DELETE FROM limits; DELETE FROM login_tokens; DELETE FROM sessions; DELETE FROM held_handles; DELETE FROM accounts;'
  );

it('removes guests unused for 90 days with their sessions, keeps the rest, and tells Bingo', async () => {
  await reset();
  const cutoff = T - GUEST_LAPSE_DAYS * DAY;
  // Distinct last_seen values, so which guests are taken is not an accident of insertion order (the 503-guest test checks the oldest go first).
  const lapsedB = await guest(cutoff - 5);
  const lapsedA = await guest(cutoff - 9);
  const old = await guest(cutoff - 1);
  const recent = await guest(cutoff);
  // The account was last used 90 days ago but its session was used today, so the session is not stale.
  await env.DB.prepare('UPDATE sessions SET last_seen = ?, expires = ? WHERE account_id = ?')
    .bind(T, T + 30 * DAY, recent.id)
    .run();
  const full = await fullAccount();
  await env.DB.prepare('UPDATE accounts SET last_seen = 0 WHERE id = ?').bind(full.id).run();
  await createSession(env.DB, full.id, T);
  const log: string[] = [];
  const counts = await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo(log) }, T);
  const lapsed = [lapsedA.id, lapsedB.id, old.id];
  expect(counts.lapsedGuests).toBe(3);
  expect(counts.noticesSent).toBe(3);
  // Forgets are independent of each other, so only the set matters.
  expect([...log].sort()).toEqual(lapsed.map((id) => 'forget ' + id).sort());
  for (const id of lapsed) {
    expect(await getAccount(env.DB, id)).toBeNull();
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?')
        .bind(id)
        .first('n')
    ).toBe(0);
  }
  expect(await getAccount(env.DB, recent.id)).not.toBeNull();
  expect(
    await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?')
      .bind(recent.id)
      .first('n')
  ).toBe(1);
  expect(await getAccount(env.DB, full.id)).not.toBeNull();
  expect(
    await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?')
      .bind(full.id)
      .first('n')
  ).toBe(1);
});
it('writes forget notices for exactly the guests it deletes, when more are due than one run takes', async () => {
  await reset();
  const stamp = T - GUEST_LAPSE_DAYS * DAY - 1000;
  await env.DB.batch(
    Array.from({ length: 503 }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO accounts (id, kind, display_name, created, last_seen) VALUES (?, 'guest', 'G', ?, ?)"
      ).bind(`h${i}`, stamp, stamp + i)
    )
  );
  await dailyCleanUp({ DB: env.DB, BINGO: undefined }, T);
  const kept = new Set(
    ((await env.DB.prepare('SELECT id FROM accounts').all()).results as { id: string }[]).map(
      (r) => r.id
    )
  );
  const noticed = new Set(
    (
      (await env.DB.prepare('SELECT account_id FROM game_notices').all()).results as {
        account_id: string;
      }[]
    ).map((r) => r.account_id)
  );
  const all = new Set(Array.from({ length: 503 }, (_, i) => `h${i}`));
  expect(noticed.size).toBe(500);
  expect(new Set([...kept, ...noticed])).toEqual(all);
  expect([...kept].every((id) => !noticed.has(id))).toBe(true);
  expect([...kept].sort()).toEqual(['h500', 'h501', 'h502']);
});
it('counts the notices still waiting and how old the oldest is', async () => {
  await reset();
  const bingo = { DB: env.DB, BINGO: fakeBingo([], true) };
  expect(await dailyCleanUp(bingo, T)).toMatchObject({ noticesWaiting: 0, oldestNoticeAgeDays: 0 });
  await env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, created) VALUES ('forget', 'a', ?), ('forget', 'b', ?)"
  )
    .bind(T - 3 * DAY - 5, T - DAY)
    .run();
  expect(await dailyCleanUp(bingo, T)).toMatchObject({
    noticesSent: 0,
    noticesWaiting: 2,
    oldestNoticeAgeDays: 3,
  });
});
it("lapses by the account's last use, not by a session that is still live", async () => {
  await reset();
  const g = await guest(T - GUEST_LAPSE_DAYS * DAY - 1);
  await env.DB.prepare('UPDATE sessions SET expires = ? WHERE account_id = ?')
    .bind(T + 100 * DAY, g.id)
    .run();
  expect((await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo([]) }, T)).lapsedGuests).toBe(1);
  expect(await getAccount(env.DB, g.id)).toBeNull();
});
it('does at most 500 guests a run and leaves the rest for the next', async () => {
  await reset();
  const stamp = T - GUEST_LAPSE_DAYS * DAY - 1;
  await env.DB.batch(
    Array.from({ length: 502 }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO accounts (id, kind, display_name, created, last_seen) VALUES (?, 'guest', 'G', ?, ?)"
      ).bind(`g${i}`, stamp, stamp)
    )
  );
  const bingo = { DB: env.DB, BINGO: fakeBingo([], true) };
  expect((await dailyCleanUp(bingo, T)).lapsedGuests).toBe(500);
  expect(await count('accounts')).toBe(2);
  expect(await count('game_notices')).toBe(500);
  expect((await dailyCleanUp(bingo, T)).lapsedGuests).toBe(2);
  expect(await count('accounts')).toBe(0);
});
it('clears finished limit windows, used-up sign-in links, ended sessions and expired username holds', async () => {
  await reset();
  const limit = (key: string, start: number) =>
    env.DB.prepare('INSERT INTO limits (key, window_start, n) VALUES (?, ?, 1)')
      .bind(key, start)
      .run();
  await limit('a', T - DAY);
  await limit('b', T - DAY + 1);
  const link = (hash: string, expires: number) =>
    env.DB.prepare(
      "INSERT INTO login_tokens (token_hash, email, expires) VALUES (?, 'x@example.com', ?)"
    )
      .bind(hash, expires)
      .run();
  await link('t1', T);
  await link('t2', T + 1);
  const owner = await fullAccount();
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, account_id, created, expires, last_seen) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)'
  )
    .bind('s1', owner.id, T, T, T, 's2', owner.id, T, T + 1, T)
    .run();
  await env.DB.prepare("INSERT INTO held_handles (handle, until) VALUES ('gone', ?), ('kept', ?)")
    .bind(T, T + 1)
    .run();
  const counts = await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo([]) }, T);
  expect(counts).toEqual({
    lapsedGuests: 0,
    limits: 1,
    loginTokens: 1,
    emailChanges: 0,
    sessions: 1,
    heldHandles: 1,
    noticesSent: 0,
    noticesWaiting: 0,
    oldestNoticeAgeDays: 0,
  });
  expect((await env.DB.prepare('SELECT key FROM limits').all()).results).toEqual([{ key: 'b' }]);
  expect((await env.DB.prepare('SELECT token_hash FROM login_tokens').all()).results).toEqual([
    { token_hash: 't2' },
  ]);
  expect((await env.DB.prepare('SELECT token_hash FROM sessions').all()).results).toEqual([
    { token_hash: 's2' },
  ]);
  expect((await env.DB.prepare('SELECT handle FROM held_handles').all()).results).toEqual([
    { handle: 'kept' },
  ]);
});
it('retries waiting notices', async () => {
  await reset();
  await env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, created) VALUES ('forget', 'x', ?)"
  )
    .bind(T)
    .run();
  const log: string[] = [];
  expect((await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo(log) }, T)).noticesSent).toBe(1);
  expect(log).toEqual(['forget x']);
});
it('lets one failing step not stop the others, and never throws', async () => {
  await reset();
  await env.DB.exec("INSERT INTO limits (key, window_start, n) VALUES ('old', 0, 1)");
  // Only the lapse (a batch) fails; the rest must still run.
  const lapseFails = {
    prepare: (sql: string) => env.DB.prepare(sql),
    batch: () => Promise.reject(new TypeError('secret detail')),
  } as unknown as D1Database;
  const counts = await dailyCleanUp({ DB: lapseFails, BINGO: fakeBingo([]) }, T);
  expect(counts.lapsedGuests).toBe(0);
  expect(counts.limits).toBe(1);
  // Nothing works at all: still no throw.
  const dead = {
    prepare: () => {
      throw new TypeError('secret detail');
    },
    batch: () => {
      throw new TypeError('secret detail');
    },
  } as unknown as D1Database;
  expect(await dailyCleanUp({ DB: dead, BINGO: fakeBingo([]) }, T)).toMatchObject({
    lapsedGuests: 0,
    limits: 0,
    noticesSent: 0,
  });
});
it('runs from the daily trigger and does the clean-up', async () => {
  await reset();
  const old = await guest(T - GUEST_LAPSE_DAYS * DAY - 1);
  const log: string[] = [];
  const waits: Promise<unknown>[] = [];
  makeHandler({ fetch, now: () => T, sendEmail: async () => {} }).scheduled!(
    { cron: '30 3 * * *', scheduledTime: T } as never,
    { ...env, BINGO: fakeBingo(log) },
    { waitUntil: (p: Promise<unknown>) => waits.push(p) } as never
  );
  await Promise.all(waits);
  expect(waits).toHaveLength(1);
  expect(await getAccount(env.DB, old.id)).toBeNull();
  expect(log).toEqual(['forget ' + old.id]);
});
it('removes any session unused for 30 days, a guest one included, even if its stored end date is far off', async () => {
  await reset();
  const owner = await fullAccount();
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, account_id, created, expires, last_seen) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)'
  )
    .bind(
      'old',
      owner.id,
      T - 40 * DAY,
      T + 360 * DAY,
      T - 30 * DAY,
      'new',
      owner.id,
      T,
      T + 360 * DAY,
      T - 29 * DAY
    )
    .run();
  expect((await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo([]) }, T)).sessions).toBe(1);
  expect((await env.DB.prepare('SELECT token_hash FROM sessions').all()).results).toEqual([
    { token_hash: 'new' },
  ]);
});
it('removes an old 400-day guest session last seen 31 days ago and keeps the guest account', async () => {
  await reset();
  const g = await createGuest(env.DB, 'G', T - 31 * DAY);
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, account_id, created, expires, last_seen) VALUES (?, ?, ?, ?, ?)'
  )
    .bind('old', g.id, T - 31 * DAY, T + 369 * DAY, T - 31 * DAY)
    .run();
  expect((await dailyCleanUp({ DB: env.DB, BINGO: fakeBingo([]) }, T)).sessions).toBe(1);
  expect(await count('sessions')).toBe(0);
  expect(await getAccount(env.DB, g.id)).not.toBeNull();
});
