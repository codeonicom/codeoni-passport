-- Changes a game must hear about. Written in the same batch as the change itself, so none is lost;
-- sent to Bingo by notices.ts and removed once Bingo has it. Bingo's calls are safe to repeat.
CREATE TABLE game_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('forget', 'merge')),
  account_id TEXT NOT NULL,
  to_id TEXT,
  created INTEGER NOT NULL
);
