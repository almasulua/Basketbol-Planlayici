// Bildirim kancaları: hangi olay kime bildirim gönderir (tercihler, devre dışı üyeler, ölü abonelikler).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateVapid } from '../src/push.js';
import { world, publish } from './helpers.js';

const realFetch = globalThis.fetch;
let sent = [];
let reply = () => new Response(null, { status: 201 });
beforeEach(() => {
  sent = [];
  reply = () => new Response(null, { status: 201 });
  globalThis.fetch = async (url, init) => {
    sent.push({ to: String(url).split('/').pop(), init });
    return reply(String(url));
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function pushWorld() {
  const v = await generateVapid();
  const w = await world(4, { VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey });
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = Buffer.from(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))).toString('base64url');
  const sub = (n) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + n, keys: { p256dh: pub, auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') } });
  return { ...w, sub };
}
const to = () => sent.map((s) => s.to).sort();

test('kadro yayını, sonuç onayı ve puan kesinleştirme abonelere bildirim gönderir; tercihlere uyar', async () => {
  const { admin, member, ids, sub, settle } = await pushWorld();
  await admin('POST', '/api/push/subscribe', { subscription: sub('yonetici') });
  await member('POST', '/api/push/subscribe', { subscription: sub('uye'), prefs: { result: false } });
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  await settle();
  assert.deepEqual(to(), ['uye', 'yonetici'], 'kadro yayını herkese');
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].init.redirect, 'manual');
  assert.match(sent[0].init.headers.Authorization, /^vapid t=/);

  sent = [];
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 3, b: 1 } });
  await settle();
  assert.deepEqual(to(), [], 'skor girmek bildirim göndermez');
  await admin('POST', '/api/weeks/hafta0001/result/finalize', {});
  await settle();
  assert.deepEqual(to(), ['yonetici'], 'üye "maç sonucu" bildirimini kapatmıştı');

  sent = [];
  await member('PUT', '/api/weeks/hafta0001/ballot', { ratings: { [ids[0]]: 8 } });
  await settle();
  assert.deepEqual(to(), [], 'oy vermek bildirim göndermez');
  await admin('POST', '/api/weeks/hafta0001/ratings/finalize', {});
  await settle();
  assert.deepEqual(to(), ['uye', 'yonetici']);

  // yayın dışı işlemler sessizdir
  sent = [];
  await member('PUT', '/api/weeks/hafta0002/draft', { date: '2026-11-12', draft: { attendees: [ids[0]], slots: { A: [ids[0]], B: [] } } });
  await member('POST', '/api/weeks/hafta0002/submit');
  await admin('POST', '/api/weeks/hafta0002/reject', { note: 'olmaz' });
  await settle();
  assert.deepEqual(to(), []);
});

test('devre dışı bırakılan üyeye bildirim gitmez ve abonelikleri silinir', async () => {
  const { env, admin, member, memberId, ids, sub, settle } = await pushWorld();
  await member('POST', '/api/push/subscribe', { subscription: sub('uye') });
  await admin('PATCH', '/api/users/' + memberId, { active: false });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0);
  // abonelik bir şekilde kalmış olsa bile (eski kayıt) etkin olmayan kullanıcıya gönderilmez
  env.DB.raw.prepare("INSERT INTO push_subs(id,group_id,user_id,endpoint,p256dh,auth,prefs,created_at) VALUES('kalinti1','g1',?,?,?,?,'{}',0)").run(memberId, sub('kalinti').endpoint, sub('x').keys.p256dh, sub('x').keys.auth);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0]], [ids[1]]);
  await settle();
  assert.deepEqual(to(), []);
});

test('push servisi 410 dönerse ölü abonelik silinir; geçici hata abonelik silmez', async () => {
  const { env, admin, member, ids, sub, settle } = await pushWorld();
  await admin('POST', '/api/push/subscribe', { subscription: sub('olu') });
  await member('POST', '/api/push/subscribe', { subscription: sub('gecici') });
  reply = (url) => new Response(null, { status: url.endsWith('olu') ? 410 : 503 });
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0]], [ids[1]]);
  await settle();
  const left = env.DB.raw.prepare('SELECT endpoint FROM push_subs').all().map((r) => r.endpoint.split('/').pop());
  assert.deepEqual(left, ['gecici']);
});

test('bildirim hatası isteği bozmaz (ağ hatası yutulur) ve alt istek sınırı aşılmaz', async () => {
  const { env, admin, ids, sub, settle } = await pushWorld();
  const k = sub('x').keys;
  const adminId = env.DB.raw.prepare("SELECT id FROM users WHERE role='admin'").get().id;
  const ins = env.DB.raw.prepare("INSERT INTO push_subs(id,group_id,user_id,endpoint,p256dh,auth,prefs,created_at) VALUES(?,'g1',?,?,?,?,'{}',0)");
  for (let i = 0; i < 70; i++) ins.run('cok' + i, adminId, sub('cihaz' + i).endpoint, k.p256dh, k.auth);
  globalThis.fetch = async (url) => {
    sent.push({ to: String(url) });
    throw new Error('ağ yok');
  };
  const d = await admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-05', draft: { attendees: ids, slots: { A: [ids[0]], B: [ids[1]] } } });
  const r = await admin('POST', '/api/weeks/hafta0001/approve', { rev: d.json.draft_rev });
  assert.equal(r.status, 200);
  await settle();
  assert.ok(sent.length <= 45, 'tek istekte en çok 45 gönderim (ücretsiz plan: 50 alt istek): ' + sent.length);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 70, 'ağ hatası abonelik silmemeli');
});
