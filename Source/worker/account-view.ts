// Gathers what the account page shows and renders it. Bingo's numbers are asked for alongside the account's own
// reads, with a short limit, so a slow or absent Bingo never stops the page from loading.
import { arrive, OVERVIEW } from './account-arrival';
import { type AccountView, type OpenForm, accountPage } from './account-page';
import { readBingoStats, STATS_TIMEOUT } from './account-stats';
import type { AccountRow } from './accounts';
import type { Env } from './env';

// The ways into a full account and the addresses they carry, each once, oldest first.
export async function identitiesOf(
  db: D1Database,
  id: string
): Promise<{ providers: string[]; emails: string[] }> {
  const { results } = await db
    .prepare(
      'SELECT provider, email FROM identities WHERE account_id = ? ORDER BY created, provider'
    )
    .bind(id)
    .all<{ provider: string; email: string }>();
  return {
    providers: [...new Set(results.map((r) => r.provider))],
    emails: [...new Set(results.map((r) => r.email.toLowerCase()))],
  };
}

// One read. The page never delivers notices itself; it only says one is still waiting.
async function mergeWaiting(db: D1Database, id: string): Promise<boolean> {
  const waiting = await db
    .prepare("SELECT COUNT(*) AS n FROM game_notices WHERE kind = 'merge' AND to_id = ?")
    .bind(id)
    .first<number>('n');
  return !!waiting;
}

export async function accountView(opts: {
  env: Env;
  account: AccountRow;
  returnTo: string;
  /** The `tab` query value, if any. A page with a problem always shows the overview, where the forms are. */
  tab: string | null;
  statsTimeout?: number;
  dev: boolean;
  problem?: string;
  status?: number;
  open?: OpenForm;
  saved?: AccountView['saved'];
  typed?: string;
}): Promise<Response> {
  const { env, account, returnTo, tab, dev, problem, status, open, saved, typed } = opts;
  const [stats, identities, waiting] = await Promise.all([
    readBingoStats(env.BINGO, account.id, opts.statsTimeout ?? STATS_TIMEOUT),
    account.kind === 'full' ? identitiesOf(env.DB, account.id) : { providers: [], emails: [] },
    mergeWaiting(env.DB, account.id),
  ]);
  const arrival = arrive(returnTo, problem ? OVERVIEW : tab, dev);
  return accountPage({
    account,
    returnTo,
    arrival,
    stats,
    ...identities,
    mergeWaiting: waiting,
    dev,
    problem,
    status,
    open,
    saved,
    typed,
  });
}
