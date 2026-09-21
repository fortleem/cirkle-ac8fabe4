-- Cirkle — features ported from the CIRKLE superapp + CIRKLE MAIL reference apps.
-- Social graph (friendships), saved posts, media uploads, and the Mail
-- Communication-OS layer (labels, intents, stars, snooze, commitments).

-- ─────────────────────────── Social graph ───────────────────────────
CREATE TABLE IF NOT EXISTS friendships (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  initiator_id  INTEGER NOT NULL REFERENCES users(id),
  receiver_id   INTEGER NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted | declined
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (initiator_id, receiver_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_initiator ON friendships(initiator_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_receiver ON friendships(receiver_id, status);

-- ─────────────────────────── Saved posts ───────────────────────────
CREATE TABLE IF NOT EXISTS saved_posts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  post_id    INTEGER NOT NULL REFERENCES posts(id),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_posts_user ON saved_posts(user_id, created_at DESC);

-- ─────────────────────────── Media uploads ───────────────────────────
CREATE TABLE IF NOT EXISTS media_uploads (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER,
  mime       TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes      INTEGER DEFAULT 0,
  data_b64   TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ─────────────────── Mail: Communication OS layer ───────────────────
CREATE TABLE IF NOT EXISTS mail_labels (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL DEFAULT 1,
  name       TEXT NOT NULL,
  color      TEXT DEFAULT 'cyan',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, name)
);

ALTER TABLE mail_messages ADD COLUMN thread_id TEXT;
ALTER TABLE mail_messages ADD COLUMN intent TEXT;
ALTER TABLE mail_messages ADD COLUMN labels TEXT;
ALTER TABLE mail_messages ADD COLUMN is_starred INTEGER DEFAULT 0;
ALTER TABLE mail_messages ADD COLUMN is_important INTEGER DEFAULT 0;
ALTER TABLE mail_messages ADD COLUMN snoozed_until DATETIME;
ALTER TABLE mail_messages ADD COLUMN has_attachment INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_mail_intent ON mail_messages(user_id, intent);

INSERT OR IGNORE INTO mail_labels (user_id, name, color) VALUES
  (1, 'Finance', 'emerald'),
  (1, 'Newsletter', 'violet'),
  (1, 'Work', 'cyan'),
  (1, 'Family', 'amber');
