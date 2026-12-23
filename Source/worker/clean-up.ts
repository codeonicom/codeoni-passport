// The daily tidy-up: guests nobody has used for three months lapse, finished rows go, waiting notices are retried.
import type { Env } from './env';
import { SESSION_DAYS } from './sessions';
import { DAY } from './time';
import { deliverNotices } from './notices';

export const GUEST_LAPSE_DAYS = 90;
// One run lapses at most this many guests, so a run stays inside a Worker's limits; the next day continues.
const LAPSE_BATCH = 500;
// Notices tried per run. With the row deletes that is under 1,000 subrequests, so it stays inside the Worker limit.
const DELIVERY_CAP = 400;

export interface CleanUpCounts {
  lapsedGuests: number;
  limits: number;
  loginTokens: number;
  emailChanges: number;
  sessions: number;
  heldHandles: number;
  noticesSent: number;
  noticesWaiting: number;
  oldestNoticeAgeDays: number;
}

// A step that fails counts as nothing done and is logged by name only; the other steps still run.
async function step(work: () => Promise<number>): Promise<number> {
  try {
    return await work();
  } catch (error) {
    console.error('clean-up step failed', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}

// Last use is `accounts.last_seen`, which a sign-in session lookup refreshes at most once a day. Only guests lapse: a full account never does.
// The three statements run as one batch and name the same oldest-first slice, so a guest is never forgotten without being deleted, or the reverse.
// Guests hold no identities, sign-in links or username, so removing their sessions and the row is all a deletion needs.
async function lapseGuests(db: D1Database, now: number): Promise<number> {
  const cutoff = now - GUEST_LAPSE_DAYS * DAY;
  const slice =
    "SELECT id FROM accounts WHERE kind = 'guest' AND last_seen < ? ORDER BY last_seen, id LIMIT ?";
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO game_notices (kind, account_id, created) SELECT 'forget', id, ? FROM accounts WHERE id IN (${slice})`
      )
      .bind(now, cutoff, LAPSE_BATCH),
    db.prepare(`DELETE FROM sessions WHERE account_id IN (${slice})`).bind(cutoff, LAPSE_BATCH),
    db.prepare(`DELETE FROM accounts WHERE id IN (${slice})`).bind(cutoff, LAPSE_BATCH),
  ]);
  return results[2].meta.changes;
}

// How many notices are still waiting and how old the oldest is, so a stuck queue shows in the log line.
async function queueState(db: D1Database, now: number): Promise<[number, number]> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n, MIN(created) AS oldest FROM game_notices')
    .first<{ n: number; oldest: number | null }>();
  return [row?.n ?? 0, row?.oldest == null ? 0 : Math.max(0, Math.floor((now - row.oldest) / DAY))];
}

const remove = async (db: D1Database, sql: string, bound: number) =>
  (await db.prepare(sql).bind(bound).run()).meta.changes;

export async function dailyCleanUp(
  env: Pick<Env, 'DB' | 'BINGO'>,
  now: number
): Promise<CleanUpCounts> {
  const { DB } = env;
  const counts: CleanUpCounts = {
    lapsedGuests: await step(() => lapseGuests(DB, now)),
    // The longest window is a day, so any row at least that old is finished.
    limits: await step(() => remove(DB, 'DELETE FROM limits WHERE window_start <= ?', now - DAY)),
    // These rows hold email addresses.
    loginTokens: await step(() => remove(DB, 'DELETE FROM login_tokens WHERE expires <= ?', now)),
    // These rows hold old and new addresses: a change never confirmed, or one past undoing.
    emailChanges: await step(() =>
      remove(
        DB,
        'DELETE FROM email_changes WHERE (confirmed IS NULL AND expires <= ?1) OR undo_expires <= ?1',
        now
      )
    ),
    // A session also ends 30 days after its last use, so rows made with the old 400-day guest end date go too.
    sessions: await step(
      async () =>
        (
          await DB.prepare('DELETE FROM sessions WHERE expires <= ? OR last_seen <= ?')
            .bind(now, now - SESSION_DAYS * DAY)
            .run()
        ).meta.changes
    ),
    heldHandles: await step(() => remove(DB, 'DELETE FROM held_handles WHERE until <= ?', now)),
    noticesSent: await step(() => deliverNotices(env, DELIVERY_CAP)),
    noticesWaiting: 0,
    oldestNoticeAgeDays: 0,
  };
  try {
    [counts.noticesWaiting, counts.oldestNoticeAgeDays] = await queueState(DB, now);
  } catch (error) {
    console.error('clean-up step failed', error instanceof Error ? error.name : 'unknown');
  }
  console.log('daily clean-up', JSON.stringify(counts));
  return counts;
}
