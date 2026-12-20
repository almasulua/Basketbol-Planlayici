// Yetkilendirme matrisi: her rota için (girişsiz / üye / yönetici) beklenen sonuç.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '../src/api.js';
import { world, publish } from './helpers.js';

// Beklenen seviyeler burada ELLE yazılıdır: api.js'te bir rotanın seviyesi yanlışlıkla değişirse ya da
// yeni rota eklenip buraya yazılmazsa test kırılır.
const EXPECTED = {
  'GET /api/me': 'public',
  'POST /api/login': 'public',
  'POST /api/logout': 'public',
  'GET /api/public': 'public',
  'GET /api/public/season': 'public',
  'GET /api/photo/:id': 'public',
  'POST /api/me/password': 'user',
  'POST /api/me/claim': 'user',
  'DELETE /api/me/claim': 'user',
  'POST /api/claims/:id/approve': 'admin',
  'POST /api/claims/:id/reject': 'admin',
  'GET /api/state': 'user',
  'GET /api/rev': 'user',
  'PUT /api/players/:id': 'user',
  'PUT /api/players/:id/photo': 'user',
  'DELETE /api/players/:id/photo': 'user',
  'PUT /api/weeks/:id/draft': 'user',
  'POST /api/weeks/:id/submit': 'user',
  'POST /api/weeks/:id/withdraw': 'user',
  'PUT /api/weeks/:id/rsvp': 'user',
  'GET /api/weeks/:id/ballot': 'user',
  'PUT /api/weeks/:id/ballot': 'user',
  'PUT /api/weeks/:id/result': 'user',
  'GET /api/push/key': 'user',
  'POST /api/push/subscribe': 'user',
  'GET /api/push/status': 'user',
  'POST /api/push/unsubscribe': 'user',
  'POST /api/push/test': 'user',
  'PUT /api/settings': 'admin',
  'GET /api/users': 'admin',
  'POST /api/users': 'admin',
  'PATCH /api/users/:id': 'admin',
  'DELETE /api/users/:id': 'admin',
  'GET /api/audit': 'admin',
  'DELETE /api/players/:id': 'admin',
  'POST /api/weeks/:id/approve': 'admin',
  'POST /api/weeks/:id/reject': 'admin',
  'DELETE /api/weeks/:id': 'admin',
  'GET /api/weeks/:id/ratings': 'admin',
  'POST /api/weeks/:id/ratings/finalize': 'admin',
  'POST /api/weeks/:id/ratings/reopen': 'admin',
  'POST /api/weeks/:id/result/finalize': 'admin',
  'POST /api/weeks/:id/result/reopen': 'admin',
  'PUT /api/weeks/:id/motm': 'admin',
  'POST /api/weeks/:id/motm-poll': 'admin',
  'PUT /api/weeks/:id/motm-vote': 'user',
  'POST /api/import': 'admin',
  'GET /api/export': 'admin',
};

test('yetki matrisi: rota listesi beklenen seviyelerle birebir aynı', () => {
  const actual = Object.fromEntries(ROUTES.map((r) => [r.method + ' ' + r.path, r.level]));
  assert.deepEqual(actual, EXPECTED);
});

test('yetki matrisi: girişsiz 401, üye yönetici işinde 403, yönetici her yere girer', async () => {
  const { client, admin, member } = await world(2);
  const anon = client();
  for (const r of ROUTES) {
    const path = r.path.replace(/:[a-z]+/g, 'yokboyle1');
    const body = r.method === 'GET' ? undefined : {};
    const what = r.method + ' ' + r.path;
    const a = await anon(r.method, path, body);
    if (r.level === 'public') assert.ok(![401, 403].includes(a.status) || r.path === '/api/login', what + ' girişsiz açık olmalı, geldi ' + a.status);
    else assert.equal(a.status, 401, what + ' girişsiz 401 olmalı');
    if (r.path === '/api/logout' || r.path === '/api/login' || r.path === '/api/me/password') continue; // oturumu bozmasın
    const m = await member(r.method, path, body);
    if (r.level === 'admin') assert.equal(m.status, 403, what + ' üyeye 403 olmalı');
    else assert.ok(![401, 403].includes(m.status), what + ' üyeye açık olmalı, geldi ' + m.status);
    const ad = await admin(r.method, path, body);
    assert.ok(![401, 403].includes(ad.status), what + ' yöneticiye açık olmalı, geldi ' + ad.status);
    assert.notEqual(ad.status, 500, what + ' 500 vermemeli');
    assert.notEqual(m.status, 500, what + ' 500 vermemeli (üye)');
  }
});

test('üye yönetici işi yapamaz: yayın, kesinleştirme, başkası adına cevap, yayınlanmış haftanın tarihi', async () => {
  const { admin, member, memberId, ids } = await world(4);
  await publish(admin, 'hafta0001', '2026-11-05', [ids[0], ids[1]], [ids[2], ids[3]]);
  // üye taslağı değiştirebilir ama yayındaki kadro değişmez
  const st0 = (await member('GET', '/api/state')).json.weeks[0];
  const d = await member('PUT', '/api/weeks/hafta0001/draft', { baseRev: st0.draft_rev, date: '2026-11-05', draft: { ...st0.draft, attendees: [ids[0]] } });
  assert.equal(d.status, 200);
  const pub = (await member('GET', '/api/public')).json.week.doc.attendees;
  assert.equal(pub.length, 4, 'yayındaki kadro üye düzenlemesiyle değişmemeli');
  // üye yayınlanmış haftanın TARİHİNİ değiştiremez (herkese açık sayfa ve sıralama onaysız değişirdi)
  const d2 = await member('PUT', '/api/weeks/hafta0001/draft', { baseRev: d.json.draft_rev, date: '2031-01-01', draft: st0.draft });
  assert.equal(d2.status, 403);
  assert.equal((await member('GET', '/api/public')).json.week.date, '2026-11-05');
  // yönetici değiştirebilir
  const d3 = await admin('PUT', '/api/weeks/hafta0001/draft', { baseRev: d.json.draft_rev, date: '2026-11-06', draft: st0.draft });
  assert.equal(d3.status, 200);
  // yayınlanmamış haftada üye tarihi değiştirebilir
  const n = await member('PUT', '/api/weeks/hafta0002/draft', { date: '2026-11-12', draft: st0.draft });
  assert.equal(n.status, 200);
  assert.equal((await member('PUT', '/api/weeks/hafta0002/draft', { baseRev: 1, date: '2026-11-13', draft: st0.draft })).status, 200);
  // başkası adına anket cevabı
  assert.equal((await member('PUT', '/api/weeks/hafta0001/rsvp', { status: 'yes', user_id: 'baskasi01' })).status, 403);
  // onaylı sonucu üye değiştiremez
  await admin('PUT', '/api/weeks/hafta0001/result', { score: { a: 1, b: 0 } });
  assert.equal((await admin('POST', '/api/weeks/hafta0001/result/finalize', {})).status, 200);
  assert.equal((await member('PUT', '/api/weeks/hafta0001/result', { score: { a: 9, b: 0 } })).status, 409);
  // üye kendi rolünü yükseltemez
  assert.equal((await member('PATCH', '/api/users/' + memberId, { role: 'admin' })).status, 403);
  // üye ham oyları göremez
  assert.equal((await member('GET', '/api/weeks/hafta0001/ratings')).status, 403);
});

test('devre dışı bırakılan üyenin oturumu anında düşer', async () => {
  const { admin, member, memberId } = await world(1);
  assert.equal((await member('GET', '/api/state')).status, 200);
  assert.equal((await admin('PATCH', '/api/users/' + memberId, { active: false })).status, 200);
  assert.equal((await member('GET', '/api/state')).status, 401);
});
