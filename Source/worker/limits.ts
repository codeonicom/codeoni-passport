// Counts requests per key in fixed windows, so a person cannot ask for sign-in emails, tickets or guests without end.
import { DAY, HOUR } from './time';

// Still exported from here for the tests, which read them from this module.
export { DAY, HOUR } from './time';
export { sha256Hex } from './hash';

export const LIMITS = {
  magicPerEmail: { max: 3, window: HOUR },
  magicPerIp: { max: 10, window: HOUR },
  magicPerDay: { max: 300, window: DAY },
  emailChangePerAccount: { max: 3, window: HOUR },
  ticketsPerAccount: { max: 120, window: HOUR },
  guestsPerIp: { max: 20, window: HOUR },
} as const;

/** When to try again, in words, once this limit is full. */
export const retryIn = (limit: { window: number }) =>
  limit.window === HOUR ? 'in about an hour' : 'tomorrow';

// Counts this request against a fixed window aligned to the window size.
// One statement, so concurrent requests cannot both read the same count.
// A row from an earlier window is restarted at 1 instead of added to.
export async function hit(
  db: D1Database,
  key: string,
  limit: { max: number; window: number },
  now: number
): Promise<boolean> {
  const start = now - (now % limit.window);
  const row = await db
    .prepare(
      `INSERT INTO limits (key, window_start, n) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN window_start = ?2 THEN n + 1 ELSE 1 END,
         window_start = ?2
       RETURNING n`
    )
    .bind(key, start)
    .first<{ n: number }>();
  return row!.n <= limit.max;
}
