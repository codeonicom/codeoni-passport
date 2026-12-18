export const HOUR = 3_600_000,
  DAY = 86_400_000;

export const LIMITS = {
  magicPerEmail: { max: 3, window: HOUR },
  magicPerIp: { max: 10, window: HOUR },
  magicPerDay: { max: 300, window: DAY },
  ticketsPerAccount: { max: 120, window: HOUR },
  guestsPerIp: { max: 20, window: HOUR },
} as const;

// Counts this request against a fixed window aligned to the window size.
// One statement, so concurrent requests cannot both read the same count.
// A row from an earlier window is restarted at 1 instead of added to.
export async function hit(
  db: D1Database,
  key: string,
  limit: { max: number; window: number },
  now: number,
): Promise<boolean> {
  const start = now - (now % limit.window);
  const row = await db
    .prepare(
      `INSERT INTO limits (key, window_start, n) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN window_start = ?2 THEN n + 1 ELSE 1 END,
         window_start = ?2
       RETURNING n`,
    )
    .bind(key, start)
    .first<{ n: number }>();
  return row!.n <= limit.max;
}

// Limit keys hash emails and IPs so no raw address is stored. Sessions and sign-in links use it for their token fingerprints.
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
