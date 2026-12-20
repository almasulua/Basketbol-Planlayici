-- 006: şema sürüm tablosu. ELLE ÇALIŞTIRMAK GEREKMEZ: Worker ilk istekte eksik tablo/sütunları kendisi ekler (src/migrate.js).
-- Bu dosya kayıt ve elle kurulum isteyenler içindir; birden çok kez çalıştırılabilir.
CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
