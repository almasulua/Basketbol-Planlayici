# Basketbol Planlayıcı — Kurulum (Cloudflare, ücretsiz)

Kod, `hali-saha-planlayici` deposundaki **`basketbol` dalındadır** (halı saha dallarından bağımsız bir geçmiştir; istersen ileride kendi deposuna taşınabilir).

Halı saha uygulamasının basketbol sürümüdür; aynı şekilde kurulur ve kullanılır. **Halı saha sitesinden tamamen ayrıdır**: ayrı veritabanı, ayrı adres, ayrı kullanıcılar.

## Basketbola göre değişenler
- Saha: FIBA ölçülerinde basketbol sahası (iki takım kendi potasını savunur).
- Kadro: 3, 4 veya 5 kişilik takım (varsayılan 5). Kaleci yok; pozisyonlar **Guard (G), Forvet (F), Pivot (C)**. Önerilen dizilişler: 2-2-1, 1-2-2, 2-1-2, 1-3-1, 3-1-1 (5 kişi) vb.
- İstatistik: gol → **sayı** (maç başına 0–99), asist aynı. Skor 0–999. Rozet eşikleri basketbola göre ayarlandı (maçta 20+ sayı, toplam 100 sayı, 25 asist).
- Güçlü ayak → **güçlü el**. Maç yeri varsayılanı "Spor Salonu", harita bağlantısı boş (Yönetim → Maç bilgisi'nden girilir).
- Turuncu tema ve basketbol topu simgesi.
- Varsayılan maç günü Perşembe 19:00–20:00; **Yönetim → Maç bilgisi**'nden değiştir.

## Kurulum adımları
1. Cloudflare panelinde yeni D1 veritabanı aç: ad `basketbol`. Console'a **`web/schema-konsol.sql`** içeriğini (yorum satırı içermeyen sürüm; `schema.sql` konsolda "No SQL statements detected" hatası verir) yapıştırıp çalıştır, veritabanı ID'sini kopyala.
2. `web/wrangler.toml` içindeki D1 veritabanı ID'si (`916c03d0-…`) `wrangler.toml` içine işlendi.
3. Workers & Pages → Create → Import a repository ile `almasulua/hali-saha-planlayici` deposunu bağla (halı saha için ayrı bir Worker olarak). **Production branch: `basketbol`**, **Root directory: `web`**, deploy komutu `npx wrangler deploy`. Worker adı `basketbol-planlayici` olmalı. Adres: `https://basketbol-planlayici.<hesabın>.workers.dev`.
4. Worker → Settings → Variables and Secrets: `ADMIN_PASSWORD` (Secret) ekle. `/app.html` adresinde `almasulua@gmail.com` ve bu şifreyle gir.
5. Yönetim → Kullanıcılar'dan takım arkadaşlarını ekle, oyuncularla eşleştir.
6. Bildirimler isteğe bağlı: `cd web && node dev/gen-vapid.js` ile anahtar üret, `VAPID_PUBLIC` (Text) ve `VAPID_PRIVATE` (Secret) olarak ekle.

Arayüz dosyası (`web/public/`) değiştirirsen commit'ten önce `cd web && node dev/sw-surum.js` çalıştır. Yerel deneme: `cd web && node dev/dev-server.js 8787`, testler: `npm test`.

## Bu sürümde yok
Çevrimdışı bilgisayar sürümü (`local/`) ve Android/iOS paketi (`uygulama/`) taşınmadı. Telefona "Ana ekrana ekle" ile yüklenir.
