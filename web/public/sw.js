// Servis çalışanı: çevrimdışı açılış, herkese açık kadronun son kopyası, "yeni sürüm" bildirimi ve Web Push.
// V, kabuk dosyalarının içeriğinden türetilir: bir dosya değişince "node dev/sw-surum.js" çalıştır (npm test eskiyse hata verir).
// V değişince tarayıcı yeni çalışanı kurar ve sayfa "Yeni sürüm var — Yenile" çubuğunu gösterir (js/pwa.js).
const V = 'hs-74320f5301';
const DATA = 'hs-veri-1'; // herkese açık API yanıtlarının son kopyası (sürümden bağımsız)
const SHELL = ['/', '/app.html', '/offline.html', '/gizlilik.html', '/app.css', '/js/pwa.js', '/js/core.js', '/js/lineup.js', '/js/view-saha.js', '/js/view-stats.js', '/js/view-admin.js', '/js/main.js', '/public.js', '/pitch.js', '/stats.js', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/badge-96.png'];
const TIMEOUT = 4000; // ağ bu sürede cevap vermezse (saha kenarında zayıf bağlantı) önbellekteki kopya gösterilir

// Yönlendirilmiş yanıt (ör. /app.html → /app) gezinme isteğine verilemez; temiz bir kopyasını sakla.
async function clean(r) {
  if (!r.redirected) return r;
  return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await Promise.all(SHELL.map(async (u) => {
      const r = await fetch(new Request(u, { cache: 'reload' }));
      if (!r.ok) throw new Error('önbelleğe alınamadı: ' + u);
      await c.put(u, await clean(r));
    }));
    // İlk kurulumda hemen devreye gir; güncellemede kullanıcının "Yenile" demesini bekle (açık sayfa yarı eski yarı yeni kalmasın).
    if (!self.registration.active) await self.skipWaiting();
  })());
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Ağ öncelikli (güncel sürüm her zaman gelsin); ağ yoksa ya da çok yavaşsa önbellek.
function netFirst(e, cacheName, lookup, store = true) {
  const req = e.request;
  const net = fetch(req).then((r) => {
    if (r.ok && store) { const cp = r.clone(); e.waitUntil(caches.open(cacheName).then((c) => c.put(req, cp)).catch(() => {})); }
    return r;
  });
  return new Promise((resolve) => {
    let done = false;
    const fin = (r) => { if (!done) { done = true; resolve(r); } };
    const t = setTimeout(() => lookup().then((m) => { if (m) fin(m); }), TIMEOUT);
    net.then((r) => { clearTimeout(t); fin(r); }, () => { clearTimeout(t); lookup().then((m) => fin(m || Response.error())); });
  });
}
self.addEventListener('fetch', (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith('/api/')) {
    // Yalnızca herkese açık, giriş gerektirmeyen kadro/sıralama yanıtları saklanır; üyelere özel hiçbir veri önbelleğe girmez.
    if (u.pathname === '/api/public' || u.pathname === '/api/public/season') e.respondWith(netFirst(e, DATA, async () => {
      const m = await caches.match(req);
      if (!m) return m;
      const h = new Headers(m.headers); h.set('X-HS-Cevrimdisi', '1'); // sayfa "eski kopya gösteriliyor" notunu buna göre çıkarır
      return new Response(m.body, { status: m.status, headers: h });
    }));
    return;
  }
  if (req.mode === 'navigate') {
    // Sayfa: ağ → aynı sayfanın önbellekteki kopyası (/app ve /app.html aynı dosyadır) → çevrimdışı sayfası
    const alt = u.pathname.endsWith('.html') ? u.pathname.slice(0, -5) : u.pathname + '.html';
    e.respondWith(netFirst(e, V, async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match(alt)) || caches.match('/offline.html'), !u.search)); // ?hafta=… gibi sorgulu adresler ayrı ayrı saklanmaz
    return;
  }
  // Dosya (betik, stil, resim): ağ → önbellek. Bulunamazsa hata döner (HTML döndürmek betiği bozardı).
  e.respondWith(netFirst(e, V, () => caches.match(req)));
});

// Bildirimler (Web Push)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Basketbol', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Basketbol', {
    body: d.body || '', tag: d.tag || undefined, icon: '/icon-192.png', badge: '/badge-96.png', data: { url: d.url || '/app.html' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/app.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if (/\/app(\.html)?([?#]|$)/.test(c.url) && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
