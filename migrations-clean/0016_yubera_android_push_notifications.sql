-- Android FCM device registrations and per-notification delivery state.
-- Device tokens are encrypted by the Worker; token_hash is used for deduplication.
CREATE TABLE yume_push_devices (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES yume_users(id) ON DELETE CASCADE,
  token_ciphertext TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform = 'android'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT
);
CREATE INDEX idx_yume_push_devices_user_active
  ON yume_push_devices(user_id, platform, revoked_at, token_hash);

CREATE TABLE yume_push_admin_outbox (
  notification_id TEXT PRIMARY KEY NOT NULL REFERENCES yume_notifications(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'queued', 'done')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error TEXT
);
CREATE INDEX idx_yume_push_admin_outbox_recovery
  ON yume_push_admin_outbox(status, updated_at);

CREATE TABLE yume_push_notification_deliveries (
  notification_id TEXT NOT NULL REFERENCES yume_notifications(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'invalid', 'blocked')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_expires_at INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  PRIMARY KEY (notification_id, token_hash)
);
CREATE INDEX idx_yume_push_deliveries_recovery
  ON yume_push_notification_deliveries(status, updated_at, lease_expires_at);
