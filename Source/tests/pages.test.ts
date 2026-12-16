import { expect, it } from 'vitest';
import { privacyPage } from '../worker/pages';

it('wraps every page in the shared layout: wordmark, privacy link, no script', async () => {
  const html = await privacyPage(false).text();
  expect(html).toContain('code<span class="oni">oni</span> <span class="sub">passport</span>');
  expect(html).toContain('<footer class="bottom"><a href="/privacy">Privacy</a></footer>');
  expect(html).not.toContain('<script');
});
