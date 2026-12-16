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

export const NAME_MAX_LENGTH = 20;

// Display names reach other players' screens, so strip control characters (a newline could fake a chat line)
// and cut by code point, not UTF-16 unit, so an emoji is never split into a broken half.
export function cleanDisplayName(input: unknown): string {
  const text = typeof input === 'string' ? input.replace(/\p{Cc}/gu, '').trim() : '';
  const name = [...text].slice(0, NAME_MAX_LENGTH).join('').trim();
  return name || 'Player';
}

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
    .prepare('INSERT INTO accounts (id, kind, display_name, created, last_seen) VALUES (?, ?, ?, ?, ?)')
    .bind(account.id, account.kind, account.display_name, account.created, account.last_seen)
    .run();
  return account;
}

export async function setDisplayName(db: D1Database, id: string, name: unknown): Promise<void> {
  await db.prepare('UPDATE accounts SET display_name = ? WHERE id = ?').bind(cleanDisplayName(name), id).run();
}

export function getAccount(db: D1Database, id: string): Promise<AccountRow | null> {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first<AccountRow>();
}
