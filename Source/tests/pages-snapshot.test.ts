// Pins the full text of every page, so a change to how pages are built cannot alter a word.
// The shared stylesheet is cut out to keep the snapshot readable; the email body is pinned in email.test.ts.
import { expect, it } from 'vitest';
import type { AccountRow } from '../worker/accounts';
import { arrive } from '../worker/account-arrival';
import { type AccountView, accountPage } from '../worker/account-page';
import type { BingoStats, StatsLine } from '../worker/account-stats';
import {
  chooseUsernamePage,
  deletedPage,
  guestSignOutPage,
  messagePage,
  notFoundPage,
  signOutPage,
  usernameLockedPage,
} from '../worker/pages';
import { privacyPage } from '../worker/privacy-page';
import {
  checkEmailPage,
  confirmEmailChangePage,
  confirmEmailPage,
  signInPage,
  undoEmailChangePage,
} from '../worker/sign-in-pages';

const base: AccountRow = {
  id: 'id-1',
  kind: 'full',
  handle: 'ann_1',
  display_name: 'Ann <b>',
  created: 1_798_761_600_000,
  upgraded: 1,
  last_seen: 1,
  handle_changed: null,
  status: 'active',
};
const guest: AccountRow = { ...base, kind: 'guest', handle: null, upgraded: null };
const noHandle: AccountRow = { ...base, handle: null };
const back = 'https://bingo.codeoni.com/play?a=1&b="2"';
const site = 'https://codeoni.com/blog/a?b="1"';
const line: StatsLine = {
  played: 16,
  wins: 9,
  losses: 5,
  draws: 2,
  winRate: 0.5625,
  currentStreak: 2,
  bestStreak: 5,
  avgCallsInWin: 11.44,
  lostOnClock: 1,
};
const none: StatsLine = {
  played: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  winRate: null,
  currentStreak: 0,
  bestStreak: 0,
  avgCallsInWin: null,
  lostOnClock: 0,
};
const stats: BingoStats = {
  people: line,
  computer: { ...line, played: 8, wins: 4, losses: 4, draws: 0, winRate: 0.5 },
  abandonedLast30Days: 1,
};

// The account page as it is for one way of arriving; `over` changes anything else.
function account(returnTo: string, tab: string | null, over: Partial<AccountView> = {}) {
  const dev = over.dev ?? false;
  return () =>
    accountPage({
      account: base,
      returnTo,
      arrival: arrive(returnTo, over.problem ? 'overview' : tab, dev),
      stats,
      providers: ['email', 'google'],
      emails: ['ann@example.com'],
      mergeWaiting: false,
      dev,
      ...over,
    });
}

async function render(response: Response): Promise<string> {
  const html = (await response.text()).replace(/<style>[\s\S]*?<\/style>/, '<style>…</style>');
  return `${response.status}\n${JSON.stringify(Object.fromEntries(response.headers))}\n${html}`;
}

const pages: Record<string, () => Response> = {
  message: () => messagePage('A <title>', 'Some "text" & more', false, 418),
  messageWithAction: () =>
    messagePage('A title', 'Text', false, 200, { href: back, label: 'Go <on>' }),
  notFound: () => notFoundPage(false),
  chooseUsername: () => chooseUsernamePage({ returnTo: back, dev: false, current: null }),
  chooseUsernameProblem: () =>
    chooseUsernamePage({
      returnTo: back,
      dev: true,
      current: null,
      problem: 'Taken <already>',
      typed: 'a"<b',
    }),
  changeUsername: () => chooseUsernamePage({ returnTo: back, dev: false, current: 'ann_1' }),
  usernameLocked: () => usernameLockedPage('ann_1', 1_801_353_600_000, back, false),
  signIn: () => signInPage({ returnTo: back, dev: false, googleEnabled: false, current: null }),
  signInGoogleDevFull: () =>
    signInPage({
      returnTo: back,
      dev: true,
      googleEnabled: true,
      current: base,
      problem: 'Oops <x>',
      status: 429,
      typed: 'a"<x',
    }),
  signInFullNoHandle: () =>
    signInPage({ returnTo: back, dev: false, googleEnabled: true, current: noHandle }),
  signInGuest: () =>
    signInPage({ returnTo: back, dev: false, googleEnabled: false, current: guest }),
  signInNotice: () =>
    signInPage({
      returnTo: back,
      dev: false,
      googleEnabled: true,
      current: null,
      notice: 'Google sign-in was cancelled.',
    }),
  checkEmail: () =>
    checkEmailPage({ email: 'a&b@example.com', returnTo: back, dev: false, again: false }),
  checkEmailAgain: () =>
    checkEmailPage({ email: 'a@example.com', returnTo: back, dev: false, again: true }),
  confirmEmail: () =>
    confirmEmailPage({
      token: 'tok<1>',
      returnTo: back,
      email: 'a&b@example.com',
      guest: false,
      signedInAs: null,
      dev: false,
    }),
  confirmEmailGuest: () =>
    confirmEmailPage({
      token: 'tok1',
      returnTo: back,
      email: 'a@example.com',
      guest: true,
      signedInAs: null,
      dev: true,
    }),
  confirmEmailSwitching: () =>
    confirmEmailPage({
      token: 'tok1',
      returnTo: back,
      email: 'a@example.com',
      guest: false,
      signedInAs: 'Ann <b>',
      dev: false,
    }),
  accountGuest: account('/account', null, { account: guest, providers: [], emails: [] }),
  accountGuestProblem: account(back, null, {
    account: guest,
    providers: [],
    emails: [],
    problem: 'Bad <p>',
  }),
  accountFull: account(site, null),
  accountFullNoHandle: account('/account', null, {
    account: noHandle,
    providers: [],
    emails: [],
    stats: null,
    dev: true,
    problem: 'No',
  }),
  accountNameForm: account(site, null, { open: 'name' }),
  accountDeleteForm: account(back, 'overview', { open: 'delete' }),
  accountNameSaved: account(site, null, { saved: 'name' }),
  accountEmailForm: account(site, null, { open: 'email' }),
  accountEmailProblem: account(site, null, {
    open: 'email',
    problem: 'Too many <x>',
    status: 429,
  }),
  accountEmailSaved: account(site, null, { saved: 'email' }),
  accountGoogleOnly: account(site, null, { providers: ['google'] }),
  confirmEmailChange: () => confirmEmailChangePage('tok<1>', 'a&b@example.com', back, false),
  undoEmailChange: () => undoEmailChangePage('tok<1>', 'a&b@example.com', false),
  accountFromBingo: account(back, null),
  accountFromBingoGuest: account(back, null, { account: guest, providers: [], emails: [] }),
  accountBingoTabFromSite: account(site, 'bingo'),
  accountOtherSubdomain: account('https://dink.codeoni.com/x', null),
  accountBingoZeroes: account(back, null, {
    stats: { people: none, computer: none, abandonedLast30Days: 0 },
  }),
  accountBingoUnavailable: account(back, null, { stats: null }),
  accountOverviewUnavailable: account(site, null, { stats: null }),
  accountMergeWaiting: account(back, null, { mergeWaiting: true }),
  signOut: () => signOutPage(back, false),
  signOutGuest: () => guestSignOutPage(back, false),
  deleted: () => deletedPage(false),
  messageBlocked: () =>
    messagePage(
      'Could not sign in',
      'This account cannot sign in. If you think this is a mistake, write to pasan@dev.codeoni.com.',
      false,
      403
    ),
  privacy: () => privacyPage(true),
};

it.each(Object.keys(pages))('renders the %s page unchanged', async (name) => {
  expect(await render(pages[name]())).toMatchSnapshot();
});
