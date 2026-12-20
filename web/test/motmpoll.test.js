// Özellik 3: "Haftanın oyuncusu" üye oylaması (yönetici açar/kapatır; öncelik: yönetici > oylama > puan)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMotm } from '../src/api.js';
import { world, publish, login } from './helpers.js';

const WID = 'hafta0001';
async function pollWorld() {
  const w = await world(4);
  await publish(w.admin, WID, '2026-11-05', [w.ids[0], w.ids[1]], [w.ids[2], w.ids[3]]);
  const extra = [];
  for (let i = 0; i < 3; i++) {
    const cu = await w.admin('POST', '/api/users', { username: 'oycu' + i, password: 'Oycu-sifre-' + i });
    const call = w.client();
    await login(call, 'oycu' + i, 'Oycu-sifre-' + i);
    extra.push({ id: cu.json.user.id, call });
  }
  const week = async (call) => (await call('GET', '/api/state')).json.weeks.find((x) => x.id === WID);
  return { ...w, extra, week };
}

test('eşitlik ve öncelik kuralı (saf fonksiyon)', () => {
  const pub = JSON.stringify({ cfg: { teams: 2 }, slots: { A: ['a', 'b'], B: ['c'] } });
  const w = { published: pub, motm: null, motm_poll: 'closed', rating_status: 'final' };
  const off = { a: { value: 7, voters: 3 }, b: { value: 8, voters: 3 }, c: { value: 9, voters: 3 } };
  assert.equal(computeMotm(w, off, {}, { a: 2, b: 1 }).player_id, 'a', 'en çok oy');
  assert.equal(computeMotm(w, off, {}, { a: 1, b: 1 }).player_id, 'b', 'eşitlikte kesin puan');
  assert.equal(computeMotm(w, {}, { a: { g: 2, a: 0 } }, { a: 1, b: 1 }).player_id, 'a', 'puan yoksa gol+asist');
  assert.equal(computeMotm(w, off, {}, { a: 2, zzz: 9 }).player_id, 'a', 'kadroda olmayana verilen oy sayılmaz');
  assert.equal(computeMotm(w, off, {}, {}).player_id, 'c', 'oy yoksa puandan otomatik');
  assert.equal(computeMotm({ ...w, motm_poll: 'open' }, off, {}, { a: 5 }).player_id, 'c', 'açık oylama sonucu etkilemez');
  assert.equal(computeMotm({ ...w, motm: 'b' }, off, {}, { a: 5 }).player_id, 'b', 'yönetici seçimi her şeyin önünde');
  assert.equal(computeMotm(w, off, {}, { a: 2 }).poll, true);
});

test('oylama akışı: aç → oy → kapat; dağılım açıkken yalnızca yöneticiye, kapanınca herkese', async () => {
  const { admin, member, extra, ids, week } = await pollWorld();
  // kapalıyken oy verilemez, üye açamaz
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] })).status, 409);
  assert.equal((await member('POST', `/api/weeks/${WID}/motm-poll`, { action: 'open' })).status, 403);
  assert.equal((await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'close' })).status, 409);
  assert.equal((await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'sacma' })).status, 400);
  assert.equal((await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'open' })).status, 200);
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: 'kadrodayok1' })).status, 400);
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] })).status, 200);
  assert.equal((await extra[0].call('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[1] })).status, 200);
  assert.equal((await extra[1].call('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[1] })).status, 200);
  // fikir değiştirme: tek oy kalır
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[2] })).status, 200);
  let mw = await week(member);
  assert.deepEqual(mw.poll, { status: 'open', voters: 3, mine: ids[2], counts: null }, 'üye açık oylamada dağılımı görmez');
  assert.equal(mw.motm, null, 'açık oylama haftanın oyuncusunu belirlemez');
  assert.deepEqual((await week(admin)).poll.counts, { [ids[1]]: 2, [ids[2]]: 1 });
  // oyu geri alma
  assert.equal((await extra[1].call('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: null })).status, 200);
  assert.equal((await week(admin)).poll.voters, 2);
  await extra[1].call('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[1] });
  assert.equal((await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'close' })).status, 200);
  mw = await week(member);
  assert.equal(mw.poll.status, 'closed');
  assert.deepEqual(mw.poll.counts, { [ids[1]]: 2, [ids[2]]: 1 });
  assert.equal(mw.motm.player_id, ids[1]);
  assert.equal(mw.motm.poll, true);
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] })).status, 409, 'kapanınca oy verilemez');
  // herkese açık sayfa: yalnızca kazanan; oy dağılımı ve oy verenler gitmez
  const pub = (await member('GET', '/api/public')).json;
  assert.deepEqual(pub.week.motm, { player_id: ids[1], auto: false, value: null, poll: true });
  const txt = JSON.stringify(pub) + JSON.stringify((await member('GET', '/api/public/season')).json);
  assert.ok(!/counts|voter|"n":/.test(txt), 'oy ayrıntısı sızmamalı');
  assert.equal((await member('GET', '/api/public/season')).json.weeks[0].motm, ids[1]);
  // yönetici seçimi oylamanın önüne geçer
  await admin('PUT', `/api/weeks/${WID}/motm`, { player_id: ids[3] });
  assert.equal((await week(member)).motm.player_id, ids[3]);
  await admin('PUT', `/api/weeks/${WID}/motm`, { player_id: null });
  // iptal: oylar silinir
  assert.equal((await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'reset' })).status, 200);
  mw = await week(admin);
  assert.deepEqual(mw.poll, { status: 'off', voters: 0, mine: null, counts: null });
  assert.equal(mw.motm, null);
});

test('kendine oy: ayar kapalıyken yasak, açıkken serbest; yayınlanmamış haftada oylama açılamaz', async () => {
  const { admin, member, memberId, ids } = await pollWorld();
  await admin('PATCH', '/api/users/' + memberId, { player_id: ids[0] });
  await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'open' });
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] })).status, 400);
  const st = (await admin('GET', '/api/state')).json;
  await admin('PUT', '/api/settings', { settings: { ...st.group.settings, allowSelfRating: true } });
  assert.equal((await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] })).status, 200);
  await admin('PUT', '/api/weeks/hafta0002/draft', { date: '2026-11-12', draft: st.weeks[0].draft });
  assert.equal((await admin('POST', '/api/weeks/hafta0002/motm-poll', { action: 'open' })).status, 409);
});

test('silme: hafta ya da oyuncu silinince oylar da silinir (yetim kayıt kalmaz)', async () => {
  const { env, admin, member, extra, ids } = await pollWorld();
  await admin('POST', `/api/weeks/${WID}/motm-poll`, { action: 'open' });
  await member('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[0] });
  await extra[0].call('PUT', `/api/weeks/${WID}/motm-vote`, { player_id: ids[1] });
  const n = () => env.DB.raw.prepare('SELECT COUNT(*) AS n FROM motm_votes').get().n;
  assert.equal(n(), 2);
  await admin('DELETE', '/api/players/' + ids[0]);
  assert.equal(n(), 1);
  await admin('DELETE', '/api/weeks/' + WID);
  assert.equal(n(), 0);
});
