-- Per-account Continue Watching state, kept separate from viewing history.
CREATE TABLE yume_continue_watching (
  user_id TEXT NOT NULL REFERENCES yume_users(id) ON DELETE CASCADE,
  anime_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  updated_at_epoch_ms INTEGER NOT NULL,
  PRIMARY KEY (user_id, anime_id)
);
CREATE INDEX idx_yume_continue_watching_user_updated
  ON yume_continue_watching(user_id, hidden, updated_at_epoch_ms DESC);
