# CodeOni Passport

One CodeOni account for every game on [codeoni.com](https://codeoni.com).

Anyone who opens a game gets a guest account made for them automatically, so there is nothing to sign up for before playing. A guest can later sign in with Google or an emailed link and keep what they have played. A game never sees a password or a cookie: it is handed a short-lived signed ticket that says who the player is, and checks it with a public key. Each client (Bingo, and the main site under the audience `site`) is listed with its allowed origin in `CLIENTS` in `Source/worker/http.ts`; the main site only reads who is signed in and never makes a guest.

## How it is built

The whole thing runs on Cloudflare: a Worker with a D1 database. Sending sign-in email needs the Workers Paid plan. The code is in `Source/`.

| Folder | What it is |
|---|---|
| `worker/` | The server: sign-in, sessions, tickets, and the username rules (`worker/usernames.ts`). |
| `shared/` | Only the ticket check, copied into each game. |
| `migrations/` | The database tables, as numbered SQL files. |
| `scripts/` | Helpers run by hand, such as making a signing key. |
| `tests/` | The tests. They run inside the Workers runtime against a real local D1. |

[docs/architecture.md](docs/architecture.md) goes through it step by step.

## Run it locally

This project is developed and checked on Windows, macOS and Linux.

You need Node.js 22.19 or newer. Wrangler (Cloudflare's tool for running and deploying a Worker) is installed with the project's other dependencies.

Run these from the `Source` folder. Every Wrangler command here uses the version installed with the project, and reaches `wrangler.jsonc` one folder up.

```sh
npm install
cp ../.dev.vars.example ../.dev.vars
npm run migrate:local
npm run dev
```

Then open http://127.0.0.1:8789/sign-in. In development mode the page has a "sign in without email" form, and an emailed link is printed in the terminal instead of sent.

- `.dev.vars` is not committed. The copy holds a development signing key that is public on purpose. Outside development mode the service refuses to sign with it, and games can refuse a public key whose `x` is `DEV_TICKET_KEY_X` (in `Source/shared/ticket-verify.ts`).
- Passport also calls the Bingo Worker (merges, deletions, the games in the data download, and the numbers on the account page's Bingo tab; until Bingo has `accountStats` that tab says its numbers are not available). To try those, run Bingo too, from its own repository: `npx wrangler dev --port 8788 --local-upstream 127.0.0.1:8788`, and open both on `127.0.0.1`. Without Bingo, everything else works, but the data download is refused (it would be missing the games) and notices to Bingo wait.
- `npm run dev` passes `--local-upstream`, which is needed. Without it Wrangler tells the Worker its host is `passport.codeoni.com` (from the route in `wrangler.jsonc`), and development mode, which needs a local host, stays off.
- The `--local` migration command and `wrangler dev` use a local database in `.wrangler/`, never the live one. Never add `--remote` to either.

## Tests

From the `Source` folder:

```sh
npm test
```

`npm test` runs the unit tests inside the Workers runtime.

### Check your changes

Before opening a pull request, run this from the `Source` folder. It runs every check below, in order. The same checks run on Linux for every pull request; a run on macOS or Windows can be started by hand from the Actions tab:

```sh
npm run check
```

Or run the checks one at a time:

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
```

`npm run format` fixes formatting for you.

There is also a live test that plays two browsers against a running copy: guest, sign-in, username, merge, download, sign-out and delete. With the server above running, in a second terminal:

```sh
cd Source
node tests/accounts.live.mjs
```

It ends with `All checks passed.`, and can be run again against the same local database. About ten re-runs within an hour hit the local new-guest limit (20 an hour); wait, or clear the local database in `.wrangler/`.

## Deploy

Steps for a fresh deployment. Run them from the `Source` folder. Each Wrangler command uses the version installed with the project and finds `wrangler.jsonc` one folder up:

1. Create the D1 database (`npx wrangler d1 create codeonipassport --config ../wrangler.jsonc`) and paste its id into `wrangler.jsonc`.
2. Apply all the migrations to it (`npx wrangler d1 migrations apply codeonipassport --remote --config ../wrangler.jsonc`). Run it again after adding a migration.
3. Make a signing key with `node scripts/make-ticket-key.mjs`. Set the private half as the secret `TICKET_PRIVATE_KEY` (`npx wrangler secret put TICKET_PRIVATE_KEY --config ../wrangler.jsonc`). The public half goes into each game's settings.
4. For Google sign-in, make an OAuth client in Google Cloud with the redirect `https://passport.codeoni.com/auth/google/callback`, put its id in `GOOGLE_CLIENT_ID` in `wrangler.jsonc`, and set the secret `GOOGLE_CLIENT_SECRET`. Without an id the Google link does not show.
5. For emailed links, put `mail.codeoni.com` on Cloudflare Email Service (a subdomain, so the main domain's own mail is left alone) so `no-reply@mail.codeoni.com` can send. Sending needs the Workers Paid plan.
6. `npm run deploy`. The service answers only on `passport.codeoni.com` (no workers.dev or preview address).
7. In the Cloudflare dashboard, add a rate-limiting rule for POST requests to `passport.codeoni.com`, as a second layer in front of the limits in the code.

## What it keeps

For a full account: the email address, the username and the display name. A new account is named `Player` whatever Google says; the person chooses a name. A guest has only a display name. There is no analytics. Sessions store a fingerprint of the cookie's secret, never the secret itself. Sign-in links are deleted when used (and expired ones when a new link is made), so they do not keep addresses. A change of email address keeps the old and new address until it is confirmed or its link expires, and after that for the 7 days it can be undone. Short-lived request counts are kept under a hash of the network address or email address, and removed within two days. Games keep their own records of games played (when a person is deleted or a guest lapses, their games show as "Deleted player" or "Former guest", and Bingo keeps one record linking the old account id to a replacement id with no name); Passport only tells Bingo when a guest merges into an account or an account is deleted or lapses, and fetches the games for the data download.

## Daily clean-up

Once a day (03:30 UTC) a scheduled run lapses guests unused for 3 months, removes finished rows (old counters, expired sign-in links and sessions, including sessions unused for 30 days, lapsed username holds, changes of email that expired unconfirmed or can no longer be undone) and retries any notice Bingo has not yet received. It logs one line of counts, including `noticesWaiting` and `oldestNoticeAgeDays`. If the age keeps growing, a notice is stuck. Look at the oldest row of `game_notices` (`npx wrangler d1 execute codeonipassport --remote --config ../wrangler.jsonc --command "SELECT id, kind, account_id, to_id, created FROM game_notices ORDER BY id LIMIT 5"`) for its kind and ids, and check that Bingo is up. Notices go oldest first and stop at the first failure, so one bad row holds up the rest. A notice that can never be delivered may be deleted by hand once you have checked Bingo. See [docs/architecture.md](docs/architecture.md).

## Not built yet

- Narrowing return addresses from any `*.codeoni.com` to the known game origins. Do this before any subdomain hosts other people's content.

## Contact

Questions about the service, an account or its data: [pasan@dev.codeoni.com](mailto:pasan@dev.codeoni.com).

## Licence

[MIT](LICENSE)
