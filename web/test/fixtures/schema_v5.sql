-- TEST FİKSTÜRÜ: Faz 9 sonundaki şema (schema_meta öncesi).
-- Basketbol Planlayıcı: D1 (SQLite) şeması. Cloudflare panelinde D1 > Console'a yapıştırıp çalıştır.
-- Her tablo "group_id" taşır: ileride başka grupların da kullanabilmesi için. Şimdilik tek grup var (g1).

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  settings TEXT NOT NULL DEFAULT '{}',
  rev INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  username TEXT NOT NULL,
  username_lc TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','member')),
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_iter INTEGER NOT NULL,
  player_id TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (group_id, username_lc)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  num TEXT,
  pos TEXT NOT NULL DEFAULT '[]',
  base REAL,
  active INTEGER NOT NULL DEFAULT 1,
  photo TEXT,
  photo_v INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS weeks (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  date TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  draft TEXT NOT NULL,
  draft_rev INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'editing' CHECK (status IN ('editing','pending','rejected','published')),
  submitted_by TEXT,
  submitted_at INTEGER,
  review_note TEXT,
  published TEXT,
  published_at INTEGER,
  published_by TEXT,
  rating_status TEXT NOT NULL DEFAULT 'none' CHECK (rating_status IN ('none','open','final')),
  finalized_at INTEGER,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_weeks_group_date ON weeks (group_id, date);

-- Her kullanıcının her oyuncuya verdiği ham puan (yönetici kesinleştirene kadar değiştirilebilir)
CREATE TABLE IF NOT EXISTS ballots (
  week_id TEXT NOT NULL,
  rater_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  value REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (week_id, rater_id, player_id)
);

-- Yönetici onayından sonra kesinleşen (ortalamalı) resmi puanlar
CREATE TABLE IF NOT EXISTS official_ratings (
  week_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  value REAL NOT NULL,
  voters INTEGER NOT NULL,
  overridden INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week_id, player_id)
);

-- Katılım anketi: üyenin o hafta için cevabı (yes / no / maybe)
CREATE TABLE IF NOT EXISTS rsvp (
  week_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (week_id, user_id)
);

-- Maç sonu gol / asist
CREATE TABLE IF NOT EXISTS match_stats (
  week_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  goals INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week_id, player_id)
);

INSERT OR IGNORE INTO groups (id, slug, name, settings, rev, created_at)
VALUES ('g1', 'default', 'Basketbol Takımı', '{}', 0, 0);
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
