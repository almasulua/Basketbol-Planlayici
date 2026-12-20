import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './d1shim.js';
import { handleApi } from '../src/api.js';
import { generateVapid, encryptPayload, vapidJwt, sendPush, b64u, unb64u } from '../src/push.js';
import { runReminders, cleanSub, istanbulMs } from '../src/notify.js';

const enc = new TextEncoder();
const hkdf = async (salt, ikm, info, len) => {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
};
// Tarayıcı tarafını taklit eden abone üretir ve RFC 8291'e göre şifreyi çözer
async function makeSub() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: b64u(pub), auth: b64u(auth) } },
    async decrypt(body) {
      const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
      const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, kp.privateKey, 256));
      const cat = (...xs) => Uint8Array.from(xs.flatMap((x) => [...x]));
      const prk = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), pub, asPub), 32);
      const cek = await hkdf(salt, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
      const nonce = await hkdf(salt, prk, enc.encode('Content-Encoding: nonce\0'), 12);
      const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, ct));
      let i = pt.length - 1;
      while (pt[i] === 0) i--;
      assert.equal(pt[i], 2);
      return new TextDecoder().decode(pt.slice(0, i));
    },
  };
}

test('web push: şifreleme çözülebiliyor, VAPID imzası doğrulanıyor', async () => {
  const v = await generateVapid();
  const env = { VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey };
  const m = await makeSub();
  let seen;
  const r = await sendPush(env, { endpoint: m.sub.endpoint, p256dh: m.sub.keys.p256dh, auth: m.sub.keys.auth }, { title: 'Merhaba 🏀', body: 'Çalışıyor' }, {
    fetch: async (url, init) => { seen = { url, init }; return new Response(null, { status: 201 }); },
  });
  assert.equal(r, 'ok');
  assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm');
  assert.deepEqual(JSON.parse(await m.decrypt(new Uint8Array(seen.init.body))), { title: 'Merhaba 🏀', body: 'Çalışıyor' });
  // VAPID JWT imzası açık anahtarla doğrulanır
  const [h, b, s] = seen.init.headers.Authorization.match(/t=([^,]+)/)[1].split('.');
  const pk = await crypto.subtle.importKey('raw', unb64u(v.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, unb64u(s), enc.encode(h + '.' + b)));
  assert.equal(JSON.parse(new TextDecoder().decode(unb64u(b))).aud, 'https://fcm.googleapis.com');
  // 410 -> abonelik silinmeli
  assert.equal(await sendPush(env, { endpoint: m.sub.endpoint, p256dh: m.sub.keys.p256dh, auth: m.sub.keys.auth }, {}, { fetch: async () => new Response(null, { status: 410 }) }), 'gone');
});

test('abonelik doğrulaması: yalnızca bilinen push servisleri', () => {
  const keys = { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) };
  assert.ok(cleanSub({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys }));
  assert.ok(cleanSub({ endpoint: 'https://web.push.apple.com/abc', keys }));
  assert.equal(cleanSub({ endpoint: 'https://evil.example.com/x', keys }), null);
  assert.equal(cleanSub({ endpoint: 'http://fcm.googleapis.com/x', keys }), null);
  assert.equal(cleanSub({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: '!', auth: 'x' } }), null);
});

async function setup() {
  const v = await generateVapid();
  const env = { DB: makeD1(), ADMIN_USERNAME: 'almasulua@gmail.com', ADMIN_PASSWORD: 'Admin-sifre-1', PBKDF2_ITER: '1000', DEV: '1', VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey };
  let cookie = '';
  const call = async (method, path, body) => {
    const headers = { 'x-hs': '1', 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const res = await handleApi(new Request('http://localhost' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, json: (res.headers.get('content-type') || '').includes('json') ? await res.json() : null };
  };
  const l = await call('POST', '/api/login', { username: 'almasulua@gmail.com', password: 'Admin-sifre-1' });
  assert.equal(l.status, 200);
  return { env, call };
}

test('abonelik API: kaydet, durum, tercih güncelle, sil', async () => {
  const { env, call } = await setup();
  const k = await call('GET', '/api/push/key');
  assert.equal(k.json.enabled, true);
  const m = await makeSub();
  assert.equal((await call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://evil.example.com/x', keys: m.sub.keys } })).status, 400);
  const r = await call('POST', '/api/push/subscribe', { subscription: m.sub, prefs: { result: false } });
  assert.equal(r.status, 200);
  assert.equal(r.json.prefs.result, false);
  assert.equal(r.json.prefs.lineup, true);
  const st = await call('GET', '/api/push/status?endpoint=' + encodeURIComponent(m.sub.endpoint));
  assert.equal(st.json.subscribed, true);
  await call('POST', '/api/push/subscribe', { subscription: m.sub, prefs: { result: true } });
  assert.equal((await call('GET', '/api/push/status?endpoint=' + encodeURIComponent(m.sub.endpoint))).json.prefs.result, true);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 1);
  await call('POST', '/api/push/unsubscribe', { endpoint: m.sub.endpoint });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0);
});

test('VAPID yoksa bildirim kapalı', async () => {
  const env = { DB: makeD1(), ADMIN_USERNAME: 'almasulua@gmail.com', ADMIN_PASSWORD: 'Admin-sifre-1', PBKDF2_ITER: '1000', DEV: '1' };
  assert.deepEqual(await runReminders(env), { skipped: 'push kapalı' });
});

test('hatırlatma: maça ~24 saat kala yalnızca cevap vermeyenlere, tek sefer', async () => {
  const { env, call } = await setup();
  const m = await makeSub();
  await call('POST', '/api/push/subscribe', { subscription: m.sub });
  const date = '2026-06-11'; // perşembe, 19:00 İstanbul
  const wk = await call('PUT', '/api/weeks/week_test_01/draft', { date, draft: { cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, attendees: [], slots: { A: [], B: [] }, custom: { A: {}, B: {} }, score: { a: '', b: '' }, note: '' } });
  assert.ok([200, 201].includes(wk.status), JSON.stringify(wk.json));
  const sent = [];
  const fetchStub = async (url, init) => { sent.push(url); return new Response(null, { status: 201 }); };
  const t = istanbulMs(date, '19:00') - 22 * 3600e3;
  const r1 = await runReminders(env, t, { fetch: fetchStub });
  assert.equal(r1.poll, 1);
  const r2 = await runReminders(env, t + 1800e3, { fetch: fetchStub });
  assert.equal(r2.poll, 0); // aynı kişiye tekrar gitmez
  assert.equal((await runReminders(env, istanbulMs(date, '19:00') - 50 * 3600e3, { fetch: fetchStub })).poll, 0);
});
