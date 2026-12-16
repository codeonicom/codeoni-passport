import { type AccountRow, getAccount } from './accounts';
import { DAY, sha256Hex } from './limits';

// Same idea as codeoni.com's guests.js: the cookie is the secret, the database keeps a fingerprint.
// A leaked database therefore cannot be replayed as cookies.

export const SESSION_DAYS = 400;

export interface Session {
  tokenHash: string;
  account: AccountRow;
  mergedFrom: string | null;
}

export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db: D1Database, accountId: string, now: number, mergedFrom: string | null = null): Promise<string> {
  const token = newSecret();
  await db
    .prepare('INSERT INTO sessions (token_hash, account_id, created, expires, last_seen, merged_from) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), accountId, now, now + SESSION_DAYS * DAY, now, mergedFrom)
    .run();
  return token;
}

interface SessionRow {
  account_id: string;
  expires: number;
  last_seen: number;
  merged_from: string | null;
}

// Returns banned accounts too: the caller must check account.status.
export async function findSession(db: D1Database, token: string | null, now: number): Promise<Session | null> {
  // A cookie is always 64 hex characters; anything else is refused before any hashing or query.
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare('SELECT account_id, expires, last_seen, merged_from FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<SessionRow>();
  if (!row || row.expires <= now) return null;
  const account = await getAccount(db, row.account_id);
  if (!account) return null;
  // Touch at most once a day so reading a session is almost never a write.
  if (now - row.last_seen >= DAY) await db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').bind(now, tokenHash).run();
  if (now - account.last_seen >= DAY) {
    await db.prepare('UPDATE accounts SET last_seen = ? WHERE id = ?').bind(now, account.id).run();
    account.last_seen = now;
  }
  return { tokenHash, account, mergedFrom: row.merged_from };
}

export async function endSession(db: D1Database, token: string | null): Promise<void> {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
}
