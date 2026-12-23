// The account page's tabs, the way back, and Bingo's numbers: what a person sees for each way of arriving.
import { env } from 'cloudflare:workers';
import { expect, it, vi } from 'vitest';
import { arrive } from '../worker/account-arrival';
import {
  STATS_TIMEOUT,
  readBingoStats,
  type BingoStats,
  type StatsLine,
} from '../worker/account-stats';
import { createGuest } from '../worker/accounts';
import type { GamesBinding } from '../worker/env';
import { pageHeaders } from '../worker/http';
import { createSession } from '../worker/sessions';
import { T, call, fullAccount } from './helpers';

const GAME = 'https://bingo.codeoni.com';
const SITE = 'https://codeoni.com';

async function signedIn(providers: string[] = []) {
  const account = await fullAccount();
  for (const provider of providers) {
    await env.DB.prepare(
      'INSERT INTO identities (provider, subject, account_id, email, created) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(provider, `${provider}-${account.id}`, account.id, `${account.id}@example.com`, T)
      .run();
  }
  return { id: account.id, cookie: `__Host-session=${await createSession(env.DB, account.id, T)}` };
}
async function guestIn() {
  const guest = await createGuest(env.DB, 'Gus', T);
  return {
    id: guest.id,
    cookie: `__Host-session=${await createSession(env.DB, guest.id, T)}`,
  };
}

const line = (over: Partial<StatsLine> = {}): StatsLine => ({
  played: 16,
  wins: 9,
  losses: 5,
  draws: 2,
  winRate: 0.5625,
  currentStreak: 2,
  bestStreak: 5,
  avgCallsInWin: 11.44,
  lostOnClock: 1,
  ...over,
});
const good: BingoStats = {
  people: line(),
  computer: line({ played: 8, wins: 4, losses: 4, draws: 0, winRate: 0.5 }),
  abandonedLast30Days: 3,
};
const zero = line({
  played: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  winRate: null,
  currentStreak: 0,
  bestStreak: 0,
  avgCallsInWin: null,
  lostOnClock: 0,
});
const bingoWith = (accountStats?: (id: string) => Promise<unknown>): GamesBinding => ({
  forgetAccount: async () => {},
  mergeAccount: async () => {},
  exportAccount: async () => [],
  ...(accountStats ? { accountStats } : {}),
});
const open = (path: string, cookie: string, BINGO?: GamesBinding, statsTimeout?: number) =>
  call(path, { cookie, env: { BINGO } }, { statsTimeout });
const bingoTab = (ret = `${GAME}/play`) => `/account?return=${encodeURIComponent(ret)}`;
const UNAVAILABLE = 'Your Bingo numbers are not available just now. Your games are safe.';
const current = (html: string) => [
  ...html.matchAll(/<a href="([^"]*)" aria-current="page">([^<]*)</g),
];
const tabs = (html: string) => html.match(/<nav class="tabs"[\s\S]*?<\/nav>/)![0];

it('arriving from Bingo puts the Bingo tab first and selected, with a way back to the exact address', async () => {
  const { cookie } = await signedIn();
  const html = await (
    await open(
      bingoTab(`${GAME}/play?game=7`),
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(html).toContain(`<a class="btn ghost" href="${GAME}/play?game=7">Back to Bingo</a>`);
  expect(tabs(html).indexOf('>Bingo<')).toBeLessThan(tabs(html).indexOf('>Overview<'));
  expect(current(html).map((m) => m[2])).toEqual(['Bingo']);
  expect(html).toContain('Against people');
  expect(html).toContain('56%');
  expect(html).toContain('11.4');
  expect(html).toContain('Won more than half');
  expect(html).toContain('9 won</li>');
  expect(html).toContain('2 drawn</li>');
  expect(html).toContain('5 lost</li>');
  expect(html).toContain(
    '<div class="bar" aria-hidden="true"><span class="won" style="flex-grow:9"></span><span class="drawn" style="flex-grow:2"></span><span class="lost" style="flex-grow:5"></span></div>'
  );
  expect(html).toContain('<dt>Win rate</dt><dd>56%</dd>');
  expect(html).toContain('<dt>Win rate</dt><dd>50%</dd>');
  expect(html).toContain('Won half');
  expect(html).toContain('Abandoned, last 30 days');
  expect(html).toContain('A game counts as abandoned when you stop responding.');
  expect(html).toContain('See every game in Bingo');
  expect(html).not.toContain('/account/data');
  expect(html).not.toContain('Save name');
});
it('keeps the return address on every tab link', async () => {
  const { cookie } = await signedIn();
  const ret = `${GAME}/play?game=7&x=1`;
  const html = await (
    await open(
      bingoTab(ret),
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  const encoded = encodeURIComponent(ret);
  expect(tabs(html)).toContain(`href="/account?tab=bingo&#38;return=${encoded}"`);
  expect(tabs(html)).toContain(`href="/account?tab=overview&#38;return=${encoded}"`);
  const overview = await (
    await open(
      `/account?tab=overview&return=${encoded}`,
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(current(overview).map((m) => m[2])).toEqual(['Overview']);
  expect(overview).toContain(`href="${ret.replace('&', '&#38;')}">Back to Bingo`);
});
it('shows a guest arriving from Bingo their own numbers, asked for by their own id', async () => {
  const { id, cookie } = await guestIn();
  const asked: string[] = [];
  const BINGO = bingoWith(async (who) => (asked.push(who), good));
  const html = await (await open(bingoTab(), cookie, BINGO)).text();
  expect(asked).toEqual([id]);
  expect(current(html).map((m) => m[2])).toEqual(['Bingo']);
  expect(html).toContain('Back to Bingo');
  expect(html).toContain('Against the computer');
});
it('arriving from codeoni.com shows the overview, the summary and a quiet way back', async () => {
  const { id, cookie } = await signedIn(['email', 'google']);
  const html = await (
    await open(
      `/account?return=${encodeURIComponent(`${SITE}/blog/a`)}`,
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(html).toContain(`<a class="back" href="${SITE}/blog/a">Back to codeoni.com</a>`);
  expect(html).not.toContain('Back to Bingo');
  expect(current(html).map((m) => m[2])).toEqual(['Overview']);
  expect(tabs(html).indexOf('>Overview<')).toBeLessThan(tabs(html).indexOf('>Bingo<'));
  expect(html).toContain('<dt>Member since</dt><dd>January 2027</dd>');
  expect(html).toContain('<dt>Signs in with</dt><dd>Google, Email link</dd>');
  // One address signs in both ways, so it is shown once.
  expect(html).toContain(`<dt>Email</dt><dd><span>${id}@example.com</span><a class="edit"`);
  expect(html).toContain('Bingo: 24 games, 13 wins');
  for (const kept of ['open=name', '/account/data', 'action="/sign-out"', 'open=delete'])
    expect(html).toContain(kept);
});
it('shows neither form until its link is followed, then that form with a way to close it', async () => {
  const { cookie } = await signedIn();
  const ret = `&return=${encodeURIComponent(`${GAME}/play`)}`;
  const at = async (query: string) =>
    (
      await open(
        `/account?tab=overview${query}${ret}`,
        cookie,
        bingoWith(async () => good)
      )
    ).text();
  const cancel = `<a class="btn ghost" href="/account?tab=overview${ret.replace('&', '&#38;')}">Cancel</a>`;

  const closed = await at('');
  expect(closed).not.toContain('action="/account/name"');
  expect(closed).not.toContain('action="/account/delete"');
  expect(closed).not.toContain('name="confirm"');
  // Each pencil is named for what it changes, as the picture itself says nothing.
  expect(closed).toMatch(
    /<a class="edit" href="[^"]*open=name[^"]*" aria-label="Change display name"/
  );
  // With no username yet there is nothing to edit, so that row asks in words.
  expect(closed).toMatch(/<a href="\/choose-username[^"]*">Choose one<\/a>/);
  expect(closed).toContain('>Delete my account</a>');
  // An unknown value opens nothing.
  expect(await at('&open=everything')).not.toContain('action="/account/');

  const name = await at('&open=name');
  expect(name).toContain('action="/account/name"');
  expect(name).toContain('<button type="submit">Save name</button>');
  expect(name).toContain(cancel);
  expect(name).not.toContain('action="/account/delete"');
  expect(name).not.toContain('Change display name');

  const del = await at('&open=delete');
  expect(del).toContain('<h3>Delete your account permanently?</h3>');
  expect(del).toContain('action="/account/delete"');
  expect(del).toContain('<button class="danger" type="submit">Delete</button>');
  expect(del).toContain(cancel);
  expect(del).not.toContain('action="/account/name"');
  expect(current(del).map((m) => m[2])).toEqual(['Overview']);
});
it('says the name was saved on the page the rename lands on, and nowhere else', async () => {
  const { cookie } = await signedIn();
  const saved = await open('/account?tab=overview&saved=name', cookie);
  expect(await saved.text()).toContain('<p class="notice" role="status">Name saved.</p>');
  expect(await (await open('/account?tab=overview', cookie)).text()).not.toContain('Name saved.');
});
it('the overview opens the Bingo tab from the games line, and can be reached with no way back', async () => {
  const { cookie } = await signedIn(['email']);
  const html = await (
    await open(
      '/account',
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(html).not.toContain('Back to');
  expect(current(html).map((m) => m[2])).toEqual(['Overview']);
  expect(html).toContain('<dd>Email link</dd>');
  expect(html).toContain('<a href="/account?tab=bingo">Bingo: 24 games, 13 wins</a>');
  const tab = await (
    await open(
      '/account?tab=bingo',
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(current(tab).map((m) => m[2])).toEqual(['Bingo']);
  expect(tab).not.toContain('Back to');
});
it('shows a guest the overview with the sign-in button and their own game line', async () => {
  const { cookie } = await guestIn();
  const html = await (
    await open(
      '/account',
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(html).toContain('Playing as Gus, a guest on this browser.');
  expect(html).toContain('/sign-in?return=%2Faccount');
  expect(html).toContain('<dt>Member since</dt>');
  expect(html).not.toContain('Signs in with');
  expect(html).toContain('Bingo: 24 games, 13 wins');
});

it.each([
  ['another CodeOni subdomain', 'https://dink.codeoni.com/x'],
  ['the www address of the site', 'https://www.codeoni.com/'],
  ['a lookalike host', 'https://bingo.codeoni.com.evil.example/'],
  ['a host that only ends the same', 'https://notbingo.codeoni.com/'],
  ['an insecure address', 'http://bingo.codeoni.com/'],
  ['a port on the game', 'https://bingo.codeoni.com:8443/'],
  ['an address with a user name', 'https://bingo.codeoni.com@evil.example/'],
  ['a script address', 'javascript:alert(1)'],
  ['another site', 'https://evil.example/'],
])('shows no way back for %s, and never links to it', async (_name, ret) => {
  const { cookie } = await signedIn();
  const html = await (
    await open(
      `/account?return=${encodeURIComponent(ret)}`,
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(html).not.toContain('Back to');
  expect(html).not.toContain('class="back"');
  expect(html).not.toMatch(/href="https?:\/\/(?!codeoni\.com|bingo\.codeoni\.com)/);
  expect(html).not.toContain('evil.example');
  expect(current(html).map((m) => m[2])).toEqual(['Overview']);
});
it('matches the way back by whole origin through the clients table, local copies only in development', () => {
  expect(arrive(`${GAME}/x`, null, false).back).toEqual({
    href: `${GAME}/x`,
    label: 'Back to Bingo',
    fromGame: true,
  });
  expect(arrive(`${SITE}/`, null, false).back?.label).toBe('Back to codeoni.com');
  expect(arrive('https://bingo.codeoni.com.evil.example/', null, false).back).toBeNull();
  expect(arrive('/account', null, false).back).toBeNull();
  for (const port of ['8787', '8788', '5173'])
    for (const host of ['127.0.0.1', 'localhost']) {
      expect(arrive(`http://${host}:${port}/p`, null, false).back).toBeNull();
      expect(arrive(`http://${host}:${port}/p`, null, true).back?.label).toBe('Back to Bingo');
    }
  expect(arrive('http://localhost:4173/p', null, true).back?.label).toBe('Back to codeoni.com');
  expect(arrive('http://localhost:4173/p', null, false).back).toBeNull();
  expect(arrive('http://127.0.0.1:8789/p', null, true).back).toBeNull();
  expect(arrive('http://127.0.0.1:9999/p', null, true).back).toBeNull();
});
it.each(['nope', 'constructor', '__proto__', '<script>alert(1)</script>', 'BINGO', ''])(
  'reads the unknown tab %j as the default and never writes it into the page',
  async (tab) => {
    const { cookie } = await signedIn();
    const BINGO = bingoWith(async () => good);
    const direct = await (
      await open(`/account?tab=${encodeURIComponent(tab)}`, cookie, BINGO)
    ).text();
    expect(current(direct).map((m) => m[2])).toEqual(['Overview']);
    const fromGame = await (
      await open(`${bingoTab()}&tab=${encodeURIComponent(tab)}`, cookie, BINGO)
    ).text();
    expect(current(fromGame).map((m) => m[2])).toEqual(['Bingo']);
    if (tab) expect(direct + fromGame).not.toContain(tab);
  }
);

it('shows both lines of numbers, and a plain line for a side with no games', async () => {
  const { cookie } = await signedIn();
  const html = await (
    await open(
      '/account?tab=bingo',
      cookie,
      bingoWith(async () => ({ ...good, people: zero }))
    )
  ).text();
  expect(html).toContain('No games yet.');
  expect(html).toContain('Against the computer');
  const none = await (
    await open(
      '/account?tab=bingo',
      cookie,
      bingoWith(async () => ({ people: zero, computer: zero, abandonedLast30Days: 0 }))
    )
  ).text();
  expect(none.match(/No games yet\./g)).toHaveLength(2);
  expect(none).toContain('<dt>Abandoned, last 30 days</dt><dd>0</dd>');
  expect(none).not.toContain(UNAVAILABLE);
  expect(
    await (
      await open(
        '/account',
        cookie,
        bingoWith(async () => ({ people: zero, computer: zero, abandonedLast30Days: 0 }))
      )
    ).text()
  ).toContain('Bingo: 0 games, 0 wins');
});

it('sums both sides on the overview card, and leaves out the average when there is no win', async () => {
  const { cookie } = await signedIn();
  const overview = await (
    await open(
      '/account',
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  expect(overview).toContain('Won more than half');
  expect(overview).toContain('13 won</li>');
  expect(overview).toContain('9 lost</li>');
  const lost = line({ played: 3, wins: 0, losses: 3, draws: 0, winRate: 0, avgCallsInWin: null });
  const tab = await (
    await open(
      '/account?tab=bingo',
      cookie,
      bingoWith(async () => ({ ...good, people: lost, computer: zero }))
    )
  ).text();
  expect(tab).toContain('Playing for a first win');
  expect(tab).toContain('<dt>Win rate</dt><dd>0%</dd>');
  expect(tab).toContain('<span class="lost" style="flex-grow:3">');
  expect(tab).not.toContain('class="won" style');
  expect(tab).not.toContain('Numbers called in an average win');
});

const slow = () => new Promise<never>(() => {});
const odd: [string, unknown][] = [
  ['nothing', null],
  ['a text', 'numbers'],
  ['an empty object', {}],
  ['no computer line', { people: line(), abandonedLast30Days: 1 }],
  ['a text for the count', { ...good, abandonedLast30Days: '3' }],
  ['a negative count', { ...good, abandonedLast30Days: -1 }],
  ['a fractional count', { ...good, abandonedLast30Days: 1.5 }],
  ['a line with a missing field', { ...good, people: { ...line(), wins: undefined } }],
  ['a win rate over one', { ...good, people: line({ winRate: 2 }) }],
  ['ends that do not add up to played', { ...good, people: line({ played: 17 }) }],
  ['a text in a line', { ...good, computer: line({ played: '8' as never }) }],
  ['a line that is a list', { ...good, people: [] }],
  ['a count of 1e21', { ...good, abandonedLast30Days: 1e21 }],
  ['a count past the safe integers', { ...good, abandonedLast30Days: Number.MAX_SAFE_INTEGER + 1 }],
  ['an infinite count', { ...good, abandonedLast30Days: Infinity }],
  ['an average of 1e21', { ...good, people: line({ avgCallsInWin: 1e21 }) }],
  ['an infinite number', { ...good, people: line({ avgCallsInWin: Infinity }) }],
];
const failures: [string, GamesBinding | undefined, number?][] = [
  ['slower than the limit', bingoWith(slow), 30],
  [
    'an error thrown',
    bingoWith(async () => {
      throw new Error('boom');
    }),
  ],
  [
    'an error thrown at once',
    bingoWith(() => {
      throw new Error('boom');
    }),
  ],
  ['a method Bingo does not have yet', bingoWith()],
  ['no Bingo at all', undefined],
  ...odd.map(([name, reply]): [string, GamesBinding] => [
    `a reply of ${name}`,
    bingoWith(async () => reply),
  ]),
];
it.each(failures)(
  'still answers 200 with the "not available" wording when Bingo gives %s',
  async (_name, BINGO, timeout) => {
    const { cookie } = await signedIn();
    const tab = await open('/account?tab=bingo', cookie, BINGO, timeout);
    expect(tab.status).toBe(200);
    const html = await tab.text();
    expect(html).toContain(UNAVAILABLE);
    expect(html).toContain('<a href="https://bingo.codeoni.com/me">Go to Bingo</a>');
    expect(html).not.toContain('Against people');
    const overview = await (await open('/account', cookie, BINGO, timeout)).text();
    expect(overview).toContain('Bingo: not available just now');
    expect(overview).toContain('/account/data');
  }
);
it('waits for Bingo no longer than two seconds, and does not show numbers that arrive late', async () => {
  expect(STATS_TIMEOUT).toBe(2000);
  const { cookie } = await signedIn();
  const late = bingoWith(() => new Promise((resolve) => setTimeout(() => resolve(good), 80)));
  expect(await (await open('/account?tab=bingo', cookie, late, 20)).text()).toContain(UNAVAILABLE);
  expect(await (await open('/account?tab=bingo', cookie, late, 2000)).text()).toContain(
    'Against people'
  );
});
it('copies only the known fields from Bingo into the page', async () => {
  const { cookie } = await signedIn();
  const extra = { ...good, secret: 'LEAK-1', people: { ...line(), email: 'LEAK-2' } };
  const html = await (
    await open(
      '/account?tab=bingo',
      cookie,
      bingoWith(async () => extra)
    )
  ).text();
  expect(html).toContain('Against people');
  expect(html).not.toContain('LEAK');
});

const addMerge = (from: string, to: string) =>
  env.DB.prepare(
    "INSERT INTO game_notices (kind, account_id, to_id, created) VALUES ('merge', ?, ?, ?)"
  )
    .bind(from, to, T)
    .run();
it('says on the Bingo tab that a merge is still waiting, without sending it', async () => {
  const mine = await signedIn();
  const other = await signedIn();
  await addMerge('guest-x', other.id);
  const log: string[] = [];
  const BINGO: GamesBinding = {
    ...bingoWith(async () => good),
    mergeAccount: async (from, to) => void log.push(`merge ${from} ${to}`),
  };
  const notice =
    'Games you played as a guest are still moving to this account. They will show here soon.';
  expect(await (await open('/account?tab=bingo', mine.cookie, BINGO)).text()).not.toContain(notice);
  await addMerge('guest-y', mine.id);
  const html = await (await open('/account?tab=bingo', mine.cookie, BINGO)).text();
  expect(html).toContain(notice);
  expect(html).toContain('Against people');
  expect(await (await open('/account?tab=bingo', mine.cookie, bingoWith())).text()).toContain(
    notice
  );
  expect(log).toEqual([]);
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_notices').first<{
    n: number;
  }>();
  expect(left!.n).toBe(2);
});

it('keeps the forms and their protections when a deletion fails, on the overview even from a game', async () => {
  const { cookie } = await signedIn();
  const page = await (
    await open(
      `/account?tab=overview&open=delete&return=${encodeURIComponent(`${GAME}/play`)}`,
      cookie,
      bingoWith(async () => good)
    )
  ).text();
  // Post exactly what the rendered delete form carries, plus what the person types.
  const form = page.match(/<form method="post" action="\/account\/delete">[\s\S]*?<\/form>/)![0];
  const fields = new URLSearchParams({ confirm: 'nope' });
  for (const m of form.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g))
    fields.set(m[1], m[2]);
  expect(fields.get('return')).toBe(`${GAME}/play`);
  const response = await call('/account/delete', {
    method: 'POST',
    body: fields,
    headers: { Origin: 'https://passport.codeoni.com' },
    cookie,
  });
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain('Type the word delete to confirm.');
  expect(html).toContain('action="/account/delete"');
  expect(html).not.toContain('action="/account/name"');
  expect(html).toContain(`<a class="btn ghost" href="${GAME}/play">Back to Bingo</a>`);
  expect(current(html).map((m) => m[2])).toEqual(['Overview']);
  const refused = await call('/account/delete', {
    method: 'POST',
    body: new URLSearchParams({ confirm: 'delete' }),
    headers: { Origin: GAME },
    cookie,
  });
  expect(refused.status).toBe(403);
});
it('runs no script and keeps the same policy on every state of the page', async () => {
  const { cookie } = await signedIn();
  const policy = pageHeaders(false)['Content-Security-Policy'];
  for (const path of ['/account', '/account?tab=bingo', bingoTab(), `/account?return=${SITE}/`]) {
    const response = await open(
      path,
      cookie,
      bingoWith(async () => good)
    );
    expect(response.headers.get('Content-Security-Policy')).toBe(policy);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toMatch(/<script|\son[a-z]+=|javascript:/i);
  }
  expect(policy).toContain("default-src 'none'");
  expect(policy).not.toContain('script-src');
});
it('leaves no timer behind, and no unhandled rejection from a call that fails after the limit', async () => {
  vi.useFakeTimers();
  try {
    let rejectLate!: (error: Error) => void;
    const late = bingoWith(() => new Promise((_, reject) => (rejectLate = reject)));
    const asked = readBingoStats(late, 'id', 2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await asked).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    rejectLate(new Error('too late'));
    await vi.advanceTimersByTimeAsync(10);
    const quick = readBingoStats(
      bingoWith(async () => good),
      'id',
      2000
    );
    expect(await quick).toEqual(good);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
