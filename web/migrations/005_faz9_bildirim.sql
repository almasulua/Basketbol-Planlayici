-- Faz 9: Web Push abonelikleri ve gönderilmiş hatırlatma kayıtları (var olan veritabanına bir kez çalıştır)
CREATE TABLE IF NOT EXISTS push_subs (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  prefs TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS push_sent (
  key TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL
);
