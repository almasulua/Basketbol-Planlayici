import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './d1shim.js';
import { handleApi } from '../src/api.js';

function setup() {
  const env = { DB: makeD1(), ADMIN_USERNAME: 'almasulua@gmail.com', ADMIN_PASSWORD: 'Admin-sifre-1', PBKDF2_ITER: '1000', DEV: '1' };
  // Her kullanıcı için ayrı "tarayıcı" (çerez saklar)
  const client = () => {
    let cookie = '';
    return async (method, path, body, extra = {}) => {
      const headers = { 'x-hs': '1', 'content-type': 'application/json', ...extra };
      if (cookie) headers.cookie = cookie;
      const res = await handleApi(new Request('http://localhost' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
      const ct = res.headers.get('content-type') || '';
      return { status: res.status, json: ct.includes('json') ? await res.json() : null, res };
    };
  };
  return { env, client };
}

const draftOf = (A, B, att, extra = {}) => ({
  cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] },
  attendees: att,
  slots: { A: A, B: B },
  custom: { A: {}, B: {} },
  score: { a: '', b: '' },
  note: '',
  ...extra,
});

async function login(call, u, p) {
  const r = await call('POST', '/api/login', { username: u, password: p });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

test('yönetici ilk girişte oluşur, yanlış şifre reddedilir', async () => {
  const { client } = setup();
  const a = client();
  assert.equal((await a('POST', '/api/login', { username: 'almasulua@gmail.com', password: 'yanlis' })).status, 401);
  // yanlış şifre denemesi yöneticiyi oluşturmuş olsa da doğru şifre çalışmalı
  const u = await login(a, 'AlMasulua@Gmail.com', 'Admin-sifre-1');
  assert.equal(u.role, 'admin');
  assert.equal((await a('GET', '/api/me')).json.user.username, 'almasulua@gmail.com');
  assert.equal((await client()('GET', '/api/state')).status, 401);
});

test('CSRF: özel başlık olmadan yazma isteği reddedilir', async () => {
  const { client, env } = setup();
  const a = client();
  await login(a, 'almasulua@gmail.com', 'Admin-sifre-1');
  const res = await handleApi(new Request('http://localhost/api/logout', { method: 'POST' }), env);
  assert.equal(res.status, 403);
  const res2 = await handleApi(new Request('http://localhost/api/logout', { method: 'POST', headers: { 'x-hs': '1', origin: 'http://kotu.example' } }), env);
  assert.equal(res2.status, 403);
});

test('hız sınırı: 8 hatalı denemeden sonra kilitlenir', async () => {
  const { client } = setup();
  const a = client();
  for (let i = 0; i < 8; i++) assert.equal((await a('POST', '/api/login', { username: 'ahmet', password: 'x' + i })).status, 401);
  assert.equal((await a('POST', '/api/login', { username: 'ahmet', password: 'x' })).status, 429);
});

test('kullanıcı yönetimi: üye oluşturma, yetki, şifre sıfırlama, son yöneticiyi koruma', async () => {
  const { client } = setup();
  const admin = client();
  const adminUser = await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const c = await admin('POST', '/api/users', { username: 'ahmet', display_name: 'Ahmet' });
  assert.equal(c.status, 201);
  assert.equal(c.json.password.length, 10);
  assert.equal((await admin('POST', '/api/users', { username: 'AHMET' })).status, 409);
  assert.equal((await admin('POST', '/api/users', { username: 'a b' })).status, 400);

  const m = client();
  await login(m, 'ahmet', c.json.password);
  assert.equal((await m('GET', '/api/users')).status, 403);
  assert.equal((await m('PUT', '/api/settings', { settings: {} })).status, 403);

  const r = await admin('PATCH', '/api/users/' + c.json.user.id, { generate: true });
  assert.ok(r.json.password && r.json.password !== c.json.password);
  assert.equal((await m('GET', '/api/state')).status, 401, 'şifre sıfırlanınca eski oturum düşmeli');
  assert.equal((await client()('POST', '/api/login', { username: 'ahmet', password: c.json.password })).status, 401);
  await login(client(), 'ahmet', r.json.password);

  assert.equal((await admin('PATCH', '/api/users/' + adminUser.id, { active: false })).status, 400);
  assert.equal((await admin('PATCH', '/api/users/' + adminUser.id, { role: 'member' })).status, 400);
});

test('kendi şifresini değiştirme', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  assert.equal((await admin('POST', '/api/me/password', { old: 'yanlis', new: 'yeni-sifre-123' })).status, 403);
  assert.equal((await admin('POST', '/api/me/password', { old: 'Admin-sifre-1', new: 'kisa' })).status, 400);
  assert.equal((await admin('POST', '/api/me/password', { old: 'Admin-sifre-1', new: 'yeni-sifre-123' })).status, 200);
  assert.equal((await admin('GET', '/api/state')).status, 200);
  await login(client(), 'almasulua@gmail.com', 'yeni-sifre-123');
});

test('oyuncu ve fotoğraf: üye ekler, herkes fotoğrafı görür, silme sadece yönetici', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const pw = (await admin('POST', '/api/users', { username: 'ali' })).json.password;
  const m = client();
  await login(m, 'ali', pw);
  assert.equal((await m('PUT', '/api/players/p1abc', { name: 'Emre', num: '8', pos: ['G', 'X', 'F'], base: 7, active: true })).status, 200);
  assert.equal((await m('PUT', '/api/players/p1abc/photo', { data: 'data:text/html;base64,AAAA' })).status, 400);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.equal((await m('PUT', '/api/players/p1abc/photo', { data: png })).status, 200);
  const st = (await m('GET', '/api/state')).json;
  assert.deepEqual(st.players[0].pos, ['G', 'F']);
  assert.match(st.players[0].photo, /^\/api\/photo\/p1abc\?v=1$/);
  const pub = await client()('GET', '/api/photo/p1abc');
  assert.equal(pub.status, 200);
  assert.equal(pub.res.headers.get('content-type'), 'image/png');
  assert.equal((await m('DELETE', '/api/players/p1abc')).status, 403);
  assert.equal((await admin('DELETE', '/api/players/p1abc')).status, 200);
  assert.equal((await client()('GET', '/api/photo/p1abc')).status, 404);
});

test('kadro onay akışı: taslak → onaya gönder → reddet → düzelt → onayla → herkese açık', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const pw = (await admin('POST', '/api/users', { username: 'ali' })).json.password;
  const m = client();
  await login(m, 'ali', pw);
  const anon = client();
  for (const id of ['pa11', 'pb22', 'pc33', 'pd44']) await m('PUT', '/api/players/' + id, { name: 'Oyuncu ' + id, pos: [] });

  // yeni hafta taslağı
  const d1 = draftOf(['pa11', 'pb22', null, null, null, null, null], ['pc33', null, null, null, null, null, null], ['pa11', 'pb22', 'pc33', 'pd44']);
  let r = await m('PUT', '/api/weeks/w1abc/draft', { baseRev: null, date: '2026-11-10', draft: d1 });
  assert.equal(r.status, 200);
  assert.equal((await anon('GET', '/api/public')).json.week, null, 'yayınlanmadan görünmemeli');
  assert.equal((await m('POST', '/api/weeks/w1abc/approve', { rev: 1 })).status, 403, 'üye onaylayamaz');

  // eski revizyonla yazma = çakışma
  assert.equal((await m('PUT', '/api/weeks/w1abc/draft', { baseRev: 7, date: '2026-11-10', draft: d1 })).status, 409);

  assert.equal((await m('POST', '/api/weeks/w1abc/submit', {})).status, 200);
  assert.equal((await m('POST', '/api/weeks/w1abc/submit', {})).status, 409, 'zaten bekliyor');

  // yönetici reddeder
  assert.equal((await admin('POST', '/api/weeks/w1abc/reject', { note: 'Kaleci eksik' })).status, 200);
  let wk = (await m('GET', '/api/state')).json.weeks[0];
  assert.equal(wk.status, 'rejected');
  assert.equal(wk.review_note, 'Kaleci eksik');

  // üye düzeltir ve tekrar gönderir
  const d2 = draftOf(['pd44', 'pa11', 'pb22', null, null, null, null], ['pc33', null, null, null, null, null, null], ['pa11', 'pb22', 'pc33', 'pd44']);
  r = await m('PUT', '/api/weeks/w1abc/draft', { baseRev: 1, date: '2026-11-10', draft: d2 });
  assert.equal(r.json.draft_rev, 2);
  assert.equal(r.json.status, 'editing');
  assert.equal((await m('POST', '/api/weeks/w1abc/submit', {})).status, 200);

  // yönetici yanlış revizyonla onaylayamaz, doğru revizyonla onaylar
  assert.equal((await admin('POST', '/api/weeks/w1abc/approve', { rev: 1 })).status, 409);
  assert.equal((await admin('POST', '/api/weeks/w1abc/approve', { rev: 2 })).status, 200);

  const pub = (await anon('GET', '/api/public')).json;
  assert.equal(pub.week.id, 'w1abc');
  assert.deepEqual(pub.week.doc.slots.A.slice(0, 3), ['pd44', 'pa11', 'pb22']);
  assert.equal(Object.keys(pub.players).length, 4);
  assert.equal(pub.players.pa11.base, undefined, 'başlangıç puanı gizli kalmalı');
  assert.equal(pub.week.doc.ratings, undefined);

  // yayından sonra üye değişiklik yaparsa yayın aynı kalır, durum 'editing' olur
  const d3 = structuredClone(d2);
  d3.slots.A[0] = 'pa11';
  d3.slots.A[1] = 'pd44';
  assert.equal((await m('PUT', '/api/weeks/w1abc/draft', { baseRev: 2, date: '2026-11-10', draft: d3 })).json.status, 'editing');
  assert.deepEqual((await anon('GET', '/api/public')).json.week.doc.slots.A.slice(0, 2), ['pd44', 'pa11']);

  // boş kadro gönderilemez
  await m('PUT', '/api/weeks/w2abc/draft', { baseRev: null, date: '2026-11-17', draft: draftOf([], [], []) });
  assert.equal((await m('POST', '/api/weeks/w2abc/submit', {})).status, 400);
});

test('yönetici doğrudan yayınlayabilir; üye geri çekebilir', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const pw = (await admin('POST', '/api/users', { username: 'ali' })).json.password;
  const m = client();
  await login(m, 'ali', pw);
  await m('PUT', '/api/players/pa11', { name: 'A' });
  const d = draftOf(['pa11', null, null, null, null, null, null], [], ['pa11']);
  await m('PUT', '/api/weeks/w1abc/draft', { baseRev: null, date: '2026-11-10', draft: d });
  await m('POST', '/api/weeks/w1abc/submit', {});
  assert.equal((await m('POST', '/api/weeks/w1abc/withdraw', {})).json.status, 'editing');
  assert.equal((await admin('POST', '/api/weeks/w1abc/approve', { rev: 1 })).status, 200);
  assert.equal((await admin('POST', '/api/weeks/w1abc/approve', { rev: 1 })).status, 409);
});

test('puan oylaması: ortalama, kendine oy yok, yönetici kesinleştirir, resmi puanlar state\'e girer', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  for (const id of ['pa11', 'pb22', 'pc33']) await admin('PUT', '/api/players/' + id, { name: 'Oyuncu ' + id });
  const mk = async (name, player) => {
    const r = await admin('POST', '/api/users', { username: name, player_id: player });
    const c = client();
    await login(c, name, r.json.password);
    return { c, id: r.json.user.id };
  };
  const ali = await mk('ali', 'pa11');
  const veli = await mk('veli', 'pb22');
  const can = await mk('can', null);

  const d = draftOf(['pa11', 'pb22', null, null, null, null, null], ['pc33', null, null, null, null, null, null], ['pa11', 'pb22', 'pc33']);
  await ali.c('PUT', '/api/weeks/w1abc/draft', { baseRev: null, date: '2026-11-10', draft: d });
  // yayın öncesi puanlama kapalı
  assert.equal((await ali.c('GET', '/api/weeks/w1abc/ballot')).status, 409);
  await admin('POST', '/api/weeks/w1abc/approve', { rev: 1 });

  const b = await ali.c('GET', '/api/weeks/w1abc/ballot');
  assert.deepEqual(b.json.rateable.sort(), ['pa11', 'pb22', 'pc33']);
  assert.equal(b.json.status, 'open');

  // ali kendine oy veremez
  assert.equal((await ali.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pa11: 9 } })).status, 400);
  // geçersiz puan ve kadro dışı oyuncu
  assert.equal((await ali.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pb22: 7.3 } })).status, 400);
  assert.equal((await ali.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pzzz: 7 } })).status, 400);

  assert.equal((await ali.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pb22: 8, pc33: 6 } })).status, 200);
  assert.equal((await veli.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pa11: 7, pc33: 7 } })).status, 200);
  assert.equal((await can.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pa11: 9, pb22: 6, pc33: 8 } })).status, 200);
  // oyu güncelleme ve silme
  assert.equal((await can.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pc33: null } })).status, 200);
  assert.deepEqual((await can.c('GET', '/api/weeks/w1abc/ballot')).json.mine, { pa11: 9, pb22: 6 });

  // üye ham oyları göremez
  assert.equal((await ali.c('GET', '/api/weeks/w1abc/ratings')).status, 403);
  assert.equal((await ali.c('POST', '/api/weeks/w1abc/ratings/finalize', {})).status, 403);

  const sum = (await admin('GET', '/api/weeks/w1abc/ratings')).json;
  const avg = Object.fromEntries(sum.players.map((p) => [p.player_id, [p.avg, p.n]]));
  assert.deepEqual(avg.pa11, [8, 2]); // (7+9)/2
  assert.deepEqual(avg.pb22, [7, 2]); // (8+6)/2
  assert.deepEqual(avg.pc33, [6.5, 2]); // (6+7)/2 → can'ın pc33 oyu silindi
  assert.equal(sum.raters.length, 3);

  // kesinleştirmeden önce resmi puan yok
  assert.deepEqual((await admin('GET', '/api/state')).json.weeks[0].official, {});

  // can'ı sayma dışı bırak + pb22'yi elle düzelt
  const f = await admin('POST', '/api/weeks/w1abc/ratings/finalize', { exclude: [can.id], overrides: { pb22: 7.5 } });
  assert.equal(f.status, 200);
  assert.deepEqual(f.json.official.pa11, { value: 7, voters: 1, overridden: 0 });
  assert.deepEqual(f.json.official.pb22, { value: 7.5, voters: 1, overridden: 1 });
  assert.equal(f.json.official.pc33.value, 6.5);

  const wk = (await ali.c('GET', '/api/state')).json.weeks[0];
  assert.equal(wk.rating_status, 'final');
  assert.equal(wk.official.pa11.value, 7);
  // kesinleşince oy verilemez
  assert.equal((await ali.c('PUT', '/api/weeks/w1abc/ballot', { ratings: { pb22: 5 } })).status, 409);
  // yeniden açılınca resmi puanlar düşer
  await admin('POST', '/api/weeks/w1abc/ratings/reopen', {});
  const wk2 = (await ali.c('GET', '/api/state')).json.weeks[0];
  assert.equal(wk2.rating_status, 'open');
  assert.deepEqual(wk2.official, {});
});

test('oy verilmemişse kesinleştirme reddedilir; hafta silinince oylar da silinir', async () => {
  const { client, env } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  await admin('PUT', '/api/players/pa11', { name: 'A' });
  await admin('PUT', '/api/weeks/w1abc/draft', { baseRev: null, date: '2026-11-10', draft: draftOf(['pa11', null, null, null, null, null, null], [], ['pa11']) });
  await admin('POST', '/api/weeks/w1abc/approve', { rev: 1 });
  assert.equal((await admin('POST', '/api/weeks/w1abc/ratings/finalize', {})).status, 400);
  await admin('PUT', '/api/weeks/w1abc/ballot', { ratings: { pa11: 8 } }); // allowSelf kapalı ama yöneticinin player_id'si yok → serbest
  assert.equal((await admin('DELETE', '/api/weeks/w1abc')).status, 200);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM ballots').get().n, 0);
});

test('durum revizyonu her değişiklikte artar (yoklama için)', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const r0 = (await admin('GET', '/api/rev')).json.rev;
  await admin('PUT', '/api/players/pa11', { name: 'A' });
  const r1 = (await admin('GET', '/api/rev')).json.rev;
  assert.ok(r1 > r0);
  await admin('PUT', '/api/players/pa11', { name: 'A' }); // değişiklik olmasa da yazma sayılır
  assert.ok((await admin('GET', '/api/rev')).json.rev >= r1);
});

test('ayarlar: yönetici kaydeder, temizlenir; herkese açık sayfada sadece görsel ayarlar çıkar', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const r = await admin('PUT', '/api/settings', { settings: { teams: [{ name: 'Kırmızılar', color: '#aa0000', pattern: 'vstripe', logo: 'javascript:alert(1)' }, { color: 'kırmızı' }], title: 'KADRO', publicStyle: 'card-green', allowSelfRating: true, decay: 5 } });
  assert.equal(r.status, 200);
  assert.equal(r.json.settings.teams[0].logo, null);
  assert.equal(r.json.settings.teams[1].color, '#1d4ed8');
  assert.equal(r.json.settings.decay, 1);
  const pub = (await client()('GET', '/api/public')).json;
  assert.equal(pub.group.settings.title, 'KADRO');
  assert.equal(pub.group.settings.allowSelfRating, undefined);
});

test('içe aktarma: oyuncular, yayında/kesinleşmiş haftalar, yetki ve tekrar aktarma', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const bak = {
    players: [
      { id: 'oldp1', name: 'Ahmet', num: 7, pos: ['G', 'X'], base: 6.5, active: true },
      { id: 'x', name: 'Mehmet', num: null, pos: ['C'], base: null }, // geçersiz kimlik → yenisi atanır
    ],
    weeks: [
      { id: 'oldw1', date: '2025-01-05', attendees: ['oldp1', 'x'], cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, slots: { A: ['oldp1', 'x'], B: [] }, custom: { A: {}, B: {} }, score: { a: 3, b: '2' }, note: 'x', ratings: { oldp1: 7.5, x: 6, zzz: 9 } },
      { id: 'bad', date: 'yarın', attendees: [] },
    ],
    settings: { title: 'ESKİ KADRO', teams: [{ name: 'Sarılar', color: '#f6c90e' }, { name: 'Mavililer' }], lastN: 5 },
  };
  const r = await admin('POST', '/api/import', bak);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.players, r.json.weeks], [2, 1]);
  const st = (await admin('GET', '/api/state')).json;
  assert.equal(st.players.length, 2);
  const w = st.weeks.find((x) => x.id === 'oldw1');
  assert.equal(w.status, 'published');
  assert.equal(w.rating_status, 'final');
  assert.equal(Object.keys(w.official).length, 2); // 'zzz' atılır
  assert.equal(w.official.oldp1.value, 7.5);
  assert.deepEqual(w.published.score, { a: '3', b: '2' });
  assert.equal(st.group.settings.title, 'ESKİ KADRO');
  assert.equal(st.group.settings.teams[0].name, 'Sarılar');
  assert.equal(st.group.settings.lastN, 5);
  // herkese açık sayfa içe aktarılan haftayı gösterir
  const pub = (await client()('GET', '/api/public')).json;
  assert.equal(pub.week.id, 'oldw1');
  // tekrar aktarma çiftlemez
  const r2 = await admin('POST', '/api/import', bak);
  assert.equal(r2.json.weeks, 0);
  assert.equal(r2.json.players, 1); // geçersiz kimlikli oyuncu yeniden eklenir (kimliği yok)
  // üye aktaramaz
  const m = client();
  const cu = await admin('POST', '/api/users', { username: 'uye1', password: 'uye-sifre-1' });
  assert.equal(cu.status, 201);
  await login(m, 'uye1', 'uye-sifre-1');
  assert.equal((await m('POST', '/api/import', bak)).status, 403);
});

test('mutasyon yanıtları x-rev başlığı taşır', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const before = (await admin('GET', '/api/rev')).json.rev;
  const r = await admin('PUT', '/api/players/pxr1', { name: 'Xr' });
  assert.equal(Number(r.res.headers.get('x-rev')), before + 1);
});

test('maç bilgisi: varsayılan Perşembe 19-20, temizlenir, herkese açık sayfada görünür', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  const d = (await admin('GET', '/api/state')).json.group.settings.match;
  assert.deepEqual([d.weekday, d.start, d.end], [4, '19:00', '20:00']);
  assert.equal(d.mapUrl, ''); // varsayılan harita bağlantısı yok
  const r = await admin('PUT', '/api/settings', { settings: { match: { venue: 'X Saha', mapUrl: 'javascript:alert(1)', weekday: 9, start: '25:00', end: '18:00' } } });
  assert.equal(r.status, 200);
  const m = r.json.settings.match;
  assert.equal(m.venue, 'X Saha');
  assert.equal(m.mapUrl, '');
  assert.equal(m.weekday, 4);
  assert.equal(m.start, '19:00');
  assert.ok(m.end > m.start);
  const pub = (await client()('GET', '/api/public')).json;
  assert.equal(pub.group.settings.match.venue, 'X Saha');
});

test('katılım anketi: üye kendi cevabını verir, yönetici başkası adına girer, hafta silinince temizlenir', async () => {
  const { client, env } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  await admin('PUT', '/api/weeks/w9rsvp/draft', { baseRev: null, date: '2026-11-12', draft: draftOf([], [], []) });
  const cu = await admin('POST', '/api/users', { username: 'uye1', password: 'uye-sifre-1' });
  const uid = cu.json.user.id;
  const m = client();
  await login(m, 'uye1', 'uye-sifre-1');
  assert.equal((await m('PUT', '/api/weeks/w9rsvp/rsvp', { status: 'yes' })).status, 200);
  assert.equal((await m('PUT', '/api/weeks/w9rsvp/rsvp', { status: 'belki' })).status, 400);
  assert.equal((await m('PUT', '/api/weeks/w9rsvp/rsvp', { user_id: 'baskasi1', status: 'no' })).status, 403);
  assert.equal((await m('PUT', '/api/weeks/yokyok1/rsvp', { status: 'yes' })).status, 404);
  let st = (await m('GET', '/api/state')).json;
  assert.equal(st.rsvp.w9rsvp[uid], 'yes');
  const adminId = st.me && (await admin('GET', '/api/state')).json.me.id;
  assert.equal((await admin('PUT', '/api/weeks/w9rsvp/rsvp', { user_id: uid, status: 'maybe' })).status, 200);
  assert.equal((await admin('PUT', '/api/weeks/w9rsvp/rsvp', { status: 'no' })).status, 200);
  st = (await admin('GET', '/api/state')).json;
  assert.equal(st.rsvp.w9rsvp[uid], 'maybe');
  assert.equal(st.rsvp.w9rsvp[adminId], 'no');
  await m('PUT', '/api/weeks/w9rsvp/rsvp', { status: null });
  assert.equal(((await admin('GET', '/api/state')).json.rsvp.w9rsvp || {})[uid], undefined);
  await admin('DELETE', '/api/weeks/w9rsvp');
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM rsvp').get().n, 0);
});

test('maç sonucu: üye skor/gol/asist girer, yönetici onaylar; herkese açık sayfa sadece onaylı sonucu gösterir', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  await admin('PUT', '/api/players/pa11', { name: 'A1' });
  await admin('PUT', '/api/players/pb22', { name: 'B2' });
  const d = draftOf(['pa11'], ['pb22'], ['pa11', 'pb22']);
  await admin('PUT', '/api/weeks/w5res/draft', { baseRev: null, date: '2026-11-12', draft: d });
  assert.equal((await admin('PUT', '/api/weeks/w5res/result', { score: { a: '1', b: '0' } })).status, 409); // yayınlanmadı
  assert.equal((await admin('POST', '/api/weeks/w5res/approve', { rev: 1 })).status, 200);
  await admin('POST', '/api/users', { username: 'uye1', password: 'uye-sifre-1' });
  const m = client();
  await login(m, 'uye1', 'uye-sifre-1');
  assert.equal((await m('PUT', '/api/weeks/w5res/result', { score: { a: 'x', b: '1' } })).status, 400);
  assert.equal((await m('PUT', '/api/weeks/w5res/result', { stats: { zzz9: { goals: 1 } } })).status, 400);
  assert.equal((await m('PUT', '/api/weeks/w5res/result', { score: { a: '3', b: '2' }, note: 'güzel maç', stats: { pa11: { goals: 2, assists: 1 }, pb22: { goals: 0, assists: 0 } } })).status, 200);
  let w = (await m('GET', '/api/state')).json.weeks.find((x) => x.id === 'w5res');
  assert.deepEqual(w.result, { a: '3', b: '2', note: 'güzel maç' });
  assert.deepEqual(w.stats, { pa11: { g: 2, a: 1 } });
  assert.equal((await client()('GET', '/api/public')).json.week.stats.pa11, undefined); // onaylanmadı
  assert.equal((await m('POST', '/api/weeks/w5res/result/finalize')).status, 403);
  assert.equal((await admin('POST', '/api/weeks/w5res/result/finalize')).status, 200);
  assert.equal((await m('PUT', '/api/weeks/w5res/result', { score: { a: '9', b: '9' } })).status, 409);
  const pub = (await client()('GET', '/api/public')).json;
  assert.deepEqual(pub.week.doc.score, { a: '3', b: '2' });
  assert.deepEqual(pub.week.stats.pa11, { g: 2, a: 1 });
  assert.deepEqual(pub.weeks[0].score, { a: '3', b: '2' });
  assert.equal((await admin('POST', '/api/weeks/w5res/result/reopen')).status, 200);
  assert.equal((await m('PUT', '/api/weeks/w5res/result', { score: { a: '4', b: '2' } })).status, 200);
});

test('haftanın oyuncusu: kesin puandan otomatik, eşitlikte gol+asist; yönetici değiştirir; sonraki hafta öncekini gösterir', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  for (const id of ['pa11', 'pb22', 'pc33']) await admin('PUT', '/api/players/' + id, { name: id });
  const mk = async (wid, date) => {
    await admin('PUT', '/api/weeks/' + wid + '/draft', { baseRev: null, date, draft: draftOf(['pa11', 'pb22'], ['pc33'], ['pa11', 'pb22', 'pc33']) });
    assert.equal((await admin('POST', '/api/weeks/' + wid + '/approve', { rev: 1 })).status, 200);
  };
  await mk('wk1abc', '2026-11-05');
  await mk('wk2abc', '2026-11-12');
  const st0 = (await admin('GET', '/api/state')).json.weeks.find((w) => w.id === 'wk1abc');
  assert.equal(st0.motm, null); // puan kesinleşmedi
  await admin('PUT', '/api/weeks/wk1abc/ballot', { ratings: { pa11: 8, pb22: 8, pc33: 6 } });
  await admin('PUT', '/api/weeks/wk1abc/result', { stats: { pb22: { goals: 2, assists: 0 } } });
  assert.equal((await admin('POST', '/api/weeks/wk1abc/ratings/finalize', {})).status, 200);
  let w1 = (await admin('GET', '/api/state')).json.weeks.find((w) => w.id === 'wk1abc');
  assert.deepEqual(w1.motm, { player_id: 'pb22', auto: true, value: 8 }); // 8-8 eşitliği: gol belirler
  assert.equal((await admin('PUT', '/api/weeks/wk1abc/motm', { player_id: 'pa11' })).status, 200);
  assert.equal((await admin('PUT', '/api/weeks/wk1abc/motm', { player_id: 'zzzz1' })).status, 400);
  w1 = (await admin('GET', '/api/state')).json.weeks.find((w) => w.id === 'wk1abc');
  assert.deepEqual([w1.motm.player_id, w1.motm.auto], ['pa11', false]);
  const pub = (await client()('GET', '/api/public?week=wk2abc')).json;
  assert.equal(pub.week.motm, null);
  assert.equal(pub.week.prev_motm.player_id, 'pa11');
  assert.equal(pub.week.prev_motm.date, '2026-11-05');
  assert.ok(pub.players.pa11);
  await admin('PUT', '/api/weeks/wk1abc/motm', { player_id: null });
  assert.equal((await admin('GET', '/api/state')).json.weeks.find((w) => w.id === 'wk1abc').motm.auto, true);
});

test('oyuncu profili: takma ad, ayak, boy, not temizlenir; eski istemci alanları silmez', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  assert.equal((await admin('PUT', '/api/players/pp11', { name: 'Ali', nick: '  Aslan  ', foot: 'L', height: 181, bio: 'Kaleci olmak istiyor' })).status, 200);
  let p = (await admin('GET', '/api/state')).json.players.find((x) => x.id === 'pp11');
  assert.deepEqual([p.nick, p.foot, p.height, p.bio], ['Aslan', 'L', 181, 'Kaleci olmak istiyor']);
  await admin('PUT', '/api/players/pp11', { name: 'Ali Y' }); // alanlar gönderilmedi → korunur
  p = (await admin('GET', '/api/state')).json.players.find((x) => x.id === 'pp11');
  assert.deepEqual([p.name, p.nick, p.foot, p.height], ['Ali Y', 'Aslan', 'L', 181]);
  await admin('PUT', '/api/players/pp11', { name: 'Ali Y', foot: 'X', height: 20, nick: '' });
  p = (await admin('GET', '/api/state')).json.players.find((x) => x.id === 'pp11');
  assert.deepEqual([p.foot, p.height, p.nick], ['', null, '']);
});

test('herkese açık sezon verisi: puan içermez, yalnızca onaylı sonuç/gol/asist', async () => {
  const { client } = setup();
  const admin = client();
  await login(admin, 'almasulua@gmail.com', 'Admin-sifre-1');
  for (const id of ['pa11', 'pb22']) await admin('PUT', '/api/players/' + id, { name: id });
  await admin('PUT', '/api/weeks/ws1abc/draft', { baseRev: null, date: '2026-11-05', draft: draftOf(['pa11'], ['pb22'], ['pa11', 'pb22']) });
  await admin('POST', '/api/weeks/ws1abc/approve', { rev: 1 });
  await admin('PUT', '/api/weeks/ws1abc/ballot', { ratings: { pa11: 9, pb22: 5 } });
  await admin('PUT', '/api/weeks/ws1abc/result', { score: { a: '2', b: '1' }, stats: { pa11: { goals: 2, assists: 0 } } });
  let s = (await client()('GET', '/api/public/season')).json;
  assert.equal(s.weeks.length, 1);
  assert.deepEqual(s.weeks[0].stats, {}); // sonuç onaylı değil
  assert.equal(s.weeks[0].score.a, '');
  await admin('POST', '/api/weeks/ws1abc/ratings/finalize', {});
  await admin('POST', '/api/weeks/ws1abc/result/finalize', {});
  s = (await client()('GET', '/api/public/season')).json;
  assert.deepEqual(s.weeks[0].stats.pa11, { g: 2, a: 0 });
  assert.deepEqual(s.weeks[0].ratings, {});
  assert.equal(s.weeks[0].motm, 'pa11');
  assert.equal(JSON.stringify(s).includes('"value"'), false);
  assert.equal(s.players.length, 2);
});
