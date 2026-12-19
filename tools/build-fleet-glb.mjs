#!/usr/bin/env node
/**
 * FİLO GLB DERLEYİCİSİ
 * ---------------------------------------------------------------
 * `tools/fleet-forge.js` (gemilerin tek kaynağı) ile 23 gemiyi kurar,
 * tarayıcıda (three.js GLTFExporter) GLB'ye çevirir ve
 * `assets/models/ships/fleet-XX-*.glb` dosyalarını + `assets/manifests/
 * assets.json` içindeki `fleet.ship.XX` istatistiklerini günceller.
 *
 *   node tools/build-fleet-glb.mjs            # tüm filo
 *   node tools/build-fleet-glb.mjs 0 7 16     # yalnız seçili gemiler
 *
 * NOT: Yelken/bayrak/dümen/çark/pervane parçaları GLB'de ayrı `DYN_*`
 * düğümleri olarak export edilir → oyun bunları döndürerek animasyon üretir.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'assets', 'models', 'ships');
const MANIFEST = path.join(ROOT, 'assets', 'manifests', 'assets.json');
const CATALOG = path.join(ROOT, '.tmp_shipmodels', 'catalog.json');
const OLD_INSPECT = path.join(ROOT, '.tmp_shipmodels', 'inspect.json');

const SLUGS = ['galleon', 'sloop', 'freighter', 'tugboat', 'catamaran', 'yacht',
  'fishing-boat', 'paddle-steamer', 'speedboat', 'frigate', 'patrol-boat', 'speed-catamaran',
  'container-ship', 'oil-tanker', 'ferry', 'trawler', 'gulet', 'trimaran',
  'destroyer', 'mega-yacht', 'jet-speed', 'storm-catamaran', 'royal-pearl'];
const pad = (n) => String(n).padStart(2, '0');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.svg': 'image/svg+xml',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let url = decodeURIComponent((req.url || '/').split('?')[0]);
      if (url === '/') url = '/index.html';
      const fp = path.join(ROOT, url);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/* Katalog: .tmp_shipmodels/catalog.json varsa oradan; yoksa assets.json'dan. */
function loadCatalog(man) {
  try {
    const arr = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
    if (Array.isArray(arr) && arr.length >= SLUGS.length) return arr;
  } catch (_) {}
  return SLUGS.map((slug, id) => {
    const m = man.models['fleet.ship.' + pad(id)] || {};
    const hull = m.hull || {};
    return { id, name: m.shipName || ('Gemi ' + id), L: hull.L || 16, B: hull.B || 5, kind: hull.kind || 'engine' };
  });
}
const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
let oldInspect = [];
try { oldInspect = JSON.parse(fs.readFileSync(OLD_INSPECT, 'utf8')); } catch (_) {}
const catalog = loadCatalog(man);

const only = process.argv.slice(2).map((v) => parseInt(v, 10)).filter((n) => Number.isFinite(n));
const ids = (only.length ? only : catalog.map((c) => c.id)).filter((id) => id >= 0 && id < SLUGS.length);

fs.mkdirSync(OUT_DIR, { recursive: true });
const server = await startServer();
const BASE = 'http://127.0.0.1:' + server.address().port;
console.log('▶ Yerel sunucu:', BASE);

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/tools/fleet-builder.html', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__fleetReady === true, null, { timeout: 60000 });

const rows = [];
for (const id of ids) {
  const meta = catalog.find((c) => c.id === id) || catalog[id] || {};
  const ship = { id, name: meta.name || ('Gemi ' + id), L: meta.L || 16, B: meta.B || 5, kind: meta.kind || 'engine' };
  const res = await page.evaluate((s) => window.__buildFleetGlb(s), ship);
  const fileName = `fleet-${pad(id)}-${SLUGS[id]}.glb`;
  const file = path.join(OUT_DIR, fileName);
  const buf = Buffer.from(res.b64, 'base64');
  fs.writeFileSync(file, buf);

  const key = 'fleet.ship.' + pad(id);
  const entry = man.models[key] || (man.models[key] = { file: 'assets/models/ships/' + fileName, category: 'ships' });
  entry.file = 'assets/models/ships/' + fileName;
  entry.bytes = buf.length;
  entry.triangles = res.after.tris;
  entry.embeddedTexture = res.images > 0;
  entry.animations = res.animations;

  const dyn = res.after.names.filter((n) => n.startsWith('DYN_'));
  const old = oldInspect.find((o) => parseInt(o.f, 10) === id);
  const dTris = old && typeof old.tris === 'number' ? res.after.tris - old.tris : 0;
  const oldSize = old && old.bbox ? old.bbox.size : null;
  const dSize = oldSize ? res.after.bbox.size.map((v, k) => +(v - oldSize[k]).toFixed(2)) : null;
  rows.push({ id, file: fileName, kb: Math.round(buf.length / 1024), tris: res.after.tris, dyn: dyn.length, dTris, dSize });
  console.log(`✔ ${fileName}  ${Math.round(buf.length / 1024)} KB · ${res.after.tris} üçgen · ${dyn.length} dinamik düğüm`
    + (dTris ? `  ⚠ üçgen farkı: ${dTris}` : '')
    + (dSize ? `  boyut farkı: [${dSize.join(', ')}]` : ''));
}

await browser.close();
server.close();

man.counts = man.counts || {};
man.counts.models = Object.keys(man.models).length;
man.counts.roles = Object.keys(man.roles || {}).length;
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 2) + '\n');

const bad = rows.filter((r) => Math.abs(r.dTris) > 2);
/* Jet/sürat tekneleri (8, 11, 20, 21) su altı donanımı (dümen/pervane) ve
   yelken/çark içermez → dinamik düğüm beklenmez. */
const JET_BOATS = [8, 11, 20, 21];
const noDyn = rows.filter((r) => r.dyn === 0 && !JET_BOATS.includes(r.id));
console.log('✅ ' + rows.length + ' GLB yazıldı → assets/models/ships/ · manifest güncellendi');
if (bad.length) console.log('⚠ Üçgen sayısı beklenenden farklı:', bad.map((r) => r.id + ' (' + r.dTris + ')').join(', '));
if (noDyn.length) console.log('⚠ Dinamik düğüm yok:', noDyn.map((r) => r.id).join(', '));
if (errors.length) { console.log('⚠ sayfa hataları:'); for (const e of errors.slice(0, 10)) console.log('   - ' + e); }
if (bad.length || noDyn.length || errors.length) process.exitCode = 2;