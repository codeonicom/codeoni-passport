# Signing in on codeoni.com, and an account page worth opening: design

Status: accepted for the launch build, not built.

Date: 21 December 2026. Target: the public launch on 1 January 2027.

This document spans three repositories: CodeOni Passport (this one, `passport.codeoni.com`), the main site (`codeoni.com`), and Bingo (`bingo.codeoni.com`). Paths are given as `repo: path`. Line numbers are from `origin/main` on the date above.

Calls marked **(lead's proposal)** came from the lead designer; calls marked **(designer's proposal)** were made while writing this document. All of them have since been decided by the lead on the owner's behalf, to be confirmed by the owner (section 15, "Decisions"). Everything else follows from the code or from what the owner has already decided.

## 1. Intent, and why

The owner wants one place to be someone on CodeOni: "login to codeoni.com to comment on the blog, play games, etc. You can also see everything that's in your account from one place." For the 1 January launch the owner chose "Site sign-in for launch too".

On the account page the owner asked for two arrivals. From a game, "the game takes precedence, and has a back button to the game. Whatever the URL it came from." From codeoni.com, an overview "with a summary and a game tabs sharing stats", with leaderboards to follow.

Today a visitor who reads the blog and then plays Bingo meets three places that look related but do not know each other. The blog has no idea who they are. Bingo opens in a new tab. The account page is a single form with no games on it. This work joins them with the least new machinery: the main site becomes one more client of Passport, the account page gains the games, and moving between the site, a game and the account page stays in one tab.

The same ten days hold a large Bingo build, so this is the smallest version that is really good, not the whole vision.

## 2. Goals, non-goals, and failure

### Goals

- Every page of codeoni.com shows, in its header, "Sign in" for a visitor who is not signed in, and the person's `@username` (or display name) for one who is. Signing in from the site returns to the exact page the visitor was on.
- From the site header, a signed-in person reaches their account page and can sign out.
- The account page, opened from a game, shows that game's section first and a clear button back to the exact address the person came from.
- The account page, opened from codeoni.com or directly, shows an overview: name, username, member since, how they sign in, and one tab per game with that game's statistics.
- Bingo's statistics on the account page include the count of games the person abandoned in the last 30 days.
- Moving between the playground, Bingo and the account page happens in one tab, with a small shared top bar in Bingo.
- A written, tested-on-paper reset runbook for Passport and for the main site, started by the owner by hand.

### Non-goals for launch

- Blog comments. The site only reads who the visitor is; it stores nothing keyed to a Passport account.
- Folding the site's own guest accounts (blog reactions) into Passport.
- Leaderboards. They are designed for in section 9.4, not built.
- `playground.codeoni.com` as its own project.
- Any generalisation of Passport beyond what the site client and the account page need (section 13 lists them).

### What would make this a failure even if it works

- The main site looks or behaves differently from today when Passport is slow, down or blocked: a spinner, a broken header, a delay before the page shows, an error in the console that a visitor can see the effect of.
- Opening codeoni.com makes a Passport guest, or changes a guest's name.
- Reading the blog uses up a Bingo player's ticket allowance, so their next game goes unrecorded.
- The account page fails to load, or waits more than a couple of seconds, because Bingo is slow or down.
- The back button on the account page can be pointed at a page that is not a CodeOni game or the main site.
- A session secret reaches the main site's scripts, its Worker, or any game. (This is the owner's first principle in Bingo's `docs/specs/2026-12-16-accounts-and-social-design.md`.)
- A third-party script or analytics is added anywhere.
- Running the reset loses data the owner wanted to keep (saved links), or leaves one app pointing at accounts another app no longer has.

## 3. Constraints

Each is from the code as it is today.

| Constraint | Where |
|---|---|
| Passport's session cookie is `__Host-session`: host-only on `passport.codeoni.com`, `HttpOnly`, `Secure`, `SameSite=Lax`. Neither the site's Worker nor its scripts can ever see it. | passport: `Source/worker/http.ts` lines 69 to 102 |
| `POST /api/ticket` answers with CORS and credentials only for an origin listed for the requested audience in `GAME_ORIGINS`, which today is `{ bingo: ['https://bingo.codeoni.com'] }`. | passport: `Source/worker/http.ts` lines 16 to 50, `Source/worker/ticket-route.ts` lines 50 to 89 |
| The ticket reply already carries `account: { id, kind, name, handle }` beside the ticket. A caller that only needs to show a name does not need to check the ticket. | passport: `Source/worker/ticket-route.ts` lines 23 to 28 and 161 to 171 |
| Tickets are limited to 120 an hour per account, under the key `tickets:<account id>`, which does not name the audience. Every ticket counts. | passport: `Source/worker/ticket-route.ts` line 147, `Source/worker/limits.ts` line 12 |
| A guest's display name is overwritten by whatever `name` the asking page sends. | passport: `Source/worker/ticket-route.ts` lines 151 to 158 |
| `create: true` makes a guest and sets the cookie; without it nothing is made. | passport: `Source/worker/ticket-route.ts` lines 122 to 144 |
| A return address may be any `https` address on `codeoni.com` or `*.codeoni.com` with no port or user info; anything else becomes `/account`. | passport: `Source/worker/http.ts` lines 57 to 67 |
| The account page shows "Back to the game" whenever the return address is not `/account`, whatever site it points to. | passport: `Source/worker/account-route.ts` lines 99 to 106, `Source/worker/pages.ts` lines 195 to 210 |
| Passport pages run no script, and their policy is `default-src 'none'; ... form-action 'self' https://codeoni.com https://*.codeoni.com; frame-ancestors 'none'`. | passport: `Source/worker/http.ts` lines 147 to 160, `Source/worker/pages.ts` line 1 |
| Forms post only from Passport's own pages (Origin, or `Sec-Fetch-Site: same-origin`). Sign-out is a GET page with a POST button. | passport: `Source/worker/http.ts` lines 109 to 117, `Source/worker/account-route.ts` lines 86 to 91 |
| Passport calls Bingo over the service binding `BINGO`, entrypoint `Games`, with `forgetAccount`, `mergeAccount` and `exportAccount`. | passport: `Source/worker/env.ts` lines 14 to 19, `wrangler.jsonc`; bingo: `Source/worker/passport-calls.ts` |
| The data download is refused with 503 when Bingo is absent, fails, or takes more than 8 seconds. | passport: `Source/worker/account-route.ts` lines 19 to 59 and 123 to 131 |
| Notices to Bingo are one ordered queue in `game_notices`, sent oldest first, stopping at the first failure. | passport: `Source/worker/notices.ts` lines 38 to 60, `Source/migrations/0002_game_notices.sql` |
| Every Passport page's full HTML is pinned by snapshot. | passport: `Source/tests/pages-snapshot.test.ts`, `Source/tests/__snapshots__/pages-snapshot.test.ts.snap` |
| The site's content policy is `default-src 'self'` with no `connect-src`, so a script may fetch only from codeoni.com. `frame-ancestors 'none'` and `X-Frame-Options: DENY`. | site: `Source/worker/security-headers.js` lines 7 to 19 |
| The site's page HTML is the same for every visitor and is kept by the server for five minutes. Nothing personal may be written into it; per-visitor data arrives later from `/api/state`. | site: `Source/worker/page-response.js` line 33, `Source/worker/page-state.js`, README "How a page reaches the visitor" |
| The site has no build step. Its scripts are ES modules started by `main.js` through an import map, and every script must be listed in `site-files.js` or a test fails. | site: `Source/index.html` lines 38 and 107, `Source/worker/site-files.js`, README "How a page reaches the visitor" |
| After the first page, the site moves between pages with `history.pushState`, so `location.href` changes without a reload. | site: `Source/assets/scripts/page-router.js` lines 196 to 209 |
| The site has its own guests (`__Host-guest`, a SHA-256 of the cookie as the id, deleted after 30 days unseen) and reactions keyed to them. | site: `Source/worker/guests.js`, `Source/worker/reactions.js`, `Source/worker/database.js` |
| The site's counters are names such as `game:reversi`, `post:/blog/...`, `tool:bingo:games`, `reaction:/blog/...:<kind>`; visits are two rows, `human` and `bot`. | site: `Source/worker/counters.js`, `Source/assets/scripts/site-pages.js` lines 326 to 360, `Source/assets/scripts/reaction-kinds.js` line 14, `Source/worker/visit-counter.js` |
| The site's D1 database is bound as `DB` with no name or id in `wrangler.jsonc`: it was made by Cloudflare at deploy. | site: `wrangler.jsonc` |
| Bingo tiles on the playground and the home page open in a new tab (`target="_blank"`). | site: `Source/assets/pages/playground.html` line 9, `Source/assets/pages/home.html` line 73 |
| Bingo's header shows who is playing; it links the account page only for a full account, and guests get "My games" and "Sign in". | bingo: `Source/src/WhoAmI.tsx` lines 33 to 71 |
| Bingo's statistics for one account are `playerStats(db, id)`: a people line and a computer line, with abandoned games left out of the counts. | bingo: `Source/worker/history-db.ts` lines 23 to 41, `Source/worker/stats.ts` |
| Principles: a game never sees the session secret; nobody signs up before playing; no third-party analytics; hobby-scale cost. | bingo: `docs/specs/2026-12-16-accounts-and-social-design.md` |

## 4. How things work today

**A game learns who you are.** Bingo's page posts `{ aud: "bingo", create, name }` to `https://passport.codeoni.com/api/ticket` with `credentials: 'include'` (bingo: `Source/src/account.ts` lines 143 to 188). The browser sends `__Host-session` because the request goes to Passport's own host. Passport checks the `Origin` against `GAME_ORIGINS.bingo`, finds the session, signs a 10 minute Ed25519 ticket and answers with CORS for that one origin. Bingo's page shows the name from the reply and passes the ticket to Bingo's server, which checks it with the public key. Bingo never sees the cookie.

**Signing in.** Every sign-in link carries `?return=<address>`. Passport accepts any `https` address on `codeoni.com` or a subdomain, signs the person in (email link or Google), sends a new full account to `/choose-username`, then back to the return address.

**The account page.** `GET /account?return=...` shows, for a full account, the username with a change link, a display name form, "Download my data", "Sign out", and a delete zone. A guest sees one paragraph, "Sign in" and "Sign out". If the return address is anything but `/account`, a "Back to the game" link points at it. Since the merge of `improvements/links-back-to-site`, every Passport page's footer has "by CodeOni", "Playground" and "About Passport" links to the main site, beside "Privacy".

**The main site** does not know Passport exists, apart from the Bingo tiles and the counts Bingo reports to `/api/counts`. It has its own guests for blog reactions.

## 5. How the site learns who the visitor is: approaches

All of these keep sign-in on Passport. The question is only how a codeoni.com page finds out whose browser it is in.

### A. The site's script asks Passport, as Bingo does (recommended)

A small module on codeoni.com posts `{ aud: "site" }` to `https://passport.codeoni.com/api/ticket` with credentials, once per full page load, after the page is shown. It reads only `account` from the reply and fills the header. It ignores the ticket.

- Works because `codeoni.com` and `passport.codeoni.com` are the same site, so the `SameSite=Lax` cookie is sent on this request. Bingo already proves it in every browser it supports.
- Needs one map entry in Passport and one `connect-src` in the site's policy.
- Nothing personal is written into the cached page; the header slot is empty until the reply comes, exactly like the counts.
- When Passport is unreachable, the slot stays empty. The page is the page of today.
- Costs one Passport request per full page load for visitors who run scripts. For a browser with no session it is one D1 read and no write. For a browser with a session it is a session read, one counter write and one signature.
- Later, blog comments can send the same ticket to the site's Worker to prove who is commenting. Nothing here needs undoing.
- Trade-off: a visitor without scripts sees no sign-in link. That is acceptable: every use of an account (games, later comments) needs scripts anyway.

### B. The site's Worker checks a ticket and sets nothing

The browser still has to get the ticket from Passport (the Worker cannot, because it never sees the cookie), so this is A plus a second hop: the page sends the ticket to a site route, the Worker verifies it with a copy of `ticket-verify` and the public key, and answers with the name.

- Gains nothing for launch: the name is only shown, never trusted for a write.
- Costs a public key in the site's settings, a JavaScript copy of `ticket-verify.ts` (the site has no TypeScript build), and one more request per page.
- This is the right shape for blog comments later, and A leads straight into it.

### C. A redirect hand-off

"Sign in" goes to Passport, which returns to `codeoni.com/auth/return?ticket=...`; the site's Worker checks the ticket and sets its own cookie with the name.

- Puts a ticket in an address, where it lands in history, logs and `Referer`.
- Makes the site keep a second session that goes stale: signing out on Passport or in Bingo leaves the site still "signed in", and signing in from Bingo is not seen on the site at all until another round trip.
- Needs a site session table, expiry and sign-out of its own: the opposite of "stores nothing keyed to an account".
- Rejected.

### Also rejected

- **One cookie on `.codeoni.com`.** Every subdomain, every game, would hold the session secret. Breaks the owner's first principle. Already rejected in Bingo's design.
- **A Passport frame and `postMessage`.** Passport refuses to be framed (`frame-ancestors 'none'`), the site would need `frame-src`, and browsers increasingly partition frames. More moving parts than A for the same result.
- **A static "Account" link with no script.** Zero risk and zero code in Passport, but it cannot say "Sign in" versus "@ann", which is what makes the site feel signed in. Kept as the last-resort cut (section 13).

### Recommendation

**A.** It reuses the path Bingo already proved, adds no secret and no stored state to the site, leaves the cached page untouched, and degrades to today's site when Passport is away. It also leads directly into B when comments arrive.

## 6. The design, by repository

### 6.1 Passport

**A second kind of client.** `GAME_ORIGINS` becomes a table of ticket clients **(lead's proposal: the site is one more client with its own audience)**:

```ts
// http.ts (shape only; names are the builder's)
export const CLIENTS = {
  bingo: { origins: ['https://bingo.codeoni.com'], makesGuests: true },
  site:  { origins: ['https://codeoni.com'],       makesGuests: false },
};
```

- The audience name is `site` **(lead's proposal, decided)**. Its tickets say `aud: "site"` and are no use to Bingo, whose check demands `bingo`.
- `gameOriginAllowed` and the preflight read `origins` from this table. `https://www.codeoni.com` is not listed: the site redirects `www` to the bare domain before any script runs.
- For a client with `makesGuests: false`, the route treats `create` as false and ignores `name`. So the main site can never make a guest or rename one, even by mistake **(designer's proposal)**. A guest browsing the site gets a ticket for the guest it already is.
- **The ticket limit key gains the audience**: `tickets:<audience>:<account id>`, 120 an hour for each audience **(designer's proposal, decided: pulled forward from the after-launch list)**. Without it, a Bingo guest who opens many site pages in new tabs spends their Bingo allowance and their next game goes unrecorded, which is a failure in section 2. The change is one line and a test; old keys lapse within a day by the clean-up.
- The development mode rule is unchanged: local `http://` origins are accepted for any audience.

**The account page** (section 7) gains the games, the summary and the from-game arrival. This needs:

- A small list of games the account page knows: `{ bingo: { name: 'Bingo', origin: 'https://bingo.codeoni.com', home: 'https://bingo.codeoni.com/me' } }`. The bingo origin should come from one place shared with `CLIENTS`.
- One new call on `GamesBinding` in `env.ts` (section 6.3).
- The account route reading `tab` from the query, working out where the visitor came from, and asking Bingo for statistics with a short time limit.
- `accounts.created` and the providers in `identities` for the summary. Both are already read by `exportAccount`; a lighter read of `provider` only is enough.

**Where the visitor came from** is decided from the return address after `safeReturn`:

| Return address origin | Arrival | Back button |
|---|---|---|
| A game's origin in the games list | From that game: its tab first and selected | "Back to Bingo", to the exact return address |
| `https://codeoni.com` | From the site: Overview selected | "Back to codeoni.com", quieter, to the exact return address |
| Any other `*.codeoni.com`, or none | Direct: Overview selected | None |

The return address keeps working as today for sign-in, username and sign-out redirects. Only the visible back button narrows to known origins **(designer's proposal)**. This removes the one place where a stranger's subdomain address could be dressed as "Back to the game".

**Nothing else changes in Passport for launch.** No new table, no migration, no new cookie, no new route: the account page stays `GET /account`, with `tab` as one more query value.

### 6.2 The main site

**Content policy.** In `Source/worker/security-headers.js`, add `connect-src 'self' https://passport.codeoni.com` to `CONTENT_RULES`. `default-src 'self'` stays. This allows fetching from Passport only; it allows no script, frame, image or form from there.

**Header markup.** In `Source/index.html`, inside `<header class="top"> <div class="wrap">`, just before `<div class="theme-menu">`:

```html
<nav class="who" id="who" aria-label="Your account" hidden></nav>
```

It is empty and hidden in the served page, so the page every visitor gets, and the page a visitor without scripts gets, is today's page plus one empty element. It sits beside the theme button, which is in the header on both phone and desktop.

**The script.** A new module, `Source/assets/scripts/who-am-i.js`, listed in `Source/worker/site-files.js` and started from `main.js` after `startPageRouter()`:

1. Works out Passport's address from the page's host: `https://passport.codeoni.com` for `https://codeoni.com`; `http://localhost:8789` and `http://127.0.0.1:8789` for the two local hosts (the cookie needs a matching host name, as in Bingo's `accountsAddress`); none anywhere else (previews, forks). With none, it stops.
2. Posts `{"aud":"site"}` to `<passport>/api/ticket` with `credentials: 'include'`, `Content-Type: application/json`, and an `AbortController` that gives up after 4 seconds.
3. Accepts only a 200 reply with `account` null or `{ kind: 'guest' | 'full', name: string, handle: string | null }`. Anything else (an error, a 403, a 429, a timeout, a network failure, a blocked request) leaves the slot hidden. No retry, no message, nothing in storage.
4. Fills the slot with plain elements built with `textContent` (never `innerHTML`), the name inside `<bdi>`:
   - No account, or a guest: one link, **Sign in**, to `<passport>/sign-in?return=<this page>`.
   - A full account: a link showing `@handle` (or the display name when there is no username yet) to `<passport>/account?return=<this page>`, and on wide screens a second link, **Sign out**, to `<passport>/sign-out?return=<this page>`. On a phone only the name shows; sign-out is on the account page.
5. Unhides the slot.

Because the router changes the address without a reload, the three links must carry the address of the page now showing. `who-am-i.js` exports `refreshWhoLinks()`, which rewrites each link's `return` from `location.href`; `showCurrentPage` in `page-router.js` calls it after each page is shown. A link is plain, so middle-click and "open in new tab" work too.

The script asks once per full page load, not on router moves. A sign-in or sign-out always comes back through a full page load from Passport, so the header is never stale after one.

**Styles.** A few rules in `Source/assets/styles/layout.css` for `.who`: inline links in the muted text colour, the name in the text colour, the name cut with an ellipsis past about 14 characters, no new colours. On phones (`phone.css`) the sign-out link is hidden. The header must not grow taller.

**Old browsers.** The site's scripts are ES modules loaded through an import map. A browser that cannot run them already gets the plain page; it gets the same plain page with the hidden slot. Every browser that runs the site's modules also has `fetch`, `AbortController` and credentialed CORS.

**When Passport is unreachable** the slot stays hidden, no error reaches the page, and nothing waits on it: the request starts after the page is shown and nothing else depends on it. The site looks and works exactly as today.

**What the site stores: nothing new.** No cookie, no table, no storage, no log line keyed to a Passport account. Its own guests and reactions stay exactly as they are **(lead's proposal)**.

**Keeping the later fold-in easy.** When the site's guests are folded into Passport (after launch), reactions will need to move from a site guest id to a Passport account id. For that to stay simple:

- The site must not mix the two id spaces: no Passport id goes into `accounts` or `reactions` until that work.
- The site must not send its guest id or cookie to Passport, or Passport's to its own Worker.
- `accounts.kind` stays, so a row can later say it belongs to a Passport account.
- The site's 30 day guest lapse stays independent of Passport's 90 days.
- When comments arrive, the site's Worker checks a `site` ticket (approach B). Nothing in this launch work blocks that.

**Bingo tiles in the same tab.** Remove `target="_blank" rel="noopener"` from the Bingo tile in `Source/assets/pages/playground.html` and the Bingo link in `Source/assets/pages/home.html`. The page router already ignores links to other origins, so these become ordinary same-tab navigations.

### 6.3 Bingo (read-only reference here; the change is made in the Bingo repository)

**One read method on `Games`** **(lead's proposal: one method)**:

```ts
async accountStats(id: string): Promise<{
  people: StatsLine;               // as playerStats: abandoned games are not counted as games
  computer: StatsLine;
  abandonedLast30Days: number;     // games this player abandoned in the last 30 days
}>
```

- `people` and `computer` are exactly `playerStats(db, id)` (bingo: `Source/worker/history-db.ts` lines 23 to 41).
- `abandonedLast30Days` is the count the owner has decided Bingo keeps for each player: games they abandoned in the last 30 days, charged only to the player who stopped responding. Abandoned games are not counted as games anywhere else. How it is stored is in the Bingo design document. This method only reads it.
- It reads one account and nothing else, validates the id with the existing `idOf`, and never names any other player.
- `StatsLine` is copied into Passport's `env.ts` as a type, as `GamesBinding` already mirrors the entrypoint.

**The small shared top bar** (built in codeonicom/bingo#23). In `Source/src/App.tsx`, the logo area becomes a breadcrumb: **Playground / Bingo**. "Playground" links to `https://codeoni.com/playground` in the same tab; "Bingo" stays the link home inside the game. The account chip (`WhoAmI`) and the theme button stay where they are. On narrow phones the trail shortens to "<- Bingo". One more small change makes the from-game arrival reachable for guests too: in `WhoAmI`, a guest's name links to the account page with `return`, as a full account's already does **(designer's proposal)**.

## 7. The account page

Still server-rendered, no script, the same style sheet. Tabs are plain links that keep the `return` value: `/account?tab=bingo&return=...`. The selected tab has `aria-current="page"`. An unknown `tab` reads as the arrival's default.

Tabs, in order:

- Arrived from a game: **[that game] | Overview**, the game selected.
- Otherwise: **Overview | Bingo**, Overview selected.

When a second game arrives, it adds one tab; from-game ordering puts that game first.

**Overview** holds:

- The summary: display name, username, member since (the month and year of `accounts.created`, in UTC), and how they sign in ("Google", "Email link", or both; "Guest on this browser" for a guest).
- One short line per game, such as "Bingo: 24 games, 13 wins", linking to that game's tab. When the game's numbers are not available, the line says "Bingo: not available just now".
- Everything the page has today, unchanged in behaviour: the username change link, the display name form, "Download my data", "Sign out", and the delete zone for a full account; "Sign in" and "Sign out" for a guest.

**A game's tab** (Bingo) holds:

- Against people: played, wins, losses, draws, win rate, current streak, best streak, average calls in a win, lost on the clock.
- Against the computer: the same line.
- Abandoned in the last 30 days: the count, with one line of help: "A game counts as abandoned when you stop responding. Abandoned games are not counted above."
- A link, "See every game in Bingo", to `https://bingo.codeoni.com/me` in the same tab.
- When Bingo is not available: one line, "Your Bingo numbers are not available just now. Your games are safe." and the link to Bingo. The page still answers 200.
- When a merge notice for this account is still waiting in `game_notices`: a notice above the numbers, "Games you played as a guest are still moving to this account. They will show here soon." This is one read; the page never delivers notices itself.

**How the page asks Bingo.** One call to `accountStats` per page load, whatever the tab, with a 2 second limit **(designer's proposal; the download keeps its 8 seconds)**. With no `BINGO` binding, an error, or the limit passed, the page shows the "not available" lines above. The call runs alongside the account's own reads, so a fast Bingo adds almost nothing.

**The data download** still refuses with 503 when Bingo is unavailable (passport: `Source/worker/account-route.ts` lines 123 to 131). That is noted here and not changed; it was decided that the download stays as it is (section 15).

### Arriving from Bingo, on a phone (full account)

```
+-----------------------------------+
| codeoni passport                  |
|                                   |
| +-------------------------------+ |
| | [<- Back to Bingo]            | |
| |                               | |
| | Your account                  | |
| | [ Bingo ]   Overview          | |
| | ----------------------------- | |
| | Against people                | |
| |   Played               24     | |
| |   Won / lost / drawn 13/9/2   | |
| |   Win rate             54%    | |
| |   Streak now / best    2 / 5  | |
| |   Calls in a win       11.4   | |
| |   Lost on the clock    1      | |
| | Against the computer          | |
| |   Played               8  ... | |
| | Abandoned, last 30 days  1    | |
| |   A game counts as abandoned  | |
| |   when you stop responding.   | |
| |                               | |
| | See every game in Bingo ->    | |
| +-------------------------------+ |
| by CodeOni  Playground  About ... |
| Privacy                           |
+-----------------------------------+
```

"Back to Bingo" is the secondary (ghost) button, full width on a phone like every button there, and goes to the exact address the person came from, a game in progress included.

### Arriving from codeoni.com, on a phone (full account)

```
+-----------------------------------+
| codeoni passport                  |
|                                   |
| +-------------------------------+ |
| | <- Back to codeoni.com        | |
| |                               | |
| | Your account                  | |
| | [ Overview ]   Bingo          | |
| | ----------------------------- | |
| | Name               Ann        | |
| | Username     @ann_1  Change   | |
| | Member since   December 2026  | |
| | Signs in with  Google, email  | |
| | ----------------------------- | |
| | Bingo: 24 games, 13 wins ->   | |
| | ----------------------------- | |
| | Display name [Ann        ]    | |
| | [Save name]                   | |
| | Download my data              | |
| | [Sign out]                    | |
| | ===== Delete my account ===== | |
| +-------------------------------+ |
| by CodeOni  Playground  About ... |
+-----------------------------------+
```

"Back to codeoni.com" is the existing quiet `.back` link, because here the account page is a destination, not a detour.

A guest sees the same tabs. Their overview says "Playing as Ann, a guest on this browser", member since, and the Sign in button; their Bingo tab shows their numbers, which only they can see.

### Leaderboards, designed for but not built

- They attach to a game's tab, under the statistics: a "Your rank" row and a link to that game's own leaderboard page (in the game, not in Passport). `accountStats` would grow an optional `rank: { position: number; of: number } | null`.
- Privacy rule: a guest's statistics are visible only to that guest, and the account page is only ever the person's own (it is behind their session and sent `no-store`). A public ranking lists only full accounts that have a username. A guest's `rank` is always `null`, and a guest never appears on a public board.
- Bingo's design also hides a rating until 10 ranked games. That rule lives in Bingo; Passport only shows what it is given.

## 8. Pull requests, in merge order

Each merge goes live at once in its repository, so each must leave all three sites working on its own.

| # | Repo | Branch | What | Safe alone because | Size |
|---|---|---|---|---|---|
| 1 | site | already open: codeonicom/codeoni.com#44 | Bingo tiles open in the same tab. | Two attributes removed. | XS, done |
| 2 | Passport | `features/site-ticket-client` | `CLIENTS` table with `site`; `makesGuests: false` honoured; limit key per audience; README and architecture text; tests. | Nothing asks for `site` yet. Bingo's behaviour is unchanged apart from its own allowance no longer being shared. | S, half a day |
| 3 | site | `features/header-sign-in` | `connect-src`; the hidden slot; `who-am-i.js`; `refreshWhoLinks` from the router; styles; `site-files.js`; tests; the Specification sentence for the header. | Passport already answers for `site`. If it did not, the slot would stay hidden. | M, one to one and a half days |
| 4 | Bingo | `features/account-stats-call` | `accountStats` on `Games`, with the 30-day abandon count; test. Lands with or after the Bingo change that stores the count. | Nobody calls it yet. | S, half a day (the count's storage is in the Bingo design) |
| 5 | Passport | `features/account-page-games` | Games list; from-game arrival and narrowed back button; tabs; summary; Bingo tab via `accountStats` with 2 seconds; merge-waiting notice; `GamesBinding`; tests and snapshots; architecture text. | If Bingo's method were missing, the call fails and the tab says "not available"; the page still loads. Merge after 4 anyway. | M to L, two days |
| 6a | Bingo | already open: codeonicom/bingo#23 | "Playground / Bingo" top bar. On narrow phones the trail shortens to "<- Bingo". | Links only. | S, done |
| 6b | Bingo | `improvements/guest-name-to-account` | A guest's name in `WhoAmI` links to the account page with `return`. | One link. | XS |
| 7 | site | `docs/spec-account-and-top-bar` | Specification sentences for the account page and Bingo's top bar (section 11.4), and the Passport project page text if it names the account page. | Text only. | XS |

The site's README rule is that a look change updates the Specification in the same change, so PR 3 carries the header sentence. PR 7 exists only because the account page and Bingo's top bar are built in other repositories; it can be folded into the PR that lands last of 5 and 6b if the builder prefers. If codeonicom/bingo#23 already carries its own Specification sentence in the site repository, PR 7 covers only the account page.

The site's Passport project page (branch `features/passport-project-page`) is merged, so its footer sentences in "Passport pages" and "Bingo pages" are already in the Specification; the new sentences are added after them. Bingo's board number, shape and pattern modules are in codeonicom/bingo#24; the stored abandon count that PR 4 reads comes from the Bingo design, not from that pull request.

## 9. Security review

### 9.1 CORS

- Only `https://codeoni.com` gets CORS for `site`, and only `https://bingo.codeoni.com` for `bingo`. Each origin is matched whole, as today. A `site` page asking for `aud: "bingo"` is refused (403, no CORS headers), and the reverse.
- The preflight answers for any listed origin, as today. It reveals nothing.
- A page on any other origin, a hostile `*.codeoni.com` included, is refused before the body is read and gets no CORS headers, so it cannot read a reply. Its request cannot make a guest either: the origin check runs before `create` is looked at.
- The reply to the site carries the account id, name and username. codeoni.com is first-party; the id is already in every ticket. The site does not store it.

### 9.2 CSRF

- No new state-changing route in either service. `POST /api/ticket` from the site cannot create or rename (section 6.1). Its only effect is a counter row, like any ticket.
- Sign-out from the site header goes to Passport's GET page, and the POST happens from Passport's own form, which passes `formPostAllowed`. A hostile page can link someone to that page; they still have to press the button.
- The site adds no form and no cookie.

### 9.3 Clickjacking

- Passport pages keep `frame-ancestors 'none'`. The site keeps `frame-ancestors 'none'` and `X-Frame-Options: DENY`. Nothing here frames anything.

### 9.4 Open redirects

- Return addresses are unchanged: any `https` `codeoni.com` or `*.codeoni.com` address. That is a redirect within CodeOni's own domain, as today.
- The new visible back button is narrower: only a known game origin or `https://codeoni.com`. A return address on any other subdomain gets no back button.
- The site builds `return` from `location.href` on codeoni.com, which is always a codeoni.com address.

### 9.5 What a hostile page on another `*.codeoni.com` host could do

Today the subdomains are all the owner's (site, Passport, Bingo, Dink, mail). This is the case to plan for if one ever serves other people's content, or is taken over.

- It is same-site with Passport, so `SameSite=Lax` does not stop its requests carrying `__Host-session`. Passport's origin checks are what stop it, for both tickets and forms. Unchanged.
- It cannot read or overwrite `__Host-session` or `__Host-guest`: both are host-only and `__Host-` prefixed, so a cookie set for `.codeoni.com` cannot shadow them.
- It can send a visitor to Passport's sign-in with a return address on itself. After signing in the visitor lands on the hostile page, signed in at Passport but with nothing handed over (no ticket in the address, no cookie it can read). This is the known item "narrow return addresses" in the README; it stays after launch (section 13), and must be done before any subdomain hosts other people's content.
- It could frame nothing and read nothing from codeoni.com or Passport.

### 9.6 Script injection on codeoni.com

A script injected into codeoni.com could now read the visitor's Passport name, username, id and a `site` ticket. A `site` ticket is useless to Bingo. The site's script policy already allows only its own files and the import map by fingerprint, and `who-am-i.js` writes names with `textContent` inside `<bdi>`, never as HTML.

### 9.7 Guests kept alive by reading

A Passport guest's `last_seen` is refreshed by any session lookup, so a guest who only reads the site no longer lapses after 90 days. This is accepted: reading the site while holding the cookie is use. The privacy page's "not used for 3 months" stays true.

## 10. Tests to add, and snapshots that change

### Passport

- `http.test.ts`: `https://codeoni.com` is allowed for `site` and refused for `bingo`; `https://bingo.codeoni.com` is refused for `site`; `https://www.codeoni.com` is refused; the preflight accepts both origins and refuses others.
- `ticket-route.test.ts`: `site` with `create: true` and no session makes no account and sets no cookie, and answers `{ ticket: null, account: null }`; a guest asking as `site` with a `name` keeps its name; the counter key includes the audience, so 120 `site` tickets leave Bingo's allowance whole; a `site` ticket's `aud` is `site`.
- `account.test.ts`: from-game arrival selects the game tab and shows "Back to Bingo" with the exact return address; codeoni.com arrival shows Overview and "Back to codeoni.com"; any other subdomain shows no back button; tab links keep `return`; an unknown `tab` falls back; Bingo slow (past 2 seconds), throwing, or absent each give a 200 page with the "not available" lines; a waiting merge shows its notice; a guest sees their own Bingo tab; the summary shows member since and the providers.
- `pages-snapshot.test.ts`: new entries for the overview (full, guest), the Bingo tab (full, guest), the from-Bingo arrival, Bingo not available, and merge waiting. Changed: `accountFull`, `accountFullNoHandle`, `accountGuest`, `accountGuestProblem` (tabs, summary, the back button's new label and rule). Unchanged: every page that is not the account page.
- `pages.test.ts`: no `<script` on the new pages.
- `accounts.live.mjs`: one more step, opening the account page with a Bingo return address and checking for "Back to Bingo".

### Main site

- `security-headers.test.mjs`: the policy contains `connect-src 'self' https://passport.codeoni.com` and still starts with `default-src 'self'`.
- `site-files.test.mjs` passes only once `who-am-i.js` is listed.
- A new `who-am-i.test.mjs` for the pure parts: Passport's address for each host (live, two local hosts, a preview); what the slot shows for each reply (none, guest, full with and without a username, a malformed reply, an error); that each link carries the given page address in `return`. The fetch itself is passed in, as Bingo's `account.ts` does, so it can be tested without a network.

### Bingo

- A D1 test for `accountStats`: the same lines as `playerStats` for one account, the 30-day abandon count, no data about another account, and a bad id refused.

## 11. Wording, the top bar, and the Specification

### 11.1 Wording

Decided (section 15): no renaming for launch. "Passport" stays wherever it is today: page titles ("... - CodeOni Passport"), the wordmark `codeoni passport`, the account page heading "Your account", and Bingo's notices. The site header says only "Sign in", "Sign out" and the name. Saying "CodeOni account" to visitors can be revisited after launch.

### 11.2 The shared top bar

Covered in 6.3, and built in codeonicom/bingo#23 (on narrow phones the trail shortens to "<- Bingo"). Together with same-tab tiles (codeonicom/codeoni.com#44) and Passport's footer links (already live), a visitor can go playground, Bingo, account page, back to Bingo, back to the playground, all in one tab, with each place naming the way back.

### 11.3 Sign-in states across the three places

| | Site header | Bingo header | Account page |
|---|---|---|---|
| Nobody | Sign in | Sign in | Redirects to sign-in |
| Guest | Sign in | Ann (guest) · My games · Sign in | Guest overview and Bingo tab |
| Full | @ann · Sign out | @ann · My games · Sign out | Full overview and Bingo tab |

### 11.4 Specification sentences to update (site: `Source/assets/pages/project-codeoni.html`)

- **"Layout"**, the Phone row and the Desktop row: add that the header holds the account link beside the theme button, and on a phone only the name.
- **"Passport pages"**, after "...text fields with their label above.": add that the account page has tabs drawn as plain links, one for the overview and one per game, the selected one marked; that arriving from a game puts that game's tab first with a secondary "Back to" button; and that a game's tab shows its numbers in the same rows as the username.
- **"Passport pages"**, the sentence "They add three parts this site does not have": becomes four parts if the tabs are new to the site's parts list.
- **"Bingo pages"**, after "Everything around a game is part of CodeOni...": add that the header starts with "Playground / Bingo", Playground leading back to this site's playground in the same tab.
- **"Bingo pages"**: the footer sentence from the merged Passport project page work stays as written. If the Specification already describes the top bar by the time PR 7 is written, skip the line above.
- The site's README section "Guest accounts" needs one added sentence: Passport accounts are separate, and the site only reads who is signed in.

## 12. The reset runbooks

The owner starts the reset by hand, after the blog post that captures the numbers (owner's decision: "I will tell you when to do that"). Accounts are included.

### 12.1 Order across the three apps

1. Capture the numbers (12.2, 12.4, and Bingo's own list in the Bingo design).
2. Export a backup of every database. Check each file is not empty.
3. Pick a quiet hour. Reset **Passport** first.
4. Wait at least 15 minutes. A ticket lives 10 minutes, and a game in progress may still finish and record under an old account id. Waiting lets those land before Bingo is cleared.
5. Reset **Bingo** (its runbook is in the Bingo design).
6. Reset the **main site**.
7. Run the checks after (12.3 and 12.5), then sign in again as the owner and take the owner's username straight away.

### 12.2 Passport: numbers to capture first

From the `Source` folder (each prints a small table; save the output with the backup):

```sh
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT kind, COUNT(*) AS n, SUM(handle IS NOT NULL) AS with_username FROM accounts GROUP BY kind"
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT COUNT(*) AS upgraded_from_guest FROM accounts WHERE upgraded IS NOT NULL AND upgraded > created"
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT provider, COUNT(*) AS n FROM identities GROUP BY provider"
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT COUNT(*) AS sessions, COUNT(DISTINCT account_id) AS accounts_signed_in FROM sessions"
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT date(created / 1000, 'unixepoch') AS day, kind, COUNT(*) AS n FROM accounts GROUP BY day, kind ORDER BY day"
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT COUNT(*) AS waiting_notices FROM game_notices"
```

Deleted and lapsed accounts are not in these numbers; Passport keeps no record of them by design.

### 12.3 Passport: the reset

Backup first (the file is not committed):

```sh
npx wrangler d1 export codeonipassport --remote --config ../wrangler.jsonc --output passport-backup-YYYY-MM-DD.sql
```

Then one batch, children before `accounts` because `identities` and `sessions` reference it:

```sh
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "DELETE FROM sessions; DELETE FROM identities; DELETE FROM login_tokens; DELETE FROM held_handles; DELETE FROM limits; DELETE FROM game_notices; DELETE FROM accounts; DELETE FROM sqlite_sequence WHERE name = 'game_notices';"
```

- `d1_migrations` is never touched.
- `game_notices` goes because Bingo is reset too; a notice about an account that no longer exists anywhere has nothing to do.
- **Choice, asked of the owner at reset time: held usernames.** The command above clears `held_handles`, so every username is free again, the owner's own and those of people who deleted their account. The lead recommends clearing them, since everything else starts fresh. To keep them instead, drop `DELETE FROM held_handles;` from the command, and in the checks after expect `h` to be unchanged.

Checks after:

```sh
npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM identities) i, (SELECT COUNT(*) FROM sessions) s, (SELECT COUNT(*) FROM login_tokens) t, (SELECT COUNT(*) FROM held_handles) h, (SELECT COUNT(*) FROM limits) l, (SELECT COUNT(*) FROM game_notices) g"
```

All seven are 0. Then: open `https://passport.codeoni.com/account` in a browser that was signed in; it must go to the sign-in page. Start a Bingo game; a new guest must appear (`SELECT COUNT(*) FROM accounts` is 1).

**How Passport behaves with a cookie it no longer knows.** `findSession` finds no row and returns nothing, so the browser is treated as having no session: a ticket request without `create` answers `{ ticket: null, account: null }`; with `create` (a game starting) a new guest is made and the new cookie replaces the old one; the account page redirects to sign-in; sign-out clears the cookie. The site header shows "Sign in". Nothing errors.

### 12.4 Main site: numbers to capture first

The database name is not in `wrangler.jsonc`. Find it once with `npx wrangler d1 list` (it is the database bound as `DB` to the `codeoni-com` Worker in the dashboard) and use it as `SITE_DB` below. Run from the repository folder.

```sh
npx wrangler d1 execute SITE_DB --remote --command "SELECT kind, n FROM visits"
npx wrangler d1 execute SITE_DB --remote --command "SELECT name, n FROM counters ORDER BY name"
npx wrangler d1 execute SITE_DB --remote --command "SELECT kind, COUNT(*) AS n FROM reactions GROUP BY kind"
npx wrangler d1 execute SITE_DB --remote --command "SELECT kind, COUNT(*) AS n FROM accounts GROUP BY kind"
```

The `counters` list holds every name: `game:reversi`, `game:four`, `game:dots`; `post:/blog/<each post>`; `tool:<name>:visits` for tools on the site; `tool:dink:visits`, `tool:dink:games`, `tool:bingo:visits`, `tool:bingo:games`; and `reaction:/blog/<post>:<kind>`. Save the whole list; the blog post can pick from it.

### 12.5 Main site: the reset

```sh
npx wrangler d1 export SITE_DB --remote --output site-backup-YYYY-MM-DD.sql
npx wrangler d1 execute SITE_DB --remote --command "DELETE FROM visits; DELETE FROM counters; DELETE FROM reactions; DELETE FROM accounts;"
```

- `links` and `link_snapshots` are the owner's saved links, not statistics, and are kept.
- The tables stay, so nothing needs creating afterwards.

Checks after:

```sh
npx wrangler d1 execute SITE_DB --remote --command "SELECT (SELECT COUNT(*) FROM visits) v, (SELECT COUNT(*) FROM counters) c, (SELECT COUNT(*) FROM reactions) r, (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM links) kept_links"
```

The first four are 0 and `kept_links` is unchanged. Open the home page: the footer shows no visit line until the next visit, play counts are empty, and the next page load shows "1 visit".

**How the site behaves with a guest cookie it no longer knows.** `/api/state` reads no reactions for the unknown id and shows none chosen. The next reaction finds no account for the cookie, makes a new guest and replaces the cookie. Nothing errors.

**What the reset cannot reach.** A visitor's own record against Oni is kept in their browser (`game-records.js`) and stays. Cloudflare's own visitor statistics, in the Cloudflare dashboard, are not in these databases.

## 13. For launch, and after

### For launch

The pull requests in section 8 (1 and 6a are already open), and the runbooks above.

### After launch

These are the generalisations Passport needs once a second app stores account data. None is needed for the site as designed here, because the site stores nothing.

- **Notices per app.** `game_notices` is one ordered queue sent to one binding, stopping at the first failure. With two apps it needs an app column (or a row per app per change), each app's queue sent on its own, so one app being down does not hold up another.
- **The data download from several apps.** Today it refuses with 503 when Bingo is unavailable. With several apps it should gather from each in parallel and say plainly which part is missing, or keep refusing. For launch the download stays as it is (section 15); whether a partial download is acceptable is for the owner to decide when a second app arrives.
- **A guest's display name overwritten by whichever app asks last** (passport: `Source/worker/ticket-route.ts` lines 151 to 158). The site is protected by `makesGuests: false`. A second game that makes guests would fight Bingo over the name. Options: the name is set only when the guest is made, or names are kept per app.
- **Return addresses accepting any `https://*.codeoni.com`.** Narrow to the origins in `CLIENTS` plus `codeoni.com` before any subdomain hosts other people's content.
- **Blog comments**: a `site` ticket checked by the site's Worker (approach B), and the fold-in of the site's guests.
- **Leaderboards**: section 7.
- **`playground.codeoni.com`** as its own project, as one more client in `CLIENTS`.

### Cut order, if ten days is short

Cut from the top first:

1. The per-game line on the Overview (keep the game tab).
2. Bingo's guest name linking to the account page.
3. The Overview summary rows "member since" and "signs in with".
4. Tabs altogether: one page with the summary, then the game's numbers, with the from-game back button kept.
5. Last resort for the header: a static "Account" link to Passport with no script (section 5). The launch promise "sign in from the main page" still holds, just without the name.

Not cut: the `site` client and its guards (PR 2), the header (PR 3), the narrowed back button, and the runbooks.

## 14. Left to the builder

- Names of the new table, constants, module and functions.
- Exact header styling within the site's existing parts, and the cut-off length for long names.
- Whether the games list and `CLIENTS` share a file.
- How the dev setup maps a local Bingo origin to the "from a game" arrival (for example, accept `http://127.0.0.1:8788` as Bingo in development mode only).
- The exact help text under the abandon count, within the meaning in section 7.
- Whether PR 7 is folded into PR 5 or 6b.

## 15. Decisions, and what is still open

### Decisions

The owner handed the open calls to the lead while away. These are the lead's calls made on the owner's behalf, to be confirmed by the owner.

**The lead's proposals stand:**

1. The sign-in page stays on Passport, and the main site is one more Passport client asking from the browser (approach A).
2. For launch the site only reads who the visitor is and stores nothing keyed to an account; its own guests and reactions stay as they are.
3. The audience is named `site`.
4. The account page: game first with a back button when arriving from a game; otherwise the overview with summary and game tabs. Tabs are plain links.
5. One read method on Bingo's `Games`, `accountStats`, including the 30-day abandon count.
6. Leaderboards are designed for, not built, with the privacy rule in section 7.
7. The small "Playground / Bingo" top bar in Bingo, and Bingo tiles in the same tab (both already open as pull requests, section 8).

**The designer's proposals are accepted:**

1. The ticket limit key gains the audience now, for launch.
2. The `site` client never makes or renames a guest: Passport ignores `create` and `name` for it.
3. The visible back button shows only for a known game or codeoni.com.
4. A 2 second limit on asking Bingo from the account page.
5. A guest's name in Bingo's header links to the account page.
6. On a phone the site header shows only the name; sign-out is on the account page.
7. A Bingo guest sees "Sign in" in the site header, not their guest name.

**Wording:** "Passport" stays wherever it is today. The site header says only "Sign in", "Sign out" and the name. No renaming to "CodeOni account" for launch.

**The owner's questions, answered by the lead:**

1. The Bingo tab is worth the 2 second limit.
2. The data download stays as it is: refused with 503 when Bingo is unavailable.
3. The name form, download and delete stay on the Overview. No "Settings" tab.
4. Visitors without scripts see no sign-in link on the site.

### Still open

1. **Should usernames held after a deletion (`held_handles`) survive the reset?** Asked of the owner at reset time. The runbook (section 12.3) lists it as a choice, with the lead's recommendation to clear them, since everything else starts fresh.
