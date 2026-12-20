-- Daha önce kurulum yaptıysan D1 Console'da BİR KEZ çalıştır (Faz 5: oyuncu profili).
ALTER TABLE players ADD COLUMN nick TEXT;
ALTER TABLE players ADD COLUMN foot TEXT;
ALTER TABLE players ADD COLUMN height INTEGER;
ALTER TABLE players ADD COLUMN bio TEXT;
