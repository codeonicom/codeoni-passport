// The emails this service sends (sign-in links and email changes), the sign-in token, and the call to
// Cloudflare's email sending.
import type { Env } from './env';
import type { Deps } from './index';
import { sha256Hex } from './hash';
import { escapeHtml } from './pages';
import { newSecret } from './sessions';

export const LINK_MINUTES = 15;
export const EMAIL_MAX_LENGTH = 254;
/** How long the old address can undo a change of email. */
export const EMAIL_UNDO_DAYS = 7;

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
  now: number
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
  now: number
): Promise<string | null> {
  return db
    .prepare(
      'DELETE FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires > ? RETURNING email'
    )
    .bind(await sha256Hex(token), now)
    .first<string>('email');
}

// Looks without using the token up, so a link can be shown (and scanned) before anyone presses Sign in.
export function peekLoginToken(db: D1Database, token: string, now: number): Promise<string | null> {
  return sha256Hex(token).then((hash) =>
    db
      .prepare(
        'SELECT email FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires > ?'
      )
      .bind(hash, now)
      .first<string>('email')
  );
}

const IGNORE = 'If you did not ask for this, you can ignore this email.';

// The emails are plain: words and a link. Each paragraph is escaped, as it may hold an address.
const paragraph = (text: string) => `<p>${escapeHtml(text)}</p>`;
const linked = (label: string, link: string) => `<p><a href="${escapeHtml(link)}">${label}</a></p>`;

export function magicLinkMessage(to: string, link: string): MailMessage {
  const lead = `Press the link to sign in to CodeOni. It works once, within ${LINK_MINUTES} minutes.`;
  const where = 'Open the link in the same browser you played in, so your games come with you.';
  return {
    to,
    subject: 'Sign in to CodeOni',
    text: `${lead}\n\n${where}\n\n${link}\n\n${IGNORE}`,
    html: `${paragraph(lead)}${paragraph(where)}${linked('Sign in to CodeOni', link)}${paragraph(IGNORE)}`,
  };
}

export function emailConfirmMessage(to: string, link: string): MailMessage {
  const lead = `Press the link to confirm this address as the email address of your CodeOni account. It works once, within ${LINK_MINUTES} minutes.`;
  const where = 'Open it in the browser where you asked for this change.';
  return {
    to,
    subject: 'Confirm your new CodeOni email address',
    text: `${lead}\n\n${where}\n\n${link}\n\n${IGNORE}`,
    html: `${paragraph(lead)}${paragraph(where)}${linked('Confirm this address', link)}${paragraph(IGNORE)}`,
  };
}

// Goes to the address the account had, which is the one that can take the change back.
export function emailChangedMessage(to: string, newEmail: string, link: string): MailMessage {
  const lead = `The email address of your CodeOni account was changed from ${to} to ${newEmail}.`;
  const fine = 'If this was you, there is nothing to do.';
  const undo = `Was this not you? Undo the change within ${EMAIL_UNDO_DAYS} days to put ${to} back and sign out every browser.`;
  return {
    to,
    subject: 'Your CodeOni email address was changed',
    text: `${lead}\n\n${fine}\n\n${undo}\n\n${link}`,
    html: `${paragraph(lead)}${paragraph(fine)}${paragraph(undo)}${linked('Undo the change', link)}`,
  };
}

export async function sendWithCloudflare(env: Env, message: MailMessage): Promise<void> {
  if (!env.EMAIL) throw new Error('email is not set up here');
  await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'CodeOni' }, ...message });
}

// In development the link is printed, never sent. A failure is logged by its code (or the error's name) only: a message could hold the address.
async function sendLink(
  env: Env,
  message: MailMessage,
  link: string,
  dev: boolean,
  send: Deps['sendEmail'],
  names: { printed: string; failed: string }
): Promise<boolean> {
  if (dev) {
    console.log(`${names.printed} for ${message.to}: ${link}`);
    return true;
  }
  try {
    await send(env, message);
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error(
      `${names.failed} failed:`,
      typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown'
    );
    return false;
  }
}

export const sendMagicLink = (
  env: Env,
  to: string,
  link: string,
  dev: boolean,
  send: Deps['sendEmail']
) =>
  sendLink(env, magicLinkMessage(to, link), link, dev, send, {
    printed: 'Sign-in link',
    failed: 'sign-in email',
  });

export const sendEmailConfirm = (
  env: Env,
  to: string,
  link: string,
  dev: boolean,
  send: Deps['sendEmail']
) =>
  sendLink(env, emailConfirmMessage(to, link), link, dev, send, {
    printed: 'Email confirm link',
    failed: 'email confirm email',
  });

export const sendEmailChangeNotice = (
  env: Env,
  to: string,
  newEmail: string,
  link: string,
  dev: boolean,
  send: Deps['sendEmail']
) =>
  sendLink(env, emailChangedMessage(to, newEmail, link), link, dev, send, {
    printed: 'Email undo link',
    failed: 'email changed email',
  });
