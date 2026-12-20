// Özellik 1: kullanıcı–oyuncu eşleştirme (üye ister, yönetici onaylar)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './helpers.js';

test('üye oyuncusunu seçer, yönetici onaylar; üye kendi başına bağlanamaz', async () => {
  const { admin, member, memberId, ids } = await world(3);
  let st = (await member('GET', '/api/state')).json;
  assert.equal(st.me.player_id, null);
  assert.equal(st.me.claim, null);
  assert.equal(st.claims, undefined, 'üye başkalarının isteklerini görmez');
  assert.equal((await member('POST', '/api/me/claim', { player_id: 'yokboyle1' })).status, 400);
  const r = await member('POST', '/api/me/claim', { player_id: ids[0] });
  assert.equal(r.status, 200);
  assert.equal(r.json.linked, false);
  st = (await member('GET', '/api/state')).json;
  assert.equal(st.me.player_id, null, 'onaydan önce bağlanmaz');
  assert.equal(st.me.claim, ids[0]);
  // fikrini değiştirir: istek güncellenir (tek istek)
  assert.equal((await member('POST', '/api/me/claim', { player_id: ids[1] })).status, 200);
  const ast = (await admin('GET', '/api/state')).json;
  assert.deepEqual(ast.claims.map((x) => [x.user_id, x.player_id]), [[memberId, ids[1]]]);
  // üye onaylayamaz
  assert.equal((await member('POST', `/api/claims/${memberId}/approve`, {})).status, 403);
  assert.equal((await admin('POST', `/api/claims/${memberId}/approve`, {})).status, 200);
  st = (await member('GET', '/api/state')).json;
  assert.equal(st.me.player_id, ids[1]);
  assert.equal(st.me.claim, null);
  assert.equal(st.people.find((p) => p.id === memberId).player_id, ids[1]);
  // eşleşmiş üye yeni istek açamaz; onaylanmış istek yeniden onaylanamaz
  assert.equal((await member('POST', '/api/me/claim', { player_id: ids[2] })).status, 409);
  assert.equal((await admin('POST', `/api/claims/${memberId}/approve`, {})).status, 404);
});

test('ret ve vazgeçme isteği siler; bir oyuncu iki kullanıcıya bağlanamaz', async () => {
  const { admin, member, memberId, client, ids } = await world(2);
  await member('POST', '/api/me/claim', { player_id: ids[0] });
  assert.equal((await admin('POST', `/api/claims/${memberId}/reject`, {})).status, 200);
  assert.equal((await member('GET', '/api/state')).json.me.claim, null);
  await member('POST', '/api/me/claim', { player_id: ids[0] });
  assert.equal((await member('DELETE', '/api/me/claim')).status, 200);
  assert.equal((await admin('GET', '/api/state')).json.claims.length, 0);
  // ikinci üye
  const u2 = await admin('POST', '/api/users', { username: 'uye2', password: 'Uye-sifre-2' });
  const m2 = client();
  assert.equal((await m2('POST', '/api/login', { username: 'uye2', password: 'Uye-sifre-2' })).status, 200);
  await member('POST', '/api/me/claim', { player_id: ids[0] });
  await m2('POST', '/api/me/claim', { player_id: ids[0] });
  assert.equal((await admin('POST', `/api/claims/${memberId}/approve`, {})).status, 200);
  const dup = await admin('POST', `/api/claims/${u2.json.user.id}/approve`, {});
  assert.equal(dup.status, 409, 'aynı oyuncu ikinci kullanıcıya bağlanmamalı');
  assert.equal((await m2('POST', '/api/me/claim', { player_id: ids[0] })).status, 409);
  assert.equal((await admin('PATCH', '/api/users/' + u2.json.user.id, { player_id: ids[0] })).status, 409);
  assert.equal((await admin('POST', '/api/users', { username: 'uye3', player_id: ids[0] })).status, 409);
  // yönetici elle bağlayınca bekleyen istek kapanır
  assert.equal((await admin('PATCH', '/api/users/' + u2.json.user.id, { player_id: ids[1] })).status, 200);
  assert.equal((await admin('GET', '/api/state')).json.claims.length, 0);
});

test('yöneticinin kendi seçimi onaysız bağlanır; oyuncu silinince istek de silinir', async () => {
  const { env, admin, member, ids } = await world(2);
  const r = await admin('POST', '/api/me/claim', { player_id: ids[0] });
  assert.equal(r.json.linked, true);
  assert.equal((await admin('GET', '/api/state')).json.me.player_id, ids[0]);
  await member('POST', '/api/me/claim', { player_id: ids[1] });
  await admin('DELETE', '/api/players/' + ids[1]);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM player_claims').get().n, 0);
});
