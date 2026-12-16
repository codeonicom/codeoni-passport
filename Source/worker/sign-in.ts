// What signing in does to an account. A proven identity lands in exactly one account:
// the one it already belongs to, else the guest this browser was playing as, else a new one.
import { type AccountRow, cleanDisplayName, getAccount } from './accounts';
import type { Env } from './env';
import { cookieName, isDevMode, readCookie, setCookie } from './http';
import { messagePage } from './pages';
import { SESSION_DAYS, createSession, endSession, findSession } from './sessions';

export interface Identity {
  provider: 'google' | 'email';
  subject: string;
  email: string;
  name: string | null;
}

export type SignInResult = { account: AccountRow; mergedFrom: string | null } | { problem: string };

const CANNOT = 'This account cannot sign in.';

export async function completeSignIn(db: D1Database, identity: Identity, current: AccountRow | null, now: number): Promise<SignInResult> {
  const email = identity.email.toLowerCase();
  const addIdentity = (accountId: string) =>
    db
      .prepare('INSERT INTO identities (provider, subject, account_id, email, created) VALUES (?, ?, ?, ?, ?)')
      .bind(identity.provider, identity.subject, accountId, email, now);

  // The exact provider identity wins over a matching email; the email only finds an account
  // that signed in another way (Google vs. a magic link), which this identity then joins.
  let targetId = await db
    .prepare('SELECT account_id FROM identities WHERE provider = ? AND subject = ?')
    .bind(identity.provider, identity.subject)
    .first<string>('account_id');
  const known = targetId !== null;
  if (!known) {
    targetId = await db.prepare('SELECT account_id FROM identities WHERE email = ? ORDER BY created, account_id LIMIT 1').bind(email).first<string>('account_id');
  }
  const target = targetId ? await getAccount(db, targetId) : null;

  if (target) {
    if (target.status === 'banned') return { problem: CANNOT };
    const join = known ? [] : [addIdentity(target.id)];
    if (current?.kind === 'guest' && current.id !== target.id) {
      // Phase 2 will call BINGO.mergeAccount(current.id, target.id) here, so the guest's games follow it.
      await db.batch([
        ...join,
        db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(current.id),
        db.prepare('DELETE FROM accounts WHERE id = ?').bind(current.id),
      ]);
      return { account: target, mergedFrom: current.id };
    }
    if (join.length) await db.batch(join);
    return { account: target, mergedFrom: null };
  }

  if (current?.kind === 'guest') {
    // Upgrading keeps the account, so a banned guest would stay banned: refuse rather than hand it a full account.
    if (current.status === 'banned') return { problem: CANNOT };
    await db.batch([
      db.prepare("UPDATE accounts SET kind = 'full', upgraded = ? WHERE id = ?").bind(now, current.id),
      addIdentity(current.id),
    ]);
    return { account: { ...current, kind: 'full', upgraded: now }, mergedFrom: null };
  }

  const account: AccountRow = {
    id: crypto.randomUUID(),
    kind: 'full',
    handle: null,
    display_name: cleanDisplayName(identity.name),
    created: now,
    upgraded: now,
    last_seen: now,
    handle_changed: null,
    status: 'active',
  };
  await db.batch([
    db
      .prepare("INSERT INTO accounts (id, kind, display_name, created, upgraded, last_seen) VALUES (?, 'full', ?, ?, ?, ?)")
      .bind(account.id, account.display_name, account.created, account.upgraded, account.last_seen),
    addIdentity(account.id),
  ]);
  return { account, mergedFrom: null };
}

// Signs the browser in as the account it landed in: the old session ends, a new one starts, and a first-time
// player is sent to pick a username before going on. `returnTo` must already have passed safeReturn.
export async function finishSignIn(request: Request, env: Env, identity: Identity, returnTo: string, now: number): Promise<Response> {
  const url = new URL(request.url);
  const oldToken = readCookie(request, cookieName(url, 'session'));
  const old = await findSession(env.DB, oldToken, now);
  const result = await completeSignIn(env.DB, identity, old?.account ?? null, now);
  if ('problem' in result) return messagePage('Could not sign in', result.problem, isDevMode(env, url), 403);

  await endSession(env.DB, oldToken);
  const token = await createSession(env.DB, result.account.id, now, result.mergedFrom);
  const location = result.account.handle === null ? `/choose-username?return=${encodeURIComponent(returnTo)}` : returnTo;
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Set-Cookie': setCookie(url, 'session', token, SESSION_DAYS * 86_400), 'Cache-Control': 'no-store' },
  });
}
