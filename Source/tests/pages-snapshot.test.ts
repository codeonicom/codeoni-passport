// Pins the full text of every page, so a change to how pages are built cannot alter a word.
// The shared stylesheet is cut out to keep the snapshot readable; the email body is pinned in email.test.ts.
import { expect, it } from 'vitest';
import type { AccountRow } from '../worker/accounts';
import {
  accountPage,
  checkEmailPage,
  chooseUsernamePage,
  confirmEmailPage,
  deletedPage,
  messagePage,
  privacyPage,
  signInPage,
  signOutPage,
} from '../worker/pages';

const base: AccountRow = {
  id: 'id-1',
  kind: 'full',
  handle: 'ann_1',
  display_name: 'Ann <b>',
  created: 1,
  upgraded: 1,
  last_seen: 1,
  handle_changed: null,
  status: 'active',
};
const guest: AccountRow = { ...base, kind: 'guest', handle: null, upgraded: null };
const noHandle: AccountRow = { ...base, handle: null };
const back = 'https://bingo.codeoni.com/play?a=1&b="2"';

async function render(response: Response): Promise<string> {
  const html = (await response.text()).replace(/<style>[\s\S]*?<\/style>/, '<style>…</style>');
  return `${response.status}\n${JSON.stringify(Object.fromEntries(response.headers))}\n${html}`;
}

const pages: Record<string, () => Response> = {
  message: () => messagePage('A <title>', 'Some "text" & more', false, 418),
  chooseUsername: () => chooseUsernamePage(back, false),
  chooseUsernameProblem: () => chooseUsernamePage(back, true, 'Taken <already>'),
  signIn: () => signInPage({ returnTo: back, dev: false, googleEnabled: false, current: null }),
  signInGoogleDevFull: () =>
    signInPage({
      returnTo: back,
      dev: true,
      googleEnabled: true,
      current: base,
      problem: 'Oops <x>',
      status: 429,
    }),
  signInFullNoHandle: () =>
    signInPage({ returnTo: back, dev: false, googleEnabled: true, current: noHandle }),
  signInGuest: () =>
    signInPage({ returnTo: back, dev: false, googleEnabled: false, current: guest }),
  checkEmail: () => checkEmailPage(false),
  confirmEmail: () => confirmEmailPage('tok<1>', back, 'a&b@example.com', false, false),
  confirmEmailGuest: () => confirmEmailPage('tok1', back, 'a@example.com', true, true),
  accountGuest: () => accountPage({ account: guest, returnTo: back, backTo: null, dev: false }),
  accountGuestProblem: () =>
    accountPage({ account: guest, returnTo: back, backTo: back, dev: false, problem: 'Bad <p>' }),
  accountFull: () => accountPage({ account: base, returnTo: back, backTo: back, dev: false }),
  accountFullNoHandle: () =>
    accountPage({
      account: noHandle,
      returnTo: '/account',
      backTo: null,
      dev: true,
      problem: 'No',
    }),
  signOut: () => signOutPage(back, false),
  deleted: () => deletedPage(false),
  privacy: () => privacyPage(true),
};

it.each(Object.keys(pages))('renders the %s page unchanged', async (name) => {
  expect(await render(pages[name]())).toMatchSnapshot();
});
