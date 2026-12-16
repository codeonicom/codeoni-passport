import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Builds the real tables in the test database before each test file runs.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
