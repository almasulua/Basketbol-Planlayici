-- 010: denetim kaydı ve kullanıcı etkinliği. Elle çalıştırmak gerekmez (src/migrate.js açılışta ekler).
-- Elle çalıştırırsan ALTER satırlarını BİR KEZ çalıştır ("duplicate column" hatası sütunun zaten var olduğunu söyler).
ALTER TABLE users ADD COLUMN last_login INTEGER;
ALTER TABLE users ADD COLUMN last_seen INTEGER;
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id TEXT NOT NULL, at INTEGER NOT NULL, user_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS audit_log_group ON audit_log(group_id, id);
