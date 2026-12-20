-- Daha önce schema.sql'i çalıştırdıysan, bu dosyayı D1 Console'da BİR KEZ çalıştır (Faz 3: maç sonucu / gol / asist).
-- Yeni kurulumda gerekmez; schema.sql zaten içerir.
ALTER TABLE weeks ADD COLUMN result TEXT;
ALTER TABLE weeks ADD COLUMN result_status TEXT NOT NULL DEFAULT 'open';
CREATE TABLE IF NOT EXISTS match_stats (
  week_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  goals INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week_id, player_id)
);
