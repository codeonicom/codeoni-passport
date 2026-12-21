import { type AccountRow, getAccount } from './accounts';
import { sha256Hex, toHex } from './hash';
import { DAY } from './time';

// The cookie is the secret, the database keeps a fingerprint.
// A leaked database therefore cannot be replayed as cookies.

// A sliding lifetime: every use after SLIDE_AFTER moves the end date to a full lifetime from now.
// A full account can sign in again, so an idle one is signed out after 30 days.
// A guest cannot, so a guest who lost the cookie would lose their history: guests keep the long lifetime.
export const SESSION_DAYS = 30;
export const GUEST_SESSION_DAYS = 400;
// Reading a session is almost never a write: the end date, the cookie and last_seen move at most this often.
export const SLIDE_AFTER = DAY;

export const lifetimeDays = (guest: boolean) => (guest ? GUEST_SESSION_DAYS : SESSION_DAYS);
export const lifetimeSeconds = (guest: boolean) => lifetimeDays(guest) * 86_400;

export interface Session {
  tokenHash: string;
  account: AccountRow;
  mergedFrom: string | null;
}

export function newSecret(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

// The insert as a statement, so a sign-in can run it in the same transaction as the account change it belongs to.
// With onlyIfGuest (an account id) the row is written only while that account is still a guest: an upgrade must
// not hand out a session for an account another tab has since changed, and a merge must not name a guest that
// is no longer one.
export async function sessionInsert(
  db: D1Database,
  accountId: string,
  now: number,
  mergedFrom: string | null = null,
  onlyIfGuest: string | null = null,
  guest = false
): Promise<{ token: string; statement: D1PreparedStatement }> {
  const token = newSecret();
  const guard =
    onlyIfGuest !== null
      ? " WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ? AND kind = 'guest')"
      : '';
  const binds: unknown[] = [
    await sha256Hex(token),
    accountId,
    now,
    now + lifetimeDays(guest) * DAY,
    now,
    mergedFrom,
  ];
  if (onlyIfGuest !== null) binds.push(onlyIfGuest);
  const statement = db
    .prepare(
      `INSERT INTO sessions (token_hash, account_id, created, expires, last_seen, merged_from) SELECT ?, ?, ?, ?, ?, ?${guard}`
    )
    .bind(...binds);
  return { token, statement };
}

export async function createSession(
  db: D1Database,
  accountId: string,
  now: number,
  mergedFrom: string | null = null,
  guest = false
): Promise<string> {
  const { token, statement } = await sessionInsert(db, accountId, now, mergedFrom, null, guest);
  await statement.run();
  return token;
}

interface SessionRow {
  account_id: string;
  expires: number;
  last_seen: number;
  merged_from: string | null;
}

// Returns banned accounts too: the caller must check account.status.
// A valid use slides the session: at most once a day it moves expires to a full lifetime from now and
// last_seen to now in one write, and tells onSlide the cookie's new Max-Age so the response can re-send it.
// A full account's session also ends 30 days after its last use, whatever its stored expires says, so rows made
// with the old 400-day end date obey the new rule without a migration.
export async function findSession(
  db: D1Database,
  token: string | null,
  now: number,
  onSlide?: (maxAgeSeconds: number) => void
): Promise<Session | null> {
  // A cookie is always 64 hex characters; anything else is refused before any hashing or query.
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      'SELECT account_id, expires, last_seen, merged_from FROM sessions WHERE token_hash = ?'
    )
    .bind(tokenHash)
    .first<SessionRow>();
  if (!row || row.expires <= now) return null;
  const account = await getAccount(db, row.account_id);
  if (!account) return null;
  const guest = account.kind === 'guest';
  if (!guest && row.last_seen + SESSION_DAYS * DAY <= now) return null;
  if (now - row.last_seen >= SLIDE_AFTER) {
    await db
      .prepare('UPDATE sessions SET last_seen = ?, expires = ? WHERE token_hash = ?')
      .bind(now, now + lifetimeDays(guest) * DAY, tokenHash)
      .run();
    onSlide?.(lifetimeSeconds(guest));
  }
  if (now - account.last_seen >= DAY) {
    await db.prepare('UPDATE accounts SET last_seen = ? WHERE id = ?').bind(now, account.id).run();
    account.last_seen = now;
  }
  return { tokenHash, account, mergedFrom: row.merged_from };
}

export async function endSession(db: D1Database, token: string | null): Promise<void> {
  if (!token) return;
  await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .run();
}
