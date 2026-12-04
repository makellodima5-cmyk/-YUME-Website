-- Per-user, per-manga reader position. Chapter count remains source-owned.
CREATE TABLE yume_manga_reading_progress (
  manga_id TEXT NOT NULL CHECK (length(manga_id) BETWEEN 3 AND 110),
  user_id TEXT NOT NULL REFERENCES yume_users(id) ON DELETE CASCADE,
  chapter_id TEXT NOT NULL CHECK (length(chapter_id) BETWEEN 1 AND 120),
  chapter_index INTEGER NOT NULL CHECK (chapter_index BETWEEN 0 AND 100000),
  page_index INTEGER NOT NULL DEFAULT 0 CHECK (page_index BETWEEN 0 AND 10000),
  scroll_y INTEGER NOT NULL DEFAULT 0 CHECK (scroll_y BETWEEN 0 AND 10000000),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (manga_id, user_id)
);
CREATE INDEX idx_yume_manga_progress_user ON yume_manga_reading_progress(user_id, updated_at DESC);
