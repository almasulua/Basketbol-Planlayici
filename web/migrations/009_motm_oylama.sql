-- 009: "Haftanın oyuncusu" üye oylaması. Elle çalıştırmak gerekmez (src/migrate.js açılışta ekler).
-- Elle çalıştırırsan ALTER satırını BİR KEZ çalıştır ("duplicate column" hatası sütunun zaten var olduğunu söyler).
ALTER TABLE weeks ADD COLUMN motm_poll TEXT NOT NULL DEFAULT 'off';
CREATE TABLE IF NOT EXISTS motm_votes (week_id TEXT NOT NULL, voter_id TEXT NOT NULL, player_id TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (week_id, voter_id));
