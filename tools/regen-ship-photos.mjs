/**
 * GEMİ KART FOTOĞRAFLARINI YENİDEN ÜRETİR (PROJECT FLEET REBORN)
 * ---------------------------------------------------------------
 * Sadece `ship*` anahtarlarını yeniden render eder ve manifest.json'a
 * `__fleet` sürüm mührü yazar. Böylece kartlarda yeni modeller görünür.
 *   node tools/regen-ship-photos.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'photos');
const FLEET_VER = 2;
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon' };
const safe = k => k.replace(/[^a-z0-9._-]+/gi, '__').toLowerCase();

const server = await new Promise(res => {
  const s = http.createServer((req, t) => {
    let u = decodeURIComponent((req.url || '/').split('?')[0]);
    if (u === '/') u = '/index.html';
    const fp = path.join(ROOT, u);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { t.writeHead(404); t.end(); return; }
    t.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(t);
  });
  s.listen(0, '127.0.0.1', () => res(s));
});
console.log('▶ sunucu', server.address().port);

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e && e.message || e)));
const PAGE = process.env.FLEET_PAGE || 'index.html';
await page.goto(`http://127.0.0.1:${server.address().port}/${PAGE}`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => typeof window.__exportCardPhotos === 'function', null, { timeout: 120000 });
await page.waitForTimeout(1200);
const photos = await page.evaluate(() => window.__exportCardPhotos());
await browser.close(); server.close();

const manifestPath = path.join(OUT, 'manifest.json');
let manifest = {};
try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) || {}; } catch (_) {}
let n = 0;
for (const [key, dataUrl] of Object.entries(photos || {})) {
  if (!/^ship\d/.test(key)) continue;
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
  if (!m) { console.warn('⚠ atlandı:', key); continue; }
  const file = safe(key) + '.png';
  fs.writeFileSync(path.join(OUT, file), Buffer.from(m[1], 'base64'));
  manifest[key] = 'assets/photos/' + file;
  n++;
}
manifest.__fleet = FLEET_VER;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`✅ ${n} gemi fotoğrafı yenilendi · manifest __fleet=${FLEET_VER}`);
if (errs.length) console.log('⚠ sayfa hataları:', errs.slice(0, 5));
