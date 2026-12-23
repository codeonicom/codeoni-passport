// The account page: a back button, tabs, and either the overview or one game's numbers. Server-rendered, no script.
// Every value written in goes through escapeHtml, and the tab names come from a fixed list (account-arrival.ts).
import { type AccountRow, NAME_MAX_LENGTH } from './accounts';
import { type Arrival, GAMES, OVERVIEW } from './account-arrival';
import { type Tally, winShare } from './account-numbers';
import type { BingoStats, StatsLine } from './account-stats';
import { EMAIL_MAX_LENGTH, EMAIL_UNDO_DAYS } from './email';
import { canChangeEmail } from './email-change';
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
  /** The addresses a full account signs in with, each once. */
  emails: string[];
  /** A merge of a guest into this account is still waiting to be told to Bingo. */
  mergeWaiting: boolean;
  dev: boolean;
  problem?: string;
  /** The status of a page with a problem, when it is not 400. */
  status?: number;
  /** The form the person asked for. No form is shown until then. */
  open?: OpenForm;
  /** What was changed a moment ago. */
  saved?: 'name' | 'email';
}

export type OpenForm = 'name' | 'email' | 'delete';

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

// A pencil, drawn in the page because the content policy allows no image from anywhere else.
const PENCIL =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// A small button beside a value that opens the way to change it. The picture says nothing; the label names it.
const editLink = (href: string, label: string) =>
  `<a class="edit" href="${href}" aria-label="${label}" title="${label}">${PENCIL}</a>`;

// A link to one tab; the return address rides along so the back button survives a move between tabs.
function tabHref(key: string, returnTo: string, open?: OpenForm): string {
  const ret = returnTo === '/account' ? '' : `&return=${encodeURIComponent(returnTo)}`;
  return escapeHtml(`/account?tab=${key}${open ? `&open=${open}` : ''}${ret}`);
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

// Won, drawn and lost as one bar, each part as wide as its count. The words under it carry the numbers, so the
// bar is hidden from screen readers; the parts differ by fill and pattern as well as colour.
function tallyBar(t: Tally): string {
  const parts = (
    [
      ['won', t.wins],
      ['drawn', t.draws],
      ['lost', t.losses],
    ] as const
  )
    .filter(([, n]) => n > 0)
    .map(([cls, n]) => `<span class="${cls}" style="flex-grow:${n}"></span>`);
  return `<div class="bar" aria-hidden="true">${parts.join('')}</div>`;
}

// The record in words, then the bar and its key. Nothing when nothing has been played.
function record(t: Tally): string {
  const share = winShare(t);
  if (!share) return '';
  const key = `<li><span class="won"></span>${t.wins} won</li><li><span class="drawn"></span>${t.draws} drawn</li><li><span class="lost"></span>${t.losses} lost</li>`;
  return `<p class="verdict">${share.words}</p>
${tallyBar(t)}
<ul class="key">${key}</ul>\n`;
}

// One card per game on the overview: a line such as "Bingo: 24 games, 13 wins" that opens its tab, and the record.
function gameCards(view: AccountView): string {
  return GAMES.map((game) => {
    const { stats } = view;
    const total: Tally | null = stats && {
      played: stats.people.played + stats.computer.played,
      wins: stats.people.wins + stats.computer.wins,
      losses: stats.people.losses + stats.computer.losses,
      draws: stats.people.draws + stats.computer.draws,
    };
    const text = total
      ? `${plural(total.played, 'game', 'games')}, ${plural(total.wins, 'win', 'wins')}`
      : 'not available just now';
    const line = `<p class="line"><a href="${tabHref(game.key, view.returnTo)}">${escapeHtml(game.name)}: ${text}</a></p>`;
    if (!stats || !total) return `<div class="card">${line}</div>\n`;
    const share = winShare(total);
    const tiles = `${row('Games', String(total.played))}${share ? row('Win rate', `${share.percent}%`) : ''}${row('Abandoned, last 30 days', String(stats.abandonedLast30Days))}`;
    return `<div class="card">${line}\n${record(total)}<dl class="tiles">${tiles}</dl></div>\n`;
  }).join('');
}

const SAVED = { name: 'Name saved.', email: 'Email changed. Other browsers were signed out.' };

// The pencil goes while its form is open. An address that cannot be changed here is words alone.
function emailRow(view: AccountView): string {
  const { providers, emails, returnTo, open } = view;
  if (!emails.length) return '';
  const address = escapeHtml(emails.join(', '));
  if (open === 'email' || !canChangeEmail(providers, emails)) return row('Email', address);
  const edit = editLink(tabHref(OVERVIEW, returnTo, 'email'), 'Change email');
  return row('Email', `<span>${address}</span>${edit}`);
}

// Each value that can be changed has its pencil beside it. The name's pencil goes while its form is open.
function detailRows(view: AccountView): string {
  const { account, providers, returnTo, open } = view;
  const editName =
    open === 'name' ? '' : editLink(tabHref(OVERVIEW, returnTo, 'name'), 'Change display name');
  const choose = `/choose-username?return=${encodeURIComponent(returnTo)}`;
  const username = account.handle
    ? `<span>@${escapeHtml(account.handle)}</span>${editLink(choose, 'Change username')}`
    : `<span>not chosen yet</span><a href="${choose}">Choose one</a>`;
  const methods = PROVIDER_NAMES.filter(([key]) => providers.includes(key)).map(([, name]) => name);
  return `<dl class="rows">${row('Name', `<span>${escapeHtml(account.display_name)}</span>${editName}`)}${row('Username', username)}${emailRow(view)}${row('Member since', memberSince(account.created))}${methods.length ? row('Signs in with', methods.join(', ')) : ''}</dl>\n`;
}

const gamesSection = (view: AccountView) =>
  `<section class="games">\n<h3>Your games</h3>\n${gameCards(view)}</section>\n`;

// In reading order: details (with the download link beside their heading), games, then the delete zone. A phone
// shows them in one column; a wide screen in two, the details and the delete zone at the side and the games beside
// them. The name, email and delete forms are asked for with a link (`open`), and each has a way to close it.
function fullOverview(view: AccountView): string {
  const { account, returnTo, open } = view;
  const back = `<input type="hidden" name="return" value="${escapeHtml(returnTo)}">`;
  const cancel = `<a class="btn ghost" href="${tabHref(OVERVIEW, returnTo)}">Cancel</a>`;
  const link = (cls: string, form: OpenForm, text: string) =>
    `<a class="${cls}" href="${tabHref(OVERVIEW, returnTo, form)}">${text}</a>`;
  const nameForm =
    open === 'name'
      ? `<form method="post" action="/account/name">
${back}
<label>Display name<input name="name" value="${escapeHtml(account.display_name)}" maxlength="${NAME_MAX_LENGTH}" autocomplete="off" autofocus></label>
<div class="actions"><button type="submit">Save name</button>${cancel}</div>
</form>\n`
      : '';
  const emailForm =
    open === 'email' && canChangeEmail(view.providers, view.emails)
      ? `<form method="post" action="/account/email">
${back}
<label>New email address<input name="email" type="email" required maxlength="${EMAIL_MAX_LENGTH}" autocomplete="email" autofocus></label>
<p class="hint">We send a link to the new address. Nothing changes until you open it and confirm. Your current address is told, and can undo the change for ${EMAIL_UNDO_DAYS} days.</p>
<div class="actions"><button type="submit">Send confirmation link</button>${cancel}</div>
</form>\n`
      : '';
  const deleteZone =
    open === 'delete'
      ? `<h3>Delete your account permanently?</h3>
<p class="hint">This removes your account and cannot be undone. Type delete to confirm.</p>
<form method="post" action="/account/delete">
${back}
<label>Type delete<input name="confirm" autocomplete="off" required autofocus></label>
<div class="actions"><button class="danger" type="submit">Delete</button>${cancel}</div>
</form>`
      : `<p>${link('btn danger', 'delete', 'Delete my account')}</p>`;
  return `<div class="overview">
<section class="details">
<div class="head"><h3>Your details</h3><a class="aside" href="/account/data">Download my data</a></div>
${detailRows(view)}${nameForm}${emailForm}</section>
${gamesSection(view)}<section class="zone danger-zone">
${deleteZone}
</section>
</div>`;
}

function guestOverview(view: AccountView): string {
  const { account, returnTo } = view;
  return `<div class="overview">
<section class="details">
<h3>Your details</h3>
<p>Playing as ${escapeHtml(account.display_name)}, a guest on this browser. Sign in to keep your games on any device. A guest not used for 3 months is removed.</p>
<dl class="rows">${row('Member since', memberSince(account.created))}</dl>
<p><a class="btn" href="/sign-in?return=${encodeURIComponent(returnTo)}">Sign in</a></p>
</section>
${gamesSection(view)}</div>`;
}

// One side of a record: the words and bar, then the rest as tiles. The average is left out when there is no win to
// average, rather than shown as a dash.
function statsCard(title: string, line: StatsLine): string {
  const share = winShare(line);
  if (!share)
    return `<section class="card"><h3>${title}</h3><p class="hint">No games yet.</p></section>`;
  const calls =
    line.avgCallsInWin === null
      ? ''
      : row('Numbers called in an average win', line.avgCallsInWin.toFixed(1));
  const tiles = `${row('Games', String(line.played))}${row('Win rate', `${share.percent}%`)}${row('Wins in a row now', String(line.currentStreak))}${row('Most wins in a row', String(line.bestStreak))}${calls}${row('Lost on the clock', String(line.lostOnClock))}`;
  return `<section class="card"><h3>${title}</h3>
${record(line)}<dl class="tiles">${tiles}</dl></section>`;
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
  return `${notice}<div class="sides">
${statsCard('Against people', stats.people)}
${statsCard('Against the computer', stats.computer)}
</div>
<section class="card abandoned"><dl class="tiles">${row('Abandoned, last 30 days', String(stats.abandonedLast30Days))}</dl>
<p class="hint">A game counts as abandoned when you stop responding. Abandoned games are not counted above.</p></section>
<p><a href="${escapeHtml(home)}">See every game in Bingo</a></p>`;
}

export function accountPage(view: AccountView): Response {
  const { account, problem, arrival } = view;
  const alert = problem
    ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>\n`
    : view.saved
      ? `<p class="notice" role="status">${SAVED[view.saved]}</p>\n`
      : '';
  const overview = account.kind === 'full' ? fullOverview(view) : guestOverview(view);
  const content = arrival.selected === OVERVIEW ? overview : bingoTab(view);
  const signOut = postForm('/sign-out', view.returnTo, 'Sign out', 'ghost');
  const body = `${backButton(view)}<div class="head"><h2>Your account</h2>${signOut}</div>\n${alert}${tabsNav(view)}${content}`;
  return page('Your account', body, view.dev, problem ? (view.status ?? 400) : 200, 'wide');
}
