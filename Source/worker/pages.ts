// The plain CodeOni layout and the small pages. Pages carry no script; every value written into them is escaped.
import { pageHeaders } from './http';
import { STYLE } from './styles';
import { longDate } from './time';
import {
  HANDLE_CHANGE_DAYS,
  HANDLE_HOLD_DAYS,
  HANDLE_MAX_LENGTH,
  HANDLE_MIN_LENGTH,
} from './usernames';

// Where the footer sends a visitor on the main site. The project page is added to the site separately.
const SITE_HOME_URL = 'https://codeoni.com';
const SITE_PLAYGROUND_URL = 'https://codeoni.com/playground';
const SITE_PROJECT_URL = 'https://codeoni.com/projects/passport';
// Where a person writes about the service, their account or their data.
export const CONTACT_EMAIL = 'pasan@dev.codeoni.com';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export const contactLink = () =>
  `<a href="mailto:${escapeHtml(CONTACT_EMAIL)}">${escapeHtml(CONTACT_EMAIL)}</a>`;

// The quiet line that gives a person who is stuck someone to write to.
export const helpLine = (question: string) =>
  `<p class="hint">${escapeHtml(question)} Write to ${contactLink()}.</p>`;

// An address in a heading: on its own line, with a place to break after the "@".
export function addressHtml(email: string, after = ''): string {
  return `<span class="address">${escapeHtml(email).replace('@', '@<wbr>')}${after}</span>`;
}

// How wide the page may grow: a form, reading text, or the account page. See the widths in STYLE.
export type Width = 'form' | 'reading' | 'wide';

export function page(
  title: string,
  body: string,
  dev: boolean,
  status = 200,
  width: Width = 'form'
): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(title)} - CodeOni Passport</title>
<link rel="icon" href="/favicon.ico" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${STYLE}</style>
</head><body${width === 'form' ? '' : ` class="${width}"`}>
<header class="top"><a class="word" href="/account">code<span class="oni">oni</span> <span class="sub">passport</span></a></header>
<main class="panel">
${body}
</main>
<footer class="bottom"><nav aria-label="CodeOni"><a href="${SITE_HOME_URL}">by CodeOni</a><a href="${SITE_PLAYGROUND_URL}">Playground</a><a href="${SITE_PROJECT_URL}">About Passport</a></nav><a href="/privacy">Privacy</a></footer>
</body></html>`;
  return new Response(html, { status, headers: pageHeaders(dev) });
}

// The account page, keeping the return address when there is one.
export function accountHref(returnTo: string): string {
  return returnTo === '/account' ? '/account' : `/account?return=${encodeURIComponent(returnTo)}`;
}

export const signInHref = (returnTo: string) => `/sign-in?return=${encodeURIComponent(returnTo)}`;

// Where a saved change lands: the account page's overview, which then says what was saved.
export function savedHref(what: 'name' | 'email' | 'username', returnTo: string): string {
  const back = returnTo === '/account' ? '' : `&return=${encodeURIComponent(returnTo)}`;
  return `/account?tab=overview&saved=${what}${back}`;
}

/** The one way on from a page that only says something. */
export interface Action {
  href: string;
  label: string;
}

export const TO_ACCOUNT: Action = { href: '/account', label: 'Back to your account' };

const actionLink = ({ href, label }: Action, cls = 'btn') =>
  `<p><a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>`;

export function messagePage(
  title: string,
  text: string,
  dev: boolean,
  status = 200,
  action?: Action
): Response {
  const next = action ? `\n${actionLink(action)}` : '';
  // An address already in the text becomes a link, and then the page needs no second line giving it.
  const named = text.includes(CONTACT_EMAIL);
  const said = escapeHtml(text).replace(CONTACT_EMAIL, contactLink);
  const help = status >= 400 && !named ? `\n${helpLine('Need help?')}` : '';
  return page(title, `<h1>${escapeHtml(title)}</h1>\n<p>${said}</p>${next}${help}`, dev, status);
}

export function notFoundPage(dev: boolean): Response {
  const body = `<h1>Page not found</h1>
<p>There is nothing at this address.</p>
${actionLink({ href: '/account', label: 'Your account' })}
${actionLink({ href: SITE_PLAYGROUND_URL, label: 'Go to the playground' }, 'btn ghost')}
${helpLine('Need help?')}`;
  return page('Page not found', body, dev, 404);
}

// A form's error, to sit beside its field, and the attributes that tie the field to it (and to any hint).
// `invalid` is false when the problem is not what was typed, such as a limit.
export function fieldProblem(
  id: string,
  problem: string | undefined,
  invalid = true,
  hintId?: string
): { message: string; attrs: string } {
  const ids = [hintId, problem ? id : undefined].filter(Boolean).join(' ');
  const described = ids ? ` aria-describedby="${ids}"` : '';
  if (!problem) return { message: '', attrs: described };
  return {
    message: `<p class="problem" id="${id}" role="alert">${escapeHtml(problem)}</p>\n`,
    attrs: `${described}${invalid ? ' aria-invalid="true"' : ''}`,
  };
}

export function chooseUsernamePage(opts: {
  returnTo: string;
  dev: boolean;
  /** The username the account has now; null on the first choice. */
  current: string | null;
  problem?: string;
  /** What was typed, to put back beside a problem. */
  typed?: string;
}): Response {
  const { returnTo, dev, current, problem, typed } = opts;
  const title = current ? 'Change your username' : 'Choose a username';
  const { message, attrs } = fieldProblem('handle-problem', problem, true, 'handle-hint');
  const value = typed ? ` value="${escapeHtml(typed)}"` : '';
  const save = '<button type="submit">Save username</button>';
  const buttons = current
    ? `<div class="actions">${save}<a class="btn ghost" href="${escapeHtml(accountHref(returnTo))}">Cancel</a></div>`
    : save;
  const body = `<h1>${title}</h1>
${current ? `<p>Your username is @${escapeHtml(current)}.</p>\n` : ''}<form method="post" action="/choose-username">
<label>Username<input name="handle"${value} required minlength="${HANDLE_MIN_LENGTH}" maxlength="${HANDLE_MAX_LENGTH}" pattern="[A-Za-z0-9_]{${HANDLE_MIN_LENGTH},${HANDLE_MAX_LENGTH}}" autocomplete="off" autofocus${attrs}></label>
${message}<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<p class="hint" id="handle-hint">Other players see this. ${HANDLE_MIN_LENGTH} to ${HANDLE_MAX_LENGTH} letters, digits or _. You can change it once every ${HANDLE_CHANGE_DAYS} days.</p>
${buttons}
</form>`;
  return page(problem ? `Error: ${title}` : title, body, dev, problem ? 400 : 200);
}

// Shown in place of the form while a username cannot be changed again yet.
export function usernameLockedPage(
  current: string,
  until: number,
  returnTo: string,
  dev: boolean,
  status = 200
): Response {
  const body = `<h1>Change your username</h1>
<p>Your username is @${escapeHtml(current)}.</p>
<p>You can change it again on ${longDate(until)}.</p>
${actionLink({ href: accountHref(returnTo), label: TO_ACCOUNT.label })}`;
  return page('Change your username', body, dev, status);
}

// A form button that posts; the return address rides along so every hop is checked again. `beside` sits next
// to the button, such as a link that leaves without doing anything.
export function postForm(
  action: string,
  returnTo: string,
  button: string,
  cls = '',
  beside = ''
): string {
  const send = `<button${cls ? ` class="${cls}"` : ''} type="submit">${button}</button>`;
  return `<form method="post" action="${action}">\n<input type="hidden" name="return" value="${escapeHtml(returnTo)}">\n${beside ? `<div class="actions">${send}${beside}</div>` : send}\n</form>`;
}

const cancelLink = (href: string) => `<a class="btn ghost" href="${escapeHtml(href)}">Cancel</a>`;

export function signOutPage(returnTo: string, dev: boolean): Response {
  return page(
    'Sign out',
    `<h1>Sign out</h1>\n<p>Sign out of CodeOni on this browser?</p>\n${postForm('/sign-out', returnTo, 'Sign out', '', cancelLink(returnTo))}`,
    dev
  );
}

// A guest has no way back in, so signing out says what goes with it and offers to keep it first.
export function guestSignOutPage(returnTo: string, dev: boolean): Response {
  const body = `<h1>Sign out</h1>
<p>You are a guest. If you sign out, you cannot get these games back.</p>
${actionLink({ href: signInHref(returnTo), label: 'Sign in to keep them' })}
${postForm('/sign-out', returnTo, 'Sign out and lose them', 'danger', cancelLink(returnTo))}`;
  return page('Sign out', body, dev);
}

export function deletedPage(dev: boolean): Response {
  const body = `<h1>Your account is deleted</h1>
<p>Your games stay in other players' histories as "Deleted player", or "Former guest" for games you played as a guest. Your username is held for ${HANDLE_HOLD_DAYS} days so nobody can pose as you.</p>
${actionLink({ href: SITE_PLAYGROUND_URL, label: 'Go to the playground' })}`;
  return page('Your account is deleted', body, dev);
}
