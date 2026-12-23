// Shared by the email-change tests: accounts with their identities, the forms, and the links from the mail.
import { env } from 'cloudflare:workers';
import type { MailMessage } from '../worker/email';
import type { Deps } from '../worker/index';
import { createSession } from '../worker/sessions';
import { T, call, fullAccount } from './helpers';

export const ORIGIN = 'https://passport.codeoni.com';
export const sent: MailMessage[] = [];
export const sender: Deps['sendEmail'] = async (_env, message) => {
  sent.push(message);
};

let people = 0;
/** An address and a network address no other test in the file has used, so no limit is shared by accident. */
export const fresh = () => {
  people += 1;
  return {
    email: `old${people}@example.com`,
    next: `new${people}@example.com`,
    ip: `10.9.0.${people}`,
  };
};

export async function addIdentity(
  account: string,
  provider: 'google' | 'email',
  email: string,
  created = T,
  subject = provider === 'email' ? email : `g-${email}`
) {
  await env.DB.prepare(
    'INSERT INTO identities (provider, subject, account_id, email, created) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(provider, subject, account, email, created)
    .run();
}

export const cookieFor = async (account: string) =>
  `__Host-session=${await createSession(env.DB, account, T)}`;

export async function person(providers: ('google' | 'email')[] = ['email']) {
  const who = fresh();
  const { id } = await fullAccount();
  for (const provider of providers) await addIdentity(id, provider, who.email);
  return { ...who, id, cookie: await cookieFor(id) };
}

export const post = (
  path: string,
  fields: Record<string, string>,
  cookie?: string,
  deps: Partial<Deps> = { sendEmail: sender },
  headers: Record<string, string> = {}
) =>
  call(
    path,
    {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: { Origin: ORIGIN, ...headers },
      cookie,
    },
    deps
  );

export const ask = (
  who: { cookie: string; ip: string },
  email: string,
  deps: Partial<Deps> = { sendEmail: sender }
) => post('/account/email', { email }, who.cookie, deps, { 'CF-Connecting-IP': who.ip });

export const linkIn = (message: MailMessage) => new URL(message.text.match(/https:\/\/\S+/)![0]);
export const tokenIn = (message: MailMessage) => linkIn(message).searchParams.get('token')!;

/** Asks for the change and returns the token from the mail to the new address. */
export async function requested(who: { cookie: string; ip: string }, email: string) {
  await ask(who, email);
  return tokenIn(sent.at(-1)!);
}

/** Asks and confirms; returns the undo token from the mail to the old address. */
export async function changed(who: { cookie: string; ip: string }, email: string, now = T) {
  const token = await requested(who, email);
  await post('/account/email/confirm', { token }, who.cookie, {
    sendEmail: sender,
    now: () => now,
  });
  return tokenIn(sent.at(-1)!);
}

export const identities = async (account: string) =>
  (
    await env.DB.prepare(
      'SELECT provider, subject, email FROM identities WHERE account_id = ? ORDER BY provider, subject'
    )
      .bind(account)
      .all<{ provider: string; subject: string; email: string }>()
  ).results;

export const count = (table: string, account: string) =>
  env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`)
    .bind(account)
    .first<number>('n');
