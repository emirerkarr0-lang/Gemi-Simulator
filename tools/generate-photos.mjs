/**
 * KART GÖRSELLERİ PNG ÜRETİCİSİ
 * ---------------------------------------------------------------
 * Oyundaki 3D kart görsellerini (gemi / balık / maden / sandık / varil)
 * gerçek oyun motorunu başsız (headless) Chromium'da çalıştırıp PNG olarak
 * kaydeder. Böylece oyun çalışırken pahalı "offscreen render" yapılmaz;
 * kartlar doğrudan hazır PNG'yi yükler.
 *
 * KULLANIM (terminal):
 *   1) npm i -D playwright
 *   2) npx playwright install chromium
 *   3) node tools/generate-photos.mjs
 *
 * ÇIKTI:
 *   assets/photos/<anahtar>.png   (örn. ship0.png, fish__levrek.png)
 *   assets/photos/manifest.json   (anahtar → png yolu eşlemesi; oyun bunu okur)
 *
 * NOT: Oyun Three.js'i CDN'den yüklediği için bu betiği çalıştırırken
 * internet bağlantısı gerekir. Betik, proje kökünde geçici bir yerel HTTP
 * sunucusu açar ve oyunu oradan yükler.
 *
 * OTOMATİK ALGILAMA: Gemi ve eşya sayısı ELLE girilmez. Betik, oyun içindeki
 * `window.__exportCardPhotos()` fonksiyonunu çağırır; o fonksiyon script.js'teki
 * `builders` (gemiler) ve `ITEMS` (eşyalar) dizilerinin TAMAMINI gezer.
 *
 * İKİ GEMİ SETİ ÜRETİLİR:
 *   • `ship<i>`       → YENİ GLB filo modelinin PNG'si (oyun içi varsayılan mod).
 *                       Üretimden önce tüm filo GLB'leri yüklenir ve gövdeye
 *                       uygulanır (`__shipModels.preloadAll()`), doğrulanır.
 *   • `shipLegacy<i>` → ESKİ prosedürel filo modelinin PNG'si ("Eski Gemi
 *                       Modellerini Kullan" ayarı açıkken kullanılır).
 * `photoSrc` (script.js) aktif moda göre doğru seti seçer; manifest'teki
 * `__fleet` sürümü bu betikteki FLEET_PHOTO_VER ile eşleşmelidir.
 *
 * PNG'LERİ SİLERSEN NE OLUR? assets/photos altındaki tüm PNG'leri silsen bile
 * bu betiği yeniden çalıştırmak TÜM görselleri (gemi, eşya, olta, kürek, balık,
 * maden, sandık, varil, kaptan, yükseltme) ve manifest.json'u sıfırdan üretir.
 * Oyun çalışma anında da (PNG yoksa) kart görselini offscreen render ile üretir.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'photos');
/* Gemi PNG'leri yalnız bu sürümle üretilmiş manifest'te kullanılır.
   DİKKAT: script.js içindeki FLEET_PHOTO_VER ile AYNI olmalı.
   v3: ship<i> = GLB filo PNG'si · shipLegacy<i> = prosedürel filo PNG'si */
const FLEET_PHOTO_VER = 3;
/* Oyunda kullanılan TÜM 3D kart modelleri __exportCardPhotos() üzerinden
   otomatik sayılır; burada hangi ailelerin zorunlu olduğunu doğrularız. */
const REQUIRED_PREFIXES = ['ship', 'rod', 'paddle', 'upg', 'item', 'captain', 'sprayer', 'ingotworker', 'furnace', 'fish:', 'ore:', 'chest', 'barrel'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function startServer() {
  return new Promise(resolve => {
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

// Dosya adı için anahtarı güvenli hale getirir: "fish:Palamut" → "fish__palamut"
const safe = k => k.replace(/[^a-z0-9._-]+/gi, '__').toLowerCase();

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  console.log(`▶ Yerel sunucu: http://127.0.0.1:${port}`);

  const browser = await chromium.launch({
    args: [
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage'
    ]
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error') console.error('[sayfa]', m.text()); });

  console.log('▶ Oyun yükleniyor...');
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 120000 });

  // Oyun motoru hazır olana (dışa aktarma fonksiyonu tanımlanana) kadar bekle
  await page.waitForFunction(() => typeof window.__exportCardPhotos === 'function', null, { timeout: 120000 });
  await page.waitForTimeout(1500);   // dokular/tema kurulsun

  /* ---- 1) YENİ GLB FİLO: yeni model modu zorlanır + tüm gemi GLB'leri yüklenir ---- */
  const fleet = await page.evaluate(async () => {
    try { if (window.__setShipModelMode) window.__setShipModelMode(false); } catch (_) {}
    const t0 = performance.now();
    let loaded = 0;
    try { if (window.__shipModels && window.__shipModels.preloadAll) loaded = await window.__shipModels.preloadAll(); } catch (_) {}
    const d = (window.__shipModelsDiag ? window.__shipModelsDiag() : null) || {};
    return { loaded, ms: Math.round(performance.now() - t0), ships: d.ships || 0,
      glbReady: d.glbReady || 0, applied: d.applied || 0 };
  });
  console.log(`▶ GLB filo hazır: ${fleet.applied}/${fleet.ships} gemi gövdeye uygulandı (${fleet.ms} ms)`);
  if (fleet.ships && fleet.applied < fleet.ships) {
    console.warn(`⚠ ${fleet.ships - fleet.applied} gemi GLB'si uygulanamadı → o gemiler prosedürel gövdeyle render edilir`);
  }

  console.log('▶ Görseller render ediliyor (yeni GLB filo)…');
  const photos = await page.evaluate(() => window.__exportCardPhotos());

  /* ---- 2) ESKİ PROSEDÜREL FİLO: yalnız gemi PNG'leri (shipLegacy<i>) ---- */
  console.log('▶ Eski prosedürel filo gemileri render ediliyor…');
  const legacyShips = await page.evaluate(() => {
    try { if (window.__setShipModelMode) window.__setShipModelMode(true); } catch (_) {}
    return window.__exportCardPhotos({ shipsOnly: true, prefix: 'shipLegacy' });
  });
  Object.assign(photos, legacyShips || {});

  /* Manifest: __fleet sürümü + tüm anahtarlar. Eski/artık üretilmeyen kayıtlar
     yazılmaz → oyunda "hayalet" PNG yolu kalmaz. */
  const manifest = { __fleet: FLEET_PHOTO_VER };
  const written = new Set();
  const exported = Object.keys(photos || {});
  let n = 0;
  for (const [key, dataUrl] of Object.entries(photos || {})) {
    const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
    if (!m) { console.warn('⚠ atlandı:', key); continue; }
    const file = safe(key) + '.png';
    fs.writeFileSync(path.join(OUT, file), Buffer.from(m[1], 'base64'));
    manifest[key] = 'assets/photos/' + file;
    written.add(file);
    n++;
  }
  /* Artık üretilmeyen eski PNG'leri sil (ör. kaldırılan eşya/cevherler). */
  let removed = 0;
  for (const f of fs.readdirSync(OUT)) {
    if (!f.toLowerCase().endsWith('.png')) continue;
    if (!written.has(f)) { try { fs.unlinkSync(path.join(OUT, f)); removed++; } catch (_) {} }
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  /* ---- DOĞRULAMA: her 3D modelin PNG'si var mı ve yolu doğru mu? ---- */
  const problems = [];
  for (const key of exported) {
    const rel = manifest[key];
    if (!rel) { problems.push('manifest kaydı yok: ' + key); continue; }
    if (!fs.existsSync(path.join(ROOT, rel))) problems.push('dosya yok: ' + key + ' → ' + rel);
  }
  for (const p of REQUIRED_PREFIXES) {
    if (!exported.some(k => k.startsWith(p))) problems.push('model ailesi eksik: ' + p);
  }
  if (!exported.some(k => /^ship\d+$/.test(k))) problems.push('hiç gemi fotoğrafı üretilmedi');
  /* Yeni GLB filo + eski prosedürel filo setleri birebir eşleşmeli. */
  const shipIds = exported.filter(k => /^ship\d+$/.test(k)).map(k => k.slice(4));
  for (const id of shipIds) {
    if (!exported.includes('shipLegacy' + id)) problems.push('eski filo PNG yok: shipLegacy' + id);
  }
  if (fleet.ships && shipIds.length !== fleet.ships) {
    problems.push(`gemi sayısı uyuşmuyor: ${shipIds.length} PNG ≠ ${fleet.ships} gemi`);
  }
  if (fleet.ships && fleet.applied < fleet.ships) {
    problems.push(`${fleet.ships - fleet.applied} gemi GLB'si uygulanamadı (PNG'ler prosedürel gövdeyle üretildi)`);
  }
  if (problems.length) {
    console.error('❌ Doğrulama sorunları (' + problems.length + '):');
    for (const s of problems.slice(0, 40)) console.error('   - ' + s);
    if (problems.length > 40) console.error('   …');
  } else {
    console.log('✅ Doğrulama: ' + exported.length + ' 3D model anahtarının tamamı doğru yolda.');
  }
  if (removed) console.log('🧹 ' + removed + ' eski PNG silindi.');
  const nShips = exported.filter(k => /^ship\d+$/.test(k)).length;
  const nLegacy = exported.filter(k => /^shipLegacy\d+$/.test(k)).length;
  const nItems = exported.filter(k => k.startsWith('item')).length;
  console.log(`   🚢 ${nShips} GLB gemi · 🪵 ${nLegacy} eski gemi · 🛍️ ${nItems} eşya fotoğrafı`);
  console.log(`✅ Tamam: ${n} PNG → assets/photos/  (manifest.json dahil, __fleet=${FLEET_PHOTO_VER})`);

  await browser.close();
  server.close();
  if (problems.length) process.exitCode = 2;
})().catch(err => { console.error('❌ Hata:', err); process.exit(1); });
