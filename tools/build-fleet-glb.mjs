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
 *
 * TEK DOSYA: derleyicinin tarayıcı sayfası bu dosyanın İÇİNDEDİR (ayrı .html YOK).
 * Gemi geometrisi hâlâ `tools/fleet-forge.js` içindedir (gemilerin tek kaynağı).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'assets', 'models', 'ships');
const MANIFEST = path.join(ROOT, 'assets', 'manifests', 'assets.json');

/* Tarayıcı tarafı (tek dosya): gemiyi kurar, GLTFExporter ile GLB üretir,
   dosya istatistiklerini döndürür. `./fleet-forge.js` göreli yol olduğu için
   sayfa /tools/ altındaki adresten sunulur (bkz. startServer). */
const FLEET_BUILDER_HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<title>Fleet GLB Builder</title>
<script type="importmap">
{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}
</script>
<style>html,body{margin:0;background:#0b0f14;color:#cfd8e3;font:13px system-ui}</style>
</head>
<body>
<canvas id="cv" width="640" height="460"></canvas>
<script type="module">
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { build } from './fleet-forge.js';

const toB64 = (buf) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => { const s = String(fr.result || ''); const i = s.indexOf(','); res(i >= 0 ? s.slice(i + 1) : ''); };
  fr.onerror = rej;
  fr.readAsDataURL(new Blob([buf]));
});

function stats(root) {
  let tris = 0, meshes = 0;
  const names = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.name) names.push(o.name);
    if (o.isMesh && o.geometry) {
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  const box = new T.Box3().setFromObject(root);
  const size = box.getSize(new T.Vector3());
  const r3 = (v) => Math.round(v * 100) / 100;
  return {
    tris: Math.round(tris), meshes, names,
    bbox: {
      min: [r3(box.min.x), r3(box.min.y), r3(box.min.z)],
      max: [r3(box.max.x), r3(box.max.y), r3(box.max.z)],
      size: [r3(size.x), r3(size.y), r3(size.z)],
    },
  };
}

window.__buildFleetGlb = async (ship) => {
  const group = build(ship);
  const before = stats(group);
  const bytes = await new GLTFExporter().parseAsync(group, { binary: true });
  const b64 = await toB64(bytes);
  // Geri yükleme doğrulaması: üretilen GLB gerçekten açılıyor mu?
  const gltf = await new GLTFLoader().parseAsync(bytes.slice(0), '');
  const scene = gltf.scene || (gltf.scenes && gltf.scenes[0]);
  const after = stats(scene);
  return { b64, bytes: bytes.byteLength, before, after,
    images: (gltf.parser && gltf.parser.json && (gltf.parser.json.images || []).length) || 0,
    animations: (gltf.animations || []).length };
};
window.__fleetReady = true;
</script>
</body>
</html>`;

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
      /* Derleyici sayfası bellekten sunulur (ayrı .html dosyası yok).
         `./fleet-forge.js` göreli importu /tools/ altında çözüldüğü için yol böyle. */
      if (url === '/tools/fleet-builder.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(FLEET_BUILDER_HTML); return;
      }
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

/* Katalog (gemi adı + L/B/kind): assets.json'daki `fleet.ship.XX` kayıtlarından. */
function loadCatalog(man) {
  return SLUGS.map((slug, id) => {
    const m = man.models['fleet.ship.' + pad(id)] || {};
    const hull = m.hull || {};
    return { id, name: m.shipName || ('Gemi ' + id), L: hull.L || 16, B: hull.B || 5, kind: hull.kind || 'engine' };
  });
}
const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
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
  rows.push({ id, file: fileName, kb: Math.round(buf.length / 1024), tris: res.after.tris, dyn: dyn.length });
  console.log(`✔ ${fileName}  ${Math.round(buf.length / 1024)} KB · ${res.after.tris} üçgen · ${dyn.length} dinamik düğüm`);
}

await browser.close();
server.close();

man.counts = man.counts || {};
man.counts.models = Object.keys(man.models).length;
man.counts.roles = Object.keys(man.roles || {}).length;
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 1));   // 1 boşluk girintili, satır sonu yok (mevcut formatla birebir aynı)
/* Jet/sürat tekneleri (8, 11, 20, 21) su altı donanımı (dümen/pervane) ve
   yelken/çark içermez → dinamik düğüm beklenmez. */
const JET_BOATS = [8, 11, 20, 21];
const noDyn = rows.filter((r) => r.dyn === 0 && !JET_BOATS.includes(r.id));
console.log('✅ ' + rows.length + ' GLB yazıldı → assets/models/ships/ · manifest güncellendi');
if (noDyn.length) console.log('⚠ Dinamik düğüm yok:', noDyn.map((r) => r.id).join(', '));
if (errors.length) { console.log('⚠ sayfa hataları:'); for (const e of errors.slice(0, 10)) console.log('   - ' + e); }
if (noDyn.length || errors.length) process.exitCode = 2;