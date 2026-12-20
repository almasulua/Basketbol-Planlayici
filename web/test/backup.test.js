// Özellik 6: tam yedek (v2) dışa aktarma ve geri yükleme; eski (v1) dosyalarla uyum
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, publish, setup, login, draftOf, ADMIN, ADMIN_PASS } from './helpers.js';

const PNG = 'data:image/png;base64,' + 'A'.repeat(400);
async function rich() {
  const w = await world(5);
  const { admin, member, ids } = w;
  await admin('PUT', '/api/players/' + ids[0], { name: 'Oyuncu 0', num: 10, pos: ['F'], base: 7, nick: 'Kral', foot: 'L', height: 180, bio: 'Sol kanat' });
  await admin('PUT', '/api/players/' + ids[4], { name: 'Misafir', guest: true, active: false });
  await admin('PUT', `/api/players/${ids[0]}/photo`, { data: PNG });
  // hafta 1: yayında, sonuç + gol + kesin puan + oylama (kapalı)
  await publish(admin, 'hafta0001', '2026-10-29', [ids[0], ids[1]], [ids[2], ids[3]]);
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 3, b: 1 }, note: 'İyi maç', stats: { [ids[0]]: { goals: 2, assists: 1 }, [ids[2]]: { goals: 1, assists: 0 } } });
  await admin('POST', '/api/weeks/hafta0001/result/finalize', {});
  await member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 9, [ids[1]]: 6.5 } });
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  await admin('POST', '/api/weeks/hafta0001/motm-poll', { action: 'open' });
  await member('PUT', '/api/weeks/hafta0001/motm-vote', { player_id: ids[1] });
  await admin('POST', '/api/weeks/hafta0001/motm-poll', { action: 'close' });
  // hafta 2: yayında, sonra taslağı değiştirilmiş; puanlama açık (oy var ama kesin değil)
  await publish(admin, 'hafta0002', '2026-11-05', [ids[0], ids[2]], [ids[1], ids[3]]);
  const st = (await admin('GET', '/api/state')).json.weeks.find((x) => x.id === 'hafta0002');
  await admin('PUT', '/api/weeks/hafta0002/draft', { baseRev: st.draft_rev, date: '2026-11-05', draft: draftOf([ids[0]], [ids[1]], ids.slice(0, 4)) });
  await member('PUT', '/api/weeks/hafta0002/ballot', { ratings: { [ids[0]]: 4 } });
  await member('PUT', '/api/weeks/hafta0002/rsvp', { status: 'yes' });
  // hafta 3: yalnızca taslak
  await admin('PUT', '/api/weeks/hafta0003/draft', { date: '2026-11-12', draft: draftOf([ids[3]], [], [ids[3]]) });
  return w;
}
const view = (s) => ({
  players: s.players.map((p) => ({ ...p, photo: !!p.photo })),
  weeks: s.weeks.map((w) => ({ id: w.id, date: w.date, draft: w.draft, published: w.published, status: w.status, rating_status: w.rating_status, official: w.official, result: w.result, result_status: w.result_status, stats: w.stats, motm: w.motm && w.motm.player_id })),
});

test('dışa aktarma: gizli bilgi içermez; fotoğraf isteğe bağlı; yalnızca yönetici', async () => {
  const { admin, member, ids } = await rich();
  assert.equal((await member('GET', '/api/export')).status, 403);
  const r = await admin('GET', '/api/export');
  assert.equal(r.status, 200);
  const b = r.json;
  assert.equal(b.v, 2);
  assert.equal(b.players.length, 5);
  assert.equal(b.weeks.length, 3);
  assert.ok(!JSON.stringify(b).includes('data:image'), 'fotoğraf istenmedikçe girmez');
  assert.ok(!/pass_hash|pass_salt|token|p256dh|rater_id|voter_id|"rsvp"/.test(JSON.stringify(b)), 'şifre özeti, oturum, ham oy, anket cevabı girmez');
  assert.deepEqual(b.users.map((u) => u.username).sort(), [ADMIN, 'uye1']);
  assert.deepEqual(Object.keys(b.users[0]).sort(), ['active', 'display_name', 'player_id', 'role', 'username']);
  const w1 = b.weeks[0], w2 = b.weeks[1], w3 = b.weeks[2];
  assert.deepEqual(w1.ratings, { [ids[0]]: 9, [ids[1]]: 6.5 });
  assert.deepEqual(w1.score, { a: '3', b: '1' });
  assert.equal(w1.motm, ids[1], 'kapanmış oylamanın birincisi');
  assert.deepEqual(w2.ratings, {}, 'kesinleşmemiş puan yedeğe girmez');
  assert.equal(w2.status, 'editing');
  assert.equal(w3.published, null);
  const p = await admin('GET', '/api/export?photos=1');
  assert.equal(p.json.photos_included, 1);
  assert.equal(p.json.players.find((x) => x.id === ids[0]).photo, PNG);
  assert.equal((await admin('GET', '/api/audit')).json.items[0].action, 'export');
});

test('geri yükleme: boş veritabanına yüklenen v2 yedeği aynı görünümü verir', async () => {
  const src = await rich();
  const backup = (await src.admin('GET', '/api/export?photos=1')).json;
  const before = view((await src.admin('GET', '/api/state')).json);
  const dst = setup();
  const admin2 = dst.client();
  await login(admin2, ADMIN, ADMIN_PASS);
  const r = await admin2('POST', '/api/import', backup);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.players, r.json.weeks, r.json.more], [5, 3, false]);
  const after = view((await admin2('GET', '/api/state')).json);
  // oy sayısı (voters) ve "yönetici düzeltti" işareti dışında birebir aynı
  const norm = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'overridden' ? undefined : x)));
  assert.deepEqual(norm(after), norm(before));
  // herkese açık sayfa da aynı haftayı ve skoru gösterir
  const pub = (await admin2('GET', '/api/public')).json;
  assert.equal(pub.weeks.length, 2, 'taslak hafta herkese açık listede yok');
  assert.deepEqual(pub.weeks.map((x) => x.score), [{ a: '', b: '' }, { a: '3', b: '1' }]);
  // ikinci kez yüklemek hiçbir şey eklemez (ekleyici, yinelenebilir)
  const again = await admin2('POST', '/api/import', backup);
  assert.deepEqual([again.json.players, again.json.weeks], [0, 0]);
  assert.deepEqual(view((await admin2('GET', '/api/state')).json), after);
  // kullanıcılar geri yüklenmez
  assert.equal((await admin2('GET', '/api/users')).json.users.length, 1);
});

test('geri yükleme mevcut kayıtlara dokunmaz; v1 dosyası hâlâ çalışır; bozuk v2 alanları temizlenir', async () => {
  const { admin, ids } = await rich();
  const backup = (await admin('GET', '/api/export')).json;
  backup.players[0].name = 'DEĞİŞTİRİLMİŞ';
  backup.weeks[0].result = { a: 99, b: 99 };
  const r = await admin('POST', '/api/import', backup);
  assert.deepEqual([r.json.players, r.json.weeks], [0, 0]);
  const st = (await admin('GET', '/api/state')).json;
  assert.ok(!st.players.some((p) => p.name === 'DEĞİŞTİRİLMİŞ'));
  assert.equal(st.weeks[0].result.a, '3');
  // v1: hafta yayında ve puanları kesin sayılır
  const v1 = { v: 1, players: [{ id: 'eskioyuncu1', name: 'Eski' }], weeks: [{ id: 'eskihafta01', date: '2025-05-01', attendees: ['eskioyuncu1'], cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, slots: { A: ['eskioyuncu1'], B: [] }, score: { a: '2', b: '0' }, ratings: { eskioyuncu1: 8 } }] };
  assert.deepEqual([(await admin('POST', '/api/import', v1)).json.players], [1]);
  const w = (await admin('GET', '/api/state')).json.weeks.find((x) => x.id === 'eskihafta01');
  assert.deepEqual([w.status, w.rating_status, w.result_status, w.official.eskioyuncu1.value], ['published', 'final', 'final', 8]);
  // bozuk v2: kadroda olmayan oyuncuya gol/haftanın oyuncusu, saçma skor, geçersiz profil
  const bad = { v: 2, players: [{ id: 'yenioyuncu1', name: 'Yeni', foot: 'X', height: 999, nick: 'x'.repeat(99), guest: 'evet' }], weeks: [{ id: 'yenihafta01', date: '2026-01-01', published: draftOf(['yenioyuncu1'], [], ['yenioyuncu1']), draft: 'bozuk', result: { a: 'abc', b: 1 }, result_status: 'final', rating_status: 'final', ratings: { yenioyuncu1: 55, [ids[0]]: 7 }, stats: { [ids[0]]: { g: 5 }, yenioyuncu1: { g: 99, a: -3 } }, motm: ids[0] }] };
  assert.equal((await admin('POST', '/api/import', bad)).status, 200);
  const s2 = (await admin('GET', '/api/state')).json;
  const np = s2.players.find((p) => p.id === 'yenioyuncu1');
  assert.deepEqual([np.foot, np.height, np.nick.length, np.guest], ['', null, 30, false]);
  const nw = s2.weeks.find((x) => x.id === 'yenihafta01');
  assert.equal(nw.result, null, 'geçersiz skor atılır');
  assert.equal(nw.motm, null);
  assert.deepEqual(nw.stats, { yenioyuncu1: { g: 99, a: 0 } });
  assert.deepEqual(nw.official, {}, 'aralık dışı puan ve yedekte olmayan oyuncunun puanı atılır');
  assert.equal(nw.rating_status, 'open');
});
