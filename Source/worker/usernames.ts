import type { AccountRow } from './accounts';
import { DAY } from './time';

export const HANDLE_CHANGE_DAYS = 30;
export const HANDLE_HOLD_DAYS = 90;
export const HANDLE_MIN_LENGTH = 3;
export const HANDLE_MAX_LENGTH = 20;

export const RESERVED_HANDLES: readonly string[] = [
  'admin',
  'administrator',
  'codeoni',
  'guest',
  'support',
  'help',
  'root',
  'system',
  'moderator',
  'mod',
  'staff',
  'official',
  'bingo',
  'accounts',
  'passport',
  'api',
  'null',
  'undefined',
  'deleted',
  'former_guest',
  'me',
  'you',
];

// Usernames show on leaderboards, so a short list of common profanities and slurs is refused anywhere inside a name.
export const BLOCKED_WORDS: readonly string[] = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'asshole',
  'bastard',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'twat',
  'wanker',
  'pussy',
  'dickhead',
  'cocksucker',
  'rapist',
  'nazi',
  'kike',
];

const FORMAT_PROBLEM = `A username is ${HANDLE_MIN_LENGTH} to ${HANDLE_MAX_LENGTH} characters: letters a to z, digits and _.`;
const HANDLE_FORMAT = new RegExp(`^[a-z0-9_]{${HANDLE_MIN_LENGTH},${HANDLE_MAX_LENGTH}}$`);
const CHANGE_LIMIT = `You can change your username once every ${HANDLE_CHANGE_DAYS} days.`;
const UNAVAILABLE = 'That username is not available.';

export function checkHandle(input: unknown): { handle: string } | { problem: string } {
  const handle = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!HANDLE_FORMAT.test(handle)) return { problem: FORMAT_PROBLEM };
  if (RESERVED_HANDLES.includes(handle) || BLOCKED_WORDS.some((word) => handle.includes(word)))
    return { problem: UNAVAILABLE };
  return { handle };
}

// When the username may be changed again; null when it may be changed now.
export function handleLockedUntil(account: AccountRow, now: number): number | null {
  if (account.handle_changed === null) return null;
  const until = account.handle_changed + HANDLE_CHANGE_DAYS * DAY;
  return now < until ? until : null;
}

// Returns null on success, otherwise the sentence to show the player.
export async function setHandle(
  db: D1Database,
  account: AccountRow,
  input: unknown,
  now: number
): Promise<string | null> {
  if (account.kind !== 'full') return 'Sign in before choosing a username.';
  const checked = checkHandle(input);
  if ('problem' in checked) return checked.problem;
  if (account.handle_changed !== null && now - account.handle_changed < HANDLE_CHANGE_DAYS * DAY) {
    return CHANGE_LIMIT;
  }
  const held = await db
    .prepare('SELECT 1 AS held FROM held_handles WHERE handle = ? AND until > ?')
    .bind(checked.handle, now)
    .first();
  if (held) return UNAVAILABLE;
  // The change rule is checked again inside the UPDATE, so two requests carrying the same stale row cannot both win.
  try {
    const result = await db
      .prepare(
        'UPDATE accounts SET handle = ?, handle_changed = ? WHERE id = ? AND (handle_changed IS NULL OR handle_changed <= ?)'
      )
      .bind(checked.handle, now, account.id, now - HANDLE_CHANGE_DAYS * DAY)
      .run();
    if (result.meta.changes === 0) return CHANGE_LIMIT;
  } catch (error) {
    // The UNIQUE column is the real guard: two people choosing at once, one loses here. Anything else is a real fault.
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message))
      return UNAVAILABLE;
    throw error;
  }
  return null;
}
