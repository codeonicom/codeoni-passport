import { expect, it } from 'vitest';
import { deletedPage, messagePage, notFoundPage } from '../worker/pages';
import { privacyPage } from '../worker/privacy-page';
import { signInPage } from '../worker/sign-in-pages';

it('wraps every page in the shared layout: wordmark, privacy link, no script', async () => {
  const html = await privacyPage(false).text();
  expect(html).toContain(
    '<a class="word" href="/account">code<span class="oni">oni</span> <span class="sub">passport</span></a>'
  );
  expect(html.match(/<h1>[^<]*<\/h1>/g)).toEqual(['<h1>Privacy</h1>']);
  expect(html).toContain('<link rel="icon" href="/favicon.ico" type="image/svg+xml">');
  expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
  expect(html).toContain(
    '<footer class="bottom"><nav aria-label="CodeOni"><a href="https://codeoni.com">by CodeOni</a><a href="https://codeoni.com/playground">Playground</a><a href="https://codeoni.com/projects/passport">About Passport</a></nav><a href="/privacy">Privacy</a></footer>'
  );
  expect(html).not.toContain('<script');
});

it('tells a deleted account that its games stay as "Deleted player"', async () => {
  const text = await deletedPage(false).text();
  expect(text).toContain('Deleted player');
  expect(text).toContain('Former guest');
  expect(text).toContain('90 days');
});

const MAIL_LINK = '<a href="mailto:pasan@dev.codeoni.com">pasan@dev.codeoni.com</a>';

it('says on the privacy page who runs the service, how to reach them and when it changed', async () => {
  const html = await privacyPage(false).text();
  expect(html).toContain(
    `<p>CodeOni is the personal site of Pasan Ratnayake, a software engineer. To get in touch, write to ${MAIL_LINK}.</p>`
  );
  expect(html).toContain(
    `<p>If you cannot use your account page, you can write to ${MAIL_LINK} to ask for your data, or for your account to be removed.</p>`
  );
  expect(html).toContain('<a href="/account">your account page</a>');
  expect(html).toContain('Last updated 28 December 2026.');
});

it('gives someone to write to on the sign-in, error and not-found pages', async () => {
  const signIn = signInPage({
    returnTo: '/account',
    dev: false,
    googleEnabled: false,
    current: null,
  });
  expect(await signIn.text()).toContain(`Trouble signing in? Write to ${MAIL_LINK}.`);
  for (const response of [notFoundPage(false), messagePage('Bad link', 'Old.', false, 400)])
    expect(await response.text()).toContain(`Need help? Write to ${MAIL_LINK}.`);
  expect(await messagePage('Done', 'All well.', false).text()).not.toContain('mailto:');
});

it('links an address written in a message once, and still escapes the rest of it', async () => {
  const text = 'No <b> "way". Write to pasan@dev.codeoni.com.';
  const html = await messagePage('A <title>', text, false, 403).text();
  expect(html).toContain(`<p>No &#60;b&#62; &#34;way&#34;. Write to ${MAIL_LINK}.</p>`);
  expect(html).toContain('<h1>A &#60;title&#62;</h1>');
  expect(html.match(/mailto:/g)).toHaveLength(1);
});
