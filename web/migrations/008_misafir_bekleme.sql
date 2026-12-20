-- 008: misafir oyuncu işareti ve anket cevabında misafir sayısı. Elle çalıştırmak gerekmez (src/migrate.js açılışta ekler).
-- Elle çalıştırırsan BİR KEZ çalıştır ("duplicate column" hatası sütunun zaten var olduğunu söyler).
ALTER TABLE players ADD COLUMN guest INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rsvp ADD COLUMN guests INTEGER NOT NULL DEFAULT 0;
