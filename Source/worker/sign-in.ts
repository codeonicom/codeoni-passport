// What signing in does to an account. A proven identity lands in exactly one account:
// the one it already belongs to, else the guest this browser was playing as, else a new one.
import { type AccountRow, getAccount } from './accounts';
import type { Env } from './env';
import { cookieName, isDevMode, readCookie, setCookie } from './http';
import { deliverNotices, mergeNotice } from './notices';
import { messagePage } from './pages';
import { SESSION_DAYS, endSession, findSession, sessionInsert } from './sessions';

/**
 * A proven way into an account. `email` MUST already be proven to belong to the person (a magic link they
 * opened, or Google with `email_verified === true`): an email match signs them into that account, so callers
 * must never pass an address they have not verified.
 */
export interface Identity {
  provider: 'google' | 'email';
  subject: string;
  email: string;
  // Kept for callers, but not used: a new account is always named Player (see attemptSignIn).
  name: string | null;
}

export type SignInResult =
  { account: AccountRow; mergedFrom: string | null; token: string } | { problem: string };

const CANNOT = 'This account cannot sign in.';

// Which statements to run for one outcome, and what to tell the caller if they all run.
interface Plan {
  statements: D1PreparedStatement[];
  account: AccountRow;
  mergedFrom: string | null;
  token: string;
  // Index of a statement that writes nothing when the guest was changed by another tab, or -1.
  guestCheck: number;
}

/**
 * Finds or makes the account for a proven identity and starts its session, all in one transaction, so a merge
 * can never delete the guest without the new session that names it. `identity.email` must be verified (see Identity).
 */
export async function completeSignIn(
  db: D1Database,
  identity: Identity,
  current: AccountRow | null,
  now: number,
): Promise<SignInResult> {
  const email = identity.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { problem: 'That email address is not valid.' };
  const proven: Identity = {
    ...identity,
    email,
    subject: identity.provider === 'email' ? email : identity.subject,
  };

  // A second tab can change the guest or add the same identity between our lookup and our write; either
  // way the database refuses or the guard writes nothing, and one fresh pass sees the new state.
  for (let attempt = 0; ; attempt++) {
    let outcome: SignInResult | 'again';
    try {
      outcome = await attemptSignIn(db, proven, current, now, attempt === 0);
    } catch (error) {
      if (
        attempt === 0 &&
        /UNIQUE constraint|PRIMARY KEY/i.test(
          String(error instanceof Error ? error.message : error),
        )
      )
        outcome = 'again';
      else throw error;
    }
    if (outcome !== 'again') return outcome;
    current = current ? await getAccount(db, current.id) : null;
  }
}

async function attemptSignIn(
  db: D1Database,
  identity: Identity,
  current: AccountRow | null,
  now: number,
  mayRetry: boolean,
): Promise<SignInResult | 'again'> {
  const addIdentity = (accountId: string, onlyIfGuest = false) =>
    db
      .prepare(
        `INSERT INTO identities (provider, subject, account_id, email, created) SELECT ?, ?, ?, ?, ?${
          onlyIfGuest
            ? " WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ? AND kind = 'guest')"
            : ''
        }`,
      )
      .bind(
        identity.provider,
        identity.subject,
        accountId,
        identity.email,
        now,
        ...(onlyIfGuest ? [accountId] : []),
      );

  // The exact provider identity wins over a matching email; the email only finds an account
  // that signed in another way (Google vs. a magic link), which this identity then joins.
  let targetId = await db
    .prepare('SELECT account_id FROM identities WHERE provider = ? AND subject = ?')
    .bind(identity.provider, identity.subject)
    .first<string>('account_id');
  const known = targetId !== null;
  if (!known) {
    targetId = await db
      .prepare(
        'SELECT account_id FROM identities WHERE email = ? ORDER BY created, account_id LIMIT 1',
      )
      .bind(identity.email)
      .first<string>('account_id');
  }
  const target = targetId ? await getAccount(db, targetId) : null;

  let plan: Plan;
  if (target) {
    if (target.status === 'banned') return { problem: CANNOT };
    const join = known ? [] : [addIdentity(target.id)];
    if (current?.kind === 'guest' && current.id !== target.id) {
      const session = await sessionInsert(db, target.id, now, current.id, current.id);
      plan = {
        statements: [
          ...join,
          // Written only while the guest is still a guest, so a merge that did not happen is never recorded.
          session.statement,
          // Tells the games to move the guest's records to the account; sent after this batch (see deliverNotices).
          mergeNotice(db, current.id, target.id, now),
          // Guarded so a stale row can never delete the sessions or the account of someone who is no longer a guest.
          db
            .prepare(
              "DELETE FROM sessions WHERE account_id = ? AND EXISTS (SELECT 1 FROM accounts WHERE id = ? AND kind = 'guest')",
            )
            .bind(current.id, current.id),
          db.prepare("DELETE FROM accounts WHERE id = ? AND kind = 'guest'").bind(current.id),
        ],
        account: target,
        mergedFrom: current.id,
        token: session.token,
        guestCheck: join.length,
      };
    } else {
      const session = await sessionInsert(db, target.id, now);
      plan = {
        statements: [...join, session.statement],
        account: target,
        mergedFrom: null,
        token: session.token,
        guestCheck: -1,
      };
    }
  } else if (current?.kind === 'guest') {
    // Upgrading keeps the account, so a banned guest would stay banned: refuse rather than hand it a full account.
    if (current.status === 'banned') return { problem: CANNOT };
    const session = await sessionInsert(db, current.id, now, null, current.id);
    plan = {
      // The identity and session are written only while the account is still a guest, and before the update turns it full.
      statements: [
        addIdentity(current.id, true),
        session.statement,
        db
          .prepare(
            "UPDATE accounts SET kind = 'full', upgraded = ? WHERE id = ? AND kind = 'guest'",
          )
          .bind(now, current.id),
      ],
      account: { ...current, kind: 'full', upgraded: now },
      mergedFrom: null,
      token: session.token,
      guestCheck: 0,
    };
  } else {
    const account: AccountRow = {
      id: crypto.randomUUID(),
      kind: 'full',
      handle: null,
      // Never the provider's name: a real name must not become public without the person choosing it.
      display_name: 'Player',
      created: now,
      upgraded: now,
      last_seen: now,
      handle_changed: null,
      status: 'active',
    };
    const session = await sessionInsert(db, account.id, now);
    plan = {
      statements: [
        db
          .prepare(
            "INSERT INTO accounts (id, kind, display_name, created, upgraded, last_seen) VALUES (?, 'full', ?, ?, ?, ?)",
          )
          .bind(
            account.id,
            account.display_name,
            account.created,
            account.upgraded,
            account.last_seen,
          ),
        addIdentity(account.id),
        session.statement,
      ],
      account,
      mergedFrom: null,
      token: session.token,
      guestCheck: -1,
    };
  }

  const results = await db.batch(plan.statements);
  if (plan.guestCheck >= 0 && results[plan.guestCheck].meta.changes === 0) {
    if (mayRetry) return 'again';
    throw new Error('the guest changed again during sign-in');
  }
  return { account: plan.account, mergedFrom: plan.mergedFrom, token: plan.token };
}

// Signs the browser in as the account it landed in: the old session ends and the new one (already written with
// the account change) is set as the cookie. A first-time player is sent to pick a username before going on.
// `returnTo` must already have passed safeReturn.
// After a merge, `merged_from` stays on the session for its whole life, so every ticket names the guest and
// a game must treat the merge as idempotent.
export async function finishSignIn(
  request: Request,
  env: Env,
  identity: Identity,
  returnTo: string,
  now: number,
  defer: (work: Promise<unknown>) => void,
): Promise<Response> {
  const url = new URL(request.url);
  const oldToken = readCookie(request, cookieName(url, 'session'));
  const old = await findSession(env.DB, oldToken, now);
  const result = await completeSignIn(env.DB, identity, old?.account ?? null, now);
  if ('problem' in result)
    return messagePage('Could not sign in', result.problem, isDevMode(env, url), 403);

  // Separate from the transaction on purpose: if this write is lost the old session just expires on its own.
  await endSession(env.DB, oldToken);
  // Never changes the reply, and never holds it up: sent after the response, and a notice Bingo has not heard stays queued for the next try.
  if (result.mergedFrom) defer(deliverNotices(env));
  const location =
    result.account.handle === null
      ? `/choose-username?return=${encodeURIComponent(returnTo)}`
      : returnTo;
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Set-Cookie': setCookie(url, 'session', result.token, SESSION_DAYS * 86_400),
      'Cache-Control': 'no-store',
    },
  });
}
