// Gathers what the account page shows and renders it. Bingo's numbers are asked for alongside the account's own
// reads, with a short limit, so a slow or absent Bingo never stops the page from loading.
import { arrive, OVERVIEW } from './account-arrival';
import { type OpenForm, accountPage } from './account-page';
import { readBingoStats, STATS_TIMEOUT } from './account-stats';
import type { AccountRow } from './accounts';
import type { Env } from './env';

async function providersOf(db: D1Database, id: string): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT DISTINCT provider FROM identities WHERE account_id = ? ORDER BY provider')
    .bind(id)
    .all<{ provider: string }>();
  return results.map((r) => r.provider);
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
  open?: OpenForm;
  saved?: boolean;
}): Promise<Response> {
  const { env, account, returnTo, tab, dev, problem, open, saved } = opts;
  const [stats, providers, waiting] = await Promise.all([
    readBingoStats(env.BINGO, account.id, opts.statsTimeout ?? STATS_TIMEOUT),
    account.kind === 'full' ? providersOf(env.DB, account.id) : [],
    mergeWaiting(env.DB, account.id),
  ]);
  const arrival = arrive(returnTo, problem ? OVERVIEW : tab, dev);
  return accountPage({
    account,
    returnTo,
    arrival,
    stats,
    providers,
    mergeWaiting: waiting,
    dev,
    problem,
    open,
    saved,
  });
}
