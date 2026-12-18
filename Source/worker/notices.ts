// What a game must hear about: an account deleted, or a guest merged into an account. The notice is written in
// the same batch as the change, so one can never happen without the other, and sent afterwards. A failed send
// leaves the row for the next try; Bingo's calls are safe to repeat.
import type { Env } from './env';

export function forgetNotice(db: D1Database, accountId: string, now: number): D1PreparedStatement {
  return db
    .prepare("INSERT INTO game_notices (kind, account_id, created) VALUES ('forget', ?, ?)")
    .bind(accountId, now);
}

// Written only while `fromId` is still a guest, like the other guarded statements of a merge.
export function mergeNotice(
  db: D1Database,
  fromId: string,
  toId: string,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      "INSERT INTO game_notices (kind, account_id, to_id, created) SELECT 'merge', ?, ?, ? WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ? AND kind = 'guest')",
    )
    .bind(fromId, toId, now, fromId);
}

// Notices sent per call unless the caller gives its own cap.
const DEFAULT_DELIVERY_CAP = 100;

interface NoticeRow {
  id: number;
  kind: 'forget' | 'merge';
  account_id: string;
  to_id: string | null;
}

// Sends the oldest notices in order and removes each once Bingo has it. Stops at the first failure so a merge
// always goes before a later forget of the same account. Never throws: the person's own action must not depend on Bingo.
export async function deliverNotices(
  env: Pick<Env, 'DB' | 'BINGO'>,
  max = DEFAULT_DELIVERY_CAP,
): Promise<number> {
  if (!env.BINGO) return 0;
  let sent = 0;
  try {
    const { results } = await env.DB.prepare(
      'SELECT id, kind, account_id, to_id FROM game_notices ORDER BY id LIMIT ?',
    )
      .bind(max)
      .all<NoticeRow>();
    for (const notice of results) {
      if (notice.kind === 'forget') await env.BINGO.forgetAccount(notice.account_id);
      else await env.BINGO.mergeAccount(notice.account_id, notice.to_id!);
      await env.DB.prepare('DELETE FROM game_notices WHERE id = ?').bind(notice.id).run();
      sent++;
    }
  } catch (error) {
    console.error('game notice not delivered', error instanceof Error ? error.name : 'unknown');
  }
  return sent;
}
