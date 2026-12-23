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

// Each step compares whole numbers, so "more than half" means exactly that. Every line says what was achieved,
// never what was missed: a record under one in four is read as its count of wins, and one with no win yet as
// unbeaten when nothing was lost. "Nearly half" is at least two in five.
function wordsFor({ played, wins, losses }: Tally): string {
  if (wins === 0) return losses === 0 ? 'Unbeaten so far' : 'Playing for a first win';
  if (wins === played) return 'Won every game';
  if (4 * wins > 3 * played) return 'Won more than three in four';
  if (4 * wins === 3 * played) return 'Won three in four';
  if (2 * wins > played) return 'Won more than half';
  if (2 * wins === played) return 'Won half';
  if (5 * wins >= 2 * played) return 'Won nearly half';
  if (3 * wins > played) return 'Won more than one in three';
  if (3 * wins === played) return 'Won one in three';
  if (4 * wins > played) return 'Won more than one in four';
  if (4 * wins === played) return 'Won one in four';
  return wins === 1 ? '1 win so far' : `${wins} wins so far`;
}

/** Null when nothing has been played, as there is no share of nothing. */
export function winShare(tally: Tally): WinShare | null {
  const { played, wins } = tally;
  if (played === 0) return null;
  const rounded = Math.round((wins * 100) / played);
  const percent = wins === 0 ? 0 : wins === played ? 100 : Math.min(99, Math.max(1, rounded));
  return { percent, words: wordsFor(tally) };
}
