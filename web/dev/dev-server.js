// Yerel deneme sunucusu: worker + node:sqlite D1 taklidi + public/ statik dosyaları.
// Kullanım: node dev/dev-server.js [port] [db-dosyası]   (varsayılan 8787, bellek içi)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1 } from '../test/d1shim.js';
import { handleApi } from '../src/api.js';

const port = Number(process.argv[2] || process.env.PORT || 8787);
const dbFile = process.argv[3] || ':memory:';
const root = fileURLToPath(new URL('../public/', import.meta.url));
const env = {
  DB: makeD1(dbFile),
  ADMIN_USERNAME: process.env.ADMIN_USERNAME || 'almasulua@gmail.com',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'Admin-sifre-1',
  PBKDF2_ITER: process.env.PBKDF2_ITER || '2000',
  DEV: '1',
};
// public/_headers dosyasını (Cloudflare biçimi) yerelde de uygula: CSP gibi başlıklar tarayıcı testinde gerçekten sınansın
const headerRules = [];
try {
  let cur = null;
  for (const line of (await readFile(join(root, '_headers'), 'utf8')).split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) headerRules.push((cur = { pat: line.trim(), h: {} }));
    else if (cur) { const i = line.indexOf(':'); cur.h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
} catch {}
const headersFor = (path) => {
  const h = {};
  for (const r of headerRules) if (r.pat === path || (r.pat.endsWith('*') && path.startsWith(r.pat.slice(0, -1)))) Object.assign(h, r.h);
  delete h['strict-transport-security']; // http://localhost
  return h;
};
let swBump = 0;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css', '.txt': 'text/plain', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await handleApi(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env);
      const h = {};
      r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
      const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
      if (sc.length) h['set-cookie'] = sc;
      res.writeHead(r.status, h);
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    // Yalnızca yerel sunucu: "yeni sürüm yayınlandı" durumunu taklit eder (dev/pwa-testi.py güncelleme çubuğunu böyle sınar)
    if (url.pathname === '/__dev/sw-bump') { swBump++; res.writeHead(204); return res.end(); }
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    if (p === '/app') p = '/app.html';
    const f = normalize(join(root, p));
    if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
    let data = await readFile(f);
    if (p === '/sw.js' && swBump) data = Buffer.concat([data, Buffer.from('\n// yerel deneme sürümü ' + swBump + '\n')]);
    res.writeHead(200, { ...headersFor(p), 'content-type': MIME[extname(f)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500); res.end(e.code === 'ENOENT' ? 'yok' : String(e));
  }
}).listen(port, () => console.log('http://localhost:' + port + '  (yönetici: ' + env.ADMIN_USERNAME + ' / ' + env.ADMIN_PASSWORD + ')'));
