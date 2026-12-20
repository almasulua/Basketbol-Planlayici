// Bildirimler: abonelik doğrulama, gruba gönderim ve zamanlanmış hatırlatmalar (Cron Trigger).
import { sendPush } from './push.js';
import { ensureSchema } from './migrate.js';

export const KINDS = ['lineup', 'ratings', 'result', 'remind', 'waitlist', 'motmpoll'];
const PUSH_HOST_RE = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)$/;
const B64U_RE = /^[A-Za-z0-9_-]{8,200}$/;
const MAX_SENDS = 40;

export const pushEnabled = (env) => !!(env.VAPID_PUBLIC && env.VAPID_PRIVATE);

export function cleanPrefs(p) {
  p = p && typeof p === 'object' ? p : {};
  const o = {};
  for (const k of KINDS) o[k] = p[k] !== false;
  return o;
}
export function cleanSub(s) {
  s = s && typeof s === 'object' ? s : {};
  let u;
  try {
    u = new URL(String(s.endpoint));
  } catch {
    return null;
  }
  const k = s.keys || {};
  if (u.protocol !== 'https:' || u.href.length > 600 || !PUSH_HOST_RE.test(u.hostname)) return null;
  if (!B64U_RE.test(String(k.p256dh || '')) || !B64U_RE.test(String(k.auth || ''))) return null;
  return { endpoint: u.href, p256dh: k.p256dh, auth: k.auth };
}

const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];

/** Gruptaki (isteğe bağlı olarak belirli kullanıcılardaki) abonelere gönderir; ölü abonelikleri siler. */
export async function notify(env, groupId, kind, payload, opt = {}) {
  if (!pushEnabled(env)) return { sent: 0 };
  // yalnızca etkin kullanıcıların abonelikleri (devre dışı bırakılan üyeye bildirim gitmez)
  let subs = await all(env, 'SELECT s.* FROM push_subs s JOIN users u ON u.id=s.user_id WHERE s.group_id=? AND u.active=1', groupId);
  subs = subs.filter((s) => {
    try {
      if ((JSON.parse(s.prefs || '{}') || {})[kind] === false) return false;
    } catch {}
    if (opt.users && !opt.users.has(s.user_id)) return false;
    return true;
  });
  // Ücretsiz planda istek başına 50 alt istek (fetch) sınırı var; aşılırsa bütün istek hata verir.
  if (subs.length > MAX_SENDS) {
    console.error('bildirim: ' + subs.length + ' abonelikten yalnızca ' + MAX_SENDS + ' tanesine gönderildi (alt istek sınırı)');
    subs = subs.slice(0, MAX_SENDS);
  }
  let sent = 0;
  const dead = [];
  await Promise.all(
    subs.map(async (s) => {
      const r = await sendPush(env, s, { url: '/app.html', ...payload, kind }, { fetch: opt.fetch });
      if (r === 'ok') sent++;
      else if (r === 'gone') dead.push(s.id);
    })
  );
  if (dead.length) await env.DB.batch(dead.map((id) => env.DB.prepare('DELETE FROM push_subs WHERE id=?').bind(id)));
  return { sent, dead: dead.length };
}

/** İstanbul (UTC+3) saatiyle "YYYY-MM-DD" + "HH:MM" -> epoch ms */
export const istanbulMs = (date, hhmm) => {
  const [y, m, d] = date.split('-').map(Number),
    [H, M] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, H - 3, M);
};

/** Cron: her saat çalışır. Anket hatırlatması (maça ~24 saat kala, cevap vermeyenlere) ve maç günü hatırlatması (≈3 saat kala, gelenlere). */
export async function runReminders(env, nowMs = Date.now(), opt = {}) {
  await ensureSchema(env);
  if (!pushEnabled(env)) return { skipped: 'push kapalı' };
  const g = await env.DB.prepare('SELECT * FROM groups WHERE slug=?').bind(env.GROUP_SLUG || 'default').first();
  if (!g) return { skipped: 'grup yok' };
  let settings = {};
  try {
    settings = JSON.parse(g.settings || '{}');
  } catch {}
  const m = settings.match || {};
  const start = /^\d\d:\d\d$/.test(m.start) ? m.start : '19:00';
  const venue = m.venue || 'Spor salonu';
  const weeks = await all(env, 'SELECT id,date FROM weeks WHERE group_id=? AND date>=? ORDER BY date LIMIT 3', g.id, new Date(nowMs + 3 * 3600e3 - 86400e3).toISOString().slice(0, 10));
  const out = { poll: 0, day: 0 };
  for (const w of weeks) {
    const hrs = (istanbulMs(w.date, start) - nowMs) / 3600e3;
    const kind = hrs > 20 && hrs <= 24 ? 'poll' : hrs > 0 && hrs <= 3.5 ? 'day' : null;
    if (!kind) continue;
    const users = await all(env, 'SELECT u.id,r.status FROM users u LEFT JOIN rsvp r ON r.week_id=? AND r.user_id=u.id WHERE u.group_id=? AND u.active=1', w.id, g.id);
    const want = new Set(users.filter((u) => (kind === 'poll' ? !u.status : u.status === 'yes' || u.status === 'maybe')).map((u) => u.id));
    // "gönderildi" işaretleri tek batch'te (kullanıcı başına ayrı sorgu, 50 sorgu sınırını 20 üyede bile zorlar)
    const list = [...want];
    if (list.length) {
      const res = await env.DB.batch(list.map((uid) => env.DB.prepare('INSERT OR IGNORE INTO push_sent(key,sent_at) VALUES(?,?)').bind(`${kind}:${w.id}:${uid}`, nowMs)));
      res.forEach((r, i) => {
        if (!(r.meta ? r.meta.changes : 1)) want.delete(list[i]);
      });
    }
    if (!want.size) continue;
    const r = await notify(
      env,
      g.id,
      'remind',
      kind === 'poll'
        ? { title: '🏀 Yarın maç var — geliyor musun?', body: `${start} · ${venue}. Katılım durumunu işaretle.`, tag: 'poll-' + w.id }
        : { title: '⏰ Maç yaklaşıyor', body: `Bugün ${start} · ${venue}`, tag: 'day-' + w.id },
      { users: want, fetch: opt.fetch }
    );
    out[kind] += r.sent;
  }
  await env.DB.prepare('DELETE FROM push_sent WHERE sent_at<?').bind(nowMs - 14 * 86400e3).run();
  return out;
}
