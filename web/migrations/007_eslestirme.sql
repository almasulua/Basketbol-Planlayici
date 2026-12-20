-- 007: kullanıcı–oyuncu eşleştirme istekleri. Elle çalıştırmak gerekmez (src/migrate.js açılışta ekler).
CREATE TABLE IF NOT EXISTS player_claims (
  user_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
