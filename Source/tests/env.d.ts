import type { D1Migration } from '@cloudflare/vitest-plugin';
import type { Env as WorkerEnv } from '../worker/env';

// Tells the compiler what `env` holds inside tests: the service's bindings plus the migrations the setup file applies.
declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: D1Migration[];
      TEST_TICKET_PUBLIC_KEY: string;
    }
  }
}
