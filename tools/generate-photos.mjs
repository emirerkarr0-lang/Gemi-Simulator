/**
 * KART + MODEL GÖRSELLERİ PNG ÜRETİCİSİ
 * ---------------------------------------------------------------
 * Oyundaki 3D görselleri (gemi / balık / maden / külçe / sandık / varil / eşya /
 * olta / balık ağı / kürek / yükseltme / kaptan / fırın / fısfıs + TÜM Astra GLB nesneleri)
 * gerçek oyun motorunu başsız (headless) Chromium'da çalıştırıp PNG kaydeder.
 * Böylece oyun çalışırken pahalı "offscreen render" yapılmaz; kartlar doğrudan
 * hazır PNG'yi yükler.
 *
 * KULLANIM (terminal):
 *   1) npm i -D playwright
 *   2) npx playwright install chromium
 *   3) node tools/generate-photos.mjs
 *
 * ÇIKTI:
 *   assets/photos/<anahtar>.png    (örn. ship0.png, fish__levrek.png,
 *                                   ingot__bak__r__k__l__esi.png,
 *                                   astra__environment__ada-cami.png)
 *   assets/photos/manifest.json    (anahtar → png yolu eşlemesi; oyun bunu okur)
 *
 * HER FOTOĞRAF TERMİNALDE YAZILIR:
 *   • Çekim sırasında → "📸 <anahtar>"  (script.js'teki `[foto]` logu canlı aktarılır)
 *   • Diske yazılırken → "💾 [n/toplam] <anahtar> → <dosya> (x KB)"
 *   Böylece betiğin gerçekten çalıştığı adım adım görülür.
 *
 * OTOMATİK ALGILAMA: Gemi/eşya/nesne sayısı ELLE girilmez.
 *   • `window.__exportCardPhotos()` → builders (gemiler) + ITEMS / FISH / ORES /
 *     INGOT_DEFS / RODS / PADDLES / UPGRADES / WORKER_TIERS / ... dizilerinin TAMAMI.
 *   • `window.__exportAstraPhotos()` → manifestteki `astra.*` GLB anahtarlarının
 *     TAMAMI (balık, eşya, maden/külçe, atölye, liman, ada/çevre, karakter...).
 *
 * GLB ÖN YÜKLEME (ÖNEMLİ): Kart görselleri yalnız GLB şablonu YÜKLÜYSE yeni Astra
 * modelini kullanır; yüklü değilse prosedürel (eski Three.js) modele düşer. Bu
 * yüzden fotoğraf çekmeden ÖNCE tüm nesne GLB'leri indirilir
 * (`__glb.am.preload(__glb.objPreloadKeys())`) ve "Eski Nesne Modellerini Kullan"
 * ayarı geçici olarak KAPATILIR → fotoğraflar HER ZAMAN yeni GLB setinden çekilir.
 *
 * ÜÇ SET ÜRETİLİR (script.js `photoSrc` aktif ayara göre seçer):
 *   • Gemi:   `ship<i>`       → YENİ GLB filo PNG'si (oyun içi varsayılan mod).
 *             `shipLegacy<i>` → ESKİ prosedürel filo PNG'si ("Eski Gemi
 *                               Modellerini Kullan" açıkken).
 *   • Nesne:  `<anahtar>`          → YENİ Astra GLB PNG'si (varsayılan).
 *             `legacy.<anahtar>`   → ESKİ prosedürel Three.js PNG'si ("Eski Nesne
 *                                    Modellerini Kullan" ayarı AÇIKKEN kullanılır).
 *   • Astra:  `astra.<kategori>.<slug>` → her GLB modelinin tek tek fotoğrafı.
 * `photoSrc` (script.js) aktif moda göre doğru seti seçer; manifest'teki
 * `__fleet` sürümü bu betikteki FLEET_PHOTO_VER ile eşleşmelidir.
 *
 * PNG'LERİ SİLERSEN NE OLUR? assets/photos altındaki tüm PNG'leri silsen bile
 * bu betiği yeniden çalıştırmak TÜM görselleri ve manifest.json'u sıfırdan üretir.
 * Oyun çalışma anında da (PNG yoksa) kart görselini offscreen render ile üretir.
 *
 * NOT: Oyun Three.js'i CDN'den yüklediği için bu betiği çalıştırırken internet
 * bağlantısı gerekir. Betik, proje kökünde geçici bir yerel HTTP sunucusu açar.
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
/* Oyunda kullanılan TÜM kart/model aileleri otomatik sayılır; burada hangi
   ailelerin ZORUNLU olduğunu doğrularız. 'astra.' = gemi dışı GLB nesne seti,
   'ingot:' = Astra külçe modelleri (16 metal). */
const REQUIRED_PREFIXES = ['ship', 'rod', 'net', 'paddle', 'upg', 'item', 'captain', 'sprayer', 'ingotworker', 'furnace', 'fish:', 'ore:', 'ingot:', 'chest', 'barrel', 'astra.'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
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
  /* Sayfadaki foto üretim adımlarını CANLI terminale aktar:
     script.js her fotoğraf için `[foto] <anahtar>` yazar → burada "📸 <anahtar>" olur. */
  page.on('console', m => {
    const t = (m && m.text()) || '';
    if (t.indexOf('[foto]') === 0) { console.log('📸' + t.slice(6)); return; }
    if (m.type() === 'error') console.error('[sayfa]', t);
  });
  page.on('pageerror', e => console.error('[sayfa hatası]', String((e && e.message) || e)));

  console.log('▶ Oyun yükleniyor...');
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 120000 });

  // Oyun motoru hazır olana (dışa aktarma fonksiyonu tanımlanana) kadar bekle
  await page.waitForFunction(() => typeof window.__exportCardPhotos === 'function', null, { timeout: 120000 });
  // GLB asset manager (manifest) hazır mı? Nesne GLB'leri olmadan fotoğraflar
  // prosedürel (eski Three.js) modellerden çekilir.
  const glbReady = await page
    .waitForFunction(() => !!(window.__glb && window.__glb.am && window.__glb.am.manifest), null, { timeout: 120000 })
    .then(() => true).catch(() => false);
  if (!glbReady) console.warn('⚠ GLB asset manager hazır olmadı — nesne GLB fotoğrafları prosedürel modelden çekilecek');
  await page.waitForTimeout(1200);   // dokular/tema kurulsun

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

  /* ---- 2) ASTRA NESNE GLB'LERİ: fotoğraf çekmeden ÖNCE hepsi yüklenir ----
     Kart görselleri (balık, maden, külçe, eşya, olta, kürek, yükseltme, sandık,
     varil, kaptan, fırın, fısfıs) yalnız GLB şablonu hazırsa YENİ modeli kullanır.
     "Eski Nesne Modellerini Kullan" açıksa GLB'ler hiç yüklenmez → fotoğraflar
     eski prosedürel Three.js modellerinden çekilirdi. Bu yüzden:
       1) nesne modu geçici olarak yeni GLB'ye alınır,
       2) tüm astra.* anahtarları (ada/çevre/liman/atölye/karakter/eşya/…)
          indirilir ve doğrulanır. */
  console.log('▶ Astra nesne GLB modelleri ön yükleniyor…');
  const objects = await page.evaluate(async () => {
    try { if (window.__setObjectModelMode) window.__setObjectModelMode(false, false); } catch (_) {}
    const g = window.__glb;
    if (!g || !g.am || !g.am.manifest) return { ok: false, reason: 'GLB asset manager yok' };
    const keys = (g.objPreloadKeys ? g.objPreloadKeys() : []);
    const t0 = performance.now();
    let res = { total: 0, failed: [] };
    try { res = await g.am.preload(keys, { concurrency: 8 }); } catch (e) { return { ok: false, reason: (e && e.message) || String(e) }; }
    const astra = keys.filter(k => k.indexOf('astra.') === 0);
    return {
      ok: true,
      total: keys.length,
      ready: keys.filter(k => g.am.template(k)).length,
      astraTotal: astra.length,
      astraReady: astra.filter(k => g.am.template(k)).length,
      failedCount: (res.failed || []).length,
      failed: (res.failed || []).slice(0, 10),
      objectsEnabled: !!g.objectsEnabled,
      ms: Math.round(performance.now() - t0)
    };
  });
  if (objects.ok) {
    console.log(`▶ Nesne GLB hazır: ${objects.ready}/${objects.total} model · Astra ${objects.astraReady}/${objects.astraTotal} · ${objects.ms} ms · mod: ${objects.objectsEnabled ? 'YENİ GLB' : 'ESKİ PROSEDÜREL'}`);
    if (objects.failedCount) console.warn(`⚠ ${objects.failedCount} nesne GLB'si yüklenemedi: ${objects.failed.join(', ')}`);
    if (!objects.objectsEnabled) console.warn('⚠ Nesne model modu kapalı kaldı — kart fotoğrafları prosedürel modellerden çekilecek');
  } else {
    console.warn('⚠ Nesne GLB ön yüklemesi atlandı: ' + objects.reason);
  }

  console.log('▶ Kart fotoğrafları çekiliyor (gemi + eşya + balık + maden + külçe…)');
  const photos = await page.evaluate(() => window.__exportCardPhotos({ log: true }));

  /* ---- 3) ESKİ PROSEDÜREL FİLO: yalnız gemi PNG'leri (shipLegacy<i>) ---- */
  console.log('▶ Eski prosedürel filo gemileri render ediliyor…');
  const legacyShips = await page.evaluate(() => {
    try { if (window.__setShipModelMode) window.__setShipModelMode(true); } catch (_) {}
    return window.__exportCardPhotos({ shipsOnly: true, prefix: 'shipLegacy' });
  });
  Object.assign(photos, legacyShips || {});

  /* ---- 4) ASTRA GLB NESNE SETİ: manifestteki her astra.* anahtarı için PNG ----
     (ada/çevre, liman, atölye, karakter, eşya, maden/külçe, olta, kürek, yükseltme…) */
  console.log('▶ Astra GLB nesne fotoğrafları çekiliyor…');
  const astra = await page.evaluate(() => (typeof window.__exportAstraPhotos === 'function'
    ? window.__exportAstraPhotos({ log: true }) : null));
  let astraTotal = 0, astraMissing = [];
  if (astra) {
    Object.assign(photos, astra.photos || {});
    astraTotal = astra.total || 0;
    astraMissing = astra.missing || [];
    console.log(`▶ Astra fotoğrafları: ${Object.keys(astra.photos || {}).length}/${astraTotal} çekildi`);
  } else {
    console.warn('⚠ __exportAstraPhotos bulunamadı (script.js güncel değil?) — Astra fotoğrafları atlandı');
  }

  /* ---- 5) ESKİ (PROSEDÜREL) NESNE SETİ: "Eski Nesne Modellerini Kullan" için ----
     Ayar açıkken kart görselleri `legacy.<anahtar>` PNG'lerinden gelir (photoSrc).
     Nesne GLB modu kapatılır → build* fonksiyonları eski Three.js modellerini kurar. */
  console.log('▶ Eski prosedürel nesne modelleri render ediliyor (legacy.*)…');
  const legacyObjs = await page.evaluate(() => {
    try { if (window.__setObjectModelMode) window.__setObjectModelMode(true, false); } catch (_) {}
    return window.__exportCardPhotos({ objectsOnly: true, legacyObjects: true, log: true });
  });
  Object.assign(photos, legacyObjs || {});

  /* Manifest: __fleet sürümü + tüm anahtarlar. Eski/artık üretilmeyen kayıtlar
     yazılmaz → oyunda "hayalet" PNG yolu kalmaz. */
  const manifest = { __fleet: FLEET_PHOTO_VER };
  const written = new Set();
  const exported = Object.keys(photos || {});
  const totalOut = exported.length;
  let n = 0;
  for (const [key, dataUrl] of Object.entries(photos || {})) {
    n++;
    const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
    if (!m) { console.warn(`⚠ [${n}/${totalOut}] atlandı: ${key} (geçersiz PNG verisi)`); continue; }
    const buf = Buffer.from(m[1], 'base64');
    const file = safe(key) + '.png';
    fs.writeFileSync(path.join(OUT, file), buf);
    manifest[key] = 'assets/photos/' + file;
    written.add(file);
    console.log(`💾 [${n}/${totalOut}] ${key} → ${file} (${(buf.length / 1024).toFixed(1)} KB)`);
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
  /* Astra GLB nesne seti: manifestteki her anahtarın fotoğrafı olmalı. */
  const astraKeys = exported.filter(k => k.startsWith('astra.'));
  /* ESKİ nesne seti: her gemi dışı kart anahtarının `legacy.<anahtar>` karşılığı
     olmalı ("Eski Nesne Modellerini Kullan" açıkken bu PNG'ler gösterilir). */
  const legacyObjKeys = exported.filter(k => k.startsWith('legacy.'));
  const objKeys = exported.filter(k => !/^ship/.test(k) && !k.startsWith('astra.') && !k.startsWith('legacy.'));
  for (const k of objKeys) {
    if (!exported.includes('legacy.' + k)) problems.push('eski nesne PNG yok: legacy.' + k);
  }
  if (astraTotal && astraKeys.length !== astraTotal) {
    problems.push(`Astra fotoğraf sayısı uyuşmuyor: ${astraKeys.length} PNG ≠ ${astraTotal} GLB`);
  }
  if (astraMissing.length) {
    problems.push(`${astraMissing.length} Astra GLB fotoğrafı üretilemedi`);
    for (const k of astraMissing.slice(0, 20)) problems.push('   · ' + k);
  }
  if (objects.ok && objects.objectsEnabled === false) {
    problems.push('nesne model modu kapalı kaldı — kart fotoğrafları prosedürel modelden üretilmiş olabilir');
  }
  if (problems.length) {
    console.error('❌ Doğrulama sorunları (' + problems.length + '):');
    for (const s of problems.slice(0, 40)) console.error('   - ' + s);
    if (problems.length > 40) console.error('   …');
  } else {
    console.log('✅ Doğrulama: ' + exported.length + ' model anahtarının tamamı doğru yolda.');
  }
  if (removed) console.log('🧹 ' + removed + ' eski PNG silindi.');
  const nShips = exported.filter(k => /^ship\d+$/.test(k)).length;
  const nLegacy = exported.filter(k => /^shipLegacy\d+$/.test(k)).length;
  const nItems = exported.filter(k => k.startsWith('item')).length;
  const nIngots = exported.filter(k => k.startsWith('ingot:')).length;
  const nNets = exported.filter(k => /^net\d+$/.test(k)).length;
  console.log(`   🚢 ${nShips} GLB gemi · 🪵 ${nLegacy} eski gemi · 🛍️ ${nItems} eşya · 🥅 ${nNets} balık ağı · 🧱 ${nIngots} külçe · 🧊 ${astraKeys.length} Astra GLB nesne · 🕰️ ${legacyObjKeys.length} eski nesne fotoğrafı`);
  console.log(`✅ Tamam: ${n} PNG → assets/photos/  (manifest.json dahil, __fleet=${FLEET_PHOTO_VER})`);

  await browser.close();
  server.close();
  if (problems.length) process.exitCode = 2;
})().catch(err => { console.error('❌ Hata:', err); process.exit(1); });