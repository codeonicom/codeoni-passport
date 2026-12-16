-- Players. A guest has no handle; a full account picks one after its first sign-in.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest', 'full')),
  handle TEXT UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  created INTEGER NOT NULL,
  upgraded INTEGER,
  last_seen INTEGER NOT NULL,
  handle_changed INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'banned'))
);
-- Ways into a full account. For 'email' the subject is the lowercased address.
CREATE TABLE identities (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'email')),
  subject TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  email TEXT NOT NULL COLLATE NOCASE,
  created INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_email ON identities(email);
CREATE INDEX identities_account ON identities(account_id);
-- Signed-in browsers. Only a hash of the cookie's secret is kept.
-- merged_from: the guest this browser was before it signed into an existing account; tickets name it.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  merged_from TEXT
);
CREATE INDEX sessions_account ON sessions(account_id);
CREATE TABLE login_tokens (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE held_handles (handle TEXT PRIMARY KEY COLLATE NOCASE, until INTEGER NOT NULL);
CREATE TABLE limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, n INTEGER NOT NULL);
