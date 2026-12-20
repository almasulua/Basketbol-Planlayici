// Zaman dilimi: maç saati Europe/Istanbul (sabit UTC+3). Cihazın/sunucunun saat dilimi sonucu DEĞİŞTİRMEMELİ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { runReminders, istanbulMs } from '../src/notify.js';
import { generateVapid } from '../src/push.js';
import { world, draftOf } from './helpers.js';

// pitch.js tarayıcı modülüdür (window.HSP): Node'da yalın bir "window" ile yükle
const win = {};
vm.runInNewContext(readFileSync(fileURLToPath(new URL('../public/pitch.js', import.meta.url)), 'utf8'), { window: win, encodeURIComponent });
const HSP = win.HSP;
const sctx = {};
sctx.self = sctx;
vm.runInNewContext(readFileSync(fileURLToPath(new URL('../public/stats.js', import.meta.url)), 'utf8'), sctx);
const HSS = sctx.HSS;
const M = { weekday: 4, start: '19:00', end: '20:00', venue: 'Saha' }; // Perşembe
const ist = (date, hhmm) => istanbulMs(date, hhmm);

test('istanbulMs: İstanbul saati UTC+3 sabit (yaz saati yok)', () => {
  assert.equal(ist('2026-11-12', '19:00'), Date.UTC(2026, 10, 12, 16, 0));
  assert.equal(ist('2026-07-09', '19:00'), Date.UTC(2026, 6, 9, 16, 0), 'yazın da +3');
  assert.equal(ist('2026-01-01', '01:30'), Date.UTC(2025, 11, 31, 22, 30), 'gece yarısından sonraki maç UTC’de önceki güne düşer');
});

test('sonraki maç ve geri sayım: maç günü, maç sırasında, maçtan sonra', () => {
  const day = '2026-11-12'; // Perşembe
  let n = HSP.nextMatch(M, ist(day, '18:59'));
  assert.equal(n.iso, day);
  assert.equal(n.live, false);
  assert.equal(HSP.countdownText(M, ist(day, '18:59')), '1 dakika kaldı');
  assert.equal(HSP.countdownText(M, ist(day, '16:30')), '2 saat 30 dk kaldı');
  n = HSP.nextMatch(M, ist(day, '19:30'));
  assert.equal(n.live, true);
  assert.equal(HSP.countdownText(M, ist(day, '19:30')), 'Maç şu an oynanıyor 🏀');
  n = HSP.nextMatch(M, ist(day, '20:00'));
  assert.equal(n.iso, '2026-11-19', 'maç bitince bir sonraki Perşembe');
  assert.equal(HSP.countdownText(M, ist('2026-11-13', '19:00')), '6 gün 0 saat 0 dk kaldı');
});

test('sonraki maç: İstanbul’da gün değişmişken UTC hâlâ önceki gündeyse doğru güne bakar', () => {
  // İstanbul Perşembe 00:30 = UTC Çarşamba 21:30 → maç BUGÜN (Perşembe)
  assert.equal(HSP.nextMatch(M, ist('2026-11-12', '00:30')).iso, '2026-11-12');
  // İstanbul Çarşamba 23:59 → yarın
  assert.equal(HSP.nextMatch(M, ist('2026-11-11', '23:59')).iso, '2026-11-12');
  // yıl sonu: 31 Aralık 2026 Perşembe
  assert.equal(HSP.nextMatch(M, ist('2026-12-30', '12:00')).iso, '2026-12-31');
  assert.equal(HSP.nextMatch(M, ist('2026-12-31', '21:00')).iso, '2027-01-07');
  assert.equal(HSP.dayName('2026-11-12'), 'Perşembe');
});

test('cihazın saat dilimi farklı olsa da sonuç aynı (TZ ortam değişkeni)', () => {
  const at = ist('2026-11-12', '00:30');
  const before = process.env.TZ;
  const seen = new Set();
  for (const tz of ['Europe/Istanbul', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
    process.env.TZ = tz;
    seen.add(JSON.stringify([HSP.nextMatch(M, at), HSP.countdownText(M, at), istanbulMs('2026-11-12', '19:00')]));
  }
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
  assert.equal(seen.size, 1);
});

test('istatistik "bugün"ü İstanbul gününe göre: gelecekteki maç sayılmaz', () => {
  const players = [{ id: 'p1', name: 'A' }];
  const wk = (date) => ({ id: date, date, doc: { cfg: { teams: 2 }, slots: { A: ['p1'], B: [] }, attendees: ['p1'] }, score: { a: '', b: '' }, final: false, ratings: {}, stats: {}, motm: null });
  const st = HSS.allStats(players, [wk('2026-11-05'), wk('2026-11-12'), wk('2026-11-19')], { today: '2026-11-12' });
  assert.equal(st.p1.played, 2);
  assert.match(HSS.today(), /^\d{4}-\d{2}-\d{2}$/);
});

test('hatırlatma pencereleri: anket (24–20 saat kala) ve maç günü (3,5 saat içinde), sınırlar dahil', async () => {
  const v = await generateVapid();
  const { env, admin, member, ids } = await world(2, { VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey });
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const b64u = (u) => Buffer.from(u).toString('base64url');
  const sub = (n) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + n, keys: { p256dh: b64u(new Uint8Array(0)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } });
  const pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const s1 = sub('yonetici'), s2 = sub('uye');
  s1.keys.p256dh = s2.keys.p256dh = pub;
  assert.equal((await admin('POST', '/api/push/subscribe', { subscription: s1 })).status, 200);
  assert.equal((await member('POST', '/api/push/subscribe', { subscription: s2 })).status, 200);
  const date = '2026-11-12';
  assert.equal((await admin('PUT', '/api/weeks/hafta0001/draft', { date, draft: draftOf([ids[0]], [ids[1]], ids) })).status, 200);
  const start = istanbulMs(date, '19:00');
  const sent = [];
  const fetchStub = async (url) => {
    sent.push(String(url).split('/').pop());
    return new Response(null, { status: 201 });
  };
  const run = (hoursBefore) => runReminders(env, start - hoursBefore * 3600e3, { fetch: fetchStub });
  assert.deepEqual(await run(24.5), { poll: 0, day: 0 }, '24 saatten önce: yok');
  assert.deepEqual(await run(19.9), { poll: 0, day: 0 }, '20 saatten az kala anket hatırlatması yok');
  // üye "geliyorum" dedi: anket hatırlatması yalnızca cevapsız yöneticiye
  await member('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes' });
  assert.deepEqual(await run(24), { poll: 1, day: 0 });
  assert.deepEqual(sent, ['yonetici']);
  assert.deepEqual(await run(23), { poll: 0, day: 0 }, 'aynı kişiye ikinci kez gitmez');
  // maç günü: yalnızca gelen/belki diyenlere
  sent.length = 0;
  assert.deepEqual(await run(3.6), { poll: 0, day: 0 });
  assert.deepEqual(await run(3.5), { poll: 0, day: 1 });
  assert.deepEqual(sent, ['uye']);
  assert.deepEqual(await run(1), { poll: 0, day: 0 });
  assert.deepEqual(await run(0), { poll: 0, day: 0 }, 'maç başladıktan sonra yok');
  assert.deepEqual(await run(-1), { poll: 0, day: 0 });
});

test('hatırlatma: gece yarısından sonraki maç (01:00) ve hatırlatma başına sorgu sayısı sınırlı', async () => {
  const v = await generateVapid();
  const { env, admin, ids } = await world(2, { VAPID_PUBLIC: v.publicKey, VAPID_PRIVATE: v.privateKey });
  await admin('PUT', '/api/settings', { settings: { match: { weekday: 5, start: '01:00', end: '02:00' } } });
  // 30 üye, hepsi cevapsız
  const ins = env.DB.raw.prepare("INSERT INTO users(id,group_id,username,username_lc,display_name,role,pass_hash,pass_salt,pass_iter,active,created_at) VALUES(?,'g1',?,?,?,'member','x','x',1,1,0)");
  for (let i = 0; i < 30; i++) ins.run('toplu' + String(i).padStart(4, '0'), 'toplu' + i, 'toplu' + i, 'Toplu ' + i);
  assert.equal((await admin('PUT', '/api/weeks/hafta0001/draft', { date: '2026-11-13', draft: draftOf([ids[0]], [ids[1]], ids) })).status, 200);
  const start = istanbulMs('2026-11-13', '01:00'); // = 12 Kasım 22:00 UTC
  assert.equal(new Date(start).toISOString(), '2026-11-12T22:00:00.000Z');
  const q0 = env.DB.queries;
  const r = await runReminders(env, start - 22 * 3600e3, { fetch: async () => new Response(null, { status: 201 }) });
  assert.equal(r.poll, 0, 'aboneliği olan yok');
  assert.ok(env.DB.queries - q0 <= 10, '31 kullanıcı için ' + (env.DB.queries - q0) + ' sorgu (kullanıcı başına sorgu olmamalı)');
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) n FROM push_sent WHERE key LIKE 'poll:hafta0001:%'").get().n, 32);
});
