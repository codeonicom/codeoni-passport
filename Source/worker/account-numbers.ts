// The account page's plain reading of a record: how many were won, as a percentage and in words. Worked out here
// from the whole counts, so the words are exact comparisons and never a rounded guess.

/** Games played, and how they ended; the three ends add up to played. */
export interface Tally {
  played: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface WinShare {
  /** Whole percent of games won, never 0 when something was won and never 100 when something was not. */
  percent: number;
  /** Such as "Won more than half". */
  words: string;
}

// Each step compares whole numbers, so "more than half" means exactly that.
function wordsFor(wins: number, played: number): string {
  if (wins === 0) return 'No wins yet';
  if (wins === played) return 'Won every game';
  if (4 * wins > 3 * played) return 'Won more than three in four';
  if (4 * wins === 3 * played) return 'Won three in four';
  if (2 * wins > played) return 'Won more than half';
  if (2 * wins === played) return 'Won half';
  if (4 * wins > played) return 'Won fewer than half';
  if (4 * wins === played) return 'Won one in four';
  return 'Won fewer than one in four';
}

/** Null when nothing has been played, as there is no share of nothing. */
export function winShare({ played, wins }: Tally): WinShare | null {
  if (played === 0) return null;
  const rounded = Math.round((wins * 100) / played);
  const percent = wins === 0 ? 0 : wins === played ? 100 : Math.min(99, Math.max(1, rounded));
  return { percent, words: wordsFor(wins, played) };
}
