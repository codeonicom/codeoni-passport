// The share of games won, as the account page says it: a whole percent and words that are exact comparisons.
import { expect, it } from 'vitest';
import { winShare } from '../worker/account-numbers';

const of = (wins: number, played: number) =>
  winShare({ played, wins, losses: played - wins, draws: 0 });

it('has no share at all before a game is played', () => {
  expect(of(0, 0)).toBeNull();
});

it('reads one game as all or nothing', () => {
  expect(of(1, 1)).toEqual({ percent: 100, words: 'Won every game' });
  expect(of(0, 1)).toEqual({ percent: 0, words: 'No wins yet' });
});

it.each([
  [16, 16, 100, 'Won every game'],
  [13, 16, 81, 'Won more than three in four'],
  [12, 16, 75, 'Won three in four'],
  [9, 16, 56, 'Won more than half'],
  [8, 16, 50, 'Won half'],
  [5, 16, 31, 'Won fewer than half'],
  [4, 16, 25, 'Won one in four'],
  [3, 16, 19, 'Won fewer than one in four'],
  [0, 16, 0, 'No wins yet'],
  [2, 3, 67, 'Won more than half'],
])('reads %i wins from %i games as %i%% and "%s"', (wins, played, percent, words) => {
  expect(of(wins, played)).toEqual({ percent, words });
});

it('never rounds to none or to all when that is not true', () => {
  expect(of(1, 300)!.percent).toBe(1);
  expect(of(199, 200)!.percent).toBe(99);
  expect(of(1, 300)!.words).toBe('Won fewer than one in four');
  expect(of(199, 200)!.words).toBe('Won more than three in four');
});

it('counts draws as games not won', () => {
  expect(winShare({ played: 4, wins: 2, losses: 0, draws: 2 })).toEqual({
    percent: 50,
    words: 'Won half',
  });
});
