// Servis çalışanı sürümünü (public/sw.js içindeki V) kabuk dosyalarının içeriğinden üretir.
// Kullanım: node dev/sw-surum.js          → V'yi günceller (public/ altında bir dosya değiştiyse çalıştır)
//           node dev/sw-surum.js --kontrol → yalnızca denetler (eskiyse 1 ile çıkar)
// Neden: V değişmezse açık uygulamalar "Yeni sürüm var" çubuğunu görmez. npm test bu değerin güncel olduğunu doğrular.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const V_RE = /const V = '([^']*)';/;

export function shellList(sw = readFileSync(pub + 'sw.js', 'utf8')) {
  const m = sw.match(/const SHELL = \[([^\]]*)\]/);
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
}
export const shellFile = (u) => pub + (u === '/' ? 'index.html' : u.slice(1));
export function currentVersion() {
  return readFileSync(pub + 'sw.js', 'utf8').match(V_RE)[1];
}
export function expectedVersion() {
  const sw = readFileSync(pub + 'sw.js', 'utf8');
  const h = createHash('sha256');
  h.update(sw.replace(V_RE, "const V = '';"));
  for (const u of shellList(sw)) { h.update('\0' + u + '\0'); h.update(readFileSync(shellFile(u))); }
  return 'hs-' + h.digest('hex').slice(0, 10);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cur = currentVersion(), exp = expectedVersion();
  if (cur === exp) console.log('sw.js sürümü güncel: ' + cur);
  else if (process.argv.includes('--kontrol')) { console.error('sw.js sürümü eski: ' + cur + ' → ' + exp + '  (node dev/sw-surum.js çalıştır)'); process.exit(1); }
  else { writeFileSync(pub + 'sw.js', readFileSync(pub + 'sw.js', 'utf8').replace(V_RE, "const V = '" + exp + "';")); console.log('sw.js sürümü güncellendi: ' + cur + ' → ' + exp); }
}
