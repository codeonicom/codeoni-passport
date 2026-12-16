import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: '../wrangler.jsonc' },
      miniflare: {
        bindings: {
          // The migrations, handed to tests/apply-migrations.ts so every test file starts with the real tables.
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          TICKET_PRIVATE_KEY: '', // the dev key arrives with the ticket code
          DEV_MODE: 'yes',
        },
      },
    }),
  ],
  test: { setupFiles: ['./tests/apply-migrations.ts'] },
});
