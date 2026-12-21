// Bingo's numbers for the account page. Bingo is another Worker, so what it answers is checked before anything is
// shown, and the page never waits long for it: any failure is the same "not available" state.
import type { GamesBinding } from './env';

// One side of a player's record, as Bingo works it out. `winRate` is a fraction from 0 to 1.
export interface StatsLine {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  currentStreak: number;
  bestStreak: number;
  avgCallsInWin: number | null;
  lostOnClock: number;
}

// The whole reply of `accountStats` on Bingo's Games entrypoint. This is the one place it is described.
export interface BingoStats {
  people: StatsLine;
  computer: StatsLine;
  abandonedLast30Days: number;
}

// How long the account page waits for Bingo, in milliseconds. The data download has its own, longer limit.
export const STATS_TIMEOUT = 2000;

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= Number.MAX_SAFE_INTEGER;

function toLine(value: unknown): StatsLine | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const rate = v.winRate === null || (isNumber(v.winRate) && v.winRate <= 1);
  const calls = v.avgCallsInWin === null || isNumber(v.avgCallsInWin);
  if (!rate || !calls) return null;
  if (![v.played, v.wins, v.losses, v.draws].every(isCount)) return null;
  if (![v.currentStreak, v.bestStreak, v.lostOnClock].every(isCount)) return null;
  // The page draws won, drawn and lost as shares of played, so they must add up to it.
  if ((v.wins as number) + (v.losses as number) + (v.draws as number) !== v.played) return null;
  // Only the known fields are copied, so nothing else Bingo might add can reach the page.
  return {
    played: v.played as number,
    wins: v.wins as number,
    losses: v.losses as number,
    draws: v.draws as number,
    winRate: v.winRate as number | null,
    currentStreak: v.currentStreak as number,
    bestStreak: v.bestStreak as number,
    avgCallsInWin: v.avgCallsInWin as number | null,
    lostOnClock: v.lostOnClock as number,
  };
}

export function toBingoStats(value: unknown): BingoStats | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const people = toLine(v.people);
  const computer = toLine(v.computer);
  if (!people || !computer || !isCount(v.abandonedLast30Days)) return null;
  return { people, computer, abandonedLast30Days: v.abandonedLast30Days };
}

// Null for any failure: no binding, a method Bingo does not have yet, an error, a reply of the wrong shape, or
// no answer within the limit. The cause is not shown to the person, and nothing from the reply is logged.
export async function readBingoStats(
  bingo: GamesBinding | undefined,
  id: string,
  timeout: number
): Promise<BingoStats | null> {
  if (!bingo || typeof bingo.accountStats !== 'function') return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const asked = (async () => bingo.accountStats!(id))();
    asked.catch(() => {}); // a late failure after the limit must not go unhandled
    const reply = await Promise.race([
      asked,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeout);
      }),
    ]);
    return toBingoStats(reply);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
