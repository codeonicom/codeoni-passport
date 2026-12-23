// Changing an account's email address: who may, and what is read and written. The address is replaced on every
// identity of the account that carries the old one, so a sign-in by the new address finds the account and one
// by the old address does not. Each change is one batch (a transaction), so a refusal leaves nothing half done.
import { EMAIL_UNDO_DAYS, LINK_MINUTES } from './email';
import { sha256Hex } from './hash';
import { newSecret } from './sessions';
import { DAY } from './time';

export interface PendingChange {
  account_id: string;
  old_email: string;
  new_email: string;
}

// Offered only where there is one address to replace and the account signs in with links to it. A Google-only
// account's address comes from Google.
export function canChangeEmail(providers: string[], emails: string[]): boolean {
  return emails.length === 1 && providers.includes('email');
}

async function takenByAnother(db: D1Database, email: string, accountId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 FROM identities WHERE email = ? AND account_id <> ? LIMIT 1')
    .bind(email, accountId)
    .first();
  return row !== null;
}

// Replaces the account's waiting change with a new one and returns the token for the confirm link. Null when the
// new address is another account's: no row is made then, but the waiting change still goes, or the older link
// that keeps working would tell the person that the address has an account.
export async function createChange(
  db: D1Database,
  accountId: string,
  oldEmail: string,
  newEmail: string,
  now: number
): Promise<string | null> {
  const drop = db
    .prepare('DELETE FROM email_changes WHERE account_id = ? AND confirmed IS NULL')
    .bind(accountId);
  if (await takenByAnother(db, newEmail, accountId)) {
    await drop.run();
    return null;
  }
  const token = newSecret();
  await db.batch([
    drop,
    db
      .prepare(
        'INSERT INTO email_changes (token_hash, account_id, old_email, new_email, created, expires) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(
        await sha256Hex(token),
        accountId,
        oldEmail,
        newEmail,
        now,
        now + LINK_MINUTES * 60_000
      ),
  ]);
  return token;
}

export async function dropChange(db: D1Database, token: string): Promise<void> {
  await db
    .prepare('DELETE FROM email_changes WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .run();
}

// The change a confirm link is for, if it can still be confirmed. Reading uses nothing up.
export async function peekChange(
  db: D1Database,
  token: string,
  now: number
): Promise<PendingChange | null> {
  return db
    .prepare(
      'SELECT account_id, old_email, new_email FROM email_changes WHERE token_hash = ? AND confirmed IS NULL AND expires > ?'
    )
    .bind(await sha256Hex(token), now)
    .first<PendingChange>();
}

export type Confirmed = { undoToken: string } | 'taken' | 'gone';

// The first statement claims the row, and only while the new address is still free and the old one still the
// account's. It stores this request's own undo hash, and every later statement runs only where that hash is
// found: a second press, or an address taken meanwhile, therefore writes nothing at all.
export async function confirmChange(
  db: D1Database,
  token: string,
  change: PendingChange,
  keepSession: string,
  now: number
): Promise<Confirmed> {
  const { account_id: id, old_email: from, new_email: to } = change;
  const tokenHash = await sha256Hex(token);
  const undoToken = newSecret();
  const undoHash = await sha256Hex(undoToken);
  const claimed = 'EXISTS (SELECT 1 FROM email_changes WHERE undo_hash = ?)';
  const results = await db.batch([
    db
      .prepare(
        `UPDATE email_changes SET confirmed = ?1, undo_hash = ?2, undo_expires = ?3
         WHERE token_hash = ?4 AND account_id = ?5 AND confirmed IS NULL AND expires > ?1
         AND EXISTS (SELECT 1 FROM identities i WHERE i.account_id = email_changes.account_id AND i.email = email_changes.old_email)
         AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.email = email_changes.new_email AND i.account_id <> email_changes.account_id)`
      )
      .bind(now, undoHash, now + EMAIL_UNDO_DAYS * DAY, tokenHash, id),
    db
      .prepare(
        `UPDATE identities SET subject = CASE WHEN provider = 'email' THEN ?1 ELSE subject END, email = ?1
         WHERE account_id = ?2 AND email = ?3 AND EXISTS (SELECT 1 FROM email_changes WHERE undo_hash = ?4)`
      )
      .bind(to, id, from, undoHash),
    db
      .prepare(`DELETE FROM login_tokens WHERE lower(email) IN (lower(?), lower(?)) AND ${claimed}`)
      .bind(from, to, undoHash),
    db
      .prepare(`DELETE FROM sessions WHERE account_id = ? AND token_hash <> ? AND ${claimed}`)
      .bind(id, keepSession, undoHash),
    db
      .prepare(
        `DELETE FROM email_changes WHERE account_id = ? AND confirmed IS NULL AND ${claimed}`
      )
      .bind(id, undoHash),
  ]);
  if (results[0].meta.changes > 0) return { undoToken };
  if (!(await takenByAnother(db, to, id))) return 'gone';
  await dropChange(db, token);
  return 'taken';
}

export interface UndoableChange {
  account_id: string;
  old_email: string;
  confirmed: number;
}

export async function peekUndo(
  db: D1Database,
  undoToken: string,
  now: number
): Promise<UndoableChange | null> {
  return db
    .prepare(
      'SELECT account_id, old_email, confirmed FROM email_changes WHERE undo_hash = ? AND confirmed IS NOT NULL AND undo_expires > ?'
    )
    .bind(await sha256Hex(undoToken), now)
    .first<UndoableChange>();
}

// Puts the old address back and ends every way in that came after the change. Identities added since then were
// joined by proving a later address (a Google account on it, say) and would still sign in by their subject, so
// they go. All of the account's change rows go too, so nothing made after this change can be undone back.
// Every statement carries the same condition (the link is live and the old address free), and the row that
// satisfies it is deleted last, so it all happens or none of it does. When the address is taken the row stays.
export async function undoChange(
  db: D1Database,
  undoToken: string,
  change: UndoableChange,
  now: number
): Promise<'done' | 'taken' | 'gone'> {
  const { account_id: id, old_email: back, confirmed } = change;
  const undoHash = await sha256Hex(undoToken);
  const open = `EXISTS (SELECT 1 FROM email_changes c WHERE c.undo_hash = ?1 AND c.undo_expires > ?2
    AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.email = c.old_email AND i.account_id <> c.account_id))`;
  const run = (sql: string, ...more: unknown[]) =>
    db.prepare(`${sql} AND ${open}`).bind(undoHash, now, id, ...more);
  const results = await db.batch([
    // Before the identities change, so the addresses they carry now are among those cleared.
    run(`DELETE FROM login_tokens WHERE lower(email) IN (
      SELECT lower(email) FROM identities WHERE account_id = ?3
      UNION SELECT lower(old_email) FROM email_changes WHERE account_id = ?3
      UNION SELECT lower(new_email) FROM email_changes WHERE account_id = ?3)`),
    run('DELETE FROM identities WHERE account_id = ?3 AND created > ?4', confirmed),
    run(
      `UPDATE identities SET subject = CASE WHEN provider = 'email' THEN ?4 ELSE subject END, email = ?4
       WHERE account_id = ?3 AND email <> ?4`,
      back
    ),
    run('DELETE FROM sessions WHERE account_id = ?3'),
    run('DELETE FROM email_changes WHERE account_id = ?3'),
  ]);
  if (results.at(-1)!.meta.changes > 0) return 'done';
  return (await peekUndo(db, undoToken, now)) ? 'taken' : 'gone';
}
