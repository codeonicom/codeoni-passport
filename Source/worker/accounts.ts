import { DAY } from './time';
import { forgetNotice } from './notices';
import { HANDLE_HOLD_DAYS } from './usernames';

export interface AccountRow {
  id: string;
  kind: 'guest' | 'full';
  handle: string | null;
  display_name: string;
  created: number;
  upgraded: number | null;
  last_seen: number;
  handle_changed: number | null;
  status: 'active' | 'banned';
}

export const NAME_MAX_LENGTH = 200;

// Display names reach other players' screens, so strip control characters (a newline could fake a chat line)
// and format and separator characters that can reorder or hide text (right-to-left marks, zero-width spaces,
// line separators). The zero-width joiner stays: emoji sequences such as a family need it.
// Then cut by code point, not UTF-16 unit, so an emoji is never split into a broken half.
export function visibleName(input: unknown): string {
  const text =
    typeof input === 'string'
      ? input.replace(/(?!\u200D)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()
      : '';
  return [...text].slice(0, NAME_MAX_LENGTH).join('').trim();
}

// The name to store: what is left of the input, or "Player" when nothing is.
export const cleanDisplayName = (input: unknown): string => visibleName(input) || 'Player';

// A guest is a real row from the start, so its history and stats can follow it if it later signs in.
export async function createGuest(db: D1Database, name: unknown, now: number): Promise<AccountRow> {
  const account: AccountRow = {
    id: crypto.randomUUID(),
    kind: 'guest',
    handle: null,
    display_name: cleanDisplayName(name),
    created: now,
    upgraded: null,
    last_seen: now,
    handle_changed: null,
    status: 'active',
  };
  await db
    .prepare(
      'INSERT INTO accounts (id, kind, display_name, created, last_seen) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(account.id, account.kind, account.display_name, account.created, account.last_seen)
    .run();
  return account;
}

export async function setDisplayName(db: D1Database, id: string, name: unknown): Promise<void> {
  await db
    .prepare('UPDATE accounts SET display_name = ? WHERE id = ?')
    .bind(cleanDisplayName(name), id)
    .run();
}

export function getAccount(db: D1Database, id: string): Promise<AccountRow | null> {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first<AccountRow>();
}

export interface AccountExport {
  exported: string;
  account: Omit<AccountRow, 'status'>;
  identities: { provider: string; email: string; created: number }[];
  sessions: { created: number; last_seen: number; expires: number }[];
  emailChanges: { old_email: string; new_email: string; created: number; confirmed: number }[];
  games: unknown[];
}

// Everything we keep about one person, and nothing about anyone else. No session tokens or their hashes:
// the file may be saved or shared, and a token would be a key to the account. The moderation status stays out too.
export async function exportAccount(
  db: D1Database,
  id: string,
  now: number
): Promise<Omit<AccountExport, 'games'>> {
  const [account, identities, sessions, emailChanges] = await db.batch([
    db
      .prepare(
        'SELECT id, kind, handle, display_name, created, upgraded, last_seen, handle_changed FROM accounts WHERE id = ?'
      )
      .bind(id),
    db
      .prepare(
        'SELECT provider, email, created FROM identities WHERE account_id = ? ORDER BY created, provider'
      )
      .bind(id),
    db
      .prepare(
        'SELECT created, last_seen, expires FROM sessions WHERE account_id = ? ORDER BY created'
      )
      .bind(id),
    // Confirmed changes only. A waiting one is there or not according to whether the new address was free, so
    // listing it would tell which addresses have an account.
    db
      .prepare(
        'SELECT old_email, new_email, created, confirmed FROM email_changes WHERE account_id = ? AND confirmed IS NOT NULL ORDER BY created'
      )
      .bind(id),
  ]);
  return {
    exported: new Date(now).toISOString(),
    account: account.results[0] as AccountExport['account'],
    identities: identities.results as AccountExport['identities'],
    sessions: sessions.results as AccountExport['sessions'],
    emailChanges: emailChanges.results as AccountExport['emailChanges'],
  };
}

// One batch, so a failure leaves the account whole. The username is held first, from the row about to go,
// so nobody can take it and pose as the person who left. Sign-in links for the account's addresses go too,
// and any changes of email.
// The notice for the game rides in the same batch, so the games are told in time whatever happens next.
// Callers must only pass a signed-in full account.
export async function deleteAccount(db: D1Database, id: string, now: number): Promise<void> {
  await db.batch([
    db
      .prepare(
        'INSERT OR REPLACE INTO held_handles (handle, until) SELECT handle, ? FROM accounts WHERE id = ? AND handle IS NOT NULL'
      )
      .bind(now + HANDLE_HOLD_DAYS * DAY, id),
    db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id),
    db
      .prepare(
        'DELETE FROM login_tokens WHERE lower(email) IN (SELECT lower(email) FROM identities WHERE account_id = ?)'
      )
      .bind(id),
    db.prepare('DELETE FROM email_changes WHERE account_id = ?').bind(id),
    db.prepare('DELETE FROM identities WHERE account_id = ?').bind(id),
    db.prepare('DELETE FROM accounts WHERE id = ?').bind(id),
    forgetNotice(db, id, now),
  ]);
}
