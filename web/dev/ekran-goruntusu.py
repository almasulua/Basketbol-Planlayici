#!/usr/bin/env python3
"""Mağaza ve manifest ekran görüntülerini üretir (Playwright). Uydurma örnek veriyle yerel sunucuya karşı çalışır.
Kullanım:  node dev/dev-server.js 8787 &   sonra   python3 dev/ekran-goruntusu.py [http://localhost:8787] [çıktı-klasörü]
Çıktı: public/screenshots/ altında 5 telefon (1080x1920) + 1 geniş (1920x1080) PNG. Sunucu belleği boş olmalı (yeni başlatılmış)."""
import sys, json, os
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'public', 'screenshots')
ADMIN, PASS = 'almasulua@gmail.com', 'Admin-sifre-1'
NAMES = ['Emre K.', 'Burak T.', 'Can Y.', 'Mert A.', 'Oğuz D.', 'Serkan B.', 'Kaan Ö.', 'Tolga Ş.', 'Deniz E.', 'Barış U.', 'Onur G.', 'Cem H.', 'Volkan P.', 'Hakan R.', 'Umut S.', 'Selim Z.']
H = {'X-HS': '1', 'Origin': BASE}

def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 360, 'height': 640}, device_scale_factor=3, has_touch=True, is_mobile=True, service_workers='block', locale='tr-TR', timezone_id='Europe/Istanbul')
        def call(c, method, path, body=None):
            r = c.request.fetch(BASE + path, method=method, headers=H, data=json.dumps(body) if body is not None else None)
            assert r.status < 400, (method, path, r.status, r.text())
            return r.json() if 'json' in r.headers.get('content-type', '') else None
        api = lambda *a: call(ctx, *a)
        api('POST', '/api/login', {'username': ADMIN, 'password': PASS})
        ids = ['ss%04dxxxx' % i for i in range(len(NAMES))]
        for i, pid in enumerate(ids):
            api('PUT', '/api/players/' + pid, {'name': NAMES[i], 'num': [1, 4, 5, 8, 10, 7, 9, 12, 3, 6, 11, 14, 17, 19, 21, 23][i], 'pos': ['KDDOOFF'[i % 7]]})
        api('POST', '/api/me/claim', {'player_id': ids[4]})
        def draft(att, A, B): return {'cfg': {'teams': 2, 'sizes': [5, 5], 'formations': ['2-2-1', '2-2-1']}, 'attendees': att, 'slots': {'A': A, 'B': B}, 'custom': {'A': {}, 'B': {}}, 'score': {'a': '', 'b': ''}, 'note': ''}
        dates = ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05', '2026-11-12']
        scores = [(4, 3), (2, 2), (5, 6), (3, 1), (4, 4), (6, 5), (5, 3)]
        for k, date in enumerate(dates):
            wid = 'sw%04dxxxx' % k
            order = ids[k % 3:] + ids[:k % 3]
            att = order[:14]; A = att[0::2]; B = att[1::2]
            j = api('PUT', '/api/weeks/%s/draft' % wid, {'date': date, 'draft': draft(att, A, B)})
            api('POST', '/api/weeks/%s/approve' % wid, {'rev': j['draft_rev']})
            a, bb = scores[k]
            st = {}
            for n, pid in enumerate(A[-a:] if a else []): st[pid] = {'goals': 1, 'assists': n % 2}
            for n, pid in enumerate(B[-bb:] if bb else []): st[pid] = {'goals': 1, 'assists': (n + 1) % 2}
            st[A[-1]] = {'goals': max(1, a - 2), 'assists': 1}
            api('PUT', '/api/weeks/%s/result' % wid, {'score': {'a': a, 'b': bb}, 'note': '', 'stats': st})
            api('POST', '/api/weeks/%s/result/finalize' % wid, {})
            api('PUT', '/api/weeks/%s/ballot' % wid, {'ratings': {pid: round(5.5 + ((i * 5 + k * 3) % 8) / 2, 1) for i, pid in enumerate(att) if pid != ids[4]}})
            api('POST', '/api/weeks/%s/ratings/finalize' % wid, {})
        nxt = 'sw0099xxxx'
        api('PUT', '/api/weeks/%s/draft' % nxt, {'date': '2026-11-19', 'draft': draft(ids[:14], ids[0:14:2], ids[1:14:2])})
        api('PUT', '/api/weeks/%s/rsvp' % nxt, {'status': 'yes', 'guests': 0})
        # birkaç üye de ankete cevap versin
        for i, (nm, stt) in enumerate([('emre', 'yes'), ('burak', 'yes'), ('can', 'maybe'), ('mert', 'yes'), ('serkan', 'no'), ('kaan', 'yes')]):
            pid = ids[[0, 1, 2, 3, 5, 6][i]]
            api('POST', '/api/users', {'username': nm, 'display_name': NAMES[ids.index(pid)], 'password': 'Uye-sifre-1', 'player_id': pid})
            c2 = b.new_context()
            call(c2, 'POST', '/api/login', {'username': nm, 'password': 'Uye-sifre-1'})
            call(c2, 'PUT', '/api/weeks/%s/rsvp' % nxt, {'status': stt, 'guests': 1 if nm == 'burak' else 0})
            c2.close()

        errs = []
        def run(page, shots):
            page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            page.goto(BASE + '/app.html'); page.wait_for_selector('#tabs button')
            for name, js, sel in shots:
                page.evaluate(js); page.wait_for_timeout(500)
                if sel:
                    page.evaluate('(s) => { const el = document.querySelector(s); const top = document.querySelector("header.top").offsetHeight; window.scrollTo(0, el.getBoundingClientRect().top + scrollY - top - 8); }', sel)
                else: page.evaluate('window.scrollTo(0,0)')
                page.wait_for_timeout(300)
                page.screenshot(path=os.path.join(OUT, name + '.png'))
        last = 'sw0006xxxx'
        run(ctx.new_page(), [
            ('01-kadro', "state.cur='%s';ui.profile=null;ui.tab='saha';render()" % nxt, '.pitch-card'),
            ('02-katilim', "state.cur='%s';ui.tab='saha';render()" % nxt, 'details[data-key="rsvp"]'),
            ('03-mac-sonu', "state.cur='%s';ui.tab='puan';render()" % last, None),
            ('04-siralama', "ui.tab='sira';render()", None),
            ('05-profil', "ui.profile='%s';ui.tab='oyuncu';render()" % ids[6], None),
        ])
        wide = b.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1.5, service_workers='block', locale='tr-TR', timezone_id='Europe/Istanbul', storage_state=ctx.storage_state())
        run(wide.new_page(), [('06-genis', "state.cur='%s';ui.tab='saha';render()" % nxt, None)])
        b.close()
    if errs: print('Konsol hataları:', errs); sys.exit(1)
    print('Ekran görüntüleri yazıldı:', os.path.abspath(OUT))

main()
