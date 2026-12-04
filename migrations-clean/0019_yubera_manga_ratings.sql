-- User-owned manga ratings with transactionally maintained aggregates.
CREATE TABLE yume_manga_ratings (
  manga_id TEXT NOT NULL CHECK (length(manga_id) BETWEEN 3 AND 110),
  user_id TEXT NOT NULL REFERENCES yume_users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (typeof(rating) = 'integer' AND rating BETWEEN 1 AND 10),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (manga_id, user_id)
);
CREATE INDEX idx_yume_manga_ratings_user_manga ON yume_manga_ratings(user_id, manga_id);
CREATE TABLE yume_manga_rating_summary (
  manga_id TEXT PRIMARY KEY NOT NULL,
  rating_sum INTEGER NOT NULL CHECK (rating_sum >= vote_count AND rating_sum <= vote_count * 10),
  vote_count INTEGER NOT NULL CHECK (vote_count >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER yume_manga_ratings_after_insert AFTER INSERT ON yume_manga_ratings BEGIN
  INSERT INTO yume_manga_rating_summary (manga_id, rating_sum, vote_count, updated_at)
  VALUES (NEW.manga_id, NEW.rating, 1, CURRENT_TIMESTAMP)
  ON CONFLICT (manga_id) DO UPDATE SET rating_sum = yume_manga_rating_summary.rating_sum + NEW.rating, vote_count = yume_manga_rating_summary.vote_count + 1, updated_at = CURRENT_TIMESTAMP;
END;
CREATE TRIGGER yume_manga_ratings_after_update AFTER UPDATE OF rating ON yume_manga_ratings WHEN OLD.rating <> NEW.rating BEGIN
  UPDATE yume_manga_rating_summary SET rating_sum = rating_sum - OLD.rating + NEW.rating, updated_at = CURRENT_TIMESTAMP WHERE manga_id = NEW.manga_id;
END;
CREATE TRIGGER yume_manga_ratings_after_delete AFTER DELETE ON yume_manga_ratings BEGIN
  UPDATE yume_manga_rating_summary SET rating_sum = rating_sum - OLD.rating, vote_count = vote_count - 1, updated_at = CURRENT_TIMESTAMP WHERE manga_id = OLD.manga_id;
  DELETE FROM yume_manga_rating_summary WHERE manga_id = OLD.manga_id AND vote_count = 0;
END;
