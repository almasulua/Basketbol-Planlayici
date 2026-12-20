// Uygulama kabuğu (PWA) denetimleri: manifest, simgeler, servis çalışanı önbellek listesi ve sürümü, TWA bağlantı dosyası.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shellList, shellFile, currentVersion, expectedVersion } from '../dev/sw-surum.js';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const read = (f) => readFileSync(pub + f, 'utf8');
const pngSize = (f) => { const b = readFileSync(pub + f); assert.equal(b.toString('latin1', 1, 4), 'PNG', f + ' PNG değil'); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
const manifest = JSON.parse(read('manifest.webmanifest'));
const local = (src) => src.replace(/^\//, '');

test('manifest: yüklenebilirlik için gereken alanlar', () => {
  for (const k of ['id', 'name', 'short_name', 'description', 'start_url', 'scope', 'display', 'background_color', 'theme_color', 'lang']) assert.ok(manifest[k], k + ' eksik');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.short_name.length <= 12, 'short_name ana ekranda kırpılır');
  assert.ok(manifest.start_url.startsWith(manifest.scope));
  assert.equal(manifest.id, '/app.html', 'id değişirse yüklü uygulamalar ayrı uygulama sayılır');
  assert.match(read('app.html'), new RegExp('name="theme-color" content="' + manifest.theme_color + '"'));
});

test('manifest: simgeler var, bildirilen boyutta; 192 ve 512 hem any hem maskable', () => {
  const have = new Set();
  for (const i of manifest.icons) {
    assert.ok(existsSync(pub + local(i.src)), i.src + ' yok');
    if (i.type === 'image/png') { assert.equal(pngSize(local(i.src)), i.sizes, i.src); have.add((i.purpose || 'any') + ' ' + i.sizes); }
  }
  for (const need of ['any 192x192', 'any 512x512', 'maskable 192x192', 'maskable 512x512']) assert.ok(have.has(need), need + ' simgesi eksik');
  // maskable simgede saydamlık olmamalı (Android kenarları kırpar): renk türü 2 = RGB
  for (const i of manifest.icons.filter((x) => x.purpose === 'maskable')) assert.equal(readFileSync(pub + local(i.src))[25], 2, i.src + ' saydamlık içeriyor');
  assert.equal(pngSize('apple-touch-icon.png'), '180x180');
  assert.equal(readFileSync(pub + 'apple-touch-icon.png')[25], 2, 'iOS simgesi saydam olmamalı');
});

test('manifest: kısayollar ve ekran görüntüleri', () => {
  assert.ok(manifest.shortcuts.length >= 2 && manifest.shortcuts.length <= 4, 'Android en çok 4 kısayol gösterir');
  const tabs = read('js/view-saha.js').match(/const TABS=\(\)=>(\[\[.*?\]\])/)[1];
  for (const s of manifest.shortcuts) {
    assert.ok(s.url.startsWith(manifest.scope) && s.name);
    const h = s.url.split('#')[1];
    if (h) assert.ok(tabs.includes("['" + h + "'"), 'kısayol bilinmeyen sekmeye gidiyor: ' + h);
    for (const i of s.icons) assert.equal(pngSize(local(i.src)), i.sizes);
  }
  for (const s of manifest.screenshots || []) assert.equal(pngSize(local(s.src)), s.sizes, s.src);
});

test('servis çalışanı: önbellek listesi eksiksiz ve sürüm güncel', () => {
  const shell = shellList();
  for (const u of shell) assert.ok(existsSync(shellFile(u)), u + ' önbellek listesinde ama dosya yok (kurulum başarısız olur)');
  // sayfaların yüklediği her betik/stil çevrimdışı açılış için listede olmalı
  for (const page of ['app.html', 'index.html']) {
    const html = read(page);
    for (const m of html.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"]+)"/g)) assert.ok(shell.includes('/' + m[1]), page + ' → ' + m[1] + ' önbellek listesinde yok');
    assert.match(html, /<script src="js\/pwa\.js"><\/script>/, page + ' servis çalışanını kaydetmiyor');
  }
  for (const u of ['/', '/app.html', '/offline.html']) assert.ok(shell.includes(u));
  assert.equal(currentVersion(), expectedVersion(), 'public/ değişti ama sw.js sürümü eski: "node dev/sw-surum.js" çalıştır');
});

test('servis çalışanı: üyelere özel API yanıtları önbelleğe girmez', () => {
  const sw = read('sw.js');
  assert.match(sw, /u\.pathname === '\/api\/public' \|\| u\.pathname === '\/api\/public\/season'/);
  assert.doesNotMatch(sw, /\/api\/(state|me|users|audit|export)/);
});

test('çevrimdışı ve gizlilik sayfaları satır içi betik kullanmaz (CSP script-src self)', () => {
  for (const f of ['offline.html', 'gizlilik.html', 'app.html', 'index.html']) {
    const html = read(f);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, f + ' satır içi <script> içeriyor');
    assert.doesNotMatch(html, /\son[a-z]+="/, f + ' satır içi olay özniteliği içeriyor');
    assert.match(html, /<html lang="tr">/);
  }
});

