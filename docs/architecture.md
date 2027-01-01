# How CodeOni Passport works

This is a walk through the service, from a player's first game to deleting their account, naming the file that does each step. All paths are under `Source/worker/` unless they say otherwise.

## The parts

```
game page ──POST /api/ticket──┐
                              ├── Worker ── D1 (accounts, sessions, ...)
browser ──── sign-in pages ───┘
        └── Google, and the email service
game server: checks a ticket with the public key. It never calls us.
```

- **The Worker** (`index.ts`) is a table of method-and-path to route file. Anything not in the table is a 404: a browser opening a page gets the "Page not found" page, and everything else (a script, a game, anything under `/api/`) gets plain text. It has no state of its own.
- **D1** is Cloudflare's SQLite database. The tables are in `Source/migrations/`. `0001_accounts.sql` has `accounts`, `identities` (the ways into a full account), `sessions`, `login_tokens` (email links), `held_handles` (usernames kept after a delete) and `limits` (request counters). `0002_game_notices.sql` adds `game_notices` (merges and deletions waiting to be told to Bingo). `0003_email_changes.sql` adds `email_changes` (changes of email address: waiting to be confirmed, or still open to undo).
- **The routes** are `ticket-route.ts` (tickets), `email-route.ts` (email links and the development form), `google-route.ts`, `username-route.ts`, `account-route.ts` (the account page, rename, sign-out, download, delete and the privacy page), `favicon.ts` (the CodeOni mark at `/favicon.ico`), `touch-icon.ts` (the same mark as a PNG at `/apple-touch-icon.png` and `/apple-touch-icon-precomposed.png`, for a device's home screen) and `email-change-route.ts` (changing the email address, with its storage in `email-change.ts`).
- **The account page** is four small files: `account-arrival.ts` (where the visitor came from, so the tabs and the back button), `account-stats.ts` (Bingo's numbers, checked), `account-view.ts` (gathers what the page shows) and `account-page.ts` (draws it).
- **The pages** are plain HTML with no script. `pages.ts` holds the frame every page sits in, the escaping helper and the general pages (messages, not found, username, sign-out and deleted). `sign-in-pages.ts` holds signing in, "Check your email" and the pages that emailed links open. `privacy-page.ts` is the privacy page (what is kept, who runs the service and how to reach them), `account-page.ts` draws the account page, and `styles.ts` is the one stylesheet. Every page is sent with `Cache-Control: no-store`, because each one is for one person (it names their address, or the account they are signed in as). For the same reason every page but the privacy page is sent with `X-Robots-Tag: noindex`, which keeps it out of search engines.
- **Writing for help.** The contact address is `CONTACT_EMAIL` in `pages.ts`. The sign-in page, the not-found page and every message page with an error status end with a line that links to it (`helpLine`). Where the message itself gives the address, it is linked there and the line is left off.
- **A ticket** is made by `ticket-sign.ts` and checked by `Source/shared/ticket-verify.ts`. The checking file is copied word for word into each game.
- The address rules (where a sign-in may send you back to, which game sites may ask for tickets, cookie names) are in `http.ts`.

## A guest is made when a game starts

Opening a page makes nothing. When a game's page asks for a ticket and says `create: true`, the service makes a **guest**: an account row with a display name and nothing else. It also makes a session and sets a cookie. If the page asks without `create`, and the browser has no session, the answer is `{ ticket: null, expires: null, account: null }` and no cookie is set. A game can therefore show its page to anyone and only make an account when someone actually starts to play.

Guests are rate limited per IP address (20 an hour; an IPv6 /64 counts as one), so one machine cannot fill the database. The signing key is checked before the guest is made, so a missing or bad key leaves no account behind.

## The cookie, and what D1 keeps

The cookie holds 32 random bytes as 64 hex characters. It is `HttpOnly`, `SameSite=Lax`, lasts 30 days from its last use (for a guest as for a full account), and on the live site is named `__Host-session` (and so is `Secure` and tied to the one host). On local `http://` it is named `dev-session`.

D1 never keeps the cookie's value. It keeps the SHA-256 fingerprint of it (`sessions.ts`), so a copy of the database cannot be turned back into logged-in browsers. A session row is looked up on each request. The session slides: when a valid use comes a day or more after the last one, one write moves `expires` to a full lifetime from now (30 days) and `last_seen` to now, and the response re-sends the cookie with that Max-Age (`withSlidCookie` in `index.ts`), unless the response itself sets or clears the session cookie; other cookies in the same response make no difference. So an active person is never signed out and an idle one, guest or full, is signed out after 30 days. A session also ends 30 days after `last_seen` whatever `expires` says, so rows made with the old 400-day guest end date obey the new rule without a migration.

## A ticket

A game's page asks `POST /api/ticket` with `{ aud: "bingo" }`. The browser sends the cookie, because the request is to our own domain. The reply holds a ticket, which the page passes to the game's server.

A ticket is a compact JWT: three base64url parts joined by dots. Its header is always `{"alg":"EdDSA","typ":"JWT"}`, and the signature is Ed25519 over the first two parts. The claims, in this order:

| Claim | Meaning |
|---|---|
| `iss` | Always `https://passport.codeoni.com`. |
| `aud` | The game it is for, such as `bingo`. A ticket for one game is no use in another. |
| `sub` | The account id. |
| `kind` | `guest` or `full`. |
| `name` | The display name. |
| `handle` | The username, or `null` if there is none yet. |
| `iat`, `exp` | Issued and expiry, in seconds. A ticket lasts 10 minutes. |
| `merged_from` | Only when set: see "Signing in" below. |

A game checks a ticket with `verifyTicket` in `ticket-verify.ts`, giving it the public key (a JWK kept in the game's settings), its own name as the audience, and the time. That is all it needs: **a game never sees the cookie**, never calls this service, and never holds a secret. Only this service holds the private key, as a Worker secret.

Who may ask is decided by the page's `Origin`, against the table of clients `CLIENTS` in `http.ts`. Each client has an audience name (the `aud` it asks for), its allowed origins and whether it may make guests. There are two:

| Audience | Allowed origin | May make or rename guests |
|---|---|---|
| `bingo` | `https://bingo.codeoni.com` | yes |
| `site` | `https://codeoni.com` | no |

An origin must match exactly: no wildcard, no suffix, so `https://www.codeoni.com` is not the site. Only an allowed origin gets CORS headers in the reply, so a page on any other site can neither get a ticket nor read one. The general origin check (is this origin allowed for any client) runs before the body is read; the per-client check (is it allowed for the `aud` the page named) runs after the body is parsed. An unknown audience is refused, and so is one client asking for another's audience.

For a client that may not make guests (`site`), the route ignores `create` and `name`: a visitor with no session gets `{ ticket: null, expires: null, account: null }`, and a guest's display name is never changed. A visitor who has a session gets a real ticket, like any client. Tickets are counted per audience (`tickets:<audience>:<account id>`), so asking as `site` cannot use up a player's `bingo` allowance.

Adding a client is one entry in `CLIENTS`, plus its public-key check on the receiving side. Its audience name is then the `aud` in its tickets.

A ticket cannot be taken back once issued. The 10 minutes bound how long a ticket for a deleted account keeps working.

## Signing in

All three ways in (email link, Google, and the development form) end in the same function, `finishSignIn` in `sign-in.ts`. It is handed a **proven** identity: an email the person opened a link for, or a Google account whose email Google confirmed. It does one of three things:

1. **Upgrade.** The identity is new, and the browser holds a guest. The guest row becomes a full account and keeps its id, so everything a game stored under that id is still theirs. The ticket's `sub` does not change; `kind` goes from `guest` to `full`.
2. **Join an existing account.** The identity already belongs to an account (or its email matches one, for example Google and a link with the same address in different letter case). The browser becomes that account. If it was a guest, the guest account is deleted and the new session records `merged_from`, the guest's id.
3. **Make a new account.** No identity, and no guest: a new full account.

A new account made by signing in is named `Player`, whatever the provider says, so a real name never becomes public unless the person chooses it. Any account with no username yet (not only a first-time one) is then sent to `/choose-username`. A username is 3 to 20 letters, digits or `_`, unique whatever the case, not on the reserved list or the short profanity list, changeable once every 30 days, and held for 90 days after the account is deleted so nobody can pose as the person. A first choice goes on to the `return` address. A change lands on the account page's Overview with `saved=username`, which says "Username saved." While a change is not yet allowed, `/choose-username` shows no form: it gives the current username and the date it can be changed again.

A banned account is refused with "Could not sign in", the address to write to if that is a mistake, and a "Back to sign in" button.

The whole of one sign-in is **one database transaction**, so a merge can never delete the guest without writing the session that names it. A second tab changing the guest at the same time makes the write do nothing, and the sign-in tries once more with fresh data.

**`merged_from` stays on the new session for as long as the session lives**, so every ticket from that browser keeps naming the guest. This is on purpose: the game may be told only after the sign-in, and may be asked twice. A game must treat "move this guest's games to that account" as safe to repeat. The merge is told to Bingo as described in "Telling games" below.

## Email links

`POST /auth/email` takes an address, and sends a link that is good once, for 15 minutes. The database keeps only a hash of the link's token, so a copy of the database cannot be replayed as links. The row, with its address, is deleted when the link is used, and expired rows are deleted whenever a new link is made. A link that is used or too old shows "This link has expired" with a "Get a new link" button that keeps the return address.

Opening the link does **not** sign anyone in. It shows a page: "Sign in to CodeOni as `address`?", and, if the browser holds a guest, a line saying its games will move to that account. Only pressing the button (a POST) uses the link up. There are two reasons. Mail scanners open every link in a message, and a link that signed in on open would be spent before the person saw it. And a link can be forwarded, so the page names whose address it is for before anyone presses the button.

Mail goes out through Cloudflare Email Service's `EMAIL` binding (`email.ts`), from `no-reply@mail.codeoni.com`. That service needs the Workers Paid plan, and the sending domain has to be set up by the owner. The sender is on an allow list in `wrangler.jsonc`, so a bug cannot send as any other address. The address is not given to the log: a failure logs only its code.

The sign-in mail does not repeat the address that was typed, and nor does the mail that confirms a new address: anyone can ask for a link to any address, and the part before the "@" can carry words of their choosing. The notice to the old address after a confirmed change names both.

In development mode the link is printed to the console instead of sent. The two mails of an email change go out the same way, and their links are printed too.

**A ceiling of 300 emails a day** across everyone (sign-in links and requests to change an address together), as well as 3 an hour per address and 10 an hour per IP address (an IPv6 /64 counts as one client, since one person can use any address in it). Workers Paid includes 3,000 emails a month and then charges $0.35 per 1,000. At 300 a day a month is at most about 9,300, so the worst case, if someone flooded the form, costs about $2.20 a month extra and cannot run away. Cloudflare has its own daily quota on top of this, which starts low and is not published. Past the ceiling the sign-in page says so and offers Google.

## Changing the email address

An account can change its address when it shows exactly one address and has an email-link identity (an `identities` row with provider `email`). A Google-only account cannot: its address comes from Google. Its Email row says "Comes from Google." and has no pencil, `open=email` shows no form, and `POST /account/email` answers 403. Guests and banned accounts are refused too.

**Asking.** The pencil on the Email row opens a form on the account page. `POST /account/email` checks the address, refuses the one the account already has, and counts the request (see "Limits"). It then replaces any change still waiting with a new row in `email_changes` and mails a confirm link to the **new** address. The link works once, within 15 minutes, and only its hash is kept. If the mail cannot be sent, the row is removed and the page says so (503).

**The reply never says whether an address has an account.** For an address that another account signs in with, the answer is the same page, no mail is sent and no row is made. The change that was waiting is removed all the same, and the data download lists confirmed changes only, so neither an older link nor the download gives it away.

**Confirming.** Like a sign-in link, `GET /account/email/confirm` only shows a button, so a mail scanner uses nothing up. Both the page and the button need the session of the account that asked, so a link that reaches the wrong mailbox changes nothing. Without that session the page says "Sign in first"; its "Sign in" button leads to the account page only and does not carry the link's token, so the person opens the link in the email again. The button's `POST` does everything in one batch, and writes nothing unless the new address is still free:

- the address is replaced on **every identity of the account** that carries the old one (for the `email` identity the `subject` too). A Google identity keeps its subject, so **that Google account still signs in**, whatever address it has at Google. A sign-in link to the new address finds the account, and one to the old address does not;
- sign-in links for both addresses are removed;
- every other session of the account is ended;
- the row is marked confirmed and given an undo token.

A second press finds the link used. An address taken since the request answers 409 and nothing changes. The person then lands on the Overview with `saved=email`, which says "Email changed. Other browsers were signed out." The **old** address is mailed an undo link. A failure to send it is logged and does not take the change back.

**Undoing** needs no session, because the owner of the old address may be locked out. It works once, for 7 days. `GET /account/email/undo` shows a button, and the `POST`, in one batch:

- removes identities added to the account after the change was confirmed, which would otherwise still let in whoever added them;
- puts the old address back on the identities that remain;
- ends every session and removes sign-in links for every address involved;
- removes all the account's `email_changes` rows, so a change made after this one cannot be undone back, and a waiting one dies.

If another account signs in with the old address by then, the answer is 409, nothing changes and the link stays usable: delete that account from its account page, then open the link again.

## Google

`/auth/google` sends the browser to Google with a **PKCE** challenge: a random verifier is made here, only its hash goes to Google, and the verifier is kept in a short-lived `oauth` cookie along with a random `state` and the return address. At `/auth/google/callback` the state must match the cookie, and the code is exchanged for the person's details with the verifier. This stops a stolen code being used by anyone else.

The id token's **signature is not checked** (`google.ts`). It is not needed: the token arrives straight from Google over TLS as the answer to our own request, which is what OpenID Connect allows. The claims that tie it to us are checked instead: the audience is our client id, the issuer is Google, and it has not expired.

Google's email is trusted only when `email_verified` is true **and** the address is `@gmail.com` or the account is Workspace (has an `hd` claim). Any other address at Google may be one the person no longer controls, and sign-in joins accounts by email. So they are told to use the email link, which proves control of the address by delivering to it.

Pressing Cancel at Google (`access_denied`, with a matching state) returns to the sign-in page, which says "Google sign-in was cancelled." and keeps the return address.

Google sign-in costs nothing and is not counted against the email limits. It only appears when `GOOGLE_CLIENT_ID` is set.

## Development mode

Development mode is on only when `DEV_MODE` is `yes` **and** the host is `localhost`, `127.0.0.1` or `[::1]` (`isDevMode` in `http.ts`). `DEV_MODE` is only in `.dev.vars`, which is not committed, so a deployed copy cannot have it, and even then a live host would switch it off. It adds:

- a "sign in without email" form (`POST /auth/dev`) that signs in as any address with no link;
- magic links printed to the console;
- local `http://` addresses accepted as origins for any known client (a local main site runs on port 4173) and as return addresses;
- links and the Google return address built from the request's own origin, and a page policy that allows local form targets.

Local runs use a local database, so they never touch the live one. A key pair for signing tickets is committed in `Source/tests/dev-ticket-key.json`, and its private half is in `.dev.vars.example`. Live never trusts it: the live private key is a secret set by the owner, and outside development mode the ticket route refuses to sign when the key's public `x` equals `DEV_TICKET_KEY_X` (exported from `ticket-verify.ts`, so a game can refuse that key too).

One catch: `wrangler dev` gives the Worker the host of the route in `wrangler.jsonc` (`passport.codeoni.com`) unless told otherwise, and development mode would then stay off. Run it with `--local-upstream 127.0.0.1:8789`, as the README says.

## Limits

Counters are rows in `limits`, in fixed windows (a UTC hour or day), updated with one statement so two requests cannot both read the same count. The keys hash the address or IP (SHA-256), so no raw email or IP is stored there.

| What | Limit |
|---|---|
| Magic links per email address | 3 an hour |
| Magic links per IP address (an IPv6 /64 counts as one) | 10 an hour |
| Magic links in total | 300 a day |
| Requests to change an address, per account | 3 an hour |
| Tickets per account, for each audience | 120 an hour |
| New guests per IP address | 20 an hour |

A request to change an address also counts in the three magic-link rows above (IP address, the new address, and the total), since it sends mail to an address someone typed. The account's own count is taken first. The notice to the old address is not counted.

Forms are accepted only from the service's own pages, because a sibling subdomain is the same site to the browser and `SameSite=Lax` alone would let it post here. The `Origin` must be this site; an absent or `null` `Origin` is accepted only when the browser itself sends `Sec-Fetch-Site: same-origin` (a page cannot set that header), and any other `Origin` is refused whatever `Sec-Fetch-Site` says. Pages send `Referrer-Policy: same-origin`, so no other site ever sees a sign-in link's address; `no-referrer` must not be used, because browsers then send `Origin: null` on the service's own form posts. Bodies are capped at 4 KB while being read.

## The account page, and deleting

`/account` is one page with tabs, drawn as plain links (`/account?tab=overview`, `/account?tab=bingo`; the current one has `aria-current="page"`). The tab names are a fixed list; an unknown `tab` is read as the default. Where the person came from is judged from the `return` address, after it has been checked to be on CodeOni:

| `return` address | Tabs | Back button |
|---|---|---|
| A game's origin from `CLIENTS` (Bingo) | That game first and selected, then Overview | "Back to Bingo", to the exact address |
| `https://codeoni.com` | Overview selected, then the games | "Back to codeoni.com", quieter |
| Anything else on CodeOni, or none | Overview selected, then the games | None |

The back button is matched by whole origin against `CLIENTS` (`account-arrival.ts`); local copies of Bingo and the site count only in development mode. The return address still carries sign-in, username and sign-out redirects as before; only the visible button is narrow, and an address that is not a known origin is never written into the page as a link (it appears only URL-encoded in the page's own links and in the forms' hidden `return` field).

"Sign out" sits at the top right of the page, beside the "Your account" heading. For a full account it signs out at once. A guest has no way back in, so their "Sign out" opens `/sign-out`, which says their games cannot be got back and offers "Sign in to keep them", "Sign out and lose them" and "Cancel"; only the form's `POST` ends the session. The Overview shows the name, username, the email address the account signs in with (each address once), member since (month and year, UTC), how the person signs in (Google, Email link, or both; a guest's page says it is a guest on this browser), and one line per game. The name and the username each have a small pencil button beside the value, named "Change name" and "Change username" for screen readers; an account with no username yet has a "Choose one" link in words instead. The email address has a pencil too, "Change email", when it can be changed (see "Changing the email address"). "Download my data" is a small link beside the "Your details" heading. "Delete my account" sits under the details, in the danger colour: at the side on a wide screen, and after the games on a phone. No form is on the page until it is asked for: the pencils for the name and the email address, and "Delete my account", are links to the same page with `open=name`, `open=email` or `open=delete`, which then shows that one form with a "Cancel" link back. The delete form asks "Delete your account permanently?" and takes the word `delete`. After a rename the person lands on the Overview with `saved=name`, and the page says "Name saved." (Changes of email and username land the same way, with `saved=email` and `saved=username`.) A guest can sign in or sign out, but cannot rename, download or delete. A page that answers a failed rename, delete or email change always shows the Overview with that form open. Each game on the Overview is a card: its line, the record in words, a bar of won, drawn and lost, and tiles for games, win rate and games abandoned in the last 30 days. The Bingo tab shows the same for each side, against people and against the computer, with tiles for the streaks, the numbers called in an average win and the games lost on the clock, then the games abandoned in the last 30 days with one line on what that means.

The words and the win rate are worked out in `account-numbers.ts` from the whole counts, never from Bingo's own rate. The words are exact comparisons, and each says what was achieved, never what was missed: "Won every game", "Won more than three in four", "Won three in four", "Won more than half", "Won half", "Won nearly half" (at least two in five), "Won more than one in three", "Won one in three", "Won more than one in four", "Won one in four", then the count itself, such as "3 wins so far"; with no win yet it is "Unbeaten so far" when nothing was lost and "Playing for a first win" otherwise; the rate is a whole percent that never rounds to 0% when something was won or to 100% when something was not; with no games there is neither, only "No games yet." The bar's parts are sized by the counts themselves and hidden from screen readers, as the words under it carry the same numbers. Bingo's reply is refused if won, lost and drawn do not add up to played, so the bar never shows a share the counts do not support.

Every page shares one stylesheet in `styles.ts` and takes the width steps of codeoni.com. A form page stays 30rem wide and the privacy page 45rem; the account page takes the site's page width (1180 pixels, 1560 from a 2000 pixel window and 1880 from 3000), and the text grows with it at those two steps as it does on the site. The account page is one column up to 860 pixels; from 861 the Overview has two columns, the details and the delete zone at the side and the games beside them, and the Bingo tab puts the two sides next to each other. The tiles are two or three to a row by the width of their card, using a container query; nothing needs a script.

Bingo's numbers come from `accountStats(id)` on the `BINGO` binding, asked once per page load whichever tab is shown, in parallel with the account's own reads, and waited for at most 2 seconds. Its reply (`{ people, computer, abandonedLast30Days }`, described once in `account-stats.ts`) is checked field by field before anything is shown, and only the known fields are copied. If there is no binding, the method does not exist yet, it throws, is slow, or answers in another shape, the page still answers 200 and says "Your Bingo numbers are not available just now. Your games are safe." The Bingo tab also says when a merge of a guest into this account is still waiting in `game_notices` (one read; the page never sends notices itself).

Deleting needs the word `delete` typed. It removes the account, its identities, its sessions, its changes of email and any sign-in links for its addresses, in one batch, and holds the username for 90 days. `/privacy` says what is kept. Deleting also writes a `forget` notice, so Bingo removes the person's name from its game records (opponents then see "Deleted player", or "Former guest" for games played as a guest; Bingo keeps one record linking the old id to a replacement id that belongs to nobody, so repeating is safe, and no name stays).

## Telling games

Games keep their own records of games played. Passport tells Bingo (the `BINGO` service binding, entrypoint `Games`) about two changes: `mergeAccount(from, to)` when a guest joins an account, and `forgetAccount(id)` when an account is deleted or a guest lapses. The data download asks it `exportAccount(id)`, and the account page asks it `accountStats(id)`.

A change and its notice are written in **one D1 batch** (`game_notices`, `notices.ts`), so neither can happen without the other. The notice is sent after the reply (`ctx.waitUntil`), so a request never waits on Bingo. `deliverNotices` sends the oldest first and stops at the first failure, so a merge always goes before a later forget of the same account. A notice is removed only once Bingo has it; a failed one stays and is retried by the daily clean-up (and, for merges into a person's own account, by that person's next data download). Bingo's calls are safe to repeat. A person's own action succeeds whether or not Bingo answers.

The download holds the account, its identities, its sessions, its confirmed changes of email (old and new address, when asked and when confirmed; no tokens or hashes) and its games.

The data download (`/account/data`) is for a signed-in full account. With nobody signed in, a browser opening it is sent to sign in and anything else is refused (403). It is also the one thing that waits for Bingo: it needs the games, so it first delivers only that account's own waiting merge notices (oldest first), then asks Bingo for the games, all inside one 8 second limit. Other accounts' notices are not touched. If Bingo is absent, fails or is slow, or any of the account's merges is still waiting afterwards, the download is **refused** with a "try again in a minute" page (503) rather than given without the games.

## The daily clean-up

A cron trigger (`30 3 * * *`, in `wrangler.jsonc`) runs `dailyCleanUp` in `clean-up.ts`. Each step is separate, so one failing is logged by name and the others still run:

- **Lapse guests.** A guest whose `accounts.last_seen` is older than 90 days is deleted with its sessions, and a `forget` notice is written in the same batch. Last use is that `last_seen`, which a session lookup refreshes about once a day. Full accounts never lapse. At most 500 a run; the next day continues.
- **Limit counters** whose window started at least a day ago.
- **Changes of email** never confirmed whose link has expired, and confirmed ones whose 7 days to undo have passed. These rows hold addresses.
- **Sign-in links** past their expiry, **sessions** past theirs, and **username holds** that have ended.
- **Waiting notices**, up to 400, are sent to Bingo.

## What is not here yet

- **Narrower return addresses.** A sign-in may return to any `*.codeoni.com` address. Narrow that to the known game origins before any subdomain hosts other people's content.
- **Friends and blocks.**
- **Passkeys.**
- **Revoking a ticket** before its 10 minutes are up.
- **Adding a second sign-in method** to a signed-in full account from the account page. Signing in with a new address while signed in as a full account makes a separate account.
