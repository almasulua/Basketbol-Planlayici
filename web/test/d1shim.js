// Cloudflare D1 arayüzünü Node'un yerleşik SQLite'ı (node:sqlite) üzerinde taklit eder; yalnızca testler ve yerel geliştirme için.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const READ_RE = /^\s*(SELECT|PRAGMA|WITH)\b/i;

/** file: veritabanı dosyası; schemaFile: yüklenecek şema (varsayılan ../schema.sql; null = şemasız). */
export function makeD1(file = ':memory:', schemaFile) {
  const db = new DatabaseSync(file);
  if (schemaFile !== null) db.exec(readFileSync(schemaFile || fileURLToPath(new URL('../schema.sql', import.meta.url)), 'utf8'));
  const d1 = { raw: db, queries: 0 }; // queries: yapılan D1 çağrısı sayısı (ücretsiz plan sınırı testleri için)
  // Gerçek D1 gibi: prepare() tembeldir, SQL ancak çalıştırılırken derlenir (aynı batch'te önce tablo, sonra dizin oluşturulabilir)
  const bound = (sql, args) => {
    let st = null;
    const stmt = () => st || (st = db.prepare(sql));
    return {
      sql,
      async first() {
        d1.queries++;
        const r = stmt().get(...args);
        return r ? { ...r } : null;
      },
      async all() {
        d1.queries++;
        return { results: stmt().all(...args).map((r) => ({ ...r })), success: true };
      },
      async run() {
        d1.queries++;
        const info = stmt().run(...args);
        return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
      },
      _exec() {
        if (READ_RE.test(sql)) return { results: stmt().all(...args).map((r) => ({ ...r })), success: true, meta: { changes: 0 } };
        const info = stmt().run(...args);
        return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
      },
    };
  };
  d1.prepare = (sql) => ({ bind: (...args) => bound(sql, args), ...bound(sql, []) });
  d1.batch = async (list) => {
    d1.queries++;
    db.exec('BEGIN');
    try {
      const out = list.map((s) => s._exec());
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return d1;
}
