import { expect, it } from 'vitest';
import { deletedPage, privacyPage } from '../worker/pages';

it('wraps every page in the shared layout: wordmark, privacy link, no script', async () => {
  const html = await privacyPage(false).text();
  expect(html).toContain('code<span class="oni">oni</span> <span class="sub">passport</span>');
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
