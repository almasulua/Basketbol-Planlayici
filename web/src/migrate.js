// Şema güncelleyici: Worker ilk istekte veritabanının sürümüne bakar, eksik tablo/sütunları kendisi ekler.
// Böylece yeni sürüm yayınlandığında D1 Console'da elle migrasyon çalıştırmak ŞART değildir
// (web/migrations/*.sql dosyaları elle çalıştırmak isteyenler ve kayıt için durur).
// Buradaki her adım yinelenebilir (idempotent) olmalı: CREATE ... IF NOT EXISTS ya da "sütun yoksa ekle".

export const SCHEMA_VERSION = 10;

// [tablo, sütun, tanım] — schema.sql'deki sütun tanımıyla birebir aynı olmalı (test/migrate.test.js karşılaştırır)
const COLUMNS = [
  ['weeks', 'result', 'TEXT'], // 002
  ['weeks', 'result_status', "TEXT NOT NULL DEFAULT 'open'"], // 002
  ['weeks', 'motm', 'TEXT'], // 003
  ['players', 'nick', 'TEXT'], // 004
  ['players', 'foot', 'TEXT'], // 004
  ['players', 'height', 'INTEGER'], // 004
  ['players', 'bio', 'TEXT'], // 004
  ['players', 'guest', 'INTEGER NOT NULL DEFAULT 0'], // 008
  ['rsvp', 'guests', 'INTEGER NOT NULL DEFAULT 0'], // 008
  ['weeks', 'motm_poll', "TEXT NOT NULL DEFAULT 'off'"], // 009
  ['users', 'last_login', 'INTEGER'], // 010
  ['users', 'last_seen', 'INTEGER'], // 010
];

const TABLES = [
  // 002
  `CREATE TABLE IF NOT EXISTS match_stats (
    week_id TEXT NOT NULL, player_id TEXT NOT NULL,
    goals INTEGER NOT NULL DEFAULT 0, assists INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (week_id, player_id))`,
  // 005
  `CREATE TABLE IF NOT EXISTS push_subs (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, user_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL, prefs TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id)',
  'CREATE TABLE IF NOT EXISTS push_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL)',
  // 006
  'CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // 007
  'CREATE TABLE IF NOT EXISTS player_claims (user_id TEXT PRIMARY KEY, group_id TEXT NOT NULL, player_id TEXT NOT NULL, created_at INTEGER NOT NULL)',
  // 009
  'CREATE TABLE IF NOT EXISTS motm_votes (week_id TEXT NOT NULL, voter_id TEXT NOT NULL, player_id TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (week_id, voter_id))',
  // 010
  "CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id TEXT NOT NULL, at INTEGER NOT NULL, user_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '')",
  'CREATE INDEX IF NOT EXISTS audit_log_group ON audit_log(group_id, id)',
];

const done = new WeakMap();

async function columnsOf(db, table) {
  const r = await db.prepare(`PRAGMA table_info(${table})`).all();
  return new Set((r.results || []).map((x) => x.name));
}

async function migrate(db) {
  const byTable = {};
  for (const [t, col, ddl] of COLUMNS) (byTable[t] ||= []).push([col, ddl]);
  for (const [t, cols] of Object.entries(byTable)) {
    let have = null;
    try {
      have = await columnsOf(db, t);
    } catch {
      have = null; // PRAGMA kullanılamıyorsa: dene, "duplicate column" hatasını yut
    }
    if (have && !have.size) continue; // tablo yok: schema.sql hiç çalıştırılmamış, getGroup anlaşılır hata verir
    for (const [col, ddl] of cols) {
      if (have && have.has(col)) continue;
      try {
        await db.prepare(`ALTER TABLE ${t} ADD COLUMN ${col} ${ddl}`).run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
    }
  }
  await db.batch([
    ...TABLES.map((sql) => db.prepare(sql)),
    db.prepare("INSERT OR REPLACE INTO schema_meta(k,v) VALUES('version',?)").bind(String(SCHEMA_VERSION)),
  ]);
}

/** Her Worker örneğinde (isolate) yalnızca ilk istekte 1 küçük okuma yapar; güncelse başka iş yapmaz. */
export async function ensureSchema(env) {
  const db = env.DB;
  if (!db || done.get(db)) return;
  let v = 0;
  try {
    const r = await db.prepare("SELECT v FROM schema_meta WHERE k='version'").first();
    v = r ? Number(r.v) || 0 : 0;
  } catch {
    v = 0; // schema_meta yok: eski kurulum
  }
  if (v < SCHEMA_VERSION) await migrate(db);
  done.set(db, true);
}
