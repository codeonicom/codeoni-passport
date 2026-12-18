import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { HOUR, hit, sha256Hex } from '../worker/limits';

const limit = { max: 3, window: HOUR };
const T = 10 * HOUR; // the start of an hour

it('allows up to the limit in one window, then refuses', async () => {
  for (let i = 0; i < 3; i++) expect(await hit(env.DB, 'k1', limit, T + i)).toBe(true);
  expect(await hit(env.DB, 'k1', limit, T + 10)).toBe(false);
});
it('starts again in the next window', async () => {
  for (let i = 0; i < 4; i++) await hit(env.DB, 'k2', limit, T + i);
  expect(await hit(env.DB, 'k2', limit, T + HOUR)).toBe(true);
});
it('keeps keys apart', async () => {
  for (let i = 0; i < 4; i++) await hit(env.DB, 'k3', limit, T);
  expect(await hit(env.DB, 'k4', limit, T)).toBe(true);
});
it('hashes text to 64 hex characters', async () =>
  expect(await sha256Hex('a')).toBe(
    'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb',
  ));
