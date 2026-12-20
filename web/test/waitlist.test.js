// Özellik 2: bekleme listesi (kontenjan, sıra, otomatik yükseltme bildirimi) ve misafirler
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { rsvpQueue } from '../src/api.js';
import { generateVapid } from '../src/push.js';
import { world, draftOf, login } from './helpers.js';

const realFetch = globalThis.fetch;
let sent = [];
beforeEach(() => {
  sent = [];
  globalThis.fetch = async (url) => {
    sent.push(String(url).split('/').pop());
    return new Response(null, { status: 201 });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('sıra kuralı: cevap sırası, misafirler yer tutar, sığmayan grubun arkasındakiler atlayamaz', () => {
  const r = (u, at, g = 0, status = 'yes') => ({ user_id: u, status, updated_at: at, guests: g });
  assert.deepEqual(rsvpQueue([r('c', 3), r('a', 1), r('b', 2)], 2), { in: ['a', 'b'], wait: ['c'], used: 2, cap: 2 });
  // b iki misafirle 3 kişilik yer ister, sığmaz → b ve sonrası bekler (c tek başına sığsa bile atlayamaz)
  assert.deepEqual(rsvpQueue([r('a', 1), r('b', 2, 2), r('c', 3)], 3).wait, ['b', 'c']);
  assert.deepEqual(rsvpQueue([r('a', 1, 1), r('b', 2), r('x', 0, 0, 'maybe'), r('y', 0, 0, 'no')], 3), { in: ['a', 'b'], wait: [], used: 3, cap: 3 });
  // aynı anda cevap: kararlı sıra
  assert.deepEqual(rsvpQueue([r('b', 5), r('a', 5)], 1), { in: ['a'], wait: ['b'], used: 1, cap: 1 });
});

async function crowd(n) {
  const v = await generateVapid();
  const w = await world(2, { VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey });
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = Buffer.from(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))).toString('base64url');
  const users = [];
  for (let i = 0; i < n; i++) {
    const name = 'kisi' + i;
    const cu = await w.admin('POST', '/api/users', { username: name, password: 'Kisi-sifre-' + i });
    const call = w.client();
    await login(call, name, 'Kisi-sifre-' + i);
    await call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + name, keys: { p256dh: pub, auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') } } });
    users.push({ id: cu.json.user.id, call, name });
  }
  // 5+5 = 10 kişilik kontenjan yerine küçük: tek takım 5
  const d = draftOf([w.ids[0]], [], w.ids);
  d.cfg = { teams: 1, sizes: [5, 5], formations: ['2-2', '2-2'] };
  assert.equal((await w.admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-12', draft: d })).status, 200);
  return { ...w, users };
}

test('kontenjan dolunca bekleme listesi; biri vazgeçince sıradaki yükselir ve bildirim alır', async () => {
  const { env, admin, users, settle } = await crowd(7);
  const rs = [];
  for (const u of users) {
    await new Promise((r) => setTimeout(r, 2)); // farklı zaman damgası
    rs.push((await u.call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' })).json);
  }
  assert.deepEqual(rs.map((x) => x.waitlisted), [false, false, false, false, false, true, true]);
  assert.deepEqual(rs.map((x) => x.position), [null, null, null, null, null, 1, 2]);
  const st = (await admin('GET', '/api/state')).json;
  assert.equal(Object.keys(st.rsvp_meta.hafta0001).length, 7);
  await settle();
  sent = [];
  // 2. kişi vazgeçer → 6. kişi (kisi5) yükselir
  const r = await users[1].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'no' });
  assert.equal(r.json.promoted, 1);
  await settle();
  assert.deepEqual(sent, ['kisi5']);
  // aynı cevabı yinelemek sırayı bozmaz ve yeniden bildirim göndermez
  sent = [];
  const before = env.DB.raw.prepare("SELECT updated_at FROM rsvp WHERE user_id=?").get(users[0].id).updated_at;
  await new Promise((r2) => setTimeout(r2, 3));
  await users[0].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' });
  assert.equal(env.DB.raw.prepare("SELECT updated_at FROM rsvp WHERE user_id=?").get(users[0].id).updated_at, before);
  await settle();
  assert.deepEqual(sent, []);
  // "bekleme listesi" bildirimini kapatan üyeye gitmez
  await users[6].call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/kisi6', keys: (await users[6].call('GET', '/api/push/key')) && { p256dh: env.DB.raw.prepare("SELECT p256dh FROM push_subs WHERE endpoint LIKE '%kisi6'").get().p256dh, auth: env.DB.raw.prepare("SELECT auth FROM push_subs WHERE endpoint LIKE '%kisi6'").get().auth } }, prefs: { waitlist: false } });
  await users[2].call('PUT', '/api/weeks/hafta0001/rsvp', { status: null });
  await settle();
  assert.deepEqual(sent, [], 'kisi6 yükseldi ama bildirimi kapalı');
  assert.equal((await users[6].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' })).json.waitlisted, false);
});

test('misafir getiren üye kontenjandan yer tutar; misafir sayısı 0–3; yalnızca "geliyorum"da geçerli', async () => {
  const { admin, users } = await crowd(4);
  assert.equal((await users[0].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', guests: 3 })).json.waitlisted, false); // 4 yer
  await new Promise((r) => setTimeout(r, 2));
  assert.equal((await users[1].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' })).json.waitlisted, false); // 5 yer: doldu
  await new Promise((r) => setTimeout(r, 2));
  assert.equal((await users[2].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' })).json.position, 1);
  // ilk kişi misafir sayısını azaltınca yer açılır, sırası değişmez
  const r = await users[0].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', guests: 2 });
  assert.equal(r.json.promoted, 1);
  assert.equal((await users[0].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', guests: 99 })).status, 200);
  let st = (await admin('GET', '/api/state')).json;
  assert.equal(st.rsvp_meta.hafta0001[users[0].id].g, 3, 'en çok 3 misafir');
  await users[0].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'maybe', guests: 2 });
  st = (await admin('GET', '/api/state')).json;
  assert.equal(st.rsvp_meta.hafta0001[users[0].id], undefined);
  assert.equal(st.rsvp.hafta0001[users[0].id], 'maybe');
  // yönetici başkası adına misafirle cevap girebilir, üye giremez
  assert.equal((await admin('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', guests: 1, user_id: users[3].id })).status, 200);
  assert.equal((await users[1].call('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', user_id: users[3].id })).status, 403);
});

test('misafir oyuncu işareti saklanır; eski istemci (alanı göndermeyen) işareti silmez', async () => {
  const { admin, member } = await world(0);
  assert.equal((await member('PUT', '/api/players/misafir01', { name: 'Misafir Can', guest: true, active: false })).status, 200);
  let p = (await admin('GET', '/api/state')).json.players[0];
  assert.equal(p.guest, true);
  assert.equal(p.active, false);
  await member('PUT', '/api/players/misafir01', { name: 'Misafir Can', active: false });
  assert.equal((await admin('GET', '/api/state')).json.players[0].guest, true);
  await member('PUT', '/api/players/misafir01', { name: 'Can', guest: false, active: true });
  p = (await admin('GET', '/api/state')).json.players[0];
  assert.equal(p.guest, false);
  // herkese açık yanıtlarda misafir işareti yer almaz
  assert.ok(!JSON.stringify((await member('GET', '/api/public/season')).json).includes('guest'));
});
