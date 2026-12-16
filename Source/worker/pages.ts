// The plain CodeOni layout. Pages carry no script; every value written into them is escaped.
import type { AccountRow } from './accounts';
import { pageHeaders } from './http';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function page(title: string, body: string, dev: boolean, status = 200): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} - CodeOni Passport</title>
<style>body{font-family:system-ui,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1rem;line-height:1.5}input{font:inherit;padding:.4rem;width:100%;box-sizing:border-box;margin:.25rem 0 .75rem}button{font:inherit;padding:.4rem 1rem}.problem{color:#b00020}</style>
</head><body><h1>CodeOni Passport</h1>
${body}
</body></html>`;
  return new Response(html, { status, headers: pageHeaders(dev) });
}

export function messagePage(title: string, text: string, dev: boolean, status = 200): Response {
  return page(title, `<h2>${escapeHtml(title)}</h2>\n<p>${escapeHtml(text)}</p>`, dev, status);
}

export function chooseUsernamePage(returnTo: string, dev: boolean, problem?: string): Response {
  const body = `<h2>Choose a username</h2>
${problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>` : ''}<form method="post" action="/choose-username">
<label>Username<input name="handle" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" autocomplete="off" autofocus></label>
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<p>3 to 20 letters, digits or _. You can change it once every 30 days.</p>
<button type="submit">Save username</button>
</form>`;
  return page('Choose a username', body, dev, problem ? 400 : 200);
}

export function signInPage(opts: { returnTo: string; dev: boolean; googleEnabled: boolean; current: AccountRow | null; problem?: string; status?: number }): Response {
  const { returnTo, dev, googleEnabled, current, problem, status = 200 } = opts;
  const back = escapeHtml(returnTo);
  const returnField = `<input type="hidden" name="return" value="${back}">`;
  const body = `<h2>Sign in</h2>
${problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>` : ''}${
    current?.kind === 'full' ? `<p>Signed in as ${escapeHtml(current.handle ? `@${current.handle}` : current.display_name)}. <a href="${back}">Go back</a></p>\n` : ''
  }${googleEnabled ? `<p><a href="/auth/google?return=${encodeURIComponent(returnTo)}">Continue with Google</a></p>\n` : ''}<form method="post" action="/auth/email">
<label>Email<input name="email" type="email" required maxlength="254" autocomplete="email"></label>
${returnField}
<button type="submit">Email me a sign-in link</button>
</form>${
    dev
      ? `
<form method="post" action="/auth/dev">
<label>Email<input name="email" type="email" required maxlength="254"></label>
${returnField}
<button type="submit">Sign in without email (development)</button>
</form>`
      : ''
  }`;
  return page('Sign in', body, dev, status);
}

export function checkEmailPage(dev: boolean): Response {
  return messagePage('Check your email', 'If that address can sign in, a link is on its way. It works once, within 15 minutes.', dev);
}

// The link only shows this page; a button press does the sign-in, so an email scanner opening the link uses nothing up.
// It names the address because a link can be forwarded: the person pressing the button must see whose it is.
export function confirmEmailPage(token: string, returnTo: string, email: string, guest: boolean, dev: boolean): Response {
  const body = `<h2>Sign in to CodeOni as ${escapeHtml(email)}?</h2>
<p>Only continue if this is your email address and you asked for this link.</p>
${guest ? '<p>The games you have played as a guest on this device will move to this account.</p>\n' : ''}<form method="post" action="/auth/email/confirm">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<button type="submit">Sign in</button>
</form>`;
  return page('Sign in', body, dev);
}

// A form button that posts; the return address rides along so every hop is checked again.
function postForm(action: string, returnTo: string, button: string): string {
  return `<form method="post" action="${action}">\n<input type="hidden" name="return" value="${escapeHtml(returnTo)}">\n<button type="submit">${button}</button>\n</form>`;
}

// backTo is set only when the player came from a game, so the link never points anywhere else.
export function accountPage(opts: { account: AccountRow; returnTo: string; backTo: string | null; dev: boolean; problem?: string }): Response {
  const { account, returnTo, backTo, dev, problem } = opts;
  const back = backTo ? `<p><a href="${escapeHtml(backTo)}">Back to the game</a></p>\n` : '';
  const alert = problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>\n` : '';
  const signOut = postForm('/sign-out', returnTo, 'Sign out');
  const guest = `<h2>Your account</h2>
${alert}${back}<p>You are playing as ${escapeHtml(account.display_name)}, a guest on this browser. Sign in to keep your games on any device.</p>
<p><a href="/sign-in?return=${encodeURIComponent(returnTo)}">Sign in</a></p>
${signOut}`;
  const full = `<h2>Your account</h2>
${alert}${back}<p>Username: ${account.handle ? `@${escapeHtml(account.handle)}` : 'not chosen yet'} <a href="/choose-username?return=${encodeURIComponent(returnTo)}">${account.handle ? 'Change' : 'Choose one'}</a></p>
<form method="post" action="/account/name">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<label>Display name<input name="name" value="${escapeHtml(account.display_name)}" maxlength="20" autocomplete="off"></label>
<button type="submit">Save name</button>
</form>
<p><a href="/account/data">Download my data</a></p>
${signOut}
<h3>Delete my account</h3>
<p>This removes your account and cannot be undone. Type delete to confirm.</p>
<form method="post" action="/account/delete">
<label>Type delete<input name="confirm" autocomplete="off" required></label>
<button type="submit">Delete my account</button>
</form>
<p><a href="/privacy">Privacy</a></p>`;
  return page('Your account', account.kind === 'full' ? full : guest, dev, problem ? 400 : 200);
}

export function signOutPage(returnTo: string, dev: boolean): Response {
  return page('Sign out', `<h2>Sign out</h2>\n<p>Sign out of CodeOni on this browser?</p>\n${postForm('/sign-out', returnTo, 'Sign out')}`, dev);
}

export function deletedPage(dev: boolean): Response {
  return messagePage('Your account is deleted', 'Your account is deleted. Your username is held for 90 days so nobody can pose as you.', dev);
}

export function privacyPage(dev: boolean): Response {
  const body = `<h2>Privacy</h2>
<p>We keep your email address (for accounts you sign in to), your username, your display name, and which browsers are signed in.</p>
<p>We use no outside analytics.</p>
<p>Games you play may keep their own record of your play, such as results. Deleting your account here removes your account; it does not yet remove those records.</p>
<p>You can download your data or delete your account at any time from <a href="/account">your account page</a>. Your username is then held for 90 days.</p>
<p>Guest accounts that are not used for 3 months are meant to be removed. That clean-up is not running yet.</p>
<p>To stop abuse we keep short-lived counts tied to a scrambled form of your network address or email address.</p>`;
  return page('Privacy', body, dev);
}
