#!/usr/bin/env python3
"""PWA duman testi (Playwright, 390 px): manifest ve yüklenebilirlik, servis çalışanı, çevrimdışı açılış,
çevrimdışı sayfası, herkese açık kadronun çevrimdışı kopyası ve "Yeni sürüm var — Yenile" akışı.
Kullanım:  node dev/dev-server.js 8787 &   sonra   python3 dev/pwa-testi.py [http://localhost:8787] [ekran-görüntüsü-klasörü]"""
import sys, json
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
OUT = sys.argv[2] if len(sys.argv) > 2 else None
ADMIN, PASS = 'almasulua@gmail.com', 'Admin-sifre-1'
errors, notes = [], []
offline = False

def main():
    global offline
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        # çevrimdışıyken ağ hataları konsola düşer; onlar beklenen şeydir
        page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' and not offline else None)
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        def shot(name):
            if OUT: page.screenshot(path='%s/%s.png' % (OUT, name))
        def ok(cond, msg):
            if not cond: errors.append(msg)

        # --- örnek veri: yayınlanmış bir kadro (herkese açık sayfada görünsün)
        H = {'X-HS': '1', 'Origin': BASE}
        api = lambda m, path, body=None: ctx.request.fetch(BASE + path, method=m, headers=H, data=json.dumps(body) if body is not None else None)
        assert api('POST', '/api/login', {'username': ADMIN, 'password': PASS}).status == 200
        ids = ['pw%04dxxxx' % i for i in range(14)]
        for i, pid in enumerate(ids): api('PUT', '/api/players/' + pid, {'name': 'Oyuncu %d' % (i + 1), 'num': i + 1, 'pos': ['GFC'[i % 3]]})
        d = {'cfg': {'teams': 2, 'sizes': [5, 5], 'formations': ['2-2-1', '2-2-1']}, 'attendees': ids[:10], 'slots': {'A': ids[:5], 'B': ids[5:10]}, 'custom': {'A': {}, 'B': {}}, 'score': {'a': '', 'b': ''}, 'note': ''}
        r = api('PUT', '/api/weeks/pwweek0001/draft', {'date': '2026-11-19', 'draft': d}); assert r.status == 200, r.text()
        assert api('POST', '/api/weeks/pwweek0001/approve', {'rev': r.json()['draft_rev']}).status == 200

        # --- 1. manifest ve yüklenebilirlik (Chrome'un kendi denetimi)
        page.goto(BASE + '/app.html'); page.wait_for_selector('#tabs button')
        page.evaluate('navigator.serviceWorker.ready.then(() => new Promise(r => navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener("controllerchange", r)))')
        cdp = ctx.new_cdp_session(page)
        man = cdp.send('Page.getAppManifest')
        ok(man.get('url', '').endswith('/manifest.webmanifest'), 'manifest bulunamadı')
        for e in man.get('errors', []): errors.append('manifest hatası: %s' % e.get('message'))
        inst = [e['errorId'] for e in cdp.send('Page.getInstallabilityErrors').get('installabilityErrors', [])]
        # test tarayıcısı gizli pencere gibi çalışır; bu tek hata uygulamayla ilgili değildir
        inst = [e for e in inst if e != 'in-incognito']
        ok(not inst, 'yüklenebilirlik hataları: %s' % inst)
        notes.append('yüklenebilirlik: Chrome hata bildirmedi')
        m = json.loads(man['data'])
        for src in [i['src'] for i in m['icons']] + [s['src'] for s in m['screenshots']] + ['/apple-touch-icon.png', '/.well-known/assetlinks.json', '/gizlilik.html']:
            ok(ctx.request.get(BASE + src).status == 200, '%s açılmıyor' % src)
        # kısayol: #sira sekmesini açar
        page.goto(BASE + '/app.html#sira'); page.wait_for_selector('#tabs button[data-v="sira"].on'); shot('kisayol-sira')
        # Ayarlar: "Uygulama" kartı
        page.click('#tabs button[data-v="ayar"]'); page.wait_for_selector('text=📱 Uygulama'); shot('ayarlar-uygulama')

        # --- 2. çevrimdışı
        page.goto(BASE + '/'); page.wait_for_selector('#stage svg')          # kadro bir kez çevrimiçi görülsün
        offline = True; ctx.set_offline(True)
        page.goto(BASE + '/'); page.wait_for_selector('#stage svg')
        ok(page.is_visible('#offNote'), 'herkese açık sayfa çevrimdışı notunu göstermiyor'); shot('cevrimdisi-kadro')
        page.goto(BASE + '/app.html'); page.wait_for_selector('#login:not([hidden])')
        ok('internet bağlantını kontrol et' in page.inner_text('#loginErr'), 'giriş ekranı çevrimdışı olduğunu söylemiyor: ' + page.inner_text('#loginErr')); shot('cevrimdisi-uygulama')
        page.goto(BASE + '/boyle-bir-sayfa-yok'); page.wait_for_selector('h1')
        ok('İnternet bağlantısı yok' in page.inner_text('h1'), 'çevrimdışı sayfası gelmedi'); shot('cevrimdisi-sayfa')
        for a in page.query_selector_all('a'):
            bb = a.bounding_box(); ok(bb['height'] >= 44, 'çevrimdışı sayfasında küçük dokunma hedefi')
        over = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'); ok(over <= 1, 'çevrimdışı sayfasında yatay taşma')
        # bağlantı gelince giriş ekranı kendiliğinden yeniden dener (oturum açık olduğu için uygulama açılır)
        page.goto(BASE + '/app.html'); page.wait_for_selector('#login:not([hidden])')
        ctx.set_offline(False); offline = False
        page.wait_for_selector('#tabs button', timeout=10000)
        notes.append('çevrimdışı: kabuk, son kadro ve çevrimdışı sayfası açıldı')

        # --- 3. güncelleme: yeni sürüm yayınlanmış gibi yap → çubuk çıkmalı, "Yenile" yeni çalışanı devreye almalı
        page.goto(BASE + '/app.html'); page.wait_for_selector('#tabs button')
        ok(page.query_selector('#updBar') is None, 'güncelleme yokken çubuk görünüyor')
        assert ctx.request.get(BASE + '/__dev/sw-bump').status == 204   # yerel sunucu sw.js'i bir bayt değiştirir
        page.evaluate('navigator.serviceWorker.getRegistration().then(r => r.update())')
        page.wait_for_selector('#updBar', timeout=15000); shot('yeni-surum')
        bb = page.query_selector('#updBtn').bounding_box(); ok(bb['height'] >= 44 and bb['width'] >= 44, 'Yenile düğmesi 44 px altında')
        with page.expect_navigation(timeout=15000): page.click('#updBtn')
        page.wait_for_selector('#tabs button')
        ok(page.query_selector('#updBar') is None, 'yeniledikten sonra çubuk hâlâ görünüyor')
        ok(page.evaluate('navigator.serviceWorker.getRegistration().then(r => !r.waiting)'), 'yeni çalışan devreye girmedi')
        notes.append('güncelleme: çubuk göründü, Yenile yeni sürümü devreye aldı')
        b.close()
    if errors:
        print('HATA:'); [print('  -', e) for e in errors]; sys.exit(1)
    print('Tamam (390 px, konsol hatası yok):'); [print('  ✓', n) for n in notes]

main()
