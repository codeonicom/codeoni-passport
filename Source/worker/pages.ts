// The plain CodeOni layout. Pages carry no script; every value written into them is escaped.
import type { AccountRow } from './accounts';
import { EMAIL_MAX_LENGTH, EMAIL_UNDO_DAYS, LINK_MINUTES } from './email';
import { pageHeaders } from './http';
import {
  HANDLE_CHANGE_DAYS,
  HANDLE_HOLD_DAYS,
  HANDLE_MAX_LENGTH,
  HANDLE_MIN_LENGTH,
} from './usernames';

// "3 months" in the guest and privacy text is GUEST_LAPSE_DAYS (90 days, in clean-up.ts). It stays a literal
// because a month is not exactly 30 days; change the words together with that constant.

// Where the footer sends a visitor on the main site. The project page is added to the site separately.
const SITE_HOME_URL = 'https://codeoni.com';
const SITE_PLAYGROUND_URL = 'https://codeoni.com/playground';
const SITE_PROJECT_URL = 'https://codeoni.com/projects/passport';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const STYLE = `:root{--bg:#14121E;--surface:#211E2E;--surface-2:#2C2839;--line:#423B52;--text:#F8F3ED;--muted:#C7BFCD;--prose:#DDD6DC;--edge:#6E6585;
  --accent:#FF8B24;--accent-text:#FF8B24;--on-accent:#14121E;--danger:#FF6B6B;--on-danger:#14121E;
  --font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:ui-monospace,"Cascadia Code",Consolas,monospace;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#FAF5EF;--surface:#FFFFFF;--surface-2:#F0E8DE;--line:#D8CDC4;--text:#241E2B;--muted:#51495A;
  --prose:#241E2B;--edge:#241E2B;--accent-text:#87420D;--danger:#B3261E;--on-danger:#FFFFFF;color-scheme:light}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0 auto;max-width:var(--page);padding:24px 16px 32px;background:var(--bg);color:var(--text);font:400 1.0625rem/1.55 var(--font)}

/* widths, in the steps codeoni.com uses: a form stays a phone's width, reading text a little wider, and the account
   page takes the site's page width, which grows from 2000 and 3000 pixels as the text grows with it */
:root{--page:30rem}
.reading{--page:45rem}
.wide{--page:1180px}
@media (min-width:861px){body{padding:40px 24px 48px}.wide .panel{padding:36px}}
@media (min-width:2000px){:root{font-size:112.5%}.wide{--page:1560px}}
@media (min-width:3000px){:root{font-size:125%}.wide{--page:1880px}}
h1,h2,h3,p,dl,dd,form{margin:0}
h2{font-size:1.6rem;font-weight:800;line-height:1.1;letter-spacing:-.02em;overflow-wrap:anywhere}
h3{font-size:1.15rem;font-weight:700}
p{color:var(--prose);overflow-wrap:anywhere}
a{color:var(--accent-text);text-decoration-thickness:1px;text-underline-offset:.18em}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid var(--accent-text);outline-offset:2px;border-radius:2px}

/* frame */
.top{margin-bottom:24px}
.word{font-size:1.35rem;font-weight:800;line-height:1;letter-spacing:-.03em}
.word .oni{color:var(--accent)}
.word .sub{font-weight:500;color:var(--muted)}
.panel{display:grid;gap:16px;padding:28px;background:var(--surface);border:2px solid var(--text);border-radius:14px;box-shadow:6px 6px 0 var(--accent)}
.bottom{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px 24px;margin-top:24px;font-size:.92rem}
.bottom nav{display:flex;flex-wrap:wrap;gap:8px 16px}
.bottom a{color:var(--muted)}

/* forms */
form{display:grid;gap:12px}
label{display:grid;gap:6px;font-weight:600;font-size:.92rem}
input{font:400 1rem/1.4 var(--font);padding:12px 14px;width:100%;min-width:0;border:2px solid var(--edge);border-radius:10px;background:var(--surface);color:var(--text)}
input:focus-visible{border-color:var(--text);outline-offset:2px}
input:user-invalid{border-color:var(--danger)}

/* buttons: a plain button is the primary one */
button,.btn{justify-self:start;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:14px 20px;
  font:600 1rem/1 var(--font);text-decoration:none;cursor:pointer;border:2px solid var(--text);border-radius:10px;
  background:var(--accent);color:var(--on-accent);box-shadow:4px 4px 0 var(--text)}
.ghost{background:transparent;color:var(--text);box-shadow:none}
.ghost:hover{background:var(--surface-2)}
.danger{background:transparent;color:var(--danger);border-color:var(--danger);box-shadow:none}
.danger:hover,.danger:focus-visible{background:var(--danger);color:var(--on-danger)}
@media (prefers-reduced-motion:no-preference){
  button,.btn{transition:transform .12s,box-shadow .12s,background-color .12s}
  button:not(.ghost):not(.danger):hover,.btn:not(.ghost):not(.danger):hover{transform:translate(-2px,-2px);box-shadow:6px 6px 0 var(--text)}
  button:not(.ghost):not(.danger):active,.btn:not(.ghost):not(.danger):active{transform:translate(2px,2px);box-shadow:2px 2px 0 var(--text)}}
.actions{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center}
.actions form{display:contents}

/* text */
.hint{color:var(--muted);font-size:.92rem}
.notice{padding:12px 14px;border-radius:10px;background:var(--surface-2);color:var(--text);font-size:.92rem}
.problem{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-left:4px solid var(--danger);border-radius:10px;
  background:color-mix(in srgb,var(--danger) 12%,var(--surface));color:var(--text);font-weight:600}
.problem::before{content:"!";content:"!" / "";flex:none;display:grid;place-items:center;width:1.4em;height:1.4em;border-radius:50%;
  background:var(--danger);color:var(--on-danger);font-weight:800;line-height:1}
.back{color:var(--muted);text-decoration:none;font-size:.92rem}
.back::before{content:"<- ";content:"<- " / ""}
.back:hover{color:var(--text)}

/* account */
.head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px}
.head button{min-height:2.5rem;padding:10px 16px}
.aside{font-size:.86rem}
.rows div{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:3.25rem;padding-block:8px;border-bottom:1px solid var(--line)}
.rows dt{flex:none;color:var(--muted);font-size:.92rem}
.rows dd{display:flex;justify-content:flex-end;align-items:center;gap:10px;min-width:0;font-weight:600;text-align:right;overflow-wrap:anywhere}
.rows dd span{min-width:0}
.rows dd a{flex:none;font-weight:400}
.edit{display:grid;place-items:center;width:2.25rem;height:2.25rem;color:var(--text);border:2px solid var(--edge);border-radius:8px}
.edit:hover{background:var(--surface-2);border-color:var(--text)}
.edit svg{width:1.1rem;height:1.1rem}
hr{width:100%;margin:0;border:0;border-top:1px solid var(--line)}
.zone{display:grid;gap:12px;margin-top:8px;padding-top:24px;border-top:2px solid var(--line)}
.danger-zone{border-top-color:var(--danger)}

/* account tabs: plain links, the current one marked by weight and a bar, not by colour alone */
.tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:2px solid var(--line)}
.tabs a{margin-bottom:-2px;padding:12px 16px;color:var(--muted);font-weight:600;text-decoration:none;border-bottom:4px solid transparent;border-radius:8px 8px 0 0}
.tabs a:hover{color:var(--text);background:var(--surface-2)}
.tabs a[aria-current]{color:var(--text);font-weight:800;border-bottom-color:var(--accent)}

/* account dashboard: one column on a phone; from 861 two columns, the details and the delete zone at the side and
   the games beside them, and on the Bingo tab the two records side by side */
.overview,.sides{display:grid;gap:24px;align-items:start}
.details,.games{display:grid;gap:16px;align-content:start}
.overview .zone{margin-top:0}
.zone form{max-width:30rem}
.card{display:grid;gap:14px;align-content:start;min-width:0;container-type:inline-size;padding:20px;background:var(--bg);border:2px solid var(--line);border-radius:12px}
.line a{color:var(--text);font-size:1.15rem;font-weight:700;text-decoration:none}
.line a::after{content:" ->";content:" ->" / "";color:var(--accent-text)}
.line a:hover{text-decoration:underline}
.verdict{color:var(--text);font-size:1.45rem;font-weight:800;line-height:1.15;letter-spacing:-.01em}
.bar{display:flex;height:18px;background:var(--surface);border:2px solid var(--text);border-radius:999px;overflow:hidden}
.bar span{flex-basis:0}
.bar span+span{border-left:2px solid var(--text)}
.won{background:var(--accent)}
.drawn{background:repeating-linear-gradient(135deg,var(--text) 0 2px,transparent 2px 6px)}
.lost{background:var(--surface)}
.key{display:flex;flex-wrap:wrap;gap:6px 20px;margin:0;padding:0;list-style:none;color:var(--muted);font-size:.92rem}
.key li{display:flex;align-items:center;gap:8px}
.key span{flex:none;width:16px;height:16px;border:2px solid var(--text);border-radius:4px}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tiles div:last-child:nth-child(odd){grid-column:1 / -1}
@container (min-width:26rem){.tiles{grid-template-columns:repeat(3,minmax(0,1fr))}.tiles div:last-child:nth-child(odd){grid-column:auto}
  .games .tiles{grid-template-columns:repeat(auto-fit,minmax(7rem,1fr))}}
.tiles div{display:grid;gap:6px;align-content:space-between;padding:12px 14px;background:var(--surface-2);border-radius:10px}
.tiles dt{color:var(--muted);font-size:.86rem;line-height:1.3}
.tiles dd{font-size:1.6rem;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.abandoned,.abandoned .tiles{grid-template-columns:minmax(0,1fr)}
@media (min-width:861px){
  .overview{grid-template-columns:minmax(16rem,21rem) minmax(0,1fr);grid-template-rows:auto 1fr;gap:32px 40px}
  .games{grid-column:2;grid-row:1 / span 2}
  .overview .zone{grid-column:1}
  .sides{grid-template-columns:repeat(2,minmax(0,1fr))}
  .card{padding:24px}
  .verdict{font-size:1.7rem}
  .abandoned{grid-template-columns:minmax(9rem,12rem) minmax(0,1fr);align-items:center;column-gap:24px}}

/* development only: never mistaken for a real way in */
.dev{margin-top:8px;padding:16px;border:2px dashed var(--edge);border-radius:10px;color:var(--muted)}
.dev::before{content:"Development only";font:600 .72rem/1.3 var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--danger)}

@media (max-width:420px){.panel,.card{padding:20px 16px;}.panel{box-shadow:4px 4px 0 var(--accent)}h2{font-size:1.4rem}button,.btn{width:100%}.head button{width:auto}.actions form{display:block;width:100%}}`;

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
<style>${STYLE}</style>
</head><body${width === 'form' ? '' : ` class="${width}"`}>
<header class="top"><h1 class="word">code<span class="oni">oni</span> <span class="sub">passport</span></h1></header>
<main class="panel">
${body}
</main>
<footer class="bottom"><nav aria-label="CodeOni"><a href="${SITE_HOME_URL}">by CodeOni</a><a href="${SITE_PLAYGROUND_URL}">Playground</a><a href="${SITE_PROJECT_URL}">About Passport</a></nav><a href="/privacy">Privacy</a></footer>
</body></html>`;
  return new Response(html, { status, headers: pageHeaders(dev) });
}

export function messagePage(title: string, text: string, dev: boolean, status = 200): Response {
  return page(title, `<h2>${escapeHtml(title)}</h2>\n<p>${escapeHtml(text)}</p>`, dev, status);
}

export function chooseUsernamePage(returnTo: string, dev: boolean, problem?: string): Response {
  const body = `<h2>Choose a username</h2>
${problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>` : ''}<form method="post" action="/choose-username">
<label>Username<input name="handle" required minlength="${HANDLE_MIN_LENGTH}" maxlength="${HANDLE_MAX_LENGTH}" pattern="[A-Za-z0-9_]{${HANDLE_MIN_LENGTH},${HANDLE_MAX_LENGTH}}" autocomplete="off" autofocus aria-describedby="handle-hint"></label>
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<p class="hint" id="handle-hint">${HANDLE_MIN_LENGTH} to ${HANDLE_MAX_LENGTH} letters, digits or _. You can change it once every ${HANDLE_CHANGE_DAYS} days.</p>
<button type="submit">Save username</button>
</form>`;
  return page('Choose a username', body, dev, problem ? 400 : 200);
}

export function signInPage(opts: {
  returnTo: string;
  dev: boolean;
  googleEnabled: boolean;
  current: AccountRow | null;
  problem?: string;
  status?: number;
}): Response {
  const { returnTo, dev, googleEnabled, current, problem, status = 200 } = opts;
  const back = escapeHtml(returnTo);
  const returnField = `<input type="hidden" name="return" value="${back}">`;
  const body = `<h2>Sign in</h2>
${problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>` : ''}${
    current?.kind === 'full'
      ? `<p class="notice">Signed in as ${escapeHtml(current.handle ? `@${current.handle}` : current.display_name)}. <a href="${back}">Go back</a></p>\n`
      : ''
  }${googleEnabled ? `<p><a class="btn ghost" href="/auth/google?return=${encodeURIComponent(returnTo)}">Continue with Google</a></p>\n<hr>\n` : ''}<form method="post" action="/auth/email">
<label>Email<input name="email" type="email" required maxlength="${EMAIL_MAX_LENGTH}" autocomplete="email"></label>
${returnField}
<button type="submit">Email me a sign-in link</button>
</form>${
    dev
      ? `
<form class="dev" method="post" action="/auth/dev">
<label>Email<input name="email" type="email" required maxlength="${EMAIL_MAX_LENGTH}"></label>
${returnField}
<button class="ghost" type="submit">Sign in without email (development)</button>
</form>`
      : ''
  }`;
  return page('Sign in', body, dev, status);
}

export function checkEmailPage(dev: boolean): Response {
  return messagePage(
    'Check your email',
    `If that address can sign in, a link is on its way. It works once, within ${LINK_MINUTES} minutes.`,
    dev
  );
}

// The link only shows this page; a button press does the sign-in, so an email scanner opening the link uses nothing up.
// It names the address because a link can be forwarded: the person pressing the button must see whose it is.
export function confirmEmailPage(
  token: string,
  returnTo: string,
  email: string,
  guest: boolean,
  dev: boolean
): Response {
  const body = `<h2>Sign in to CodeOni as ${escapeHtml(email)}?</h2>
<p class="hint">Only continue if this is your email address and you asked for this link.</p>
${guest ? '<p class="notice">The games you have played as a guest on this device will move to this account.</p>\n' : ''}<form method="post" action="/auth/email/confirm">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<button type="submit">Sign in</button>
</form>`;
  return page('Sign in', body, dev);
}

// The two pages of an email change. Like the sign-in link's, each only shows a button, so a scanner that opens
// the link uses nothing up.
export function confirmEmailChangePage(token: string, newEmail: string, dev: boolean): Response {
  const body = `<h2>Change your email to ${escapeHtml(newEmail)}?</h2>
<p class="hint">From then on, sign-in links go to this address only. Other browsers signed in to this account are signed out.</p>
<form method="post" action="/account/email/confirm">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit">Change email</button>
</form>`;
  return page('Change email', body, dev);
}

export function undoEmailChangePage(token: string, oldEmail: string, dev: boolean): Response {
  const body = `<h2>Undo the email change?</h2>
<p>This puts the account's email back to ${escapeHtml(oldEmail)} and signs out every browser.</p>
<form method="post" action="/account/email/undo">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit">Undo the change</button>
</form>`;
  return page('Undo the email change', body, dev);
}

// A form button that posts; the return address rides along so every hop is checked again.
export function postForm(action: string, returnTo: string, button: string, cls = ''): string {
  return `<form method="post" action="${action}">\n<input type="hidden" name="return" value="${escapeHtml(returnTo)}">\n<button${cls ? ` class="${cls}"` : ''} type="submit">${button}</button>\n</form>`;
}

export function signOutPage(returnTo: string, dev: boolean): Response {
  return page(
    'Sign out',
    `<h2>Sign out</h2>\n<p>Sign out of CodeOni on this browser?</p>\n${postForm('/sign-out', returnTo, 'Sign out')}`,
    dev
  );
}

export function deletedPage(dev: boolean): Response {
  return messagePage(
    'Your account is deleted',
    `Your account is deleted. Your games stay in other players' histories as "Deleted player", or "Former guest" for games you played as a guest. Your username is held for ${HANDLE_HOLD_DAYS} days so nobody can pose as you.`,
    dev
  );
}

export function privacyPage(dev: boolean): Response {
  const body = `<h2>Privacy</h2>
<p>We keep your email address (for accounts you sign in to), your username, your display name, and which browsers are signed in.</p>
<p>We use no outside analytics.</p>
<p>If you change your email address, we keep the old and the new address until the change is confirmed or its link runs out (${LINK_MINUTES} minutes). After it is confirmed we keep them for ${EMAIL_UNDO_DAYS} days so that it can be undone, and a daily check then removes them.</p>
<p>Games keep a record of each game played with an account: when it was played, the type of game and its settings, how it ended, the numbers called, who called each and how long each turn took, both boards, the boards each player tried before settling, and the name you played under. Your stats are worked out from those records.</p>
<p>Bingo also keeps a public, anonymous index of the boards it deals or accepts: the board's number, the day, and how it was made. It is not linked to any account, name or game. It counts boards from games against another person whether or not anyone in the game has an account. Boards from a game against the computer are made in your browser. They are added to Bingo's public, anonymous index only when that game is recorded, and are kept apart from the boards the server deals.</p>
<p>A game that is abandoned before it ends is not recorded as a game. The player who stopped responding has it counted, for 30 days, as an abandoned game, and the count is shown on their Bingo numbers and, for a signed-in account, on their public profile.</p>
<p>The profile and stats of a signed-in account can be seen by other players. A guest's stats can be seen only by that guest.</p>
<p>You can download your data, including your game records, or delete your account at any time from <a href="/account">your account page</a>. If the game records cannot be gathered at that moment, the download is not given at all, and you can try again in a minute.</p>
<p>Deleting your account also removes your name from those game records. The games stay, and your opponents see "Deleted player", or "Former guest" for games you played as a guest. This usually happens straight away. If a game cannot be reached, we keep trying every day. Your username is held for ${HANDLE_HOLD_DAYS} days.</p>
<p>The games keep one record linking your old account id to a new id that belongs to nobody, so that repeating the removal is safe. That id has no name or email address attached.</p>
<p>A guest account that has not been used for 3 months is removed, with its sessions. Its games stay, and your opponents see "Former guest". This check runs every day.</p>
<p>To stop abuse we keep short-lived counts tied to a scrambled form of your network address or email address. They are removed within two days. Sign-in links are removed once they expire.</p>`;
  return page('Privacy', body, dev, 200, 'reading');
}
