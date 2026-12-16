import type { AccountRow } from './accounts';
import { DAY } from './limits';

export const HANDLE_CHANGE_DAYS = 30;
export const HANDLE_HOLD_DAYS = 90;

export const RESERVED_HANDLES: readonly string[] = [
  'admin', 'administrator', 'codeoni', 'guest', 'support', 'help', 'root', 'system', 'moderator', 'mod',
  'staff', 'official', 'bingo', 'accounts', 'api', 'null', 'undefined', 'deleted', 'former_guest', 'me', 'you',
];

// Usernames show on leaderboards, so a short list of common profanities and slurs is refused anywhere inside a name.
export const BLOCKED_WORDS: readonly string[] = [
  'fuck', 'shit', 'cunt', 'bitch', 'asshole', 'bastard', 'whore', 'slut', 'nigger', 'nigga',
  'faggot', 'retard', 'twat', 'wanker', 'pussy', 'dickhead', 'cocksucker', 'rapist', 'nazi', 'kike',
];

const FORMAT_PROBLEM = 'A username is 3 to 20 characters: letters a to z, digits and _.';
const UNAVAILABLE = 'That username is not available.';

export function checkHandle(input: unknown): { handle: string } | { problem: string } {
  const handle = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) return { problem: FORMAT_PROBLEM };
  if (RESERVED_HANDLES.includes(handle) || BLOCKED_WORDS.some((word) => handle.includes(word))) return { problem: UNAVAILABLE };
  return { handle };
}

// Returns null on success, otherwise the sentence to show the player.
export async function setHandle(db: D1Database, account: AccountRow, input: unknown, now: number): Promise<string | null> {
  if (account.kind !== 'full') return 'Sign in before choosing a username.';
  const checked = checkHandle(input);
  if ('problem' in checked) return checked.problem;
  if (account.handle_changed !== null && now - account.handle_changed < HANDLE_CHANGE_DAYS * DAY) {
    return `You can change your username once every ${HANDLE_CHANGE_DAYS} days.`;
  }
  const held = await db.prepare('SELECT 1 AS held FROM held_handles WHERE handle = ? AND until > ?').bind(checked.handle, now).first();
  if (held) return UNAVAILABLE;
  try {
    await db.prepare('UPDATE accounts SET handle = ?, handle_changed = ? WHERE id = ?').bind(checked.handle, now, account.id).run();
  } catch {
    // The UNIQUE column is the real guard: two people choosing at once, one loses here.
    return UNAVAILABLE;
  }
  return null;
}
