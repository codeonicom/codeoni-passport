// What the Worker is given at run time. Secrets are set by the owner; the rest is in wrangler.jsonc.
export interface Env {
  DB: D1Database;
  /** The private signing key as JSON text (a secret). */
  TICKET_PRIVATE_KEY: string;
  /** Empty until Google sign-in is set up. */
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM: string;
  /** "yes" only in .dev.vars; it counts only on a local host. */
  DEV_MODE?: string;
}
