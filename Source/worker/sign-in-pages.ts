// The pages of signing in and of the links that are emailed: sign in, check your email, and the confirm pages.
import type { AccountRow } from './accounts';
import { EMAIL_MAX_LENGTH, LINK_MINUTES } from './email';
import {
  accountHref,
  addressHtml,
  escapeHtml,
  fieldProblem,
  helpLine,
  page,
  signInHref,
} from './pages';

export function signInPage(opts: {
  returnTo: string;
  dev: boolean;
  googleEnabled: boolean;
  current: AccountRow | null;
  problem?: string;
  status?: number;
  /** What was typed, to put back beside a problem. */
  typed?: string;
  /** Something that happened that is not a fault of the form. */
  notice?: string;
}): Response {
  const { returnTo, dev, googleEnabled, current, problem, status = 200, typed, notice } = opts;
  const back = escapeHtml(returnTo);
  const returnField = `<input type="hidden" name="return" value="${back}">`;
  const { message, attrs } = fieldProblem('email-problem', problem, status === 400);
  const value = typed ? ` value="${escapeHtml(typed)}"` : '';
  const focus = problem || !googleEnabled ? ' autofocus' : '';
  const lead =
    current?.kind === 'guest'
      ? 'Sign in to keep the games you have played as a guest.'
      : 'No password. We email you a link, and a new address makes a new account.';
  const signedIn =
    current?.kind === 'full'
      ? `<p class="notice">Signed in as ${escapeHtml(current.handle ? `@${current.handle}` : current.display_name)}. <a href="${back}">Go back</a></p>\n`
      : '';
  const google = googleEnabled
    ? `<p><a class="btn ghost" href="/auth/google?return=${encodeURIComponent(returnTo)}">Continue with Google</a></p>\n<p class="or">or</p>\n`
    : '';
  const devForm = dev
    ? `
<form class="dev" method="post" action="/auth/dev">
<label>Email<input name="email" type="email" required maxlength="${EMAIL_MAX_LENGTH}"></label>
${returnField}
<button class="ghost" type="submit">Sign in without email (development)</button>
</form>`
    : '';
  const body = `<h1>Sign in</h1>
<p>${lead}</p>
${notice ? `<p class="notice" role="status">${escapeHtml(notice)}</p>\n` : ''}${signedIn}${google}<form method="post" action="/auth/email">
<label>Email<input name="email" type="email"${value} required maxlength="${EMAIL_MAX_LENGTH}" autocomplete="email"${focus}${attrs}></label>
${message}${returnField}
<button type="submit">Email me a sign-in link</button>
</form>${devForm}
${helpLine('Trouble signing in?')}`;
  return page(problem ? 'Error: Sign in' : 'Sign in', body, dev, status);
}

// The same for every valid address, whatever stands behind it. "Send it again" is the first request once more,
// through the same handler and limits.
export function checkEmailPage(opts: {
  email: string;
  returnTo: string;
  dev: boolean;
  again: boolean;
}): Response {
  const { email, returnTo, dev, again } = opts;
  const body = `<h1>Check your email</h1>
${again ? '<p class="notice" role="status">Sent again.</p>\n' : ''}<p>We sent a link to ${addressHtml(email)}</p>
<p>It works once, within ${LINK_MINUTES} minutes. Not there? Check your junk folder.</p>
<p>Open the link in the same browser you played in, so your games come with you.</p>
<form method="post" action="/auth/email">
<input type="hidden" name="email" value="${escapeHtml(email)}">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<input type="hidden" name="again" value="1">
<div class="actions"><button class="ghost" type="submit">Send it again</button><a href="${escapeHtml(signInHref(returnTo))}">Use a different address</a></div>
</form>`;
  return page('Check your email', body, dev);
}

// The link only shows this page; a button press does the sign-in, so an email scanner opening the link uses nothing up.
// It names the address because a link can be forwarded: the person pressing the button must see whose it is.
export function confirmEmailPage(opts: {
  token: string;
  returnTo: string;
  email: string;
  guest: boolean;
  /** The name of another account this browser is signed in to, which continuing would leave. */
  signedInAs: string | null;
  dev: boolean;
}): Response {
  const { token, returnTo, email, guest, signedInAs, dev } = opts;
  const games = guest
    ? '<p class="notice">The games you have played as a guest on this device will move to this account.</p>\n'
    : '<p class="hint">Played as a guest somewhere else? Open this link in that browser to bring those games.</p>\n';
  const switching =
    signedInAs === null
      ? ''
      : `<p class="notice">You are signed in as ${escapeHtml(signedInAs)}. Continuing switches this browser to ${escapeHtml(email)}.</p>\n`;
  const body = `<h1>Sign in to CodeOni as ${addressHtml(email, '?')}</h1>
<p class="hint">Only continue if this is your email address and you asked for this link.</p>
${switching}${games}<form method="post" action="/auth/email/confirm">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<div class="actions"><button type="submit">Sign in</button><a class="btn ghost" href="${escapeHtml(signInHref(returnTo))}">Cancel</a></div>
</form>`;
  return page('Sign in', body, dev);
}

// The two pages of an email change. Like the sign-in link's, each only shows a button, so a scanner that opens
// the link uses nothing up.
export function confirmEmailChangePage(
  token: string,
  newEmail: string,
  returnTo: string,
  dev: boolean
): Response {
  const body = `<h1>Change your email to ${addressHtml(newEmail, '?')}</h1>
<p class="hint">From then on, sign-in links go to this address only. Other browsers signed in to this account are signed out.</p>
<form method="post" action="/account/email/confirm">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<div class="actions"><button type="submit">Change email</button><a class="btn ghost" href="${escapeHtml(accountHref(returnTo))}">Cancel</a></div>
</form>`;
  return page('Change email', body, dev);
}

export function undoEmailChangePage(token: string, oldEmail: string, dev: boolean): Response {
  const body = `<h1>Undo the email change?</h1>
<p>This puts the account's email back to ${escapeHtml(oldEmail)} and signs out every browser.</p>
<form method="post" action="/account/email/undo">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit">Undo the change</button>
</form>`;
  return page('Undo the email change', body, dev);
}
