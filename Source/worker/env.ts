// Only the one call this service makes, so the code does not lean on a workers-types name that may change.
// Failures are thrown as an Error with a string `code`.
export interface EmailBinding {
  send(message: {
    from: { email: string; name: string };
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{ messageId: string }>;
}

// Only the calls this service makes, mirroring the Games entrypoint of the Bingo Worker.
export interface GamesBinding {
  forgetAccount(id: string): Promise<void>;
  mergeAccount(fromId: string, toId: string): Promise<void>;
  exportAccount(id: string): Promise<unknown[]>;
  /** The numbers for the account page. Optional: Bingo may not have this method yet, and the page copes (see account-stats.ts). */
  accountStats?(id: string): Promise<unknown>;
}

// What the Worker is given at run time. Secrets are set by the owner; the rest is in wrangler.jsonc.
export interface Env {
  DB: D1Database;
  /** The private signing key as JSON text (a secret). */
  TICKET_PRIVATE_KEY: string;
  /** Empty until Google sign-in is set up. */
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** The bare sender address; the display name is set in code. */
  MAIL_FROM: string;
  /** Cloudflare email sending (a send_email binding). Absent in a copy with no binding. */
  EMAIL?: EmailBinding;
  /** A private call to the Bingo Worker (a service binding). Absent in a copy with no binding; notices then wait. */
  BINGO?: GamesBinding;
  /** "yes" only in .dev.vars; it counts only on a local host. */
  DEV_MODE?: string;
}
