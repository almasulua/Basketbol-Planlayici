// Testler için ortak yardımcılar: bellek içi D1, çerez saklayan "tarayıcı", örnek kadro.
import assert from 'node:assert/strict';
import { makeD1 } from './d1shim.js';
import { handleApi } from '../src/api.js';

export const ADMIN = 'almasulua@gmail.com';
export const ADMIN_PASS = 'Admin-sifre-1';

export function setup(extraEnv = {}, schemaFile) {
  const env = { DB: makeD1(':memory:', schemaFile), ADMIN_USERNAME: ADMIN, ADMIN_PASSWORD: ADMIN_PASS, PBKDF2_ITER: '1000', DEV: '1', ...extraEnv };
  const pending = []; // ctx.waitUntil ile arka plana atılan işler (bildirimler)
  const ctx = { waitUntil: (p) => pending.push(p) };
  const client = () => {
    let cookie = '';
    return async (method, path, body, extra = {}) => {
      const headers = { 'x-hs': '1', 'content-type': 'application/json', ...extra };
      if (cookie) headers.cookie = cookie;
      const res = await handleApi(new Request('http://localhost' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
      const ct = res.headers.get('content-type') || '';
      return { status: res.status, json: ct.includes('json') ? await res.json() : null, res };
    };
  };
  const settle = async () => {
    while (pending.length) await pending.shift();
  };
  return { env, client, settle };
}

export const draftOf = (A, B, att, extra = {}) => ({
  cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] },
  attendees: att,
  slots: { A, B },
  custom: { A: {}, B: {} },
  score: { a: '', b: '' },
  note: '',
  ...extra,
});

export async function login(call, u, p) {
  const r = await call('POST', '/api/login', { username: u, password: p });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

/** Yönetici + bir üye + n oyuncu hazırlar. */
export async function world(n = 4, extraEnv = {}) {
  const s = setup(extraEnv);
  const admin = s.client();
  await login(admin, ADMIN, ADMIN_PASS);
  const cu = await admin('POST', '/api/users', { username: 'uye1', display_name: 'Üye Bir', password: 'Uye-sifre-1' });
  assert.equal(cu.status, 201);
  const member = s.client();
  await login(member, 'uye1', 'Uye-sifre-1');
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = 'oyuncu' + String(i).padStart(3, '0');
    ids.push(id);
    assert.equal((await admin('PUT', '/api/players/' + id, { name: 'Oyuncu ' + i })).status, 200);
  }
  return { ...s, admin, member, memberId: cu.json.user.id, ids };
}

/** Haftayı oluşturup yayınlar. */
export async function publish(admin, wid, date, A, B, att) {
  const d = await admin('PUT', `/api/weeks/${wid}/draft`, { date, draft: draftOf(A, B, att || [...A, ...B]) });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  const a = await admin('POST', `/api/weeks/${wid}/approve`, { rev: d.json.draft_rev });
  assert.equal(a.status, 200, JSON.stringify(a.json));
}
