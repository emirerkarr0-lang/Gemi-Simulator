/**
 * GEMI SIMULATOR — PHASE 2 DOĞRULAMA / PERFORMANS TESTİ (başsız)
 * ---------------------------------------------------------------
 * Gerçek oyunu headless Chromium'da (swiftshader WebGL) yükler ve Phase 2
 * optimizasyonlarını programatik olarak doğrular.
 * KULLANIM: node tools/perf-test.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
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
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const failures = [];
function check(name, cond, extra) {
  console.log((cond ? '  ✔ ' : '  ✘ ') + name + (extra !== undefined ? '  →  ' + JSON.stringify(extra) : ''));
  if (!cond) failures.push(name);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const consoleErrors = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));

  console.log('▶ Yerel sunucu :' + port);
  await page.goto(`http://127.0.0.1:${port}/index.html?ph2test=1`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => typeof window.__ph2 === 'object', null, { timeout: 120000 });
  await page.waitForFunction(() => typeof window.__exportCardPhotos === 'function', null, { timeout: 120000 });
  await sleep(1500);

  console.log('\n=== 1) ÖNYÜKLEME / DÜNYA KURULUMU ===');
  check('__ph2 test kancası yüklendi', await page.evaluate(() => typeof window.__ph2 === 'object'));

  const world = await page.evaluate(() => {
    window.__ph2.createWorld('PerfTest', 'normal', 12345);
    return { harborIndexSize: window.__ph2.harborIndexSize(), harbors: window.__ph2.harborIslands().length };
  });
  check('Dünya kuruldu ve liman indeksi tam', world.harborIndexSize === world.harbors && world.harbors >= 1, world);

  console.log('\n=== 2) İŞÇİ AI ===');
  const workerRun = await page.evaluate(() => {
    window.__ph2.setMoney(100000000);
    window.__ph2.hireWorker(0); window.__ph2.hireWorker(0); window.__ph2.hireWorker(0);
    for (let i = 0; i < 7200; i++) window.__ph2.updateWorkers(1 / 60);   // 120 sn sim
    const ws = window.__ph2.workers();
    return {
      n: ws.length,
      totalDeliveries: ws.reduce((s, w) => s + (w.deliveries | 0), 0),
      nan: ws.some(w => !isFinite(w.x) || !isFinite(w.z) || !isFinite(w.th)),
      moved: ws.some(w => Math.abs(w.x) > 1 || Math.abs(w.z) > 1),
      states: ws.map(w => w.state)
    };
  });
  check('3 işçi alındı ve hareket etti', workerRun.n === 3 && workerRun.moved, workerRun);
  check('İşçiler teslimat yaptı (rota/ekonomi çalışıyor)', workerRun.totalDeliveries > 0, workerRun.totalDeliveries);
  check('İşçi konumlarında NaN yok', !workerRun.nan);

  const sepSparse = await page.evaluate(() => window.__ph2.verifySeparate(20, 80, 400));
  check('Seyrek: her iki yöntem de çakışmayı azaltıyor', sepSparse.violPairs <= sepSparse.violBefore && sepSparse.violGrid <= sepSparse.violBefore, sepSparse);
  check('Seyrek: grid ↔ ikili sonuç farkı sınırlı (< minD)', sepSparse.maxDeltaSparse < 17, sepSparse.maxDeltaSparse);
  const sepDense = await page.evaluate(() => window.__ph2.verifySeparate(30, 40, 40));
  check('Yoğun: grid da çakışmayı azaltıyor', sepDense.violGrid <= sepDense.violBefore, sepDense);
  const sepWide = await page.evaluate(() => window.__ph2.verifySeparate(150, 20, 120));
  check('Kalabalık: grid de çakışmayı azaltıyor', sepWide.violGrid <= sepWide.violBefore, sepWide);

  const bench = await page.evaluate(() => ({
    b3: window.__ph2.benchSeparate(3, 6, 800),
    b30: window.__ph2.benchSeparate(30, 6, 400),
    b90: window.__ph2.benchSeparate(90, 6, 200),
    b200: window.__ph2.benchSeparate(200, 6, 100),
    b400: window.__ph2.benchSeparate(400, 6, 40)
  }));
  console.log('  ℹ separation (pairsMs / gridMs):');
  for (const k of ['b3', 'b30', 'b90', 'b200', 'b400']) console.log('     n=' + bench[k].n + '  ' + bench[k].pairsMs.toFixed(2) + ' / ' + bench[k].gridMs.toFixed(2));

  console.log('\n=== 3) MİNİ GÖRÜNTÜLEYİCİ (RENDERER HAVUZU) ===');
  const mini = await page.evaluate(() => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:200px';
    document.body.appendChild(host);
    window.__ph2.mountMiniViewer(host, window.__ph2.buildWorldModel(9), { speed: 0.4 });
    for (let i = 0; i < 20; i++) window.__ph2.renderMiniViews(1 / 60);
    const midActive = window.__ph2.miniStats();
    window.__ph2.unmountMiniViewer(host);
    let maxPool = 0, maxActive = 0;                       // 30 kez aç/kapa → havuz sınırlı kalmalı
    for (let i = 0; i < 30; i++) {
      window.__ph2.mountMiniViewer(host, window.__ph2.buildWorldModel(i + 1), {});
      const s = window.__ph2.miniStats(); maxPool = Math.max(maxPool, s.pool); maxActive = Math.max(maxActive, s.active);
      window.__ph2.renderMiniViews(1 / 60);
      window.__ph2.unmountMiniViewer(host);
    }
    const after = window.__ph2.miniStats();
    host.remove();
    return { midActive, maxPool, maxActive, after };
  });
  check('Mini viewer açıldı ve çizildi', mini.midActive.active === 1, mini.midActive);
  check('Aynı anda tek havuz bağlamı aktif', mini.maxActive === 1, mini.maxActive);
  check('Renderer havuzu sınırlı (≤ 3)', mini.maxPool <= 3, mini.maxPool);
  check('Kapanınca aktif görüntüleyici kalmadı', mini.after.active === 0, mini.after);

  // Havuz kaynak yönetimi: "miniOwned" (para modeli) kapanışta dispose edilir;
  // paylaşılan gemi klonu (geometry/material ana oyunla ortak) dispose EDİLMEZ → hata olmamalı.
  const mini2 = await page.evaluate(() => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:250px;top:0;width:200px;height:200px';
    document.body.appendChild(host);
    for (let i = 0; i < 10; i++) {
      window.__ph2.mountMiniViewer(host, window.__ph2.buildMoneyModel(), { speed: 0.4 });
      window.__ph2.renderMiniViews(1 / 60);
      window.__ph2.unmountMiniViewer(host);
    }
    for (let i = 0; i < 5; i++) {
      window.__ph2.mountMiniViewer(host, window.__ph2.shipClone(0), { tour: true });
      window.__ph2.renderMiniViews(1 / 60);
      window.__ph2.unmountMiniViewer(host);
    }
    const st = window.__ph2.miniStats();
    host.remove();
    return st;
  });
  check('Para modeli & paylaşılan gemi klonu aç/kapa hatasız', mini2.active === 0, mini2);

  console.log('\n=== 4) DÜNYA ÖNİZLEME CACHE ===');
  const wc = await page.evaluate(() => {
    const si = document.getElementById('wcSeed');
    const setSeed = s => { if (si) si.value = String(s); };
    setSeed(555); window.__ph2.refreshWcGlobe();
    const c1 = window.__ph2.wcCacheSize();
    setSeed(555); window.__ph2.refreshWcGlobe();          // aynı tohum → yeni girdi YOK
    const c2 = window.__ph2.wcCacheSize();
    for (let s = 1000; s < 1012; s++) { setSeed(s); window.__ph2.refreshWcGlobe(); }
    return { c1, c2, c3: window.__ph2.wcCacheSize() };    // cache sınırlı kalmalı
  });
  check('Önizleme cache aynı tohumu tekrar üretmiyor', wc.c1 === 1 && wc.c2 === 1, wc);
  check('Önizleme cache sınırlı (≤ 6)', wc.c3 <= 6, wc.c3);

  console.log('\n=== 5) KAYIT SİSTEMİ ===');
  const save = await page.evaluate(async () => {
    window.__ph2.setMoney(424242);
    window.__ph2.saveGame();
    const pendingRightAfter = window.__ph2.pendingSave();   // hemen → true (ertelendi)
    await new Promise(r => setTimeout(r, 1150));
    const pendingAfterWait = window.__ph2.pendingSave();    // ~900ms sonra yazıldı
    const savedMoney = window.__ph2.activeWorldSave() ? window.__ph2.activeWorldSave().money : null;
    window.__ph2.setMoney(777777); window.__ph2.saveGame(); window.__ph2.flushSave();
    const flushedMoney = window.__ph2.activeWorldSave() ? window.__ph2.activeWorldSave().money : null;
    const dump = window.__ph2.collectSave();
    window.__ph2.setMoney(1);
    window.__ph2.loadFrom(dump);
    return { pendingRightAfter, pendingAfterWait, savedMoney, flushedMoney, restored: window.__ph2.money() };
  });
  check('Kayıt ertelenir (dirty → hemen yazılmaz)', save.pendingRightAfter === true, save.pendingRightAfter);
  check('Ertelenen kayıt ~900ms sonra yazıldı', save.pendingAfterWait === false, save.pendingAfterWait);
  check('Kayıt içeriği doğru (money)', save.savedMoney === 424242, save.savedMoney);
  check('flushSave bekleyeni ANINDA yazdı', save.flushedMoney === 777777, save.flushedMoney);
  check('Kayıt yükleme roundtrip (money korunur)', save.restored === 777777, save.restored);

  console.log('\n=== 6) PERFORMANS METRİKLERİ ===');
  const perf = await page.evaluate(() => { window.__ph2.setPerfPanel(true); return window.__ph2.perf(); });
  console.log('  ℹ perf:', JSON.stringify(perf));
  check('Perf metrik bloğu mevcut', perf && typeof perf.workerMs === 'number');

  console.log('\n=== 7) ÜRETİM YOLU (kanca olmadan normal yükleme) ===');
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => typeof window.__exportCardPhotos === 'function', null, { timeout: 120000 });
  await sleep(1200);
  check('Kanca ?ph2test yokken tanımlı değil (üretim temiz)',
    (await page.evaluate(() => typeof window.__ph2)) === 'undefined');

  console.log('\n=== KONSOL HATALARI ===');
  const realErrors = consoleErrors.filter(e => !/favicon|manifest|net::ERR|Failed to load resource/i.test(e));
  check('Konsol hatası yok', realErrors.length === 0, realErrors.slice(0, 8));

  await browser.close();
  server.close();

  console.log('\n================ SONUÇ ================');
  if (failures.length) { console.log('BAŞARISIZ: ' + failures.length); failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
  else console.log('TÜM TESTLER GEÇTİ ✔');
})().catch(err => { console.error('❌ Hata:', err); process.exit(1); });

