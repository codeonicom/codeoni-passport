import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { generateKeyPairSync } from 'node:crypto';
import { defineConfig } from 'vitest/config';

// A fresh signing key for every run. The committed dev key is refused outside dev mode, so most tests must not use it.
const pair = generateKeyPairSync('ed25519');
const testPrivate = JSON.stringify(pair.privateKey.export({ format: 'jwk' }));
const testPublic = JSON.stringify(pair.publicKey.export({ format: 'jwk' }));

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: '../wrangler.jsonc' },
      miniflare: {
        // Replaces the real BINGO service in wrangler.jsonc, which has no Bingo to reach here (it printed an uncaught error). Tests pass a fake through env.
        serviceBindings: { BINGO: () => new Response('no Bingo in tests') },
        bindings: {
          // The migrations, handed to tests/apply-migrations.ts so every test file starts with the real tables.
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          TICKET_PRIVATE_KEY: testPrivate,
          TEST_TICKET_PUBLIC_KEY: testPublic,
          DEV_MODE: 'yes',
        },
      },
    }),
  ],
  test: { setupFiles: ['./tests/apply-migrations.ts'] },
});
