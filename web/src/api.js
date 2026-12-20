// Basketbol Planlayıcı API (Cloudflare Worker + D1)
import { notify, pushEnabled, cleanSub, cleanPrefs } from './notify.js';
import { pbkdf2, verifyPassword, newSalt, newToken, newId, sha256hex, randomPassword, b64d } from './auth.js';
import { ensureSchema } from './migrate.js';

const COOKIE = 'hs';
const SESSION_MS = 60 * 24 * 3600 * 1000;
const RATE_MAX = 8;
const RATE_WINDOW = 15 * 60 * 1000;
const MAX_BODY = 2_000_000;
const MAX_PLAYERS = 500; // grup başına (ücretsiz D1 alanını ve state yanıtını korur)
const MAX_WEEKS = 2000;
const ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FORM_RE = /^\d(-\d){1,3}$/;
const USER_RE = /^[\p{L}\p{N}._@+-]{3,40}$/u;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PATTERNS = ['solid', 'vstripe', 'hstripe', 'half', 'sleeves', 'sash'];
const STYLES = ['jersey', 'card-blue', 'card-green'];

/* ---------- yardımcılar ---------- */
class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};
const json = (data, status = 200, headers) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(headers || {}) },
  });
const now = () => Date.now();
const fmtTR = (iso) => iso.split('-').reverse().join('.');
// Bildirimi yanıtı geciktirmeden arka planda gönder (hata olursa sessizce yut)
const bg = (c, p) => {
  const q = p.catch((e) => console.error('bildirim', e));
  if (c.ctx && c.ctx.waitUntil) c.ctx.waitUntil(q);
  return q;
};
const jparse = (s, fb) => {
  try {
    return JSON.parse(s);
  } catch {
    return fb;
  }
};
const first = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();
const stmt = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);

/** "YYYY-AA-GG" biçiminde ve takvimde gerçekten var olan bir tarih mi? (2025-02-30 gibi değerleri reddeder) */
function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function needId(v) {
  if (typeof v !== 'string' || !ID_RE.test(v)) fail(400, 'Geçersiz kimlik');
  return v;
}
function str(v, min, max, label) {
  if (typeof v !== 'string') fail(400, label + ' gerekli');
  const s = v.trim();
  if (s.length < min || s.length > max) fail(400, `${label} ${min}-${max} karakter olmalı`);
  return s;
}
const strOr = (v, fb, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : fb);
const clampInt = (v, lo, hi, fb) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
};
const clampNum = (v, lo, hi, fb) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
};
const hex = (v, fb) => (typeof v === 'string' && HEX_RE.test(v) ? v : fb);
const iterOf = (env) => Math.max(1000, Math.min(100000, parseInt(env.PBKDF2_ITER || '50000', 10) || 50000));

async function getGroup(env) {
  const g = await first(env, 'SELECT * FROM groups WHERE slug=?', env.GROUP_SLUG || 'default');
  if (!g) fail(500, 'Grup bulunamadı: schema.sql çalıştırıldı mı?');
  g.settings = jparse(g.settings, {});
  return g;
}
/* Denetim kaydı: işleyici c.audit'i doldurur, handleApi başarılı yanıttan sonra tek satır yazar (+1 yazma).
   Yalnızca durum değiştiren işlemler kaydedilir; taslak düzenleme, oy ve anket cevabı gibi sık işlemler kaydedilmez. */
const audit = (c, action, target, detail) => {
  c.audit = { action, target: String(target || '').slice(0, 120), detail: String(detail || '').slice(0, 300) };
};
const AUDIT_KEEP = 2000;
const AUDIT_MAX_AGE = 365 * 24 * 3600 * 1000;
const SEEN_EVERY = 3600 * 1000;
/** Cron: denetim kaydını budar (en çok AUDIT_KEEP satır / 1 yıl). */
export async function pruneAudit(env, nowMs = Date.now()) {
  await ensureSchema(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM audit_log WHERE at<?').bind(nowMs - AUDIT_MAX_AGE),
    env.DB.prepare('DELETE FROM audit_log WHERE id<=(SELECT id FROM audit_log ORDER BY id DESC LIMIT 1 OFFSET ?)').bind(AUDIT_KEEP),
  ]);
}
const bump = (env, gid) => run(env, 'UPDATE groups SET rev=rev+1 WHERE id=?', gid);

function getCookie(req, name) {
  const c = req.headers.get('cookie') || '';
  for (const p of c.split(';')) {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i).trim() === name) return decodeURIComponent(p.slice(i + 1).trim());
  }
  return null;
}
const sessionCookie = (env, token, maxAgeSec) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${env.DEV === '1' ? '' : '; Secure'}`;

async function authUser(c) {
  const tok = getCookie(c.request, COOKIE);
  if (!tok) return null;
  const h = await sha256hex(tok);
  return first(
    c.env,
    'SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1',
    h,
    now()
  );
}
async function startSession(c, userId) {
  const token = newToken();
  await run(c.env, 'DELETE FROM sessions WHERE expires_at<?', now());
  await run(c.env, 'INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)', await sha256hex(token), userId, now(), now() + SESSION_MS);
  return sessionCookie(c.env, token, SESSION_MS / 1000);
}
const userView = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, role: u.role, player_id: u.player_id || null, active: !!u.active });
const userAdminView = (u) => ({ ...userView(u), created_at: u.created_at || null, last_login: u.last_login || null, last_seen: u.last_seen || null });

/* ---------- giriş hız sınırı ---------- */
async function rateCheck(env, keys) {
  for (const k of keys) {
    const r = await first(env, 'SELECT count,first_at FROM login_attempts WHERE key=?', k);
    if (r && now() - r.first_at < RATE_WINDOW && r.count >= RATE_MAX) fail(429, 'Çok fazla hatalı deneme. 15 dakika sonra tekrar dene.');
  }
}
async function rateFail(env, keys) {
  await run(env, 'DELETE FROM login_attempts WHERE first_at<?', now() - RATE_WINDOW); // tablo sınırsız büyümesin
  for (const k of keys) {
    const r = await first(env, 'SELECT count,first_at FROM login_attempts WHERE key=?', k);
    if (!r || now() - r.first_at >= RATE_WINDOW) await run(env, 'INSERT OR REPLACE INTO login_attempts(key,count,first_at) VALUES(?,?,?)', k, 1, now());
    else await run(env, 'UPDATE login_attempts SET count=count+1 WHERE key=?', k);
  }
}
const rateClear = async (env, keys) => {
  for (const k of keys) await run(env, 'DELETE FROM login_attempts WHERE key=?', k);
};

/* ---------- kullanıcı oluşturma ---------- */
async function createUser(env, g, { username, display_name, role, password, player_id }) {
  const salt = newSalt();
  const iter = iterOf(env);
  const hash = await pbkdf2(password, salt, iter);
  const id = newId();
  try {
    await run(
      env,
      'INSERT INTO users(id,group_id,username,username_lc,display_name,role,pass_hash,pass_salt,pass_iter,player_id,active,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)',
      id, g.id, username, username.toLowerCase(), display_name || username, role, hash, salt, iter, player_id || null, now()
    );
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) fail(409, 'Bu kullanıcı adı zaten var');
    throw e;
  }
  return id;
}
async function bootstrapAdmin(env, g, ulc) {
  if (!env.ADMIN_PASSWORD || !env.ADMIN_USERNAME) return;
  if (ulc !== env.ADMIN_USERNAME.trim().toLowerCase()) return;
  const n = await first(env, 'SELECT COUNT(*) AS n FROM users WHERE group_id=?', g.id);
  if (n.n > 0) return;
  await createUser(env, g, { username: env.ADMIN_USERNAME.trim(), display_name: 'Yönetici', role: 'admin', password: env.ADMIN_PASSWORD });
}

/* ---------- veri temizleme ---------- */
function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  const logoOk = (v) => (typeof v === 'string' && v.length <= 200000 && /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : null);
  const teams = [0, 1].map((i) => {
    const t = (s.teams || [])[i] || {};
    return {
      name: strOr(t.name, 'Takım ' + 'AB'[i], 40),
      color: hex(t.color, i ? '#1d4ed8' : '#d62828'),
      color2: hex(t.color2, '#ffffff'),
      num: hex(t.num, '#ffffff'),
      gk: hex(t.gk, i ? '#ff7a00' : '#f4c20d'),
      pattern: PATTERNS.includes(t.pattern) ? t.pattern : 'solid',
      logo: logoOk(t.logo),
    };
  });
  return {
    teams,
    title: strOr(s.title, 'HAFTANIN KADROSU', 60),
    publicStyle: STYLES.includes(s.publicStyle) ? s.publicStyle : 'card-blue',
    lastN: clampInt(s.lastN, 1, 20, 3),
    decay: clampNum(s.decay, 0.5, 1, 0.8),
    fallback: clampNum(s.fallback, 0, 10, 6),
    allowSelfRating: s.allowSelfRating === true,
    match: cleanMatch(s.match),
  };
}
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_MAP = ''; // salon konumu: Yönetim > Maç bilgisi'nden girilir
function cleanMatch(m) {
  m = m && typeof m === 'object' ? m : {};
  const url = typeof m.mapUrl === 'string' && /^https:\/\/[^\s<>"']{4,280}$/.test(m.mapUrl.trim()) ? m.mapUrl.trim() : m.mapUrl === '' ? '' : DEFAULT_MAP;
  let start = typeof m.start === 'string' && TIME_RE.test(m.start) ? m.start : '19:00';
  let end = typeof m.end === 'string' && TIME_RE.test(m.end) ? m.end : '20:00';
  if (end <= start) end = start < '23:00' ? String(Number(start.slice(0, 2)) + 1).padStart(2, '0') + start.slice(2) : '23:59';
  return {
    venue: strOr(m.venue, 'Spor Salonu', 80),
    mapUrl: url,
    weekday: Number.isInteger(m.weekday) && m.weekday >= 0 && m.weekday <= 6 ? m.weekday : 4,
    start,
    end,
  };
}
function cleanDraft(d) {
  d = d && typeof d === 'object' ? d : {};
  const cfg = d.cfg && typeof d.cfg === 'object' ? d.cfg : {};
  const idl = (arr, max) => (Array.isArray(arr) ? arr.slice(0, max).map((x) => (typeof x === 'string' && ID_RE.test(x) ? x : null)) : []);
  const custom = {};
  for (const k of ['A', 'B']) {
    custom[k] = {};
    const src = d.custom && d.custom[k];
    if (src && typeof src === 'object') {
      for (const [i, p] of Object.entries(src)) {
        if (/^\d{1,2}$/.test(i) && p && Number.isFinite(p.x) && Number.isFinite(p.y)) custom[k][i] = { x: clampNum(p.x, 0, 1, 0.5), y: clampNum(p.y, 0, 1, 0.5) };
      }
    }
  }
  const sc = d.score && typeof d.score === 'object' ? d.score : {};
  const short = (v) => (typeof v === 'string' ? v.trim().slice(0, 6) : typeof v === 'number' ? String(v) : '');
  return {
    cfg: {
      teams: cfg.teams === 1 ? 1 : 2,
      sizes: [0, 1].map((i) => clampInt((cfg.sizes || [])[i], 3, 5, 5)),
      formations: [0, 1].map((i) => (typeof (cfg.formations || [])[i] === 'string' && FORM_RE.test(cfg.formations[i]) ? cfg.formations[i] : '2-2-1')),
    },
    attendees: [...new Set((Array.isArray(d.attendees) ? d.attendees : []).filter((x) => typeof x === 'string' && ID_RE.test(x)))].slice(0, 200),
    slots: { A: idl(d.slots && d.slots.A, 11), B: idl(d.slots && d.slots.B, 11) },
    custom,
    score: { a: short(sc.a), b: short(sc.b) },
    note: typeof d.note === 'string' ? d.note.slice(0, 500) : '',
  };
}
function lineupPlayers(doc) {
  const out = [];
  const add = (id) => {
    if (id && !out.includes(id)) out.push(id);
  };
  const cfg = (doc && doc.cfg) || {};
  ((doc && doc.slots && doc.slots.A) || []).forEach(add);
  if (cfg.teams !== 1) ((doc && doc.slots && doc.slots.B) || []).forEach(add);
  ((doc && doc.attendees) || []).forEach(add);
  return out;
}
const playerView = (p) => ({
  id: p.id,
  name: p.name,
  num: p.num,
  pos: jparse(p.pos, []),
  base: p.base,
  active: !!p.active,
  nick: p.nick || '',
  foot: p.foot || '',
  height: p.height || null,
  bio: p.bio || '',
  guest: !!p.guest,
  photo: p.has_photo ? `/api/photo/${p.id}?v=${p.photo_v}` : null,
});
/* Haftanın oyuncusu. Öncelik: yönetici seçimi > kapanmış üye oylamasının birincisi (eşitlikte kesin puan, sayı+asist)
   > kesin puanı en yüksek (eşitlikte sayı+asist, sayı, oy sayısı). votes: {oyuncu: oy sayısı} */
export function computeMotm(w, official, stats, votes) {
  const off = official || {};
  const st = stats || {};
  const lineup = w.published ? lineupPlayers(jparse(w.published, {})) : [];
  if (w.motm && lineup.includes(w.motm)) return { player_id: w.motm, auto: false, value: off[w.motm] ? off[w.motm].value : null };
  const ga = (pid) => ((st[pid] && st[pid].g) || 0) + ((st[pid] && st[pid].a) || 0);
  const gg = (pid) => (st[pid] && st[pid].g) || 0;
  if (w.motm_poll === 'closed' && votes) {
    const v = Object.entries(votes).filter(([pid, n]) => n > 0 && lineup.includes(pid));
    if (v.length) {
      const val = (pid) => (off[pid] ? off[pid].value : -1);
      v.sort((x, y) => y[1] - x[1] || val(y[0]) - val(x[0]) || ga(y[0]) - ga(x[0]) || (x[0] < y[0] ? -1 : 1));
      return { player_id: v[0][0], auto: false, poll: true, value: off[v[0][0]] ? off[v[0][0]].value : null };
    }
  }
  if (w.rating_status !== 'final') return null;
  const c = Object.entries(off).filter(([pid]) => lineup.includes(pid));
  if (!c.length) return null;
  c.sort((x, y) => y[1].value - x[1].value || ga(y[0]) - ga(x[0]) || gg(y[0]) - gg(x[0]) || y[1].voters - x[1].voters || (x[0] < y[0] ? -1 : 1));
  return { player_id: c[0][0], auto: true, value: c[0][1].value };
}
/* poll: {counts:{oyuncu:n}, n: oy veren sayısı, mine: bu kullanıcının oyu}; dağılım açık oylamada yalnızca yöneticiye gider */
function weekView(w, official, stats, poll, admin) {
  const ps = w.motm_poll || 'off';
  const pv = poll || { counts: {}, n: 0, mine: null };
  return {
    motm: computeMotm(w, official, stats, pv.counts),
    poll: { status: ps, voters: pv.n, mine: pv.mine || null, counts: ps === 'closed' || (admin && ps === 'open') ? pv.counts : null },
    result: w.result ? jparse(w.result, null) : null,
    result_status: w.result_status || 'open',
    stats: stats || {},
    id: w.id,
    date: w.date,
    draft: jparse(w.draft, {}),
    draft_rev: w.draft_rev,
    status: w.status,
    submitted_by: w.submitted_by,
    submitted_at: w.submitted_at,
    review_note: w.review_note,
    published: w.published ? jparse(w.published, null) : null,
    published_at: w.published_at,
    rating_status: w.rating_status,
    official: official || {},
  };
}
async function getWeek(env, g, id) {
  return first(env, 'SELECT * FROM weeks WHERE id=? AND group_id=?', id, g.id);
}

/* ---------- işleyiciler: oturum ---------- */
async function meH(c) {
  const u = await authUser(c);
  return json({ user: u ? userView(u) : null });
}
async function loginH(c) {
  const b = c.body || {};
  if (typeof b.username !== 'string' || typeof b.password !== 'string' || !b.username.trim() || !b.password) fail(400, 'Kullanıcı adı ve şifre gerekli');
  if (b.username.length > 80 || b.password.length > 200) fail(400, 'Kullanıcı adı veya şifre çok uzun');
  const ulc = b.username.trim().toLowerCase();
  const ip = c.request.headers.get('CF-Connecting-IP') || 'local';
  const keys = ['u:' + ulc, 'ip:' + ip];
  await rateCheck(c.env, keys);
  const g = await getGroup(c.env);
  await bootstrapAdmin(c.env, g, ulc);
  const u = await first(c.env, 'SELECT * FROM users WHERE group_id=? AND username_lc=? AND active=1', g.id, ulc);
  let ok = false;
  if (u) ok = await verifyPassword(b.password, u.pass_salt, u.pass_iter, u.pass_hash);
  else await pbkdf2(b.password, newSalt(), iterOf(c.env)); // kullanıcı var mı yok mu süreden anlaşılmasın
  if (!ok) {
    await rateFail(c.env, keys);
    fail(401, 'Kullanıcı adı veya şifre hatalı');
  }
  await rateClear(c.env, keys);
  const cookie = await startSession(c, u.id);
  await run(c.env, 'UPDATE users SET last_login=?,last_seen=? WHERE id=?', now(), now(), u.id);
  c.audit = { action: 'login', target: '', detail: '', user: u };
  return json({ user: userView(u) }, 200, { 'set-cookie': cookie });
}
async function logoutH(c) {
  const tok = getCookie(c.request, COOKIE);
  if (tok) await run(c.env, 'DELETE FROM sessions WHERE token_hash=?', await sha256hex(tok));
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(c.env, '', 0) });
}
async function changeOwnPassword(c) {
  const b = c.body || {};
  if (typeof b.old !== 'string' || typeof b.new !== 'string') fail(400, 'Eski ve yeni şifre gerekli');
  if (b.new.length < 8 || b.new.length > 100) fail(400, 'Yeni şifre en az 8 karakter olmalı');
  if (b.old.length > 200) fail(400, 'Eski şifre hatalı');
  const keys = ['pw:' + c.user.id]; // çalınmış oturumla eski şifreyi deneme-yanılmayla bulmayı sınırla
  await rateCheck(c.env, keys);
  if (!(await verifyPassword(b.old, c.user.pass_salt, c.user.pass_iter, c.user.pass_hash))) {
    await rateFail(c.env, keys);
    fail(403, 'Eski şifre hatalı');
  }
  await rateClear(c.env, keys);
  const salt = newSalt();
  const iter = iterOf(c.env);
  await run(c.env, 'UPDATE users SET pass_hash=?,pass_salt=?,pass_iter=? WHERE id=?', await pbkdf2(b.new, salt, iter), salt, iter, c.user.id);
  await run(c.env, 'DELETE FROM sessions WHERE user_id=?', c.user.id);
  const cookie = await startSession(c, c.user.id);
  audit(c, 'password.change');
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

/* ---------- kullanıcı yönetimi (yönetici) ---------- */
async function needPlayer(env, g, pid) {
  const id = needId(pid);
  if (!(await first(env, 'SELECT id FROM players WHERE id=? AND group_id=?', id, g.id))) fail(400, 'Oyuncu bulunamadı');
  return id;
}
/** Bir oyuncu en çok bir kullanıcıya bağlanır (yeni bağlamalarda denetlenir; eski çift kayıtlara dokunulmaz). */
async function needFreePlayer(env, g, pid, exceptUserId) {
  const id = await needPlayer(env, g, pid);
  const o = await first(env, 'SELECT display_name FROM users WHERE group_id=? AND player_id=? AND id<>? AND active=1', g.id, id, exceptUserId || '');
  if (o) fail(409, 'Bu oyuncu zaten ' + o.display_name + ' ile eşleşmiş');
  return id;
}
async function usersList(c) {
  const g = await getGroup(c.env);
  const rows = await all(c.env, 'SELECT * FROM users WHERE group_id=? ORDER BY role,username_lc', g.id);
  return json({ users: rows.map(userAdminView) });
}
async function usersCreate(c) {
  const b = c.body || {};
  const g = await getGroup(c.env);
  const username = str(b.username, 3, 40, 'Kullanıcı adı');
  if (!USER_RE.test(username)) fail(400, 'Kullanıcı adında harf, rakam ve . _ @ + - kullanılabilir (boşluk yok)');
  const generated = typeof b.password !== 'string' || !b.password;
  const password = generated ? randomPassword(10) : b.password;
  if (password.length < 8 || password.length > 100) fail(400, 'Şifre en az 8 karakter olmalı');
  const role = b.role === 'admin' ? 'admin' : 'member';
  const display = strOr(b.display_name, username, 60);
  const pid = b.player_id ? await needFreePlayer(c.env, g, b.player_id) : null;
  const id = await createUser(c.env, g, { username, display_name: display, role, password, player_id: pid });
  await bump(c.env, g.id);
  audit(c, 'user.create', username, role === 'admin' ? 'yönetici' : 'üye');
  return json({ user: userAdminView(await first(c.env, 'SELECT * FROM users WHERE id=?', id)), password }, 201);
}
async function usersPatch(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const u = await first(c.env, 'SELECT * FROM users WHERE id=? AND group_id=?', id, g.id);
  if (!u) fail(404, 'Kullanıcı yok');
  const b = c.body || {};
  const role = b.role === 'admin' || b.role === 'member' ? b.role : u.role;
  const active = b.active === undefined ? u.active : b.active ? 1 : 0;
  if ((role !== 'admin' || !active) && u.role === 'admin' && u.active) {
    const others = await first(c.env, "SELECT COUNT(*) AS n FROM users WHERE group_id=? AND role='admin' AND active=1 AND id<>?", g.id, id);
    if (others.n === 0) fail(400, 'Son yönetici devre dışı bırakılamaz veya üye yapılamaz');
  }
  const display = b.display_name === undefined ? u.display_name : strOr(b.display_name, u.username, 60);
  const pid = b.player_id === undefined || b.player_id === u.player_id ? u.player_id : b.player_id ? await needFreePlayer(c.env, g, b.player_id, id) : null;
  let password = null;
  const setPass = b.generate || (typeof b.password === 'string' && b.password);
  if (setPass) {
    password = b.generate ? randomPassword(10) : b.password;
    if (password.length < 8 || password.length > 100) fail(400, 'Şifre en az 8 karakter olmalı'); // doğrulama yazmadan ÖNCE: yarım güncelleme kalmasın
  }
  await run(c.env, 'UPDATE users SET role=?,active=?,display_name=?,player_id=? WHERE id=?', role, active ? 1 : 0, display, pid, id);
  if (setPass) {
    const salt = newSalt();
    const iter = iterOf(c.env);
    await run(c.env, 'UPDATE users SET pass_hash=?,pass_salt=?,pass_iter=? WHERE id=?', await pbkdf2(password, salt, iter), salt, iter, id);
  }
  if (password || !active) await run(c.env, 'DELETE FROM sessions WHERE user_id=?', id);
  if (!active) await run(c.env, 'DELETE FROM push_subs WHERE user_id=?', id); // devre dışı üyeye bildirim gitmesin
  if (!active || pid) await run(c.env, 'DELETE FROM player_claims WHERE user_id=?', id); // bekleyen isteği kapat
  await bump(c.env, g.id);
  const ch = [];
  if (role !== u.role) ch.push(role === 'admin' ? 'yönetici yapıldı' : 'üye yapıldı');
  if (!!active !== !!u.active) ch.push(active ? 'etkinleştirildi' : 'devre dışı bırakıldı');
  if (display !== u.display_name) ch.push('görünen ad değişti');
  if ((pid || null) !== (u.player_id || null)) ch.push(pid ? 'oyuncuyla eşleştirildi' : 'oyuncu eşleşmesi kaldırıldı');
  if (password) ch.push('şifre yenilendi');
  if (ch.length) audit(c, 'user.update', u.username, ch.join(', '));
  return json({ user: userAdminView(await first(c.env, 'SELECT * FROM users WHERE id=?', id)), password });
}
/** Kullanıcıyı kalıcı siler (kişisel veri talebi). Kesinleşmiş puanlar anonim ortalamalar olduğu için kalır. */
async function usersDelete(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const u = await first(c.env, 'SELECT * FROM users WHERE id=? AND group_id=?', id, g.id);
  if (!u) fail(404, 'Kullanıcı yok');
  if (u.id === c.user.id) fail(400, 'Kendi hesabını silemezsin');
  if (u.role === 'admin' && u.active) {
    const others = await first(c.env, "SELECT COUNT(*) AS n FROM users WHERE group_id=? AND role='admin' AND active=1 AND id<>?", g.id, id);
    if (others.n === 0) fail(400, 'Son yönetici silinemez');
  }
  await c.env.DB.batch([
    stmt(c.env, 'DELETE FROM users WHERE id=? AND group_id=?', id, g.id),
    stmt(c.env, 'DELETE FROM sessions WHERE user_id=?', id),
    stmt(c.env, 'DELETE FROM push_subs WHERE user_id=?', id),
    stmt(c.env, 'DELETE FROM player_claims WHERE user_id=?', id),
    stmt(c.env, 'DELETE FROM rsvp WHERE user_id=?', id),
    stmt(c.env, 'DELETE FROM ballots WHERE rater_id=?', id),
    stmt(c.env, 'DELETE FROM motm_votes WHERE voter_id=?', id),
    stmt(c.env, 'DELETE FROM login_attempts WHERE key=? OR key=?', 'u:' + u.username_lc, 'pw:' + id),
  ]);
  await bump(c.env, g.id);
  audit(c, 'user.delete', u.username);
  return json({ ok: true });
}
async function auditList(c) {
  const g = await getGroup(c.env);
  const qp = (k, lo, hi, fb) => (c.url.searchParams.get(k) ? clampInt(c.url.searchParams.get(k), lo, hi, fb) : fb);
  const before = qp('before', 1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  const limit = qp('limit', 1, 200, 50);
  const rows = await all(c.env, 'SELECT id,at,user_id,actor,action,target,detail FROM audit_log WHERE group_id=? AND id<? ORDER BY id DESC LIMIT ?', g.id, before, limit + 1);
  return json({ items: rows.slice(0, limit), more: rows.length > limit });
}

/* ---------- kullanıcı–oyuncu eşleştirme (üye ister, yönetici onaylar) ---------- */
const adminIds = async (env, g) => new Set((await all(env, "SELECT id FROM users WHERE group_id=? AND role='admin' AND active=1", g.id)).map((r) => r.id));
async function claimPost(c) {
  const g = await getGroup(c.env);
  if (c.user.player_id) fail(409, 'Zaten bir oyuncuyla eşleşmişsin; değiştirmek için yöneticiye yaz');
  const pid = await needFreePlayer(c.env, g, c.body && c.body.player_id, c.user.id);
  const p = await first(c.env, 'SELECT name FROM players WHERE id=?', pid);
  if (c.user.role === 'admin') {
    // yöneticinin kendi seçimi onay beklemez
    await c.env.DB.batch([stmt(c.env, 'UPDATE users SET player_id=? WHERE id=?', pid, c.user.id), stmt(c.env, 'DELETE FROM player_claims WHERE user_id=?', c.user.id)]);
    await bump(c.env, g.id);
    return json({ ok: true, linked: true });
  }
  await run(c.env, 'INSERT OR REPLACE INTO player_claims(user_id,group_id,player_id,created_at) VALUES(?,?,?,?)', c.user.id, g.id, pid, now());
  await bump(c.env, g.id);
  bg(c, adminIds(c.env, g).then((users) => notify(c.env, g.id, 'admin', { title: '👤 Eşleştirme isteği', body: `${c.user.display_name} → ${p.name}. Yönetim sekmesinden onayla.`, tag: 'claim-' + c.user.id }, { users })));
  return json({ ok: true, linked: false });
}
async function claimDelete(c) {
  const g = await getGroup(c.env);
  await run(c.env, 'DELETE FROM player_claims WHERE user_id=?', c.user.id);
  await bump(c.env, g.id);
  return json({ ok: true });
}
async function claimDecide(c, approve) {
  const g = await getGroup(c.env);
  const uid = needId(c.params.id);
  const cl = await first(c.env, 'SELECT * FROM player_claims WHERE user_id=? AND group_id=?', uid, g.id);
  if (!cl) fail(404, 'Bekleyen eşleştirme isteği yok');
  if (approve) {
    const pid = await needFreePlayer(c.env, g, cl.player_id, uid);
    const r = await c.env.DB.batch([
      stmt(c.env, 'UPDATE users SET player_id=? WHERE id=? AND group_id=? AND active=1', pid, uid, g.id),
      stmt(c.env, 'DELETE FROM player_claims WHERE user_id=?', uid),
    ]);
    if (!r[0].meta.changes) fail(404, 'Kullanıcı yok');
    bg(c, notify(c.env, g.id, 'admin', { title: '✅ Oyuncu eşleştirmen onaylandı', body: 'Profil sayfan açıldı.', tag: 'claim-ok', url: '/app.html#profil' }, { users: new Set([uid]) }));
  } else await run(c.env, 'DELETE FROM player_claims WHERE user_id=?', uid);
  await bump(c.env, g.id);
  const who = await first(c.env, 'SELECT u.username,p.name FROM users u LEFT JOIN players p ON p.id=? WHERE u.id=?', cl.player_id, uid);
  audit(c, approve ? 'claim.approve' : 'claim.reject', who ? who.username : uid, who && who.name ? who.name : '');
  return json({ ok: true });
}

/* ---------- ortak veri ---------- */
async function stateH(c) {
  const g = await getGroup(c.env);
  const players = (await all(c.env, 'SELECT id,name,num,pos,base,active,nick,foot,height,bio,guest,photo_v,(photo IS NOT NULL) AS has_photo FROM players WHERE group_id=? ORDER BY name', g.id)).map(playerView);
  const weeks = await all(c.env, 'SELECT * FROM weeks WHERE group_id=? ORDER BY date,created_at', g.id);
  const offRows = await all(
    c.env,
    "SELECT o.week_id,o.player_id,o.value,o.voters,o.overridden FROM official_ratings o JOIN weeks w ON w.id=o.week_id WHERE w.group_id=? AND w.rating_status='final'",
    g.id
  );
  const off = {};
  for (const r of offRows) (off[r.week_id] ||= {})[r.player_id] = { value: r.value, voters: r.voters, overridden: !!r.overridden };
  const rsvp = {}, rsvpMeta = {};
  for (const r of await all(c.env, 'SELECT r.week_id,r.user_id,r.status,r.updated_at,r.guests FROM rsvp r JOIN weeks w ON w.id=r.week_id WHERE w.group_id=?', g.id)) {
    (rsvp[r.week_id] ||= {})[r.user_id] = r.status;
    if (r.status === 'yes') (rsvpMeta[r.week_id] ||= {})[r.user_id] = { at: r.updated_at, g: r.guests || 0 }; // sıra ve misafir sayısı
  }
  const statRows = {};
  for (const r of await all(c.env, 'SELECT m.week_id,m.player_id,m.goals,m.assists FROM match_stats m JOIN weeks w ON w.id=m.week_id WHERE w.group_id=?', g.id)) (statRows[r.week_id] ||= {})[r.player_id] = { g: r.goals, a: r.assists };
  const polls = {};
  for (const r of await all(c.env, 'SELECT v.week_id,v.voter_id,v.player_id FROM motm_votes v JOIN weeks w ON w.id=v.week_id WHERE w.group_id=?', g.id)) {
    const p = (polls[r.week_id] ||= { counts: {}, n: 0, mine: null });
    p.counts[r.player_id] = (p.counts[r.player_id] || 0) + 1;
    p.n++;
    if (r.voter_id === c.user.id) p.mine = r.player_id;
  }
  const people = (await all(c.env, 'SELECT id,display_name,player_id FROM users WHERE group_id=? AND active=1', g.id)).map((p) => ({ id: p.id, display_name: p.display_name, player_id: p.player_id }));
  // eşleştirme istekleri: üye yalnızca kendisininkini, yönetici hepsini görür
  const claimRows = await all(c.env, 'SELECT user_id,player_id,created_at FROM player_claims WHERE group_id=? ORDER BY created_at', g.id);
  const myClaim = claimRows.find((r) => r.user_id === c.user.id);
  return json({
    rev: g.rev,
    me: { ...userView(c.user), claim: myClaim ? myClaim.player_id : null },
    claims: c.user.role === 'admin' ? claimRows.map((r) => ({ user_id: r.user_id, player_id: r.player_id, at: r.created_at })) : undefined,
    group: { name: g.name, settings: cleanSettings(g.settings) },
    players,
    weeks: weeks.map((w) => weekView(w, off[w.id], statRows[w.id], polls[w.id], c.user.role === 'admin')),
    people,
    rsvp,
    rsvp_meta: rsvpMeta,
  });
}
async function revH(c) {
  // 15 sn'de bir çağrılır: ayarları (logolarla 400 KB olabilir) okumadan/ayrıştırmadan yalnızca sayacı döndür
  const g = await first(c.env, 'SELECT rev FROM groups WHERE slug=?', c.env.GROUP_SLUG || 'default');
  if (!g) fail(500, 'Grup bulunamadı: schema.sql çalıştırıldı mı?');
  return json({ rev: g.rev });
}
async function settingsPut(c) {
  const g = await getGroup(c.env);
  const s = cleanSettings(c.body && c.body.settings);
  await run(c.env, 'UPDATE groups SET settings=? WHERE id=?', JSON.stringify(s), g.id);
  if (typeof (c.body && c.body.name) === 'string' && c.body.name.trim()) await run(c.env, 'UPDATE groups SET name=? WHERE id=?', c.body.name.trim().slice(0, 60), g.id);
  await bump(c.env, g.id);
  // art arda kayıtlar (renk seçerken her 0,5 sn'de bir) kaydı doldurmasın: aynı kişinin son 10 dk içindeki ayar kaydı yinelenmez
  const la = await first(c.env, 'SELECT user_id,action,at FROM audit_log WHERE group_id=? ORDER BY id DESC LIMIT 1', g.id);
  if (!(la && la.action === 'settings.update' && la.user_id === c.user.id && now() - la.at < 600000)) audit(c, 'settings.update');
  return json({ ok: true, settings: s });
}

/* ---------- oyuncular ---------- */
async function playerPut(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const b = c.body || {};
  const name = str(b.name, 1, 60, 'Ad');
  const num = b.num == null || b.num === '' ? null : str(String(b.num), 1, 4, 'Numara');
  const pos = Array.isArray(b.pos) ? [...new Set(b.pos.filter((x) => typeof x === 'string' && x.length === 1 && 'GFC'.includes(x)))] : [];
  const base = b.base == null || b.base === '' ? null : clampNum(b.base, 0, 10, null);
  const active = b.active === false ? 0 : 1;
  const ex = await first(c.env, 'SELECT id,group_id,nick,foot,height,bio,guest FROM players WHERE id=?', id); // fotoğraf (250 KB) okunmasın
  if (ex && ex.group_id !== g.id) fail(404, 'Oyuncu yok');
  if (!ex && (await first(c.env, 'SELECT COUNT(*) AS n FROM players WHERE group_id=?', g.id)).n >= MAX_PLAYERS) fail(409, 'Oyuncu sayısı sınırına ulaşıldı (' + MAX_PLAYERS + ')');
  const nick = b.nick === undefined ? (ex && ex.nick) || null : typeof b.nick === 'string' && b.nick.trim() ? b.nick.trim().slice(0, 30) : null;
  const foot = b.foot === undefined ? (ex && ex.foot) || null : ['R', 'L', 'B'].includes(b.foot) ? b.foot : null;
  const hRaw = b.height === undefined ? (ex && ex.height) || null : b.height;
  const hn = Number(hRaw);
  const height = hRaw == null || hRaw === '' || !Number.isFinite(hn) || hn < 120 || hn > 230 ? null : Math.round(hn);
  const bio = b.bio === undefined ? (ex && ex.bio) || null : typeof b.bio === 'string' && b.bio.trim() ? b.bio.trim().slice(0, 200) : null;
  const guest = b.guest === undefined ? (ex && ex.guest) || 0 : b.guest ? 1 : 0;
  if (ex) await run(c.env, 'UPDATE players SET name=?,num=?,pos=?,base=?,active=?,nick=?,foot=?,height=?,bio=?,guest=?,updated_at=? WHERE id=?', name, num, JSON.stringify(pos), base, active, nick, foot, height, bio, guest, now(), id);
  else await run(c.env, 'INSERT INTO players(id,group_id,name,num,pos,base,active,nick,foot,height,bio,guest,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, g.id, name, num, JSON.stringify(pos), base, active, nick, foot, height, bio, guest, now());
  await bump(c.env, g.id);
  return json({ ok: true });
}
async function playerDelete(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  // başka gruba ait/olmayan kimlik: hiçbir şeye dokunma (yanıt yine 200: istemci silmeyi tekrar deneyebilir)
  const gone = await first(c.env, 'SELECT name FROM players WHERE id=? AND group_id=?', id, g.id);
  if (!gone) return json({ ok: true });
  await c.env.DB.batch([
    stmt(c.env, 'DELETE FROM players WHERE id=? AND group_id=?', id, g.id),
    stmt(c.env, 'DELETE FROM ballots WHERE player_id=?', id),
    stmt(c.env, 'DELETE FROM official_ratings WHERE player_id=?', id),
    stmt(c.env, 'DELETE FROM match_stats WHERE player_id=?', id),
    stmt(c.env, 'DELETE FROM motm_votes WHERE player_id=? AND week_id IN (SELECT id FROM weeks WHERE group_id=?)', id, g.id),
    stmt(c.env, 'UPDATE weeks SET motm=NULL WHERE motm=? AND group_id=?', id, g.id),
    stmt(c.env, 'UPDATE users SET player_id=NULL WHERE player_id=? AND group_id=?', id, g.id),
    stmt(c.env, 'DELETE FROM player_claims WHERE player_id=? AND group_id=?', id, g.id),
  ]);
  await bump(c.env, g.id);
  audit(c, 'player.delete', gone.name);
  return json({ ok: true });
}
async function photoPut(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const data = c.body && c.body.data;
  if (typeof data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) fail(400, 'Geçersiz fotoğraf (JPG/PNG/WebP olmalı)');
  if (data.length > 250000) fail(413, 'Fotoğraf çok büyük');
  const r = await run(c.env, 'UPDATE players SET photo=?,photo_v=photo_v+1,updated_at=? WHERE id=? AND group_id=?', data, now(), id, g.id);
  if (!r.meta.changes) fail(404, 'Oyuncu yok');
  await bump(c.env, g.id);
  audit(c, 'photo.set', ((await first(c.env, 'SELECT name FROM players WHERE id=?', id)) || {}).name);
  return json({ ok: true });
}
async function photoDelete(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const pr = await first(c.env, 'SELECT name,(photo IS NOT NULL) AS has FROM players WHERE id=? AND group_id=?', id, g.id);
  await run(c.env, 'UPDATE players SET photo=NULL,photo_v=photo_v+1,updated_at=? WHERE id=? AND group_id=?', now(), id, g.id);
  await bump(c.env, g.id);
  if (pr && pr.has) audit(c, 'photo.delete', pr.name);
  return json({ ok: true });
}
async function photoGet(c) {
  const id = needId(c.params.id);
  const p = await first(c.env, 'SELECT photo FROM players WHERE id=?', id);
  const m = p && p.photo && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p.photo);
  if (!m) fail(404, 'Fotoğraf yok');
  return new Response(b64d(m[2]), {
    headers: { 'content-type': m[1], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}

/* ---------- haftalar: taslak, onaya gönder, yayın ---------- */
async function weekDraftPut(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const b = c.body || {};
  if (!validDate(b.date)) fail(400, 'Tarih geçersiz');
  const draft = cleanDraft(b.draft);
  const dj = JSON.stringify(draft);
  const w = await getWeek(c.env, g, id);
  if (!w) {
    if (b.baseRev != null) fail(404, 'Hafta yok');
    const ex = await first(c.env, 'SELECT id FROM weeks WHERE id=?', id);
    if (ex) fail(409, 'Bu kimlik kullanılıyor');
    if ((await first(c.env, 'SELECT COUNT(*) AS n FROM weeks WHERE group_id=?', g.id)).n >= MAX_WEEKS) fail(409, 'Hafta sayısı sınırına ulaşıldı');
    await run(c.env, "INSERT INTO weeks(id,group_id,date,created_at,draft,draft_rev,status,updated_by,updated_at) VALUES(?,?,?,?,?,1,'editing',?,?)", id, g.id, b.date, now(), dj, c.user.id, now());
    await bump(c.env, g.id);
    return json({ draft_rev: 1, status: 'editing' });
  }
  if (b.baseRev !== w.draft_rev) fail(409, 'Bu hafta başka biri tarafından değiştirilmiş', { current: weekView(w) });
  if (w.draft === dj && w.date === b.date) return json({ draft_rev: w.draft_rev, status: w.status });
  // Tarih taslağın değil haftanın alanıdır: yayınlanmış haftada değişirse herkese açık sayfa, sıralama ve hatırlatmalar
  // yönetici onayı olmadan değişir. Bu yüzden yayın sonrası tarih değişikliği yalnızca yöneticide.
  if (w.date !== b.date && w.published && c.user.role !== 'admin') fail(403, 'Yayınlanmış haftanın tarihini yalnızca yönetici değiştirebilir');
  const status = w.status === 'pending' && c.user.role === 'admin' ? 'pending' : 'editing';
  const r = await run(
    c.env,
    'UPDATE weeks SET date=?,draft=?,draft_rev=draft_rev+1,status=?,updated_by=?,updated_at=? WHERE id=? AND draft_rev=?',
    b.date, dj, status, c.user.id, now(), id, w.draft_rev
  );
  if (!r.meta.changes) fail(409, 'Bu hafta başka biri tarafından değiştirilmiş', { current: weekView(await getWeek(c.env, g, id)) });
  await bump(c.env, g.id);
  return json({ draft_rev: w.draft_rev + 1, status });
}
async function weekSubmit(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  if (!['editing', 'rejected'].includes(w.status)) fail(409, 'Bu hafta şu an onaya gönderilemez');
  if (!lineupPlayers(jparse(w.draft, {})).length) fail(400, 'Boş kadro onaya gönderilemez');
  const r = await run(c.env, "UPDATE weeks SET status='pending',submitted_by=?,submitted_at=?,review_note=NULL WHERE id=? AND status IN ('editing','rejected')", c.user.id, now(), w.id);
  if (!r.meta.changes) fail(409, 'Bu hafta şu an onaya gönderilemez');
  await bump(c.env, g.id);
  audit(c, 'week.submit', fmtTR(w.date));
  return json({ ok: true, status: 'pending' });
}
async function weekWithdraw(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  if (w.status !== 'pending') fail(409, 'Bu hafta onay beklemiyor');
  if (c.user.role !== 'admin' && w.submitted_by !== c.user.id) fail(403, 'Sadece gönderen geri çekebilir');
  const r = await run(c.env, "UPDATE weeks SET status='editing' WHERE id=? AND status='pending'", w.id);
  if (!r.meta.changes) fail(409, 'Bu hafta onay beklemiyor');
  await bump(c.env, g.id);
  audit(c, 'week.withdraw', fmtTR(w.date));
  return json({ ok: true, status: 'editing' });
}
async function weekApprove(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  if (w.status === 'published') fail(409, 'Bu hafta zaten yayında');
  const rev = c.body && c.body.rev;
  if (rev !== w.draft_rev) fail(409, 'Taslak onay sırasında değişti, sayfayı yenileyip tekrar bak', { current: weekView(w) });
  if (!lineupPlayers(jparse(w.draft, {})).length) fail(400, 'Boş kadro yayınlanamaz');
  // draft_rev koşulu şart: kontrol ile yazma arasında taslak değişirse yöneticinin GÖRMEDİĞİ kadro yayınlanmasın
  const r = await run(
    c.env,
    "UPDATE weeks SET published=draft,published_at=?,published_by=?,status='published',review_note=NULL,rating_status=CASE WHEN rating_status='none' THEN 'open' ELSE rating_status END WHERE id=? AND draft_rev=?",
    now(), c.user.id, w.id, w.draft_rev
  );
  if (!r.meta.changes) fail(409, 'Taslak onay sırasında değişti, sayfayı yenileyip tekrar bak', { current: weekView(await getWeek(c.env, g, w.id)) });
  await bump(c.env, g.id);
  bg(c, notify(c.env, g.id, 'lineup', { title: '📋 Kadro yayınlandı', body: fmtTR(w.date) + ' maçının kadrosu hazır.', tag: 'lineup-' + w.id }));
  audit(c, 'week.publish', fmtTR(w.date), lineupPlayers(jparse(w.draft, {})).length + ' oyuncu');
  return json({ ok: true, status: 'published' });
}
async function weekReject(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  if (w.status !== 'pending') fail(409, 'Bu hafta onay beklemiyor');
  const note = typeof (c.body && c.body.note) === 'string' ? c.body.note.trim().slice(0, 300) : '';
  const r = await run(c.env, "UPDATE weeks SET status='rejected',review_note=? WHERE id=? AND status='pending'", note, w.id);
  if (!r.meta.changes) fail(409, 'Bu hafta onay beklemiyor');
  await bump(c.env, g.id);
  audit(c, 'week.reject', fmtTR(w.date), note);
  return json({ ok: true, status: 'rejected' });
}
async function weekDelete(c) {
  const g = await getGroup(c.env);
  const id = needId(c.params.id);
  const dw = await getWeek(c.env, g, id);
  if (!dw) return json({ ok: true }); // yok ya da başka grubun: bağlı kayıtlara dokunma
  await c.env.DB.batch([
    stmt(c.env, 'DELETE FROM weeks WHERE id=? AND group_id=?', id, g.id),
    stmt(c.env, 'DELETE FROM ballots WHERE week_id=?', id),
    stmt(c.env, 'DELETE FROM official_ratings WHERE week_id=?', id),
    stmt(c.env, 'DELETE FROM rsvp WHERE week_id=?', id),
    stmt(c.env, 'DELETE FROM match_stats WHERE week_id=?', id),
    stmt(c.env, 'DELETE FROM motm_votes WHERE week_id=?', id),
  ]);
  await bump(c.env, g.id);
  audit(c, 'week.delete', fmtTR(dw.date), dw.published ? 'yayınlanmış hafta' : 'taslak');
  return json({ ok: true });
}

/* ---------- katılım anketi + bekleme listesi ---------- */
/** Haftanın kontenjanı: diziliş ayarındaki toplam oyuncu sayısı (örn. 7+7). */
function weekCapacity(w) {
  const cfg = (jparse(w.draft, {}) || {}).cfg || {};
  const s = cfg.sizes || [];
  const a = clampInt(s[0], 5, 11, 7), b = clampInt(s[1], 5, 11, 7);
  return cfg.teams === 1 ? a : a + b;
}
/**
 * "Geliyorum" diyenleri cevap sırasına göre kontenjana yerleştirir. rows: [{user_id,status,updated_at,guests}]
 * Katı ilk gelen kuralı: sığmayan ilk kişiden (misafirleriyle birlikte) sonra gelen herkes bekler; kimse sırayı atlayamaz.
 */
export function rsvpQueue(rows, cap) {
  const yes = rows.filter((r) => r.status === 'yes').sort((x, y) => x.updated_at - y.updated_at || (x.user_id < y.user_id ? -1 : 1));
  const inn = [], wait = [];
  let used = 0, full = false;
  for (const r of yes) {
    const need = 1 + (r.guests || 0);
    if (!full && used + need <= cap) {
      inn.push(r.user_id);
      used += need;
    } else {
      full = true;
      wait.push(r.user_id);
    }
  }
  return { in: inn, wait, used, cap };
}
async function rsvpPut(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  const b = c.body || {};
  let uid = c.user.id;
  if (b.user_id && b.user_id !== c.user.id) {
    if (c.user.role !== 'admin') fail(403, 'Başkası adına sadece yönetici cevap verebilir');
    const u = await first(c.env, 'SELECT id FROM users WHERE id=? AND group_id=? AND active=1', needId(b.user_id), g.id);
    if (!u) fail(404, 'Kullanıcı yok');
    uid = u.id;
  }
  const status = b.status === null || b.status === '' || b.status === undefined ? null : b.status;
  if (status !== null && !['yes', 'no', 'maybe'].includes(status)) fail(400, 'Geçersiz cevap');
  // yalnızca etkin kullanıcıların cevapları sıraya girer
  const rows = await all(c.env, 'SELECT r.user_id,r.status,r.updated_at,r.guests FROM rsvp r JOIN users u ON u.id=r.user_id AND u.active=1 WHERE r.week_id=?', w.id);
  const cap = weekCapacity(w);
  const before = rsvpQueue(rows, cap);
  const cur = rows.find((r) => r.user_id === uid);
  const guests = status === 'yes' ? (b.guests === undefined ? (cur && cur.status === 'yes' ? cur.guests : 0) : clampInt(b.guests, 0, 3, 0)) : 0;
  let next = rows.filter((r) => r.user_id !== uid);
  let at0 = null;
  if (status === null) await run(c.env, 'DELETE FROM rsvp WHERE week_id=? AND user_id=?', w.id, uid);
  else if (cur && cur.status === status) {
    // aynı cevap: sıra (updated_at) korunur, yalnızca misafir sayısı değişebilir
    if (cur.guests !== guests) await run(c.env, 'UPDATE rsvp SET guests=? WHERE week_id=? AND user_id=?', guests, w.id, uid);
    next.push({ ...cur, guests });
    at0 = cur.updated_at;
  } else {
    const at = now();
    await run(c.env, 'INSERT OR REPLACE INTO rsvp(week_id,user_id,status,updated_at,guests) VALUES(?,?,?,?,?)', w.id, uid, status, at, guests);
    next.push({ user_id: uid, status, updated_at: at, guests });
    at0 = at;
  }
  await bump(c.env, g.id);
  const after = rsvpQueue(next, cap);
  // bekleme listesinden kontenjana yükselenlere haber ver
  const promoted = before.wait.filter((u) => u !== uid && after.in.includes(u));
  if (promoted.length) {
    bg(c, notify(c.env, g.id, 'waitlist', { title: '🎉 Yer açıldı — kadrodasın!', body: fmtTR(w.date) + ' maçında bekleme listesinden kadroya geçtin.', tag: 'waitlist-' + w.id }, { users: new Set(promoted) }));
  }
  const pos = after.wait.indexOf(uid);
  return json({ ok: true, waitlisted: pos >= 0, position: pos >= 0 ? pos + 1 : null, promoted: promoted.length, at: at0, guests });
}

/* ---------- puan oylaması ---------- */
const stepOk = (v) => Number.isFinite(v) && v >= 0 && v <= 10 && Math.abs(v * 2 - Math.round(v * 2)) < 1e-9;
async function publishedWeek(c) {
  const g = await getGroup(c.env);
  const w = await getWeek(c.env, g, needId(c.params.id));
  if (!w) fail(404, 'Hafta yok');
  if (!w.published) fail(409, 'Bu haftanın kadrosu henüz yayınlanmadı; puanlama yayından sonra açılır');
  const doc = jparse(w.published, {});
  return { g, w, doc, rateable: lineupPlayers(doc) };
}
async function ballotGet(c) {
  const { g, w, rateable } = await publishedWeek(c);
  const mine = {};
  for (const r of await all(c.env, 'SELECT player_id,value FROM ballots WHERE week_id=? AND rater_id=?', w.id, c.user.id)) if (rateable.includes(r.player_id)) mine[r.player_id] = r.value;
  const allowSelf = cleanSettings(g.settings).allowSelfRating;
  return json({ status: w.rating_status, rateable, mine, self_player_id: c.user.player_id || null, allow_self: allowSelf });
}
async function ballotPut(c) {
  const { g, w, rateable } = await publishedWeek(c);
  if (w.rating_status !== 'open') fail(409, 'Bu haftanın puanlaması kapandı');
  const ratings = c.body && c.body.ratings;
  if (!ratings || typeof ratings !== 'object') fail(400, 'Puanlar gerekli');
  const allowSelf = cleanSettings(g.settings).allowSelfRating;
  const ops = [];
  for (const [pid, v] of Object.entries(ratings)) {
    if (!rateable.includes(pid)) fail(400, 'Bu oyuncu bu haftanın kadrosunda değil');
    if (!allowSelf && c.user.player_id && pid === c.user.player_id) fail(400, 'Kendine puan veremezsin');
    if (v === null || v === '') ops.push(stmt(c.env, 'DELETE FROM ballots WHERE week_id=? AND rater_id=? AND player_id=?', w.id, c.user.id, pid));
    else {
      const n = Number(v);
      if (!stepOk(n)) fail(400, 'Puan 0-10 arasında ve 0,5 adımlarla olmalı');
      ops.push(stmt(c.env, 'INSERT OR REPLACE INTO ballots(week_id,rater_id,player_id,value,updated_at) VALUES(?,?,?,?,?)', w.id, c.user.id, pid, n, now()));
    }
  }
  if (ops.length) await c.env.DB.batch(ops);
  await bump(c.env, g.id);
  return json({ ok: true });
}
async function ratingsAdminGet(c) {
  const { w, rateable } = await publishedWeek(c);
  const rows = await all(
    c.env,
    'SELECT b.rater_id,b.player_id,b.value,u.display_name,u.username FROM ballots b JOIN users u ON u.id=b.rater_id WHERE b.week_id=?',
    w.id
  );
  const per = {};
  const raters = {};
  for (const r of rows) {
    if (!rateable.includes(r.player_id)) continue;
    (per[r.player_id] ||= []).push({ rater_id: r.rater_id, value: r.value });
    (raters[r.rater_id] ||= { id: r.rater_id, name: r.display_name || r.username, count: 0 }).count++;
  }
  const players = rateable.map((pid) => {
    const list = per[pid] || [];
    return { player_id: pid, n: list.length, avg: list.length ? list.reduce((s, x) => s + x.value, 0) / list.length : null, ballots: list };
  });
  const official = {};
  for (const r of await all(c.env, 'SELECT player_id,value,voters,overridden FROM official_ratings WHERE week_id=?', w.id)) official[r.player_id] = { value: r.value, voters: r.voters, overridden: !!r.overridden };
  return json({ status: w.rating_status, players, raters: Object.values(raters), official });
}
async function ratingsFinalize(c) {
  const { g, w, rateable } = await publishedWeek(c);
  const b = c.body || {};
  const exclude = new Set(Array.isArray(b.exclude) ? b.exclude.filter((x) => typeof x === 'string') : []);
  const overrides = b.overrides && typeof b.overrides === 'object' ? b.overrides : {};
  const rows = await all(c.env, 'SELECT rater_id,player_id,value FROM ballots WHERE week_id=?', w.id);
  const vals = {};
  for (const r of rows) if (rateable.includes(r.player_id) && !exclude.has(r.rater_id)) (vals[r.player_id] ||= []).push(r.value);
  const out = {};
  for (const [pid, list] of Object.entries(vals)) out[pid] = { value: Math.round((list.reduce((s, x) => s + x, 0) / list.length) * 10) / 10, voters: list.length, overridden: 0 };
  for (const [pid, v] of Object.entries(overrides)) {
    if (!rateable.includes(pid)) continue;
    const n = Number(v);
    if (v === null || v === '' || !Number.isFinite(n) || n < 0 || n > 10) continue;
    out[pid] = { value: Math.round(n * 10) / 10, voters: (out[pid] && out[pid].voters) || 0, overridden: 1 };
  }
  // Oy almamış ve bu kez düzeltilmemiş oyuncuda önceki yönetici puanı korunur: içe aktarılan (oysuz) geçmiş
  // puanlar "yeniden aç → kesinleştir" yapılınca kaybolmasın.
  for (const p of await all(c.env, 'SELECT player_id,value FROM official_ratings WHERE week_id=? AND overridden=1', w.id)) {
    if (!out[p.player_id] && rateable.includes(p.player_id)) out[p.player_id] = { value: p.value, voters: 0, overridden: 1 };
  }
  if (!Object.keys(out).length) fail(400, 'Kesinleştirilecek puan yok (kimse oy vermemiş)');
  const ops = [stmt(c.env, 'DELETE FROM official_ratings WHERE week_id=?', w.id)];
  for (const [pid, o] of Object.entries(out)) ops.push(stmt(c.env, 'INSERT INTO official_ratings(week_id,player_id,value,voters,overridden) VALUES(?,?,?,?,?)', w.id, pid, o.value, o.voters, o.overridden));
  ops.push(stmt(c.env, "UPDATE weeks SET rating_status='final',finalized_at=? WHERE id=?", now(), w.id));
  await c.env.DB.batch(ops);
  await bump(c.env, g.id);
  bg(c, notify(c.env, g.id, 'ratings', { title: '📊 Puanlar kesinleşti', body: fmtTR(w.date) + ' maçının puanları açıklandı.', tag: 'ratings-' + w.id }));
  audit(c, 'ratings.finalize', fmtTR(w.date), Object.keys(out).length + ' oyuncu' + (exclude.size ? ', ' + exclude.size + ' oy veren hariç' : ''));
  return json({ ok: true, official: out });
}
async function ratingsReopen(c) {
  const { g, w } = await publishedWeek(c);
  // Kesin puan satırları SİLİNMEZ (yalnızca durum açılır; 'final' olmayan haftanın puanı hiçbir yerde kullanılmaz).
  await run(c.env, "UPDATE weeks SET rating_status='open',finalized_at=NULL WHERE id=?", w.id);
  await bump(c.env, g.id);
  audit(c, 'ratings.reopen', fmtTR(w.date));
  return json({ ok: true });
}



/* ---------- haftanın oyuncusu (yönetici seçimi) ---------- */
async function motmPut(c) {
  const { g, w, rateable } = await publishedWeek(c);
  const pid = c.body && c.body.player_id;
  if (pid !== null && pid !== undefined && pid !== '') {
    if (!rateable.includes(needId(pid))) fail(400, 'Bu oyuncu bu haftanın kadrosunda değil');
    await run(c.env, 'UPDATE weeks SET motm=? WHERE id=?', pid, w.id);
  } else await run(c.env, 'UPDATE weeks SET motm=NULL WHERE id=?', w.id);
  await bump(c.env, g.id);
  const mp = pid ? await first(c.env, 'SELECT name FROM players WHERE id=?', pid) : null;
  audit(c, 'motm.set', fmtTR(w.date), mp ? mp.name : 'otomatiğe döndü');
  return json({ ok: true });
}

/* ---------- haftanın oyuncusu: üye oylaması (yönetici açar/kapatır) ---------- */
async function motmPoll(c) {
  const { g, w } = await publishedWeek(c);
  const action = c.body && c.body.action;
  const cur = w.motm_poll || 'off';
  if (action === 'open') {
    await run(c.env, "UPDATE weeks SET motm_poll='open' WHERE id=?", w.id);
    if (cur !== 'open') bg(c, notify(c.env, g.id, 'motmpoll', { title: '🏆 Haftanın oyuncusu oylaması açıldı', body: fmtTR(w.date) + ' maçının yıldızını seç.', tag: 'motmpoll-' + w.id }));
  } else if (action === 'close') {
    if (cur === 'off') fail(409, 'Oylama açık değil');
    await run(c.env, "UPDATE weeks SET motm_poll='closed' WHERE id=?", w.id);
  } else if (action === 'reset') {
    // oylamayı iptal et: oylar silinir, haftanın oyuncusu yeniden puandan/yönetici seçiminden gelir
    await c.env.DB.batch([stmt(c.env, "UPDATE weeks SET motm_poll='off' WHERE id=?", w.id), stmt(c.env, 'DELETE FROM motm_votes WHERE week_id=?', w.id)]);
  } else fail(400, 'Geçersiz işlem');
  await bump(c.env, g.id);
  audit(c, 'poll.' + action, fmtTR(w.date));
  return json({ ok: true, status: action === 'open' ? 'open' : action === 'close' ? 'closed' : 'off' });
}
async function motmVote(c) {
  const { g, w, rateable } = await publishedWeek(c);
  if ((w.motm_poll || 'off') !== 'open') fail(409, 'Oylama açık değil');
  const pid = c.body && c.body.player_id;
  if (pid === null || pid === undefined || pid === '') await run(c.env, 'DELETE FROM motm_votes WHERE week_id=? AND voter_id=?', w.id, c.user.id);
  else {
    if (!rateable.includes(needId(pid))) fail(400, 'Bu oyuncu bu haftanın kadrosunda değil');
    if (!cleanSettings(g.settings).allowSelfRating && c.user.player_id && pid === c.user.player_id) fail(400, 'Kendine oy veremezsin');
    await run(c.env, 'INSERT OR REPLACE INTO motm_votes(week_id,voter_id,player_id,updated_at) VALUES(?,?,?,?)', w.id, c.user.id, pid, now());
  }
  await bump(c.env, g.id);
  return json({ ok: true });
}

/* ---------- maç sonucu: skor, sayı (goals sütunu), asist ---------- */
const scoreStr = (v) => (v === null || v === undefined || v === '' ? '' : /^\d{1,3}$/.test(String(v).trim()) ? String(Number(String(v).trim())) : null);
async function resultPut(c) {
  const { g, w, rateable } = await publishedWeek(c);
  if (w.result_status === 'final' && c.user.role !== 'admin') fail(409, 'Sonuç yönetici tarafından onaylandı');
  const b = c.body || {};
  const ops = [];
  if (b.score !== undefined || b.note !== undefined) {
    const cur = jparse(w.result, {}) || {};
    const next = { a: cur.a || '', b: cur.b || '', note: cur.note || '' };
    if (b.score !== undefined) {
      const sc = b.score || {};
      const sa = scoreStr(sc.a), sb = scoreStr(sc.b);
      if (sa === null || sb === null) fail(400, 'Skor 0-999 arası sayı olmalı');
      next.a = sa;
      next.b = sb;
    }
    if (b.note !== undefined) next.note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : '';
    ops.push(stmt(c.env, 'UPDATE weeks SET result=? WHERE id=?', JSON.stringify(next), w.id));
  }
  if (b.stats && typeof b.stats === 'object') {
    for (const [pid, v] of Object.entries(b.stats)) {
      if (!rateable.includes(pid)) fail(400, 'Bu oyuncu bu haftanın kadrosunda değil');
      const goals = clampInt(v && v.goals, 0, 99, 0);
      const assists = clampInt(v && v.assists, 0, 99, 0);
      if (!goals && !assists) ops.push(stmt(c.env, 'DELETE FROM match_stats WHERE week_id=? AND player_id=?', w.id, pid));
      else ops.push(stmt(c.env, 'INSERT OR REPLACE INTO match_stats(week_id,player_id,goals,assists) VALUES(?,?,?,?)', w.id, pid, goals, assists));
    }
  }
  if (ops.length) await c.env.DB.batch(ops);
  await bump(c.env, g.id);
  return json({ ok: true });
}
async function resultFinalize(c) {
  const { g, w } = await publishedWeek(c);
  const r = jparse(w.result, null);
  if (!r || r.a === '' || r.b === '') fail(400, 'Önce skoru gir');
  await run(c.env, "UPDATE weeks SET result_status='final' WHERE id=?", w.id);
  await bump(c.env, g.id);
  audit(c, 'result.finalize', fmtTR(w.date), r.a + '-' + r.b);
  {
    const T = cleanSettings(g.settings).teams;
    bg(c, notify(c.env, g.id, 'result', { title: '🏀 Maç sonucu', body: `${T[0].name} ${r.a} – ${r.b} ${T[1].name}`, tag: 'result-' + w.id }));
  }
  return json({ ok: true });
}
async function resultReopen(c) {
  const { g, w } = await publishedWeek(c);
  await run(c.env, "UPDATE weeks SET result_status='open' WHERE id=?", w.id);
  await bump(c.env, g.id);
  audit(c, 'result.reopen', fmtTR(w.date));
  return json({ ok: true });
}

/* ---------- bildirim abonelikleri ---------- */
async function pushKey(c) {
  return json({ enabled: pushEnabled(c.env), key: pushEnabled(c.env) ? c.env.VAPID_PUBLIC : null });
}
async function pushSubscribe(c) {
  if (!pushEnabled(c.env)) fail(503, 'Bildirimler sunucuda henüz etkinleştirilmedi');
  const g = await getGroup(c.env);
  const sub = cleanSub(c.body && c.body.subscription);
  if (!sub) fail(400, 'Geçersiz bildirim aboneliği');
  const prefs = cleanPrefs(c.body && c.body.prefs);
  const n = await first(c.env, 'SELECT COUNT(*) AS n FROM push_subs WHERE user_id=?', c.user.id);
  const ex = await first(c.env, 'SELECT id,user_id FROM push_subs WHERE endpoint=?', sub.endpoint);
  if (!ex && n.n >= 8) fail(409, 'Bu hesap için çok fazla cihaz kayıtlı');
  if (ex) await run(c.env, 'UPDATE push_subs SET user_id=?,group_id=?,p256dh=?,auth=?,prefs=? WHERE id=?', c.user.id, g.id, sub.p256dh, sub.auth, JSON.stringify(prefs), ex.id);
  else await run(c.env, 'INSERT INTO push_subs(id,group_id,user_id,endpoint,p256dh,auth,prefs,created_at) VALUES(?,?,?,?,?,?,?,?)', newId(), g.id, c.user.id, sub.endpoint, sub.p256dh, sub.auth, JSON.stringify(prefs), now());
  return json({ ok: true, prefs });
}
async function pushStatus(c) {
  const ep = c.url.searchParams.get('endpoint') || '';
  const r = ep ? await first(c.env, 'SELECT prefs FROM push_subs WHERE endpoint=? AND user_id=?', ep, c.user.id) : null;
  return json({ subscribed: !!r, prefs: r ? cleanPrefs(jparse(r.prefs, {})) : null });
}
async function pushUnsubscribe(c) {
  const ep = String((c.body && c.body.endpoint) || '');
  await run(c.env, 'DELETE FROM push_subs WHERE endpoint=? AND user_id=?', ep, c.user.id);
  return json({ ok: true });
}
async function pushTest(c) {
  if (!pushEnabled(c.env)) fail(503, 'Bildirimler sunucuda henüz etkinleştirilmedi');
  const g = await getGroup(c.env);
  const r = await notify(c.env, g.id, 'test', { title: '🔔 Deneme bildirimi', body: 'Bildirimler bu cihazda çalışıyor.', tag: 'test' }, { users: new Set([c.user.id]) });
  return json({ ok: true, sent: r.sent });
}

/* ---------- eski veriyi içe aktarma (yönetici) ---------- */
async function importH(c) {
  const g = await getGroup(c.env);
  const b = c.body || {};
  if (!Array.isArray(b.players) || !Array.isArray(b.weeks)) fail(400, 'Geçersiz yedek');
  if (b.players.length > 500 || b.weeks.length > 1000) fail(413, 'Yedek çok büyük');
  const idmap = {};
  const mapId = (id) => (typeof id === 'string' && ID_RE.test(id) ? id : null);
  const ops = [];
  let np = 0, nw = 0, more = false;
  // Ücretsiz planda istek başına 50 D1 sorgusu sınırı var: satır başına sorgu yapma, kimlikleri baştan topla
  // ve tek istekte en çok IMPORT_OPS yazma yap. Kalanı için { more: true } döner; istemci aynı dosyayı yeniden gönderir
  // (var olan kayıtlar atlandığı için güvenlidir).
  const IMPORT_OPS = 2400;
  const allP = await all(c.env, 'SELECT id,group_id FROM players');
  const known = new Set(allP.filter((r) => r.group_id === g.id).map((r) => r.id));
  const foreignP = new Set(allP.filter((r) => r.group_id !== g.id).map((r) => r.id));
  for (const p of b.players) {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
    let id = mapId(p.id) || newId();
    if (known.has(id)) {
      idmap[p.id] = id; // aynı kimlik zaten var: dokunma
      continue;
    }
    if (foreignP.has(id)) id = newId();
    idmap[p.id] = id;
    known.add(id);
    const num = p.num == null || p.num === '' ? null : String(p.num).slice(0, 4);
    const pos = Array.isArray(p.pos) ? [...new Set(p.pos.filter((x) => typeof x === 'string' && x.length === 1 && 'GFC'.includes(x)))] : [];
    const base = p.base == null || p.base === '' ? null : clampNum(p.base, 0, 10, null);
    const photo = typeof p.photo === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.photo) && p.photo.length <= 250000 ? p.photo : null;
    // v2 yedeğindeki profil alanları (v1 dosyasında yoktur)
    const nick = typeof p.nick === 'string' && p.nick.trim() ? p.nick.trim().slice(0, 30) : null;
    const foot = ['R', 'L', 'B'].includes(p.foot) ? p.foot : null;
    const hn = Number(p.height);
    const height = Number.isFinite(hn) && hn >= 120 && hn <= 230 ? Math.round(hn) : null;
    const bio = typeof p.bio === 'string' && p.bio.trim() ? p.bio.trim().slice(0, 200) : null;
    ops.push(stmt(c.env, 'INSERT INTO players(id,group_id,name,num,pos,base,active,nick,foot,height,bio,guest,photo,photo_v,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, g.id, p.name.trim().slice(0, 60), num, JSON.stringify(pos), base, p.active === false ? 0 : 1, nick, foot, height, bio, p.guest === true ? 1 : 0, photo, photo ? 1 : 0, now()));
    np++;
  }
  const remap = (x) => (typeof x === 'string' && idmap[x] ? idmap[x] : null);
  const allW = await all(c.env, 'SELECT id,group_id FROM weeks');
  const takenWeeks = new Set(allW.filter((r) => r.group_id === g.id).map((r) => r.id));
  const foreignW = new Set(allW.filter((r) => r.group_id !== g.id).map((r) => r.id));
  for (const w of b.weeks) {
    if (!w || !validDate(w.date)) continue;
    let id = mapId(w.id) || newId();
    if (takenWeeks.has(id)) continue;
    if (ops.length >= IMPORT_OPS) {
      more = true;
      break;
    }
    if (takenWeeks.size >= MAX_WEEKS) break;
    if (foreignW.has(id)) id = newId();
    takenWeeks.add(id);
    const slots = w.slots || {};
    const raw = {
      cfg: w.cfg,
      attendees: (Array.isArray(w.attendees) ? w.attendees : []).map(remap).filter(Boolean),
      slots: { A: (Array.isArray(slots.A) ? slots.A : []).map(remap), B: (Array.isArray(slots.B) ? slots.B : []).map(remap) },
      custom: w.custom,
      score: w.score,
      note: w.note,
    };
    const doc = JSON.stringify(cleanDraft(raw));
    // v1 (bilgisayar sürümü): her hafta yayında sayılır. v2 (tam yedek): taslak ve yayınlanan kadro ayrı ayrı gelir;
    // yayınlanmamış hafta taslak olarak geri yüklenir.
    const v2 = b.v === 2;
    const remapDoc = (d) =>
      d && typeof d === 'object'
        ? JSON.stringify(cleanDraft({ ...d, attendees: (Array.isArray(d.attendees) ? d.attendees : []).map(remap).filter(Boolean), slots: { A: (Array.isArray(d.slots && d.slots.A) ? d.slots.A : []).map(remap), B: (Array.isArray(d.slots && d.slots.B) ? d.slots.B : []).map(remap) } }))
        : null;
    const pubDoc = v2 ? remapDoc(w.published) : doc;
    const draftDoc = v2 ? remapDoc(w.draft) || pubDoc || doc : doc;
    const lineup = pubDoc ? lineupPlayers(JSON.parse(pubDoc)) : [];
    const ratings = [];
    if (pubDoc && (!v2 || w.rating_status === 'final')) {
      const voters = v2 && w.rating_voters && typeof w.rating_voters === 'object' ? w.rating_voters : {};
      for (const [pid, v] of Object.entries(w.ratings && typeof w.ratings === 'object' ? w.ratings : {})) {
        const np2 = remap(pid);
        const n = Number(v);
        if (np2 && Number.isFinite(n) && n >= 0 && n <= 10) ratings.push([np2, Math.round(n * 10) / 10, clampInt(voters[pid], 0, 999, 0)]);
      }
    }
    let result = null, resFinal = false;
    if (v2) {
      const r = w.result && typeof w.result === 'object' ? w.result : null;
      const sa = r ? scoreStr(r.a) : '', sb = r ? scoreStr(r.b) : '';
      const note = r && typeof r.note === 'string' ? r.note.trim().slice(0, 300) : '';
      if (pubDoc && sa !== null && sb !== null && (sa !== '' || sb !== '' || note)) {
        result = JSON.stringify({ a: sa, b: sb, note });
        resFinal = w.result_status === 'final' && sa !== '' && sb !== '';
      }
    } else {
      const dd = JSON.parse(doc);
      const hasScore = dd.score.a !== '' && dd.score.b !== '';
      result = hasScore || dd.note ? JSON.stringify({ a: dd.score.a, b: dd.score.b, note: dd.note }) : null;
      resFinal = hasScore;
    }
    const motm = v2 && remap(w.motm) && lineup.includes(remap(w.motm)) ? remap(w.motm) : null;
    ops.push(
      stmt(
        c.env,
        'INSERT INTO weeks(id,group_id,date,created_at,draft,draft_rev,status,published,published_at,published_by,rating_status,finalized_at,result,result_status,motm,updated_by,updated_at) VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?)',
        id, g.id, w.date, now() + nw, draftDoc, pubDoc && draftDoc === pubDoc ? 'published' : 'editing', pubDoc, pubDoc ? now() : null, pubDoc ? c.user.id : null,
        !pubDoc ? 'none' : ratings.length ? 'final' : 'open', ratings.length ? now() : null, result, resFinal ? 'final' : 'open', motm, c.user.id, now()
      )
    );
    for (const [pid, v, vt] of ratings) ops.push(stmt(c.env, 'INSERT INTO official_ratings(week_id,player_id,value,voters,overridden) VALUES(?,?,?,?,1)', id, pid, v, vt));
    if (v2 && pubDoc && w.stats && typeof w.stats === 'object') {
      for (const [pid, s] of Object.entries(w.stats)) {
        const np2 = remap(pid);
        const goals = clampInt(s && s.g, 0, 99, 0), assists = clampInt(s && s.a, 0, 99, 0);
        if (np2 && lineup.includes(np2) && (goals || assists)) ops.push(stmt(c.env, 'INSERT OR REPLACE INTO match_stats(week_id,player_id,goals,assists) VALUES(?,?,?,?)', id, np2, goals, assists));
      }
    }
    nw++;
  }
  if (b.settings && typeof b.settings === 'object') {
    const cur = cleanSettings(g.settings);
    const incoming = b.settings;
    const merged = cleanSettings({ ...cur, ...incoming, teams: incoming.teams || cur.teams, publicStyle: cur.publicStyle, allowSelfRating: cur.allowSelfRating });
    ops.push(stmt(c.env, 'UPDATE groups SET settings=? WHERE id=?', JSON.stringify(merged), g.id));
  }
  for (let i = 0; i < ops.length; i += 80) await c.env.DB.batch(ops.slice(i, i + 80));
  await bump(c.env, g.id);
  if (np || nw) audit(c, 'import', '', np + ' oyuncu, ' + nw + ' hafta');
  return json({ ok: true, players: np, weeks: nw, more });
}

/* ---------- tam yedek (yönetici) ---------- */
// v2 biçimi. Eski (v1) alanları da taşır (attendees/cfg/slots/score/note/ratings), böylece dosya eski içe aktarmayla da okunur.
// Şifre özetleri, oturumlar, ham oylar, anket cevapları ve bildirim abonelikleri yedeğe GİRMEZ.
const EXPORT_PHOTO_BUDGET = 1_400_000; // içe aktarma gövde sınırı 2 MB
async function exportH(c) {
  const g = await getGroup(c.env);
  const withPhotos = c.url.searchParams.get('photos') === '1';
  const prow = await all(c.env, 'SELECT id,name,num,pos,base,active,nick,foot,height,bio,guest,COALESCE(LENGTH(photo),0) AS plen FROM players WHERE group_id=? ORDER BY name', g.id);
  const photos = {};
  let skipped = 0;
  if (withPhotos) {
    let budget = EXPORT_PHOTO_BUDGET;
    const pick = [];
    for (const p of prow.filter((x) => x.plen > 0).sort((x, y) => x.plen - y.plen)) {
      if (p.plen <= budget && pick.length < 90) {
        pick.push(p.id);
        budget -= p.plen;
      } else skipped++;
    }
    if (pick.length) for (const r of await all(c.env, `SELECT id,photo FROM players WHERE id IN (${pick.map(() => '?').join(',')})`, ...pick)) photos[r.id] = r.photo;
  }
  const players = prow.map((p) => ({ id: p.id, name: p.name, num: p.num, pos: jparse(p.pos, []), base: p.base, active: !!p.active, nick: p.nick || '', foot: p.foot || '', height: p.height || null, bio: p.bio || '', guest: !!p.guest, ...(photos[p.id] ? { photo: photos[p.id] } : {}) }));
  const off = {}, st = {}, vt = {};
  for (const o of await all(c.env, 'SELECT o.week_id,o.player_id,o.value,o.voters FROM official_ratings o JOIN weeks w ON w.id=o.week_id WHERE w.group_id=?', g.id)) (off[o.week_id] ||= {})[o.player_id] = { value: o.value, voters: o.voters };
  for (const m of await all(c.env, 'SELECT m.week_id,m.player_id,m.goals,m.assists FROM match_stats m JOIN weeks w ON w.id=m.week_id WHERE w.group_id=?', g.id)) (st[m.week_id] ||= {})[m.player_id] = { g: m.goals, a: m.assists };
  for (const v of await all(c.env, "SELECT v.week_id,v.player_id,COUNT(*) AS n FROM motm_votes v JOIN weeks w ON w.id=v.week_id WHERE w.group_id=? AND w.motm_poll='closed' GROUP BY v.week_id,v.player_id", g.id)) (vt[v.week_id] ||= {})[v.player_id] = v.n;
  const weeks = (await all(c.env, 'SELECT * FROM weeks WHERE group_id=? ORDER BY date,created_at', g.id)).map((w) => {
    const draft = jparse(w.draft, {}), published = w.published ? jparse(w.published, null) : null;
    const doc = published || draft;
    const res = w.result ? jparse(w.result, null) : null;
    const fin = w.rating_status === 'final';
    const ratings = {}, voters = {};
    if (fin) for (const [pid, o] of Object.entries(off[w.id] || {})) { ratings[pid] = o.value; voters[pid] = o.voters; }
    // kapanmış oylamanın birincisi yedeğe "seçilmiş" olarak yazılır (oylar yedeklenmediği için sonuç korunur)
    const mt = computeMotm(w, fin ? off[w.id] : {}, st[w.id], vt[w.id]);
    return {
      id: w.id, date: w.date,
      attendees: doc.attendees || [], cfg: doc.cfg, slots: doc.slots, custom: doc.custom, score: res ? { a: res.a || '', b: res.b || '' } : { a: '', b: '' }, note: res ? res.note || '' : '', ratings,
      draft, published, status: w.status, result: res, result_status: w.result_status || 'open', rating_status: w.rating_status, rating_voters: voters, stats: published ? st[w.id] || {} : {}, motm: mt && !mt.auto ? mt.player_id : null,
    };
  });
  const users = (await all(c.env, 'SELECT username,display_name,role,player_id,active FROM users WHERE group_id=? ORDER BY username_lc', g.id)).map((u) => ({ username: u.username, display_name: u.display_name, role: u.role, player_id: u.player_id || null, active: !!u.active }));
  audit(c, 'export', '', players.length + ' oyuncu, ' + weeks.length + ' hafta' + (withPhotos ? ', fotoğraflı' : ''));
  return json({ v: 2, app: 'basketbol-planlayici', exported_at: new Date().toISOString(), group: { name: g.name }, settings: cleanSettings(g.settings), players, weeks, users, photos_included: Object.keys(photos).length, photos_skipped: skipped });
}

/* ---------- herkese açık görünüm ---------- */
// Giriş gerektirmeyen uçlar herkesçe (ve botlarca) çağrılabilir. Her çağrıda tüm sezonu D1'den okumamak için yanıt,
// grup "rev" sayacı değişene kadar Worker örneğinin belleğinde tutulur: isabet = 1 küçük sorgu.
const pubMemo = new WeakMap();
async function memoPublic(c, key, build) {
  const head = await first(c.env, 'SELECT id,rev FROM groups WHERE slug=?', c.env.GROUP_SLUG || 'default');
  if (!head) fail(500, 'Grup bulunamadı: schema.sql çalıştırıldı mı?');
  let m = pubMemo.get(c.env.DB);
  if (!m || m.rev !== head.rev) pubMemo.set(c.env.DB, (m = { rev: head.rev, map: new Map() }));
  let body = m.map.get(key);
  if (body === undefined) {
    body = JSON.stringify(await build());
    if (m.map.size >= 40) m.map.clear();
    m.map.set(key, body);
  }
  return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
const publicH = (c) => {
  const wk = c.url.searchParams.get('week');
  const wanted = wk && ID_RE.test(wk) ? wk : null;
  return memoPublic(c, 'w:' + (wanted || ''), () => publicData(c, wanted));
};
const publicSeasonH = (c) => memoPublic(c, 'season', () => publicSeasonData(c));

async function publicData(c, wanted) {
  const g = await getGroup(c.env);
  const s = cleanSettings(g.settings);
  const rows = await all(c.env, 'SELECT id,date,published,published_at,result,result_status,rating_status,motm,motm_poll FROM weeks WHERE group_id=? AND published IS NOT NULL ORDER BY date DESC,created_at DESC', g.id);
  const finalRes = (r) => (r.result_status === 'final' ? jparse(r.result, null) : null);
  const list = rows.map((r) => {
    const fr = finalRes(r);
    return { id: r.id, date: r.date, score: fr ? { a: fr.a, b: fr.b } : { a: '', b: '' } };
  });
  const chosen = (wanted && rows.find((r) => r.id === wanted)) || rows[0] || null;
  const base = { group: { name: g.name, settings: { teams: s.teams, title: s.title, publicStyle: s.publicStyle, match: s.match } }, weeks: list };
  if (!chosen) return { ...base, week: null, players: {} };
  const doc = jparse(chosen.published, {});
  const fr = finalRes(chosen);
  doc.score = fr ? { a: fr.a, b: fr.b } : { a: '', b: '' };
  delete doc.note; // taslak notu iç bilgidir; herkese açık sayfaya yalnızca yöneticinin onayladığı sonuç notu (fr.note) gider
  // seçilen hafta + ondan önceki en çok 4 hafta için puan ve sayı/asist: hafta başına değil, toplam 2 sorgu
  const older = rows.filter((r) => r.date < chosen.date || (r.date === chosen.date && r.id !== chosen.id && rows.indexOf(r) > rows.indexOf(chosen))).slice(0, 4);
  const wids = [chosen, ...older].map((r) => r.id);
  const ph = wids.map(() => '?').join(',');
  const off = {}, st = {};
  for (const o of await all(c.env, `SELECT week_id,player_id,value,voters FROM official_ratings WHERE week_id IN (${ph})`, ...wids)) (off[o.week_id] ||= {})[o.player_id] = { value: o.value, voters: o.voters };
  for (const m of await all(c.env, `SELECT week_id,player_id,goals,assists FROM match_stats WHERE week_id IN (${ph})`, ...wids)) (st[m.week_id] ||= {})[m.player_id] = { g: m.goals, a: m.assists };
  // kapanmış oylamaların sonucu: yalnızca kazanan dışarı gider (oy dağılımı ve kimin kime oy verdiği gitmez)
  const vt = {};
  if ([chosen, ...older].some((r) => r.motm_poll === 'closed')) {
    for (const v of await all(c.env, `SELECT week_id,player_id,COUNT(*) AS n FROM motm_votes WHERE week_id IN (${ph}) GROUP BY week_id,player_id`, ...wids)) (vt[v.week_id] ||= {})[v.player_id] = v.n;
  }
  const pub = (m) => (m ? { player_id: m.player_id, auto: m.auto, value: m.value, ...(m.poll ? { poll: true } : {}) } : null);
  const motmOf = (row) => pub(computeMotm(row, row.rating_status === 'final' ? off[row.id] : {}, st[row.id], vt[row.id]));
  const stats = fr ? st[chosen.id] || {} : {};
  const motm = motmOf(chosen);
  let prevMotm = null;
  for (const r of older) {
    const m = motmOf(r);
    if (m) {
      prevMotm = { ...m, week_id: r.id, date: r.date };
      break;
    }
  }
  const ids = new Set(lineupPlayers(doc));
  for (const m of [motm, prevMotm]) if (m) ids.add(m.player_id);
  const players = {};
  // "IN (?,?,…)" yerine grubun oyuncularını okuyup süz: D1'de sorgu başına en çok 100 parametre bağlanabilir
  for (const p of await all(c.env, 'SELECT id,name,num,pos,(photo IS NOT NULL) AS has_photo,photo_v FROM players WHERE group_id=?', g.id)) {
    if (ids.has(p.id)) players[p.id] = { id: p.id, name: p.name, num: p.num, pos: jparse(p.pos, []), photo: p.has_photo ? `/api/photo/${p.id}?v=${p.photo_v}` : null };
  }
  return { ...base, week: { id: chosen.id, date: chosen.date, doc, published_at: chosen.published_at, result: fr, stats, motm, prev_motm: prevMotm }, players };
}


/* herkese açık sezon verisi: puanlar HARİÇ (yalnızca maç sayısı, sonuç, sayı/asist, haftanın oyuncusu) */
async function publicSeasonData(c) {
  const g = await getGroup(c.env);
  const rows = await all(c.env, 'SELECT id,date,published,result,result_status,rating_status,motm,motm_poll FROM weeks WHERE group_id=? AND published IS NOT NULL ORDER BY date,created_at', g.id);
  const off = {};
  for (const o of await all(c.env, 'SELECT o.week_id,o.player_id,o.value,o.voters FROM official_ratings o JOIN weeks w ON w.id=o.week_id WHERE w.group_id=?', g.id)) (off[o.week_id] ||= {})[o.player_id] = { value: o.value, voters: o.voters };
  const st = {};
  for (const m of await all(c.env, 'SELECT m.week_id,m.player_id,m.goals,m.assists FROM match_stats m JOIN weeks w ON w.id=m.week_id WHERE w.group_id=?', g.id)) (st[m.week_id] ||= {})[m.player_id] = { g: m.goals, a: m.assists };
  const vt = {};
  if (rows.some((r) => r.motm_poll === 'closed')) {
    for (const v of await all(c.env, 'SELECT v.week_id,v.player_id,COUNT(*) AS n FROM motm_votes v JOIN weeks w ON w.id=v.week_id WHERE w.group_id=? GROUP BY v.week_id,v.player_id', g.id)) (vt[v.week_id] ||= {})[v.player_id] = v.n;
  }
  const used = new Set();
  const weeks = rows.map((r) => {
    const doc = jparse(r.published, {});
    lineupPlayers(doc).forEach((id) => used.add(id));
    const fin = r.result_status === 'final';
    const res = fin ? jparse(r.result, {}) : {};
    const mt = computeMotm(r, r.rating_status === 'final' ? off[r.id] : {}, st[r.id], vt[r.id]);
    if (mt) used.add(mt.player_id);
    return { id: r.id, date: r.date, doc: { cfg: doc.cfg, slots: doc.slots, attendees: doc.attendees }, score: fin ? { a: res.a, b: res.b } : { a: '', b: '' }, final: fin, ratings: {}, stats: fin ? st[r.id] || {} : {}, motm: mt ? mt.player_id : null };
  });
  const players = [];
  // 100'den fazla farklı oyuncu (misafirlerle kolayca olur) "IN" listesinde D1'in 100 parametre sınırını aşardı
  for (const p of await all(c.env, 'SELECT id,name,num FROM players WHERE group_id=?', g.id)) if (used.has(p.id)) players.push({ id: p.id, name: p.name, num: p.num });
  return { group: { name: g.name }, players, weeks };
}

/* ---------- yönlendirme ---------- */
const routes = [];
const R = (method, path, level, handler) =>
  routes.push({ method, path, re: new RegExp('^' + path.replace(/:([a-z]+)/g, '(?<$1>[^/]+)') + '$'), level, handler });

R('GET', '/api/me', 'public', meH);
R('POST', '/api/login', 'public', loginH);
R('POST', '/api/logout', 'public', logoutH);
R('POST', '/api/me/password', 'user', changeOwnPassword);
R('POST', '/api/me/claim', 'user', claimPost);
R('DELETE', '/api/me/claim', 'user', claimDelete);
R('POST', '/api/claims/:id/approve', 'admin', (c) => claimDecide(c, true));
R('POST', '/api/claims/:id/reject', 'admin', (c) => claimDecide(c, false));
R('GET', '/api/public', 'public', publicH);
R('GET', '/api/public/season', 'public', publicSeasonH);
R('GET', '/api/photo/:id', 'public', photoGet);

R('GET', '/api/state', 'user', stateH);
R('GET', '/api/rev', 'user', revH);
R('PUT', '/api/settings', 'admin', settingsPut);

R('GET', '/api/users', 'admin', usersList);
R('POST', '/api/users', 'admin', usersCreate);
R('PATCH', '/api/users/:id', 'admin', usersPatch);
R('DELETE', '/api/users/:id', 'admin', usersDelete);
R('GET', '/api/audit', 'admin', auditList);

R('PUT', '/api/players/:id', 'user', playerPut);
R('DELETE', '/api/players/:id', 'admin', playerDelete);
R('PUT', '/api/players/:id/photo', 'user', photoPut);
R('DELETE', '/api/players/:id/photo', 'user', photoDelete);

R('PUT', '/api/weeks/:id/draft', 'user', weekDraftPut);
R('POST', '/api/weeks/:id/submit', 'user', weekSubmit);
R('POST', '/api/weeks/:id/withdraw', 'user', weekWithdraw);
R('POST', '/api/weeks/:id/approve', 'admin', weekApprove);
R('POST', '/api/weeks/:id/reject', 'admin', weekReject);
R('DELETE', '/api/weeks/:id', 'admin', weekDelete);

R('PUT', '/api/weeks/:id/rsvp', 'user', rsvpPut);
R('GET', '/api/weeks/:id/ballot', 'user', ballotGet);
R('PUT', '/api/weeks/:id/ballot', 'user', ballotPut);
R('GET', '/api/weeks/:id/ratings', 'admin', ratingsAdminGet);
R('POST', '/api/import', 'admin', importH);
R('GET', '/api/export', 'admin', exportH);
R('GET', '/api/push/key', 'user', pushKey);
R('POST', '/api/push/subscribe', 'user', pushSubscribe);
R('GET', '/api/push/status', 'user', pushStatus);
R('POST', '/api/push/unsubscribe', 'user', pushUnsubscribe);
R('POST', '/api/push/test', 'user', pushTest);
R('PUT', '/api/weeks/:id/result', 'user', resultPut);
R('POST', '/api/weeks/:id/result/finalize', 'admin', resultFinalize);
R('POST', '/api/weeks/:id/result/reopen', 'admin', resultReopen);
R('PUT', '/api/weeks/:id/motm', 'admin', motmPut);
R('POST', '/api/weeks/:id/motm-poll', 'admin', motmPoll);
R('PUT', '/api/weeks/:id/motm-vote', 'user', motmVote);
R('POST', '/api/weeks/:id/ratings/finalize', 'admin', ratingsFinalize);
R('POST', '/api/weeks/:id/ratings/reopen', 'admin', ratingsReopen);

/** Yetki matrisi testi için: [{method, path, level}] */
export const ROUTES = routes.map((r) => ({ method: r.method, path: r.path, level: r.level }));

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return null;
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY * 2) fail(413, 'İstek çok büyük'); // okumadan reddet (UTF-8 bayt ≥ karakter)
  const txt = await request.text();
  if (txt.length > MAX_BODY) fail(413, 'İstek çok büyük');
  if (!txt) return {};
  try {
    return JSON.parse(txt);
  } catch {
    return fail(400, 'Geçersiz JSON');
  }
}

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  try {
    await ensureSchema(env);
    const route = routes.find((r) => r.method === request.method && r.re.test(url.pathname));
    if (!route) {
      if (routes.some((r) => r.re.test(url.pathname))) fail(405, 'Yöntem desteklenmiyor');
      fail(404, 'Bulunamadı');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      if (request.headers.get('x-hs') !== '1') fail(403, 'Geçersiz istek');
      const o = request.headers.get('origin');
      if (o && o !== url.origin) fail(403, 'Geçersiz kaynak');
    }
    const c = { request, env, url, params: { ...url.pathname.match(route.re).groups }, body: await readBody(request), user: null, ctx };
    if (route.level !== 'public') {
      c.user = await authUser(c);
      if (!c.user) fail(401, 'Giriş gerekli');
      if (route.level === 'admin' && c.user.role !== 'admin') fail(403, 'Bu işlem için yönetici yetkisi gerekli');
      // son etkinlik: en çok saatte bir yazma (yoklama istekleri D1 yazma kotasını tüketmesin)
      if (!c.user.last_seen || now() - c.user.last_seen > SEEN_EVERY) {
        try {
          await run(env, 'UPDATE users SET last_seen=? WHERE id=?', now(), c.user.id);
        } catch {}
      }
    }
    const res = await route.handler(c);
    if (c.audit && res.ok) {
      const who = c.audit.user || c.user;
      try {
        await run(env, 'INSERT INTO audit_log(group_id,at,user_id,actor,action,target,detail) VALUES(?,?,?,?,?,?,?)', who.group_id, now(), who.id, who.display_name || who.username, c.audit.action, c.audit.target, c.audit.detail);
      } catch (e) {
        console.error('denetim', e);
      }
    }
    if (request.method !== 'GET' && res.ok && c.user) {
      try {
        const rv = await first(env, 'SELECT rev FROM groups WHERE slug=?', env.GROUP_SLUG || 'default');
        if (rv) res.headers.set('x-rev', String(rv.rev));
      } catch {}
    }
    return res;
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
    console.error(e);
    return json({ error: 'Sunucu hatası' }, 500);
  }
}
