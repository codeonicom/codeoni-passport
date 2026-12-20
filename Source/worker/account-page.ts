// The account page: a back button, tabs, and either the overview or one game's numbers. Server-rendered, no script.
// Every value written in goes through escapeHtml, and the tab names come from a fixed list (account-arrival.ts).
import { type AccountRow, NAME_MAX_LENGTH } from './accounts';
import { type Arrival, GAMES, OVERVIEW } from './account-arrival';
import type { BingoStats, StatsLine } from './account-stats';
import { escapeHtml, page, postForm } from './pages';

export interface AccountView {
  account: AccountRow;
  /** The safe return address, "/account" when there is none. */
  returnTo: string;
  arrival: Arrival;
  /** Null when Bingo's numbers are not available. */
  stats: BingoStats | null;
  /** The sign-in methods of a full account, such as "google". */
  providers: string[];
  /** A merge of a guest into this account is still waiting to be told to Bingo. */
  mergeWaiting: boolean;
  dev: boolean;
  problem?: string;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
// In the order they are shown.
const PROVIDER_NAMES: readonly [string, string][] = [
  ['google', 'Google'],
  ['email', 'Email link'],
];

const memberSince = (created: number) => {
  const date = new Date(created);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const row = (label: string, value: string) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;

// A link to one tab; the return address rides along so the back button survives a move between tabs.
function tabHref(key: string, returnTo: string): string {
  const ret = returnTo === '/account' ? '' : `&return=${encodeURIComponent(returnTo)}`;
  return escapeHtml(`/account?tab=${key}${ret}`);
}

function backButton(view: AccountView): string {
  const { back } = view.arrival;
  if (!back) return '';
  const cls = back.fromGame ? 'btn ghost' : 'back';
  return `<p><a class="${cls}" href="${escapeHtml(back.href)}">${escapeHtml(back.label)}</a></p>\n`;
}

function tabsNav(view: AccountView): string {
  const links = view.arrival.tabs.map((tab) => {
    const current = tab.key === view.arrival.selected ? ' aria-current="page"' : '';
    return `<a href="${tabHref(tab.key, view.returnTo)}"${current}>${escapeHtml(tab.label)}</a>`;
  });
  return `<nav class="tabs" aria-label="Account sections">${links.join('')}</nav>\n`;
}

// One short line per game on the overview, such as "Bingo: 24 games, 13 wins".
function gameLines(view: AccountView): string {
  return GAMES.map((game) => {
    const { stats } = view;
    const text = stats
      ? `${plural(stats.people.played + stats.computer.played, 'game', 'games')}, ${plural(stats.people.wins + stats.computer.wins, 'win', 'wins')}`
      : 'not available just now';
    return `<p class="line"><a href="${tabHref(game.key, view.returnTo)}">${escapeHtml(game.name)}: ${text}</a></p>\n`;
  }).join('');
}

function overviewRows(view: AccountView): string {
  const { account, providers, returnTo } = view;
  const handle = account.handle ? `@${escapeHtml(account.handle)}` : 'not chosen yet';
  const change = `<a href="/choose-username?return=${encodeURIComponent(returnTo)}">${account.handle ? 'Change' : 'Choose one'}</a>`;
  const methods = PROVIDER_NAMES.filter(([key]) => providers.includes(key)).map(([, name]) => name);
  return `<dl class="rows">${row('Name', escapeHtml(account.display_name))}${row('Username', `${handle} ${change}`)}${row('Member since', memberSince(account.created))}${methods.length ? row('Signs in with', methods.join(', ')) : ''}</dl>\n`;
}

function fullOverview(view: AccountView): string {
  const { account, returnTo } = view;
  const signOut = postForm('/sign-out', returnTo, 'Sign out', 'ghost');
  return `${overviewRows(view)}${gameLines(view)}<form method="post" action="/account/name">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<label>Display name<input name="name" value="${escapeHtml(account.display_name)}" maxlength="${NAME_MAX_LENGTH}" autocomplete="off"></label>
<button type="submit">Save name</button>
</form>
<div class="actions"><a href="/account/data">Download my data</a>${signOut}</div>
<section class="zone danger-zone">
<h3>Delete my account</h3>
<p class="hint">This removes your account and cannot be undone. Type delete to confirm.</p>
<form method="post" action="/account/delete">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<label>Type delete<input name="confirm" autocomplete="off" required></label>
<button class="danger" type="submit">Delete my account</button>
</form>
</section>`;
}

function guestOverview(view: AccountView): string {
  const { account, returnTo } = view;
  return `<p>Playing as ${escapeHtml(account.display_name)}, a guest on this browser. Sign in to keep your games on any device. A guest not used for 3 months is removed.</p>
<dl class="rows">${row('Member since', memberSince(account.created))}</dl>
${gameLines(view)}<p><a class="btn" href="/sign-in?return=${encodeURIComponent(returnTo)}">Sign in</a></p>
${postForm('/sign-out', returnTo, 'Sign out', 'ghost')}`;
}

function statsRows(line: StatsLine): string {
  if (line.played === 0) return '<p class="hint">No games yet.</p>';
  const rate = line.winRate === null ? '-' : `${Math.round(line.winRate * 100)}%`;
  const calls = line.avgCallsInWin === null ? '-' : line.avgCallsInWin.toFixed(1);
  return `<dl class="rows">${row('Played', String(line.played))}${row('Won / lost / drawn', `${line.wins} / ${line.losses} / ${line.draws}`)}${row('Win rate', rate)}${row('Streak now / best', `${line.currentStreak} / ${line.bestStreak}`)}${row('Calls in a win', calls)}${row('Lost on the clock', String(line.lostOnClock))}</dl>`;
}

function bingoTab(view: AccountView): string {
  const { stats, mergeWaiting } = view;
  const home = GAMES.find((g) => g.key === 'bingo')!.home;
  const notice = mergeWaiting
    ? '<p class="notice">Games you played as a guest are still moving to this account. They will show here soon.</p>\n'
    : '';
  if (!stats) {
    return `${notice}<p class="notice">Your Bingo numbers are not available just now. Your games are safe.</p>
<p><a href="${escapeHtml(home)}">Go to Bingo</a></p>`;
  }
  return `${notice}<section class="stats"><h3>Against people</h3>${statsRows(stats.people)}</section>
<section class="stats"><h3>Against the computer</h3>${statsRows(stats.computer)}</section>
<section class="stats"><dl class="rows">${row('Abandoned, last 30 days', String(stats.abandonedLast30Days))}</dl>
<p class="hint">A game counts as abandoned when you stop responding. Abandoned games are not counted above.</p></section>
<p><a href="${escapeHtml(home)}">See every game in Bingo</a></p>`;
}

export function accountPage(view: AccountView): Response {
  const { account, problem, arrival } = view;
  const alert = problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>\n` : '';
  const overview = account.kind === 'full' ? fullOverview(view) : guestOverview(view);
  const content = arrival.selected === OVERVIEW ? overview : bingoTab(view);
  const body = `${backButton(view)}<h2>Your account</h2>\n${alert}${tabsNav(view)}${content}`;
  return page('Your account', body, view.dev, problem ? 400 : 200);
}
