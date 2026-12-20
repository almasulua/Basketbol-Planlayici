#!/usr/bin/env python3
"""Tarayıcı duman testi (Playwright): 390 ve 360 px genişlikte bütün sekmeleri açar, konsol hatası ve yatay taşma arar.
Kullanım:  node dev/dev-server.js 8787 &   sonra   python3 dev/tarayici-testi.py [http://localhost:8787] [ekran-görüntüsü-klasörü]
Yerel deneme sunucusunun (bellek içi veritabanı) varsayılan yönetici hesabını kullanır; gerçek siteye karşı çalıştırma."""
import sys, json
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
OUT = sys.argv[2] if len(sys.argv) > 2 else None
ADMIN, PASS = 'almasulua@gmail.com', 'Admin-sifre-1'
errors = []

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True, service_workers='block')
        page = ctx.new_page()
        page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        H = {'X-HS': '1', 'Origin': BASE}
        def api(method, path, body=None):
            r = ctx.request.fetch(BASE + path, method=method, headers=H, data=json.dumps(body) if body is not None else None)
            return r.status, (r.json() if 'json' in r.headers.get('content-type', '') else None)
        s, _ = api('POST', '/api/login', {'username': ADMIN, 'password': PASS}); assert s == 200, s
        # örnek veri: 16 oyuncu, 2 üye, yayınlanmış + sonucu girilmiş iki hafta, bir yeni hafta
        ids = ['tp%04dxxxx' % i for i in range(16)]
        for i, pid in enumerate(ids):
            api('PUT', '/api/players/' + pid, {'name': 'Oyuncu %d' % (i + 1), 'num': i + 1, 'pos': ['GFC'[i % 3]]})
        for u in ('ali', 'veli'):
            api('POST', '/api/users', {'username': u, 'display_name': u.title(), 'password': 'Uye-sifre-1'})
        def draft(att, A, B): return {'cfg': {'teams': 2, 'sizes': [5, 5], 'formations': ['2-2-1', '2-2-1']}, 'attendees': att, 'slots': {'A': A, 'B': B}, 'custom': {'A': {}, 'B': {}}, 'score': {'a': '', 'b': ''}, 'note': ''}
        for k, date in enumerate(['2026-10-29', '2026-11-05']):
            wid = 'tw%04dxxxx' % k
            s, j = api('PUT', '/api/weeks/%s/draft' % wid, {'date': date, 'draft': draft(ids[:12], ids[:5], ids[5:10])}); assert s == 200, (s, j)
            s, j = api('POST', '/api/weeks/%s/approve' % wid, {'rev': j['draft_rev']}); assert s == 200, (s, j)
            s, j = api('PUT', '/api/weeks/%s/result' % wid, {'score': {'a': 78 + k, 'b': 71}, 'note': 'Güzel maçtı', 'stats': {ids[0]: {'goals': 22, 'assists': 6}, ids[8]: {'goals': 17, 'assists': 3}}}); assert s == 200, (s, j)
            api('POST', '/api/weeks/%s/result/finalize' % wid, {})
            api('PUT', '/api/weeks/%s/ballot' % wid, {'ratings': {pid: 5 + (i * 7 + k) % 9 / 2 for i, pid in enumerate(ids[:14])}})
            api('POST', '/api/weeks/%s/ratings/finalize' % wid, {})
        api('POST', '/api/weeks/tw0001xxxx/motm-poll', {'action': 'open'})
        api('PUT', '/api/weeks/tw0001xxxx/motm-vote', {'player_id': ids[3]})
        api('PUT', '/api/weeks/tw0009xxxx/draft', {'date': '2026-11-19', 'draft': draft(ids[:12], ids[:5], ids[5:10])})
        api('PUT', '/api/weeks/tw0009xxxx/rsvp', {'status': 'yes', 'guests': 1})

        def check(name):
            page.wait_for_timeout(250)
            over = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
            if over > 1: errors.append('%s: yatay taşma %dpx' % (name, over))
            if OUT: page.screenshot(path='%s/%s.png' % (OUT, name), full_page=True)

        page.goto(BASE + '/app.html'); page.wait_for_selector('#tabs button'); check('saha')
        tabs = page.eval_on_selector_all('#tabs button', 'els => els.map(e => e.dataset.v)')
        for t in tabs:
            page.click('#tabs button[data-v="%s"]' % t); check('sekme-' + t)
        # yayınlanmış hafta: maç sonu (sonuç, haftanın oyuncusu, oylama), profil ve karşılaştırma ekranları
        steps = [('mac-sonu-yayinli', "state.cur='tw0001xxxx';ui.tab='puan';render()"),
                 ('profil', "ui.profile='%s';ui.tab='oyuncu';render()" % ids[0]),
                 ('karsilastirma', "ui.profile=null;ui.cmp={a:'%s',b:'%s'};ui.tab='sira';render()" % (ids[0], ids[8])),
                 ('yedek', "ui.tab='ayar';render();A.exportCSV({dataset:{v:'stats'}});A.exportCSV({dataset:{v:'matches'}});A.exportFull({dataset:{p:'1'}})")] + [tuple(x.split('=', 1)) for x in sys.argv[3:]]
        for name, js in steps:
            page.evaluate(js); page.wait_for_timeout(400); check(name)
        page.goto(BASE + '/'); page.wait_for_timeout(600); check('herkese-acik')
        # en dar hedef ekran (360 px): bütün sekmelerde yatay taşma olmamalı
        page.set_viewport_size({'width': 360, 'height': 740})
        page.goto(BASE + '/app.html'); page.wait_for_selector('#tabs button')
        for t in tabs:
            page.click('#tabs button[data-v="%s"]' % t); check('360-' + t)
        for name, js in steps[:3]:
            page.evaluate(js); page.wait_for_timeout(400); check('360-' + name)
        page.goto(BASE + '/'); page.wait_for_timeout(600); check('360-herkese-acik')
        b.close()
    if errors:
        print('HATA:'); [print('  -', e) for e in errors]; sys.exit(1)
    print('Tamam: %d sekme + herkese açık sayfa (390 ve 360 px), konsol hatası ve yatay taşma yok.' % len(tabs))

main()
