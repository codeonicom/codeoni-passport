// Magic-link emails: the token, the message, and the call to Cloudflare's email sending.
import type { Env } from './env';
import type { Deps } from './index';
import { sha256Hex } from './limits';
import { escapeHtml } from './pages';
import { newSecret } from './sessions';

export const LINK_MINUTES = 15;
export const EMAIL_MAX_LENGTH = 254;

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

// Trimmed and lowercased; null when it does not look like an address.
export function checkEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  return email.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
}

// The link carries the token; the database keeps only its hash, so a leaked database cannot be replayed as links.
export async function createLoginToken(
  db: D1Database,
  email: string,
  now: number,
): Promise<string> {
  const token = newSecret();
  // Expired links are never usable and each holds an address, so they go whenever a new one is made.
  await db.batch([
    db.prepare('DELETE FROM login_tokens WHERE expires < ?').bind(now),
    db
      .prepare('INSERT INTO login_tokens (token_hash, email, expires) VALUES (?, ?, ?)')
      .bind(await sha256Hex(token), email, now + LINK_MINUTES * 60_000),
  ]);
  return token;
}

// One statement, so two clicks at once cannot both use the token, and the row (with its address) is gone once used.
// Returns the email stored with it, never one from the request.
export async function useLoginToken(
  db: D1Database,
  token: string,
  now: number,
): Promise<string | null> {
  return db
    .prepare(
      'DELETE FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires > ? RETURNING email',
    )
    .bind(await sha256Hex(token), now)
    .first<string>('email');
}

// Looks without using the token up, so a link can be shown (and scanned) before anyone presses Sign in.
export function peekLoginToken(db: D1Database, token: string, now: number): Promise<string | null> {
  return sha256Hex(token).then((hash) =>
    db
      .prepare(
        'SELECT email FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires > ?',
      )
      .bind(hash, now)
      .first<string>('email'),
  );
}

export function magicLinkMessage(to: string, link: string): MailMessage {
  return {
    to,
    subject: 'Sign in to CodeOni',
    text: `Press the link to sign in to CodeOni. It works once, within ${LINK_MINUTES} minutes.\n\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
    html: `<p>Press the link to sign in to CodeOni. It works once, within ${LINK_MINUTES} minutes.</p><p><a href="${escapeHtml(link)}">Sign in to CodeOni</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
  };
}

export async function sendWithCloudflare(env: Env, message: MailMessage): Promise<void> {
  if (!env.EMAIL) throw new Error('email is not set up here');
  await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'CodeOni' }, ...message });
}

// In development the link is printed, never sent. A failure is logged by its code (or the error's name) only: a message could hold the address.
export async function sendMagicLink(
  env: Env,
  to: string,
  link: string,
  dev: boolean,
  send: Deps['sendEmail'],
): Promise<boolean> {
  if (dev) {
    console.log(`Sign-in link for ${to}: ${link}`);
    return true;
  }
  try {
    await send(env, magicLinkMessage(to, link));
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error(
      'sign-in email failed:',
      typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown',
    );
    return false;
  }
}
