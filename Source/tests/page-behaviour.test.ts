// What the pages do for a person: the guest's warning, ways on from a message, and errors tied to their fields.
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { createGuest, getAccount } from '../worker/accounts';
import { createLoginToken } from '../worker/email';
import { createSession } from '../worker/sessions';
import { handleLockedUntil, setHandle } from '../worker/usernames';
import { addIdentity, ask, changed, cookieFor, person, requested } from './email-change-helpers';
import { T, call, fullAccount } from './helpers';

const ORIGIN = 'https://passport.codeoni.com';
const HTML = { Accept: 'text/html,application/xhtml+xml' };
const GAME = 'https://bingo.codeoni.com/play';
const post = (path: string, fields: Record<string, string>, cookie?: string, ip = '10.7.0.1') =>
  call(
    path,
    {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip },
      cookie,
    },
    { sendEmail: async () => {} }
  );
const text = async (path: string, cookie?: string) => (await call(path, { cookie })).text();
async function guest() {
  const account = await createGuest(env.DB, 'Gus', T);
  return { id: account.id, cookie: await cookieFor(account.id) };
}

it('sends a guest sign-out through a page that says what is lost, and changes nothing by itself', async () => {
  const who = await guest();
  const ret = encodeURIComponent(GAME);
  expect(await text(`/account?return=${ret}`, who.cookie)).toContain(
    `<a class="btn ghost" href="/sign-out?return=${ret}">Sign out</a>`
  );
  const html = await text(`/sign-out?return=${ret}`, who.cookie);
  expect(html).toContain('You are a guest. If you sign out, you cannot get these games back.');
  expect(html).toContain(`href="/sign-in?return=${ret}">Sign in to keep them</a>`);
  expect(html).toContain('<button class="danger" type="submit">Sign out and lose them</button>');
  expect(html).toContain(`href="${GAME}">Cancel</a>`);
  expect(await text('/account', who.cookie)).toContain('Playing as Gus');
  const out = await post('/sign-out', { return: GAME }, who.cookie);
  expect(out.status).toBe(303);
  expect(out.headers.get('Location')).toBe(GAME);
});
it('keeps the plain sign-out for a full account', async () => {
  const account = await fullAccount();
  const cookie = await cookieFor(account.id);
  expect(await text('/sign-out', cookie)).not.toContain('You are a guest');
  expect(await text('/account', cookie)).toContain('<form method="post" action="/sign-out">');
});

it('never sends the sign-out page anywhere but a CodeOni address', async () => {
  const who = await guest();
  const html = await text('/sign-out?return=https://evil.example/', who.cookie);
  expect(html).not.toContain('evil.example');
});

it('offers a new link from an expired one, keeping the return address', async () => {
  const response = await call(`/auth/email/confirm?token=bad&return=${GAME}`);
  expect(response.status).toBe(400);
  expect(await response.text()).toContain(
    `href="/sign-in?return=${encodeURIComponent(GAME)}">Get a new link</a>`
  );
});

it('names the other account a sign-in link would replace, and only then', async () => {
  const mine = await person();
  const token = await createLoginToken(env.DB, 'someone-else@example.com', T);
  const other = await text(`/auth/email/confirm?token=${token}`, mine.cookie);
  expect(other).toContain('You are signed in as Full.');
  expect(other).toContain('Continuing switches this browser to someone-else@example.com.');
  const own = await createLoginToken(env.DB, mine.email, T);
  expect(await text(`/auth/email/confirm?token=${own}`, mine.cookie)).not.toContain(
    'You are signed in as'
  );
});

it('shows the address and resends through the same limits', async () => {
  const fields = { email: 'resend@example.com', return: GAME };
  const first = await (await post('/auth/email', fields)).text();
  expect(first).toContain('We sent a link to <span class="address">resend@<wbr>example.com</span>');
  expect(first).not.toContain('Sent again.');
  const second = await post('/auth/email', { ...fields, again: '1' });
  expect(await second.text()).toContain('Sent again.');
  expect((await post('/auth/email', { ...fields, again: '1' })).status).toBe(200);
  const fourth = await post('/auth/email', { ...fields, again: '1' });
  expect(fourth.status).toBe(429);
  const html = await fourth.text();
  expect(html).toContain('Too many sign-in emails. Try again in about an hour.');
  expect(html).not.toContain('Google');
  expect(html).toContain('value="resend@example.com"');
  expect(html).not.toMatch(/<input[^>]*aria-invalid/);
});

it('puts a refused address back beside its error, tied to the field', async () => {
  const response = await post('/auth/email', { email: 'a"<b' });
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain('<title>Error: Sign in - CodeOni Passport</title>');
  expect(html).toContain('value="a&#34;&#60;b"');
  expect(html).toContain('autofocus aria-describedby="email-problem" aria-invalid="true"></label>');
  expect(html).toContain('<p class="problem" id="email-problem" role="alert">');
});

it('refuses a blank name beside its field, without changing it', async () => {
  const account = await fullAccount();
  const cookie = await cookieFor(account.id);
  const response = await post('/account/name', { name: ' \u200b ' }, cookie);
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain('<p class="problem" id="name-problem" role="alert">Type a name.</p>');
  expect(html).toContain('aria-describedby="name-hint name-problem" aria-invalid="true"');
  expect((await getAccount(env.DB, account.id))!.display_name).toBe('Full');
});

it('says a changed username was saved, then that it is locked until a date', async () => {
  const account = await fullAccount();
  const cookie = await cookieFor(account.id);
  expect(await setHandle(env.DB, account, 'first_name', T - 40 * 86_400_000)).toBeNull();
  const form = await text('/choose-username', cookie);
  expect(form).toContain('<h1>Change your username</h1>');
  expect(form).toContain('Your username is @first_name.');
  const changedName = await post(
    '/choose-username',
    { handle: 'second_name', return: GAME },
    cookie
  );
  expect(changedName.headers.get('Location')).toBe(
    `/account?tab=overview&saved=username&return=${encodeURIComponent(GAME)}`
  );
  expect(await text('/account?tab=overview&saved=username', cookie)).toContain('Username saved.');
  const locked = await text('/choose-username', cookie);
  expect(locked).toContain('You can change it again on ');
  expect(locked).not.toContain('<form');
  expect((await post('/choose-username', { handle: 'third_name' }, cookie)).status).toBe(400);
  expect((await getAccount(env.DB, account.id))!.handle).toBe('second_name');
  expect(handleLockedUntil({ ...account, handle_changed: null }, T)).toBeNull();
});

it('sends a signed-out person on an email-change link to sign in, carrying no token', async () => {
  const who = await person();
  const other = await person();
  const token = await requested(who, who.next);
  for (const cookie of [undefined, other.cookie]) {
    const response = await call(`/account/email/confirm?token=${token}`, { cookie });
    expect(response.status).toBe(403);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    const html = await response.text();
    expect(html).toContain('<a class="btn" href="/sign-in?return=%2Faccount">Sign in</a>');
    expect(html).not.toContain(token);
    expect(html).not.toContain('email%2Fconfirm');
  }
  // Signing in in between leaves the link good.
  expect((await call(`/account/email/confirm?token=${token}`, { cookie: who.cookie })).status).toBe(
    200
  );
});

it('keeps a refused new address in the form', async () => {
  const who = await person();
  const html = await (await ask(who, who.email)).text();
  expect(html).toContain(`value="${who.email}" required`);
  expect(html).toContain('<p class="problem" id="email-problem" role="alert">');
});

it('gives a way on after an email change is undone', async () => {
  const who = await person();
  const undo = await changed(who, who.next);
  const html = await (await post('/account/email/undo', { token: undo })).text();
  expect(html).toContain('<a class="btn" href="/sign-in">Sign in</a>');
});

it('says why a Google-only address has no pencil', async () => {
  const account = await fullAccount();
  await addIdentity(account.id, 'google', 'g@example.com');
  const cookie = `__Host-session=${await createSession(env.DB, account.id, T)}`;
  expect(await text('/account', cookie)).toContain('Comes from Google.');
});

it('shows not found as a page to a browser and as text to anything else', async () => {
  const page = await call('/nowhere', { headers: HTML });
  expect(page.status).toBe(404);
  expect(await page.text()).toContain('<h1>Page not found</h1>');
  for (const response of [await call('/nowhere'), await call('/api/nowhere', { headers: HTML })]) {
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not found.');
  }
});

it('sends a signed-out browser asking for the download to sign in', async () => {
  const browser = await call('/account/data', { headers: HTML });
  expect(browser.status).toBe(303);
  expect(browser.headers.get('Location')).toBe('/sign-in?return=%2Faccount');
  expect((await call('/account/data')).status).toBe(403);
});

it('serves the mark as the icon', async () => {
  const response = await call('/favicon.ico');
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('image/svg+xml');
});

it.each(['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'])(
  'serves a 180 by 180 opaque PNG at %s',
  async (path) => {
    const response = await call(path);
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=86400',
      'content-security-policy': "default-src 'none'",
      'x-content-type-options': 'nosniff',
    });
    const bytes = await response.arrayBuffer();
    expect([...new Uint8Array(bytes, 0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    // The header chunk: width, height, then bit depth and colour type (2 and 3 have no alpha channel).
    const png = new DataView(bytes);
    expect([png.getUint32(16), png.getUint32(20)]).toEqual([180, 180]);
    expect([2, 3]).toContain(png.getUint8(25));
    expect((await call(path, { method: 'POST' })).status).toBe(404);
  }
);

it('tells a blocked account who to write to, once, and gives it no session', async () => {
  const account = await fullAccount();
  await addIdentity(account.id, 'email', 'blocked@example.com');
  await env.DB.prepare("UPDATE accounts SET status = 'banned' WHERE id = ?").bind(account.id).run();
  const token = await createLoginToken(env.DB, 'blocked@example.com', T);
  const response = await post('/auth/email/confirm', { token });
  expect(response.status).toBe(403);
  expect(response.headers.get('Set-Cookie')).toBeNull();
  const html = await response.text();
  expect(html).toContain(
    '<p>This account cannot sign in. If you think this is a mistake, write to <a href="mailto:pasan@dev.codeoni.com">pasan@dev.codeoni.com</a>.</p>'
  );
  expect(html.match(/mailto:/g)).toHaveLength(1);
  expect(html).not.toContain('Need help?');
});
