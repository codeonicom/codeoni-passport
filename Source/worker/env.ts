// Only the one call this service makes, so the code does not lean on a workers-types name that may change.
// Failures are thrown as an Error with a string `code`.
export interface EmailBinding {
  send(message: { from: { email: string; name: string }; to: string; subject: string; text: string; html: string }): Promise<{ messageId: string }>;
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
  /** "yes" only in .dev.vars; it counts only on a local host. */
  DEV_MODE?: string;
}
