// Özellik 5: denetim kaydı, kullanıcı etkinliği, kullanıcı silme
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruneAudit } from '../src/api.js';
import { world, publish, login } from './helpers.js';

const log = async (admin, q = '') => (await admin('GET', '/api/audit' + q)).json;

test('denetim kaydı: durum değiştiren işlemler kim/ne/neye bilgisiyle yazılır; sık işlemler yazılmaz', async () => {
  const { admin, member, memberId, ids } = await world(4);
  const d = await member('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: { cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, attendees: ids, slots: { A: [ids[0], ids[1]], B: [ids[2], ids[3]] }, custom: { A: {}, B: {} } } });
  assert.equal(d.status, 200);
  await member('POST', '/api/weeks/hafta0001/submit', {});
  await admin('POST', '/api/weeks/hafta0001/reject', { note: 'Takımlar dengesiz' });
  await member('POST', '/api/weeks/hafta0001/submit', {});
  await admin('POST', '/api/weeks/hafta0001/approve', { rev: d.json.draft_rev });
  await member('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' }); // kaydedilmez
  await member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 8 } }); // kaydedilmez
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 2, b: 1 } }); // kaydedilmez
  await admin('POST', '/api/weeks/hafta0001/result/finalize', {});
  await admin('PUT', '/api/weeks/hafta0001/motm', { player_id: ids[1] });
  await admin('POST', '/api/weeks/hafta0001/motm-poll', { action: 'open' });
  await admin('PATCH', '/api/users/' + memberId, { role: 'admin' });
  await admin('PATCH', '/api/users/' + memberId, { role: 'member', generate: true });
  await admin('PATCH', '/api/users/' + memberId, {}); // değişiklik yok: kaydedilmez
  await admin('DELETE', '/api/players/' + ids[3]);
  await admin('DELETE', '/api/players/yokboyle01'); // olmayan oyuncu: kaydedilmez
  const { items, more } = await log(admin);
  assert.equal(more, false);
  const got = items.map((x) => [x.actor, x.action, x.target, x.detail]).reverse();
  assert.deepEqual(got, [
    ['Yönetici', 'login', '', ''],
    ['Yönetici', 'user.create', 'uye1', 'üye'],
    ['Üye Bir', 'login', '', ''],
    ['Üye Bir', 'week.submit', '05.11.2026', ''],
    ['Yönetici', 'week.reject', '05.11.2026', 'Takımlar dengesiz'],
    ['Üye Bir', 'week.submit', '05.11.2026', ''],
    ['Yönetici', 'week.publish', '05.11.2026', '4 oyuncu'],
    ['Yönetici', 'ratings.finalize', '05.11.2026', '1 oyuncu'],
    ['Yönetici', 'result.finalize', '05.11.2026', '2-1'],
    ['Yönetici', 'motm.set', '05.11.2026', 'Oyuncu 1'],
    ['Yönetici', 'poll.open', '05.11.2026', ''],
    ['Yönetici', 'user.update', 'uye1', 'yönetici yapıldı'],
    ['Yönetici', 'user.update', 'uye1', 'üye yapıldı, şifre yenilendi'],
    ['Yönetici', 'player.delete', 'Oyuncu 3', ''],
  ]);
  assert.ok(items.every((x) => typeof x.at === 'number' && x.id > 0));
  // şifre ve gizli değer kayda girmez
  assert.ok(!/sifre|pass/i.test(JSON.stringify(items)));
  // sayfalama
  const p1 = await log(admin, '?limit=5');
  assert.equal(p1.items.length, 5);
  assert.equal(p1.more, true);
  const p2 = await log(admin, '?limit=200&before=' + p1.items[4].id);
  assert.equal(p2.items.length, items.length - 5);
  assert.equal(p2.more, false);
  // üye göremez
  assert.equal((await member('GET', '/api/audit')).status, 401, 'şifresi yenilenen üyenin oturumu düşer');
});

test('başarısız işlem kayda geçmez; hatalı giriş kayda geçmez', async () => {
  const { admin, member, client } = await world(2);
  const n0 = (await log(admin)).items.length;
  assert.equal((await member('POST', '/api/weeks/yokhafta01/approve', {})).status, 403);
  assert.equal((await admin('POST', '/api/weeks/yokhafta01/approve', {})).status, 404);
  const anon = client();
  assert.equal((await anon('POST', '/api/login', { username: 'uye1', password: 'yanlis-sifre' })).status, 401);
  assert.equal((await log(admin)).items.length, n0);
});

test('kullanıcı etkinliği: son giriş ve son görülme; son görülme saatte en çok bir kez yazılır', async () => {
  const { env, admin, member, memberId } = await world(1);
  let u = (await admin('GET', '/api/users')).json.users.find((x) => x.id === memberId);
  assert.ok(u.last_login > 0 && u.last_seen > 0 && u.created_at > 0);
  assert.ok(!('pass_hash' in u) && !('pass_salt' in u));
  // eski bir zamana çek: sonraki istek günceller, ondan sonraki yazmaz
  env.DB.raw.prepare('UPDATE users SET last_seen=1 WHERE id=?').run(memberId);
  await member('GET', '/api/rev');
  const seen = env.DB.raw.prepare('SELECT last_seen FROM users WHERE id=?').get(memberId).last_seen;
  assert.ok(seen > 1);
  const q0 = env.DB.queries;
  await member('GET', '/api/rev');
  assert.ok(env.DB.queries - q0 <= 3, 'yoklama isteği ek yazma yapmamalı');
  assert.equal(env.DB.raw.prepare('SELECT last_seen FROM users WHERE id=?').get(memberId).last_seen, seen);
});

test('kullanıcı silme: kişisel kayıtlar silinir, kesin puanlar kalır; kendini ve son yöneticiyi silemez', async () => {
  const { env, admin, member, memberId, ids } = await world(4);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  await member('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' });
  await member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 8 } });
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  await admin('POST', '/api/weeks/hafta0001/motm-poll', { action: 'open' });
  await member('PUT', '/api/weeks/hafta0001/motm-vote', { player_id: ids[1] });
  await member('POST', '/api/me/claim', { player_id: ids[2] });
  const me = (await admin('GET', '/api/me')).json.user;
  assert.equal((await admin('DELETE', '/api/users/' + me.id)).status, 400);
  assert.equal((await member('DELETE', '/api/users/' + me.id)).status, 403);
  assert.equal((await admin('DELETE', '/api/users/yokboyle01')).status, 404);
  assert.equal((await admin('DELETE', '/api/users/' + memberId)).status, 200);
  const n = (t, col) => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col}=?`).get(memberId).n;
  for (const [t, col] of [['users', 'id'], ['sessions', 'user_id'], ['rsvp', 'user_id'], ['ballots', 'rater_id'], ['motm_votes', 'voter_id'], ['player_claims', 'user_id'], ['push_subs', 'user_id']]) assert.equal(n(t, col), 0, t);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM official_ratings').get().n, 1, 'kesin puan kalır');
  assert.equal((await member('GET', '/api/state')).status, 401);
  const st = (await admin('GET', '/api/state')).json;
  assert.equal(st.people.length, 1);
  assert.equal(st.claims.length, 0);
  assert.equal((await log(admin)).items[0].action, 'user.delete');
  // aynı kullanıcı adı yeniden açılabilir
  assert.equal((await admin('POST', '/api/users', { username: 'uye1', password: 'Yeni-sifre-1' })).status, 201);
});

test('budama: 1 yıldan eski ve 2000 satırdan fazlası silinir', async () => {
  const { env, admin } = await world(0);
  const ins = env.DB.raw.prepare("INSERT INTO audit_log(group_id,at,user_id,actor,action) VALUES('g1',?,'x','x','login')");
  const t = Date.now();
  ins.run(t - 400 * 86400e3);
  for (let i = 0; i < 2010; i++) ins.run(t - 1000);
  await pruneAudit(env, t);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, 2000);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE at<?').get(t - 365 * 86400e3).n, 0);
  assert.equal((await admin('GET', '/api/audit?limit=999')).json.items.length, 200, 'sayfa en çok 200 satır');
});

test('ayar değişikliği art arda yapılınca tek kayıt düşer', async () => {
  const { admin } = await world(0);
  const s = (await admin('GET', '/api/state')).json.group.settings;
  for (let i = 0; i < 4; i++) assert.equal((await admin('PUT', '/api/settings', { settings: { ...s, title: 'Başlık ' + i } })).status, 200);
  assert.equal((await log(admin)).items.filter((x) => x.action === 'settings.update').length, 1);
});
