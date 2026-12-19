#!/usr/bin/env node
/* GLB ARAÇ KUTUSU — ÖNİZLEME + EKRAN GÖRÜNTÜSÜ + İÇERİK DENETİMİ (tek dosya)
 * ---------------------------------------------------------------
 * Üç iş, tek dosya:
 *   1) TARAYICIDA ÖNİZLEME:
 *        node tools/glb-preview.mjs serve            (varsayılan port 8137)
 *      → terminalde verilen adresi aç, model yollarını yaz, "Göster"e bas.
 *
 *   2) PNG EKRAN GÖRÜNTÜSÜ (birden fazla model tek görselde ızgara olarak):
 *        node tools/glb-preview.mjs shot cikti.png "a.glb,b.glb" [view] [kolon] [hücre]
 *      view: front (varsayılan) | side | top | back
 *
 *   3) İÇERİK DENETİMİ (tarayıcı GEREKMEZ; JSON çıktı: ölçü, mesh, materyal, animasyon, düğümler):
 *        node tools/glb-preview.mjs inspect assets/models/ships/fleet-00-galleon.glb
 *      Kısayol: doğrudan dosya da verilebilir →  node tools/glb-preview.mjs <dosya.glb> ...
 *
 * GEREKSİNİM: `serve` ve `shot` için Playwright/Chromium (`npx playwright install chromium`).
 *             `inspect` yalnız `three` paketini kullanır (projede kurulu).
 * ---------------------------------------------------------------
 * NOT: Önizleme sayfası bu dosyanın içinde gömülüdür (ayrı .html dosyası YOK).
 *      three.js projede kuruluysa yerel `node_modules/three`, değilse CDN kullanılır.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8'
};

/* three.js kaynağı: yerel kurulum varsa ondan, yoksa CDN'den. */
const LOCAL_THREE = fs.existsSync(path.join(ROOT, 'node_modules', 'three', 'build', 'three.module.js'));
const IMPORTMAP = LOCAL_THREE
  ? { imports: { three: '/node_modules/three/build/three.module.js', 'three/addons/': '/node_modules/three/examples/jsm/' } }
  : { imports: { three: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', 'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/' } };

const HELP = `GLB ARAÇ KUTUSU — kullanım:

  node tools/glb-preview.mjs serve [port]
      Tarayıcıda önizleme sunucusu açar (varsayılan port 8137).

  node tools/glb-preview.mjs shot <cikti.png> "<dosya[,dosya2,...]>" [view] [kolon] [hucre]
      Modelleri ızgara olarak PNG'ye çeker. view: front | side | top | back

  node tools/glb-preview.mjs inspect <dosya.glb> [dosya2.glb ...]
      Modelin ölçüsünü/mesh/materyal/animasyon/düğüm listesini JSON olarak yazar.

  Örnek:
    node tools/glb-preview.mjs inspect assets/models/ships/fleet-00-galleon.glb
    node tools/glb-preview.mjs shot tools/_preview.png "assets/models/ships/fleet-00-galleon.glb" front 1 600
    node tools/glb-preview.mjs serve`;

/* Önizleme sayfası (tek dosya): ?files=a.glb,b.glb&view=front&cols=5&cell=300 */
const PAGE = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<title>GLB Önizleme</title>
<style>
  html, body { margin: 0; background: #101418; overflow: hidden; }
  #c { display: block; }
  #labels { position: fixed; inset: 0; pointer-events: none; font: 11px/1.2 monospace; color: #d7e6f2; }
  #labels div { position: absolute; text-align: center; text-shadow: 0 1px 2px #000; }
  #form { position: fixed; left: 0; top: 0; right: 0; padding: 14px 16px; background: rgba(9,13,17,.95);
          border-bottom: 1px solid #22303c; font: 13px system-ui; color: #cfd8e3; }
  #form input { width: 62%; padding: 7px 9px; background: #141b22; color: #e8f1f8;
                border: 1px solid #2b3a48; border-radius: 6px; }
  #form select, #form button { padding: 7px 10px; margin-left: 6px; background: #18222c; color: #e8f1f8;
                border: 1px solid #2b3a48; border-radius: 6px; cursor: pointer; }
  #form button { background: #2b6cb0; border-color: #2b6cb0; }
  #form small { display: block; margin-top: 7px; color: #8aa0b3; }
  #err { position: fixed; left: 16px; bottom: 16px; color: #ff8f7a; font: 12px monospace; }
</style>
<script type="importmap">${JSON.stringify(IMPORTMAP)}</script>
</head>
<body>
<canvas id="c"></canvas><div id="labels"></div>
<div id="form" hidden>
  <input id="q" placeholder="assets/models/...glb, assets/models/...glb">
  <select id="v">
    <option value="front">ön</option><option value="side">yan</option>
    <option value="top">üst</option><option value="back">arka</option>
  </select>
  <button id="go">Göster</button>
  <small>Birden fazla model için virgülle ayır. Örnek: assets/models/ships/fleet-00-galleon.glb</small>
</div>
<div id="err"></div>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const params = new URLSearchParams(location.search);
const files = (params.get('files') || '').split(',').map((s) => s.trim()).filter(Boolean);
const view = params.get('view') || 'front';      // front | side | top | back
const COLS = Math.max(1, Math.min(6, +(params.get('cols') || 5)));
const CELL = +(params.get('cell') || 300);

/* Model yolu verilmediyse: yol giriş kutusunu göster. */
if (!files.length) {
  const form = document.getElementById('form');
  form.hidden = false;
  document.getElementById('go').onclick = () => {
    const q = document.getElementById('q').value.trim();
    if (!q) return;
    location.search = '?files=' + encodeURIComponent(q) + '&view=' + document.getElementById('v').value;
  };
  document.getElementById('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('go').click(); });
  window.__ready = true;
}

const rows = Math.ceil(files.length / COLS);
const W = COLS * CELL, H = Math.max(1, rows) * CELL;
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true });
renderer.setSize(W, H); renderer.setPixelRatio(1);
renderer.setClearColor(0x101418);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2.0));
const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(3, 6, 4); scene.add(dl);
const dl2 = new THREE.DirectionalLight(0xaaddff, 0.9); dl2.position.set(-4, 3, -3); scene.add(dl2);
const loader = new GLTFLoader();
const labels = document.getElementById('labels');
const errBox = document.getElementById('err');
const load = (f0) => new Promise((res) => {
  const f = /^(https?:|\\/)/.test(f0) ? f0 : '/' + f0;
  loader.load(f, (g) => res(g), undefined, () => { errBox.textContent = 'yüklenemedi: ' + f0; res(null); });
});
for (let i = 0; i < files.length; i++) {
  const gltf = await load(files[i]);
  const col = i % COLS, row = (i / COLS) | 0;
  const cx = col * CELL + CELL / 2, cy = H - (row * CELL + CELL / 2);
  if (!gltf) continue;
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3(); box.getSize(size);
  const center = new THREE.Vector3(); box.getCenter(center);
  const s = (CELL * 0.72) / Math.max(size.x, size.y, size.z, 1e-6);
  const holder = new THREE.Group();
  root.position.set(-center.x, -center.y, -center.z);
  holder.add(root);
  holder.scale.setScalar(s);
  holder.position.set(cx, cy, 0);
  if (view === 'side') holder.rotation.set(0, Math.PI / 2, 0);
  if (view === 'back') holder.rotation.set(0, Math.PI, 0);
  if (view === 'top') holder.rotation.set(-Math.PI / 2, 0, 0);
  scene.add(holder);
  /* zemin ızgarası + eksen oku (+X kırmızı, +Z mavi) */
  const baseY = cy - s * (size.y / 2);
  const grid = new THREE.GridHelper(CELL * 0.66, 8, 0x22303c, 0x1a242e);
  grid.position.set(cx, baseY, 0);
  scene.add(grid);
  const ax = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(cx, baseY, 0), CELL * 0.3, 0xff5555, 0.1 * CELL, 0.05 * CELL);
  const az = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(cx, baseY, 0), CELL * 0.3, 0x5599ff, 0.1 * CELL, 0.05 * CELL);
  scene.add(ax, az);
  const lab = document.createElement('div');
  lab.style.left = (col * CELL) + 'px'; lab.style.top = (row * CELL + CELL - 34) + 'px'; lab.style.width = CELL + 'px';
  lab.textContent = files[i].split('/').slice(-2).join('/') + ' | ' +
    size.toArray().map((n) => +n.toFixed(2)).join('×') +
    (gltf.animations && gltf.animations.length ? ' | anim:' + gltf.animations.map((a) => a.name).join(',') : '');
  labels.appendChild(lab);
}
if (files.length) {
  const cam = new THREE.PerspectiveCamera(32, W / H, 1, 200000);
  const D = (H / 2) / Math.tan((32 * Math.PI / 180) / 2) * 1.12;
  cam.position.set(W / 2, H / 2, D);
  cam.lookAt(W / 2, H / 2, 0);
  renderer.render(scene, cam);
}
window.__ready = true;
</script>
</body>
</html>`;

/* ---------- Statik sunucu (önizleme sayfası bellekte, diğer her şey diskten) ---------- */
function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/__glb_preview' || url === '/__glb_preview/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PAGE); return;
    }
    if (url === '/') url = '/index.html';
    const fp = path.join(ROOT, url);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/* ---------- 1) TARAYICIDA ÖNİZLEME ---------- */
async function serve(port) {
  const server = await startServer(port);
  const base = 'http://127.0.0.1:' + server.address().port;
  console.log('▶ GLB önizleme açık: ' + base + '/__glb_preview');
  console.log('  Örnek: ' + base + '/__glb_preview?files=assets/models/ships/fleet-00-galleon.glb');
  console.log('  Durdurmak için Ctrl+C');
}

/* ---------- 2) PNG EKRAN GÖRÜNTÜSÜ ---------- */
async function shot(outFile, filesCsv, view = 'front', cols = 5, cell = 300) {
  const files = String(filesCsv || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!files.length) {
    console.error('✖ Model yolu vermedin. Örnek: node tools/glb-preview.mjs shot tools/_preview.png "assets/models/...glb"');
    process.exitCode = 1; return;
  }
  const { chromium } = await import('playwright');
  const server = await startServer(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = base + '/__glb_preview?files=' + encodeURIComponent(files.join(','))
    + '&view=' + encodeURIComponent(view) + '&cols=' + cols + '&cell=' + cell;
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  try { await page.waitForFunction('window.__ready === true', null, { timeout: 90000 }); }
  catch (e) { errors.push('zaman aşımı: ' + e.message); }
  await page.waitForTimeout(400);
  const out = path.resolve(outFile);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, fullPage: true });
  await browser.close(); server.close();
  console.log('✅ PNG yazıldı: ' + out + '  (' + files.length + ' model)');
  if (errors.length) { console.log('⚠ sayfa uyarıları: ' + errors.slice(0, 6).join(' | ')); process.exitCode = 2; }
}

/* ---------- 3) İÇERİK DENETİMİ (tarayıcısız) ---------- */
function parseGLB(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB değil');
  let off = 12, json = null;
  while (off < buf.length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(data));
    off += 8 + len;
  }
  return json;
}

async function inspect(files) {
  let THREE;
  try { THREE = await import('three'); }
  catch (_) { console.error('✖ "three" paketi kurulu değil → npm i -D three'); process.exitCode = 1; return; }
  const nodeMatrix = (n) => {
    const m = new THREE.Matrix4();
    if (n.matrix) return m.fromArray(n.matrix);
    const t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    return m.compose(new THREE.Vector3(...t), new THREE.Quaternion(...r), new THREE.Vector3(...s));
  };
  for (const rel of files) {
    const file = path.resolve(rel);
    try {
      const json = parseGLB(fs.readFileSync(file));
      const scene = json.scenes[json.scene || 0];
      const box = new THREE.Box3(), v = new THREE.Vector3();
      const names = [];
      let meshCount = 0, tri = 0;
      const mats = new Set();
      const walk = (idx, parentM) => {
        const n = json.nodes[idx];
        const m = parentM.clone().multiply(nodeMatrix(n));
        names.push(n.name || ('#' + idx));
        if (n.mesh != null) {
          meshCount++;
          for (const p of json.meshes[n.mesh].primitives) {
            if (p.material != null) mats.add(json.materials[p.material].name || ('mat' + p.material));
            const acc = json.accessors[p.attributes.POSITION];
            if (acc && acc.min && acc.max) {
              for (let i = 0; i < 8; i++) {
                v.set(i & 1 ? acc.max[0] : acc.min[0], i & 2 ? acc.max[1] : acc.min[1], i & 4 ? acc.max[2] : acc.min[2]).applyMatrix4(m);
                box.expandByPoint(v);
              }
            }
            if (p.indices != null) tri += (json.accessors[p.indices].count / 3) | 0;
            else if (acc) tri += (acc.count / 3) | 0;
          }
        }
        for (const c of (n.children || [])) walk(c, m);
      };
      for (const idx of scene.nodes) walk(idx, new THREE.Matrix4());
      const size = new THREE.Vector3(); box.getSize(size);
      const center = new THREE.Vector3(); box.getCenter(center);
      const anims = (json.animations || []).map((a) => ({
        name: a.name || 'anim', channels: a.channels.length,
        targets: [...new Set(a.channels.map((c) => (json.nodes[c.target.node] || {}).name))].slice(0, 6)
      }));
      const matInfo = (json.materials || []).map((mm) => ({
        name: mm.name,
        color: mm.pbrMetallicRoughness && mm.pbrMetallicRoughness.baseColorFactor,
        tex: !!(mm.pbrMetallicRoughness && mm.pbrMetallicRoughness.baseColorTexture),
        doubleSided: !!mm.doubleSided
      }));
      console.log(JSON.stringify({
        file: path.relative(process.cwd(), file).replace(/\\/g, '/'),
        size: size.toArray().map((x) => +x.toFixed(2)),
        center: center.toArray().map((x) => +x.toFixed(2)),
        minY: +box.min.y.toFixed(2), meshes: meshCount, tris: tri,
        materials: [...mats], matInfo, textures: (json.textures || []).length,
        animations: anims, nodes: names.slice(0, 14), nodeCount: names.length
      }));
    } catch (e) {
      console.log(JSON.stringify({ file: rel, error: String((e && e.message) || e) }));
      process.exitCode = 2;
    }
  }
}

/* ---------- Komut satırı ---------- */
const [mode, ...rest] = process.argv.slice(2);
const isGlb = (s) => /\.(glb|gltf)$/i.test(String(s || ''));
if (!mode || mode === '-h' || mode === '--help' || mode === 'help') {
  console.log(HELP);
} else if (mode === 'serve') {
  await serve(parseInt(rest[0], 10) || 8137);
} else if (mode === 'shot' || mode === '--png' || mode === 'screenshot') {
  await shot(rest[0] || 'tools/_glb-preview.png', rest[1] || '', rest[2] || 'front', rest[3] || 5, rest[4] || 300);
} else if (mode === 'inspect') {
  if (!rest.length) { console.error('✖ Dosya vermedin.\n'); console.log(HELP); process.exitCode = 1; }
  else await inspect(rest);
} else if (isGlb(mode)) {
  await inspect([mode, ...rest]);        // kısayol: doğrudan dosya verildi → denetle
} else {
  console.log(HELP); process.exitCode = 1;
}