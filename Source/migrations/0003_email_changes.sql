-- Changes of an account's email address. A row waits for the new address to confirm (token_hash, until
-- expires); once confirmed it lets the old address undo the change (undo_hash, until undo_expires).
-- Only hashes of the two links' tokens are kept. Finished rows are removed by the daily clean-up.
CREATE TABLE email_changes (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  old_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  confirmed INTEGER,
  undo_hash TEXT UNIQUE,
  undo_expires INTEGER
);
CREATE INDEX email_changes_account ON email_changes(account_id);
