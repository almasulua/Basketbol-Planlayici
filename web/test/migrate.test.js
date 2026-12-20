// Şema güncelleyici: eski kurulumlar (ilk sürüm ve Faz 9) ilk istekte güncel şemaya yükselir; sonuç schema.sql ile birebir aynıdır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { makeD1 } from './d1shim.js';
import { ensureSchema, SCHEMA_VERSION } from '../src/migrate.js';
import { setup, login, ADMIN, ADMIN_PASS } from './helpers.js';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const shape = (raw) => {
  const out = {};
  for (const t of raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
    out[t.name] = raw.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => `${c.name} ${c.type} nn=${c.notnull} def=${c.dflt_value} pk=${c.pk}`).sort();
  }
  return out;
};
const indexes = (raw) => raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((x) => x.name);

for (const fx of ['schema_v1.sql', 'schema_v5.sql']) {
  test(`eski şema (${fx}) açılışta güncellenir ve schema.sql ile aynı tablo/sütunlara sahip olur`, async () => {
    const fresh = makeD1();
    const old = makeD1(':memory:', path('./fixtures/' + fx));
    old.raw.prepare("INSERT INTO players(id,group_id,name,pos,updated_at) VALUES('eski00001','g1','Eski Oyuncu','[]',1)").run();
    await ensureSchema({ DB: old });
    assert.deepEqual(shape(old.raw), shape(fresh.raw));
    assert.deepEqual(indexes(old.raw), indexes(fresh.raw));
    assert.equal(old.raw.prepare("SELECT v FROM schema_meta WHERE k='version'").get().v, String(SCHEMA_VERSION));
    assert.equal(old.raw.prepare("SELECT name FROM players WHERE id='eski00001'").get().name, 'Eski Oyuncu', 'veri korunmalı');
  });
}

test('eski şemalı veritabanında uygulama elle migrasyon olmadan çalışır', async () => {
  const s = setup({}, path('./fixtures/schema_v1.sql'));
  const a = s.client();
  await login(a, ADMIN, ADMIN_PASS);
  assert.equal((await a('GET', '/api/state')).status, 200);
  assert.equal((await a('PUT', '/api/players/oyuncu001', { name: 'A', nick: 'takma' })).status, 200);
  assert.equal((await a('GET', '/api/public/season')).status, 200);
});

test('güncelleyici yinelenebilir ve güncel veritabanında tek okuma yapar', async () => {
  const d1 = makeD1(':memory:', path('./fixtures/schema_v5.sql'));
  await ensureSchema({ DB: d1 });
  const before = JSON.stringify(shape(d1.raw));
  // aynı veritabanına yeni bir Worker örneği (bellek sıfır) bağlansın
  const again = makeD1(':memory:', null);
  again.raw.exec(readFileSync(path('./fixtures/schema_v5.sql'), 'utf8'));
  await ensureSchema({ DB: again });
  const env2 = { DB: { prepare: again.prepare, batch: again.batch } }; // yeni nesne = yeni örnek
  const q0 = again.queries;
  await ensureSchema(env2);
  assert.equal(again.queries - q0, 1, 'güncel şemada yalnızca sürüm okunmalı');
  await ensureSchema(env2);
  assert.equal(again.queries - q0, 1, 'aynı örnekte ikinci çağrı sorgu yapmamalı');
  assert.equal(JSON.stringify(shape(d1.raw)), before);
});

test('schema.sql yinelenebilir (iki kez çalıştırılabilir) ve migrations/*.sql dosyaları şemayla çelişmez', () => {
  const sql = readFileSync(path('../schema.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  db.exec(sql);
  // ilk sürüm şeması + numara sırasıyla tüm migrasyonlar = schema.sql
  const old = new DatabaseSync(':memory:');
  old.exec(readFileSync(path('./fixtures/schema_v1.sql'), 'utf8'));
  const files = readdirSync(path('../migrations')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) old.exec(readFileSync(path('../migrations/' + f), 'utf8'));
  assert.deepEqual(shape(old), shape(db));
  assert.ok(files.length >= 5);
});
