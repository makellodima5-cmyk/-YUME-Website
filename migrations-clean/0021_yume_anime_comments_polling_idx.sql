-- Supports incremental comment polling by anime and creation cursor.
-- The existing indexes include parent_id/thread_root_id before created_at and
-- therefore cannot provide an ordered range scan for the cross-thread updates query.
CREATE INDEX idx_yume_anime_comments_anime_created
  ON yume_anime_comments(anime_id, created_at ASC, id ASC);
