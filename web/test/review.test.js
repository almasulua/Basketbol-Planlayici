// İnceleme (INCELEME.md) bulguları için testler: eş zamanlılık, veri bütünlüğü, sızıntı, ücretsiz plan sınırları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, publish, draftOf, setup, login, ADMIN, ADMIN_PASS } from './helpers.js';

test('eş zamanlılık: aynı sürümden iki kayıt → biri kazanır, diğeri 409', async () => {
  const { admin, member, ids } = await world(4);
  assert.equal((await admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: draftOf([ids[0]], [ids[1]], ids) })).status, 200);
  const [a, b] = await Promise.all([
    admin('PUT', '/api/weeks/hafta0001/draft', { baseRev: 1, date: '2026-11-05', draft: draftOf([ids[2]], [ids[3]], ids) }),
    member('PUT', '/api/weeks/hafta0001/draft', { baseRev: 1, date: '2026-11-05', draft: draftOf([ids[3]], [ids[2]], ids) }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const lost = a.status === 409 ? a : b;
  assert.equal(lost.json.current.draft_rev, 2, '409 yanıtı güncel hali taşımalı');
  // eski sürümle üçüncü deneme de reddedilir
  assert.equal((await member('PUT', '/api/weeks/hafta0001/draft', { baseRev: 1, date: '2026-11-05', draft: draftOf([], [], ids) })).status, 409);
});

test('eş zamanlılık: onay ile taslak değişikliği çakışırsa yöneticinin görmediği kadro YAYINLANMAZ', async () => {
  const { env, admin, ids } = await world(4);
  assert.equal((await admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: draftOf([ids[0]], [ids[1]], ids) })).status, 200);
  // Yarışı kesin tetikle: onay UPDATE'i çalışmadan hemen önce başka biri taslağı değiştirmiş olsun
  const realPrepare = env.DB.prepare;
  let injected = false;
  env.DB.prepare = (sql) => {
    if (!injected && sql.startsWith('UPDATE weeks SET published=draft')) {
      injected = true;
      env.DB.raw.prepare("UPDATE weeks SET draft='{\"degisti\":1}', draft_rev=draft_rev+1 WHERE id='hafta0001'").run();
    }
    return realPrepare(sql);
  };
  const r = await admin('POST', '/api/weeks/hafta0001/approve', { rev: 1 });
  env.DB.prepare = realPrepare;
  assert.equal(injected, true);
  assert.equal(r.status, 409);
  const row = env.DB.raw.prepare("SELECT published,status FROM weeks WHERE id='hafta0001'").get();
  assert.equal(row.published, null);
  assert.notEqual(row.status, 'published');
});

test('eş zamanlılık: iki üye aynı anda oy verir, ikisi de sayılır', async () => {
  const { admin, member, ids } = await world(4);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  const [x, y] = await Promise.all([
    admin('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 8 } }),
    member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 6 } }),
  ]);
  assert.equal(x.status, 200);
  assert.equal(y.status, 200);
  const f = await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  assert.equal(f.json.official[ids[0]].value, 7);
  assert.equal(f.json.official[ids[0]].voters, 2);
});

test('durum geçişleri yarışa dayanıklı: onay beklemeyen hafta reddedilemez / geri çekilemez', async () => {
  const { admin, member, ids } = await world(2);
  await member('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: draftOf([ids[0]], [ids[1]], ids) });
  assert.equal((await member('POST', '/api/weeks/hafta0001/submit')).status, 200);
  assert.equal((await member('POST', '/api/weeks/hafta0001/submit')).status, 409);
  const [a, b] = await Promise.all([admin('POST', '/api/weeks/hafta0001/reject', { note: 'x' }), member('POST', '/api/weeks/hafta0001/withdraw')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
});

test('tarih doğrulama: takvimde olmayan tarih reddedilir', async () => {
  const { admin, ids } = await world(1);
  for (const date of ['2026-02-30', '2026-13-01', '2026-00-10', '1999-01-01', '26-11-05', '2026-11-5']) {
    assert.equal((await admin('PUT', '/api/weeks/hafta0009/draft', { date, draft: draftOf([ids[0]], [], ids) })).status, 400, date);
  }
  assert.equal((await admin('PUT', '/api/weeks/hafta0009/draft', { date: '2028-02-29', draft: draftOf([ids[0]], [], ids) })).status, 200);
});

test('oyuncu silinince bağlı kayıt kalmaz (oy, puan, gol/asist, haftanın oyuncusu, kullanıcı eşleşmesi)', async () => {
  const { env, admin, member, memberId, ids } = await world(4);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  await admin('PATCH', '/api/users/' + memberId, { player_id: ids[0] });
  await admin('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 9, [ids[1]]: 5 } });
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 2, b: 1 }, stats: { [ids[0]]: { goals: 2, assists: 0 } } });
  await admin('PUT', '/api/weeks/hafta0001/motm', { player_id: ids[0] });
  assert.equal((await admin('DELETE', '/api/players/' + ids[0])).status, 200);
  const n = (sql) => env.DB.raw.prepare(sql).get().n;
  assert.equal(n(`SELECT COUNT(*) n FROM ballots WHERE player_id='${ids[0]}'`), 0);
  assert.equal(n(`SELECT COUNT(*) n FROM official_ratings WHERE player_id='${ids[0]}'`), 0);
  assert.equal(n(`SELECT COUNT(*) n FROM match_stats WHERE player_id='${ids[0]}'`), 0);
  assert.equal(n(`SELECT COUNT(*) n FROM weeks WHERE motm='${ids[0]}'`), 0);
  assert.equal(n(`SELECT COUNT(*) n FROM users WHERE player_id='${ids[0]}'`), 0);
  // olmayan oyuncuyu silmek başka kayda dokunmaz ve hata vermez
  assert.equal((await admin('DELETE', '/api/players/yokboyle1')).status, 200);
  assert.equal(n(`SELECT COUNT(*) n FROM ballots`), 1);
  void member;
});

test('kullanıcı–oyuncu eşleştirme: olmayan oyuncu reddedilir; geçersiz şifre yarım güncelleme bırakmaz', async () => {
  const { admin, memberId, ids } = await world(1);
  assert.equal((await admin('PATCH', '/api/users/' + memberId, { player_id: 'yokboyle1' })).status, 400);
  assert.equal((await admin('POST', '/api/users', { username: 'yeni1', player_id: 'yokboyle1' })).status, 400);
  const r = await admin('PATCH', '/api/users/' + memberId, { display_name: 'Değişti', player_id: ids[0], password: 'kisa' });
  assert.equal(r.status, 400);
  const u = (await admin('GET', '/api/users')).json.users.find((x) => x.id === memberId);
  assert.equal(u.display_name, 'Üye Bir');
  assert.equal(u.player_id, null);
});

test('puanlamayı yeniden açmak içe aktarılan (oysuz) puanları yok etmez', async () => {
  const { admin, member } = await world(0);
  const imp = await admin('POST', '/api/import', {
    players: [{ id: 'eski0001', name: 'Eski Bir' }, { id: 'eski0002', name: 'Eski İki' }],
    weeks: [{ id: 'eskihafta1', date: '2025-05-01', attendees: ['eski0001', 'eski0002'], cfg: { teams: 2, sizes: [5, 5], formations: ['2-2', '2-2'] }, slots: { A: ['eski0001'], B: ['eski0002'] }, ratings: { eski0001: 7.5, eski0002: 6 } }],
  });
  assert.equal(imp.status, 200);
  assert.equal((await admin('POST', '/api/weeks/eskihafta1/ratings/reopen', {})).status, 200);
  // açıkken kesin puan hiçbir yerde görünmez
  assert.deepEqual((await member('GET', '/api/state')).json.weeks[0].official, {});
  // yalnızca bir oyuncuya oy gelir; diğerinin içe aktarılan puanı korunur
  await member('PUT', '/api/weeks/eskihafta1/ballot', { ratings: { eski0001: 9 } });
  const f = await admin('POST', '/api/weeks/eskihafta1/ratings/finalize', {});
  assert.equal(f.status, 200);
  assert.equal(f.json.official.eski0001.value, 9);
  assert.equal(f.json.official.eski0002.value, 6);
  assert.equal(f.json.official.eski0002.overridden, 1);
});

test('herkese açık uçlar: ham puan, kullanıcı adı, taslak notu ve anket sızmaz', async () => {
  const { admin, member, ids } = await world(4);
  const d = await admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: draftOf([ids[0], ids[1]], [ids[2], ids[3]], ids, { note: 'GİZLİ-TASLAK-NOTU' }) });
  await admin('POST', '/api/weeks/hafta0001/approve', { rev: d.json.draft_rev });
  await member('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' });
  await member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 3.5, [ids[1]]: 9.5 } });
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 4, b: 2 }, note: 'açık olmayan not' });
  const anon = (p) => member('GET', p); // uçlar herkese açık; içerik oturumdan bağımsız
  let pub = JSON.stringify((await anon('/api/public')).json) + JSON.stringify((await anon('/api/public/season')).json);
  for (const secret of ['GİZLİ-TASLAK-NOTU', 'uye1', 'almasulua', 'Üye Bir', '3.5', '9.5', 'açık olmayan not', 'pass_hash', 'rsvp'])
    assert.ok(!pub.includes(secret), 'herkese açık yanıtta olmamalı: ' + secret);
  // sonuç onaylanınca yalnızca skor ve onaylı not görünür; puan kesinleşince yalnızca haftanın oyuncusunun puanı
  await admin('POST', '/api/weeks/hafta0001/result/finalize', {});
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  const p2 = (await anon('/api/public')).json;
  assert.equal(p2.week.result.note, 'açık olmayan not');
  assert.equal(p2.week.doc.note, undefined);
  const s2 = (await anon('/api/public/season')).json;
  assert.deepEqual(s2.weeks[0].ratings, {});
  assert.ok(!JSON.stringify(s2).includes('3.5'));
});

test('herkese açık uçlar önbellekli: değişiklik yokken tekrar çağrı 1 sorgu; değişince tazelenir', async () => {
  const { env, admin, ids } = await world(4);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  const anon = setup().client; // çerez yok
  void anon;
  const call = async (p) => {
    const q0 = env.DB.queries;
    const r = await admin('GET', p);
    return { json: r.json, q: env.DB.queries - q0 };
  };
  const first = await call('/api/public');
  const again = await call('/api/public');
  assert.ok(first.q > again.q, 'ilk çağrı daha çok sorgu yapmalı');
  assert.equal(again.q, 1, 'önbellek isabeti tek sorgu olmalı');
  assert.deepEqual(again.json, first.json);
  assert.equal((await call('/api/public/season')).q > 1, true);
  assert.equal((await call('/api/public/season')).q, 1);
  // değişiklik: rev artar, önbellek geçersizleşir
  await admin('PUT', '/api/players/' + ids[0], { name: 'Yeni Ad' });
  const fresh = await call('/api/public');
  assert.ok(fresh.q > 1);
  assert.equal(fresh.json.players[ids[0]].name, 'Yeni Ad');
  // geçersiz hafta parametresi önbelleği şişirmez, son haftayı döndürür
  assert.equal((await call('/api/public?week=' + 'x'.repeat(500))).json.week.id, 'hafta0001');
});

test('herkese açık sezon: 100’den fazla oyuncu olsa da çalışır (D1 sorgu başına 100 parametre sınırı)', async () => {
  const { env, admin } = await world(0);
  const ids = [];
  const ins = env.DB.raw.prepare("INSERT INTO players(id,group_id,name,pos,updated_at) VALUES(?,'g1',?,'[]',0)");
  for (let i = 0; i < 130; i++) {
    ids.push('kalabalik' + String(i).padStart(3, '0'));
    ins.run(ids[i], 'Oyuncu ' + i);
  }
  // D1 gerçekte 100'den fazla "?" bağlanmasına izin vermez: taklitte de aynı kuralı uygula
  const realPrepare = env.DB.prepare;
  env.DB.prepare = (sql) => {
    assert.ok((sql.match(/\?/g) || []).length <= 100, 'sorguda 100’den fazla parametre: ' + sql.slice(0, 80));
    return realPrepare(sql);
  };
  await publish(admin, 'hafta0001', '2026-11-05', ids.slice(0, 7), ids.slice(7, 14), ids);
  const s = await admin('GET', '/api/public/season');
  assert.equal(s.status, 200);
  assert.equal(s.json.players.length, 130);
  assert.equal((await admin('GET', '/api/public')).status, 200);
  env.DB.prepare = realPrepare;
});

test('ücretsiz plan: sık kullanılan istekler 50 D1 sorgusu sınırının çok altında', async () => {
  const { env, admin, member, ids } = await world(8);
  for (let i = 1; i <= 6; i++) await publish(admin, 'hafta000' + i, '2026-10-0' + i, ids.slice(0, 4), ids.slice(4, 8));
  const cost = async (who, method, path, body) => {
    const q0 = env.DB.queries;
    const r = await who(method, path, body);
    assert.ok(r.status < 400, method + ' ' + path + ' → ' + r.status);
    return env.DB.queries - q0;
  };
  const budget = { state: 12, rev: 3, public: 8, season: 6, ballot: 6, login: 14 };
  assert.ok((await cost(member, 'GET', '/api/state')) <= budget.state);
  assert.ok((await cost(member, 'GET', '/api/rev')) <= budget.rev);
  assert.ok((await cost(member, 'GET', '/api/public')) <= budget.public);
  assert.ok((await cost(member, 'GET', '/api/public/season')) <= budget.season);
  assert.ok((await cost(member, 'PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 7 } })) <= budget.ballot);
  assert.ok((await cost(setup().client(), 'GET', '/api/me')) <= 2);
  const s = setup();
  const c = s.client();
  const q0 = s.env.DB.queries;
  await login(c, ADMIN, ADMIN_PASS);
  assert.ok(s.env.DB.queries - q0 <= budget.login + 4, 'giriş (şema kontrolü + ilk yönetici dahil): ' + (s.env.DB.queries - q0));
});

test('içe aktarma: büyük yedekte sorgu sayısı sınırlı kalır ve parça parça tamamlanır', async () => {
  const { env, admin } = await world(0);
  const players = Array.from({ length: 30 }, (_, i) => ({ id: 'imp' + String(i).padStart(5, '0'), name: 'İçe ' + i }));
  const pid = players.map((p) => p.id);
  const weeks = Array.from({ length: 260 }, (_, i) => {
    const d = new Date(Date.UTC(2020, 0, 2 + i * 7)).toISOString().slice(0, 10);
    return { id: 'impw' + String(i).padStart(4, '0'), date: d, attendees: pid.slice(0, 14), cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, slots: { A: pid.slice(0, 7), B: pid.slice(7, 14) }, ratings: Object.fromEntries(pid.slice(0, 14).map((p, k) => [p, 5 + (k % 5)])) };
  });
  let total = 0, rounds = 0, more = true;
  while (more && rounds < 10) {
    const q0 = env.DB.queries;
    const r = await admin('POST', '/api/import', { players, weeks });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.ok(env.DB.queries - q0 <= 45, 'tek içe aktarma isteği ' + (env.DB.queries - q0) + ' sorgu yaptı');
    total += r.json.weeks;
    more = r.json.more;
    rounds++;
  }
  assert.equal(total, 260);
  assert.ok(rounds >= 2, 'büyük yedek birden çok turda işlenmeli');
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM official_ratings').get().n, 260 * 14);
});

test('sınırlar: çok uzun kullanıcı adı/şifre, aşırı büyük gövde, oyuncu üst sınırı', async () => {
  const { env, admin, client } = await world(0);
  const anon = client();
  assert.equal((await anon('POST', '/api/login', { username: 'a'.repeat(500), password: 'x' })).status, 400);
  assert.equal((await anon('POST', '/api/login', { username: 'a', password: 'x'.repeat(5000) })).status, 400);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM login_attempts').get().n, 0, 'reddedilen dev girdiler hız tablosuna yazılmamalı');
  assert.equal((await admin('PUT', '/api/settings', { settings: { title: 'x'.repeat(2_100_000) } })).status, 413);
  const ins = env.DB.raw.prepare("INSERT INTO players(id,group_id,name,pos,updated_at) VALUES(?,'g1','x','[]',0)");
  for (let i = 0; i < 500; i++) ins.run('dolu' + String(i).padStart(5, '0'));
  assert.equal((await admin('PUT', '/api/players/fazla0001', { name: 'Fazla' })).status, 409);
  assert.equal((await admin('PUT', '/api/players/dolu00001', { name: 'Güncelle' })).status, 200, 'var olan oyuncu güncellenebilmeli');
});

test('takım logosu: yalnızca temiz base64 veri adresi kabul edilir (öznitelikten kaçış yok)', async () => {
  const { admin, member } = await world(0);
  const bad = 'data:image/png;base64,AAAA" onerror="alert(1)';
  const good = 'data:image/png;base64,iVBORw0KGgo=';
  const r = await admin('PUT', '/api/settings', { settings: { teams: [{ name: 'A', logo: bad }, { name: 'B', logo: good }] } });
  assert.equal(r.status, 200);
  assert.equal(r.json.settings.teams[0].logo, null);
  assert.equal(r.json.settings.teams[1].logo, good);
  assert.ok(!JSON.stringify((await member('GET', '/api/public')).json).includes('onerror'));
});

test('şifre değiştirme: yanlış eski şifre 403 (oturumu düşürmez) ve denemeler sınırlıdır', async () => {
  const { member } = await world(0);
  for (let i = 0; i < 8; i++) assert.equal((await member('POST', '/api/me/password', { old: 'yanlis' + i, new: 'yeni-sifre-123' })).status, 403);
  assert.equal((await member('POST', '/api/me/password', { old: 'Uye-sifre-1', new: 'yeni-sifre-123' })).status, 429);
  assert.equal((await member('GET', '/api/state')).status, 200, 'oturum açık kalmalı');
});

test('API yanıtları nosniff taşır; hız tablosu eski kayıtları temizler', async () => {
  const { env, client } = await world(0);
  const anon = client();
  const r = await anon('GET', '/api/me');
  assert.equal(r.res.headers.get('x-content-type-options'), 'nosniff');
  env.DB.raw.prepare("INSERT INTO login_attempts(key,count,first_at) VALUES('u:eski',3,1000)").run();
  await anon('POST', '/api/login', { username: 'yok', password: 'yanlis' });
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) n FROM login_attempts WHERE key='u:eski'").get().n, 0);
});
