import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { type AccountRow, createGuest, getAccount } from '../worker/accounts';
import { sha256Hex } from '../worker/limits';
import { createSession } from '../worker/sessions';
import { type Identity, completeSignIn, finishSignIn } from '../worker/sign-in';
import { verifyTicket } from '../shared/ticket-verify';
import { T, call, sessionCookie } from './helpers';

const CANNOT =
  'This account cannot sign in. If you think this is a mistake, write to pasan@dev.codeoni.com.';

const email = (address: string): Identity => ({
  provider: 'email',
  subject: address.toLowerCase(),
  email: address,
  name: null,
});
const google = (sub: string, address: string, name = 'Ann G'): Identity => ({
  provider: 'google',
  subject: sub,
  email: address,
  name,
});
const accountOf = async (identity: Identity, current: AccountRow | null = null) =>
  ((await completeSignIn(env.DB, identity, current, T)) as { account: AccountRow }).account;
const count = (sql: string, ...binds: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .first<number>('n');

it('makes a new full account with no username for a new email', async () => {
  const result = await completeSignIn(env.DB, email('new1@example.com'), null, T);
  expect(result).toMatchObject({
    account: { kind: 'full', handle: null, display_name: 'Player' },
    mergedFrom: null,
  });
});
it('names a new Google account Player, not by the profile, and stores the email lowercased', async () => {
  const account = await accountOf(google('g-name', 'Name1@Example.com', 'Zed'));
  expect(account.display_name).toBe('Player');
  expect(
    await env.DB.prepare('SELECT email FROM identities WHERE provider = ? AND subject = ?')
      .bind('google', 'g-name')
      .first('email')
  ).toBe('name1@example.com');
});
it('turns a guest signing in for the first time into the full account, keeping its id and name', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const result = (await completeSignIn(
    env.DB,
    google('g-1', 'ann1@example.com'),
    guest,
    T + 5
  )) as { account: AccountRow };
  expect(result.account).toMatchObject({
    id: guest.id,
    kind: 'full',
    display_name: 'Ann',
    upgraded: T + 5,
  });
  expect(await getAccount(env.DB, guest.id)).toMatchObject({ kind: 'full', upgraded: T + 5 });
  expect(await count('SELECT COUNT(*) AS n FROM identities WHERE account_id = ?', guest.id)).toBe(
    1
  );
});
it('merges a guest into the existing account it signs into, and names the guest', async () => {
  const existing = await accountOf(email('ann2@example.com'));
  const guest = await createGuest(env.DB, 'Ann', T);
  await createSession(env.DB, guest.id, T);
  const result = await completeSignIn(env.DB, email('ann2@example.com'), guest, T);
  expect(result).toEqual({
    account: expect.objectContaining({ id: existing.id }),
    mergedFrom: guest.id,
    token: expect.any(String),
  });
  expect(await getAccount(env.DB, guest.id)).toBeNull();
  expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?', guest.id)).toBe(0);
});
it('merges a guest into the account found by email and adds the new identity to it', async () => {
  const existing = await accountOf(email('ann2b@example.com'));
  const guest = await createGuest(env.DB, 'Ann', T);
  const result = await completeSignIn(env.DB, google('g-2b', 'ann2b@example.com'), guest, T);
  expect(result).toEqual({
    account: expect.objectContaining({ id: existing.id }),
    mergedFrom: guest.id,
    token: expect.any(String),
  });
  expect(
    await count('SELECT COUNT(*) AS n FROM identities WHERE account_id = ?', existing.id)
  ).toBe(2);
  expect(await getAccount(env.DB, guest.id)).toBeNull();
});
it('treats the same email through Google and a magic link as one account, whatever the case', async () => {
  const first = await accountOf(email('Ann3@Example.com'));
  const second = await accountOf(google('g-3', 'ann3@example.com'));
  expect(second.id).toBe(first.id);
  const third = await accountOf(email('ANN3@EXAMPLE.COM'));
  expect(third.id).toBe(first.id);
  expect(await count('SELECT COUNT(*) AS n FROM identities WHERE account_id = ?', first.id)).toBe(
    2
  );
});
it('switches from one full account to another without merging', async () => {
  const a = await accountOf(email('a4@example.com'));
  const b = (await completeSignIn(env.DB, email('b4@example.com'), a, T)) as {
    account: AccountRow;
    mergedFrom: null;
  };
  expect(b.mergedFrom).toBeNull();
  expect(b.account.id).not.toBe(a.id);
  expect(await getAccount(env.DB, a.id)).not.toBeNull();
});
it('changes nothing when a full account signs into itself', async () => {
  const a = await accountOf(email('self@example.com'));
  const again = await completeSignIn(env.DB, email('self@example.com'), a, T + 9);
  expect(again).toEqual({ account: a, mergedFrom: null, token: expect.any(String) });
});
it('refuses a banned account', async () => {
  const a = await accountOf(email('ban@example.com'));
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(a.id).run();
  expect(await completeSignIn(env.DB, email('ban@example.com'), null, T)).toEqual({
    problem: CANNOT,
  });
});
it('refuses a banned account found by email, and leaves the guest alone', async () => {
  const a = await accountOf(email('ban2@example.com'));
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(a.id).run();
  const guest = await createGuest(env.DB, 'Ann', T);
  expect(await completeSignIn(env.DB, google('g-ban2', 'ban2@example.com'), guest, T)).toEqual({
    problem: CANNOT,
  });
  expect(await getAccount(env.DB, guest.id)).toMatchObject({ kind: 'guest' });
  expect(
    await count(
      'SELECT COUNT(*) AS n FROM identities WHERE provider = ? AND subject = ?',
      'google',
      'g-ban2'
    )
  ).toBe(0);
});
it('lets a banned full account sign into a different, healthy account', async () => {
  const banned = await accountOf(email('ban3@example.com'));
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(banned.id).run();
  const result = (await completeSignIn(
    env.DB,
    email('ok3@example.com'),
    { ...banned, status: 'banned' },
    T
  )) as { account: AccountRow };
  expect(result.account.status).toBe('active');
  expect(result.account.id).not.toBe(banned.id);
});
it('will not upgrade a banned guest into a clean full account', async () => {
  const guest = await createGuest(env.DB, 'Bad', T);
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(guest.id).run();
  expect(
    await completeSignIn(
      env.DB,
      email('bannedguest@example.com'),
      { ...guest, status: 'banned' },
      T
    )
  ).toEqual({ problem: CANNOT });
  expect(await getAccount(env.DB, guest.id)).toMatchObject({ kind: 'guest' });
});
it('goes by the exact provider identity when its email now belongs to another account', async () => {
  const mine = await accountOf(google('g-split', 'split-old@example.com'));
  const other = await accountOf(email('split-new@example.com'));
  const result = await completeSignIn(env.DB, google('g-split', 'split-new@example.com'), null, T);
  expect(result).toMatchObject({ account: { id: mine.id } });
  expect(mine.id).not.toBe(other.id);
});
it('finishes a merge with a new session whose tickets name the guest', async () => {
  const BINGO = 'https://bingo.codeoni.com';
  const ask = (cookie: string) =>
    call('/api/ticket', {
      method: 'POST',
      headers: { Origin: BINGO, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aud: 'bingo' }),
      cookie,
    });
  const first = await call('/api/ticket', {
    method: 'POST',
    headers: { Origin: BINGO, 'Content-Type': 'application/json' },
    body: JSON.stringify({ aud: 'bingo', create: true }),
  });
  const guestCookie = sessionCookie(first);
  const guestId = (await first.json<{ account: { id: string } }>()).account.id;
  const existing = await accountOf(email('m@example.com'));

  const request = new Request('https://passport.codeoni.com/auth/finish', {
    headers: { Cookie: guestCookie },
  });
  const response = await finishSignIn(
    request,
    env,
    email('m@example.com'),
    'https://bingo.codeoni.com/',
    T,
    () => {}
  );
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(
    '/choose-username?return=https%3A%2F%2Fbingo.codeoni.com%2F'
  );
  expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-session=[0-9a-f]{64}; /);

  const reply = await (
    await ask(sessionCookie(response))
  ).json<{ ticket: string; account: { id: string } }>();
  expect(reply.account.id).toBe(existing.id);
  const claims = await verifyTicket(reply.ticket, env.TEST_TICKET_PUBLIC_KEY, 'bingo', T);
  expect(claims).toMatchObject({ sub: existing.id, merged_from: guestId });
  expect(await (await ask(guestCookie)).json()).toEqual({
    ticket: null,
    expires: null,
    account: null,
  });
});
it('sends an account that has a username straight to where it was going', async () => {
  const account = await accountOf(email('handled@example.com'));
  await env.DB.prepare("UPDATE accounts SET handle = 'handled' WHERE id = ?")
    .bind(account.id)
    .run();
  const response = await finishSignIn(
    new Request('https://passport.codeoni.com/x'),
    env,
    email('handled@example.com'),
    'https://bingo.codeoni.com/play',
    T,
    () => {}
  );
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('https://bingo.codeoni.com/play');
});
it('answers 403 with no cookie for a banned account', async () => {
  const account = await accountOf(email('ban4@example.com'));
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(account.id).run();
  const response = await finishSignIn(
    new Request('https://passport.codeoni.com/x'),
    env,
    email('ban4@example.com'),
    '/account',
    T,
    () => {}
  );
  expect(response.status).toBe(403);
  expect(response.headers.get('Set-Cookie')).toBeNull();
});

it('reaches the same account whatever spaces or case surround the email', async () => {
  const first = await accountOf(email('trim1@example.com'));
  const again = await accountOf({
    provider: 'email',
    subject: 'whatever',
    email: '  Trim1@Example.COM \n',
    name: null,
  });
  expect(again.id).toBe(first.id);
});
it('stores an email identity under the normalised address, not the caller subject', async () => {
  const account = await accountOf({
    provider: 'email',
    subject: 'wrong',
    email: ' Subj1@Example.com ',
    name: null,
  });
  const row = await env.DB.prepare('SELECT subject, email FROM identities WHERE account_id = ?')
    .bind(account.id)
    .first<{ subject: string; email: string }>();
  expect(row).toEqual({ subject: 'subj1@example.com', email: 'subj1@example.com' });
});
it('refuses an empty email or one with no @', async () => {
  for (const bad of ['', '   ', 'nobody', '@', 'a@', '@b', 'a b@c']) {
    expect(await completeSignIn(env.DB, email(bad), null, T)).toEqual({
      problem: 'That email address is not valid.',
    });
  }
});
it('merges, ends the guest and starts the target session naming the guest, all from one call', async () => {
  const existing = await accountOf(email('tx1@example.com'));
  const guest = await createGuest(env.DB, 'Ann', T);
  await createSession(env.DB, guest.id, T);
  const result = (await completeSignIn(env.DB, email('tx1@example.com'), guest, T)) as {
    token: string;
    mergedFrom: string;
  };
  expect(await getAccount(env.DB, guest.id)).toBeNull();
  expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?', guest.id)).toBe(0);
  const row = await env.DB.prepare(
    'SELECT account_id, merged_from FROM sessions WHERE token_hash = ?'
  )
    .bind(await sha256Hex(result.token))
    .first();
  expect(row).toEqual({ account_id: existing.id, merged_from: guest.id });
});
it('starts a session in the same call for an upgrade and for a new account', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  const up = (await completeSignIn(env.DB, email('tx2@example.com'), guest, T)) as {
    token: string;
  };
  const fresh = (await completeSignIn(env.DB, email('tx3@example.com'), null, T)) as {
    token: string;
    account: AccountRow;
  };
  expect(
    await count(
      'SELECT COUNT(*) AS n FROM sessions WHERE token_hash IN (?, ?) AND merged_from IS NULL',
      await sha256Hex(up.token),
      await sha256Hex(fresh.token)
    )
  ).toBe(2);
});
it('does not delete or record a merge for a stale guest row that has since become a full account', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  await completeSignIn(env.DB, email('stale1@example.com'), guest, T); // another tab upgrades it
  const target = await accountOf(email('stale2@example.com'));
  const result = (await completeSignIn(env.DB, email('stale2@example.com'), guest, T)) as {
    account: AccountRow;
    mergedFrom: string | null;
  };
  expect(result.account.id).toBe(target.id);
  expect(result.mergedFrom).toBeNull();
  expect(await getAccount(env.DB, guest.id)).toMatchObject({ kind: 'full' });
  expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?', guest.id)).toBe(1);
  expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE merged_from = ?', guest.id)).toBe(0);
});
it('does not record a merge for a guest another tab already merged away', async () => {
  const target = await accountOf(email('stale5@example.com'));
  const guest = await createGuest(env.DB, 'Ann', T);
  await completeSignIn(env.DB, email('stale5@example.com'), guest, T); // another tab merges it; `guest` is now stale
  const result = (await completeSignIn(env.DB, email('stale5@example.com'), guest, T)) as {
    account: AccountRow;
    mergedFrom: string | null;
    token: string;
  };
  expect(result.account.id).toBe(target.id);
  expect(result.mergedFrom).toBeNull();
  expect(
    await count(
      'SELECT COUNT(*) AS n FROM sessions WHERE merged_from = ? AND account_id = ?',
      guest.id,
      target.id
    )
  ).toBe(1);
  const row = await env.DB.prepare('SELECT merged_from FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(result.token))
    .first();
  expect(row).toEqual({ merged_from: null });
});
it('signs in as a new full account when the guest it would upgrade was upgraded by another tab', async () => {
  const guest = await createGuest(env.DB, 'Ann', T);
  await completeSignIn(env.DB, email('stale3@example.com'), guest, T); // another tab upgrades it; `guest` is now stale
  const result = (await completeSignIn(env.DB, email('stale4@example.com'), guest, T)) as {
    account: AccountRow;
  };
  expect(result.account.id).not.toBe(guest.id);
  expect(await count('SELECT COUNT(*) AS n FROM identities WHERE account_id = ?', guest.id)).toBe(
    1
  );
  expect(
    await count('SELECT COUNT(*) AS n FROM identities WHERE account_id = ?', result.account.id)
  ).toBe(1);
});
it('signs in to the account that won the race for the same identity instead of throwing', async () => {
  const winner = await accountOf(email('race-owner@example.com'));
  // Simulated: just before our batch runs, "another request" adds the identity we looked up and did not find.
  let raced = false;
  const racing = new Proxy(env.DB, {
    get(db, key) {
      if (key === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          if (!raced) {
            raced = true;
            await db
              .prepare(
                'INSERT INTO identities (provider, subject, account_id, email, created) VALUES (?, ?, ?, ?, ?)'
              )
              .bind('google', 'g-race', winner.id, 'race@example.com', T)
              .run();
          }
          return db.batch(statements);
        };
      }
      const value = Reflect.get(db, key) as unknown;
      return typeof value === 'function' ? value.bind(db) : value;
    },
  });
  const result = (await completeSignIn(
    racing,
    google('g-race', 'race@example.com', 'Racer'),
    null,
    T
  )) as { account: AccountRow };
  expect(raced).toBe(true);
  expect(result.account.id).toBe(winner.id);
  expect(
    await count(
      "SELECT COUNT(*) AS n FROM accounts WHERE display_name = 'Racer' AND id != ?",
      winner.id
    )
  ).toBe(0);
});
it('does not retry on errors other than a unique-key clash', async () => {
  let batches = 0;
  const failing = new Proxy(env.DB, {
    get(db, key) {
      if (key === 'batch')
        return async () => {
          batches++;
          throw new Error('D1_ERROR: FOREIGN KEY constraint failed');
        };
      const value = Reflect.get(db, key) as unknown;
      return typeof value === 'function' ? value.bind(db) : value;
    },
  });
  await expect(completeSignIn(failing, email('fk1@example.com'), null, T)).rejects.toThrow(
    'FOREIGN KEY'
  );
  expect(batches).toBe(1);
});
