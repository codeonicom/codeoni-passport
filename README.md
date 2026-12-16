# Accounts

One CodeOni account for every game on [codeoni.com](https://codeoni.com).

Anyone who opens a game gets a guest account made for them automatically, so there is nothing to sign up for before playing. A guest can later sign in with Google or an emailed link and keep what they have played. A game never sees a password or a cookie: it is handed a short-lived signed ticket that says who the player is, and checks it with a public key.

## How it is built

The whole thing runs on Cloudflare's free plan: a Worker with a D1 database. The code is in `Source/`.

| Folder | What it is |
|---|---|
| `worker/` | The server: sign-in, sessions and tickets. |
| `shared/` | Code that more than one part uses, such as the rules for usernames. |
| `migrations/` | The database tables, as numbered SQL files. |
| `scripts/` | Helpers run by hand, such as making a signing key. |
| `tests/` | The tests. They run inside the Workers runtime against a real local D1. |

[docs/architecture.md](docs/architecture.md) goes through it step by step.

## Run it locally

You need Node.js 22 or newer.

```sh
cd Source
npm install
cd ..
cp .dev.vars.example .dev.vars
npx wrangler dev --port 8789
```

Local runs use a local database, so they never touch the live one.

## Tests

```sh
cd Source
npm test
npm run typecheck
```

## Deploy

The owner's job: create the D1 database, paste its id into `wrangler.jsonc`, set the secrets, then `npx wrangler deploy`.

## What it keeps

For a full account: the email address, the username and the display name. A guest has only a display name. There is no analytics. Sessions store a fingerprint of the cookie's secret, never the secret itself.

## Licence

[MIT](LICENSE)
