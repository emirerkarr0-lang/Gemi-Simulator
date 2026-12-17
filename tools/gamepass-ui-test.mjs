/* ============================================================
   GAMEPASS — TARAYICI (GERÇEK UYGULAMA) TESTİ
   Çalıştırma:  node tools/gamepass-ui-test.mjs
   ------------------------------------------------------------
   index.html gerçek uygulama olarak yüklenir (Three.js CDN + WebGL).
   - Prestij 1 → kilitli kartlar, satın alma yok
   - Prestij 2 + para → onay penceresi → satın alma → bakiye düşer
   - Aynı GamePass ikinci kez alınamaz / yetersiz para engeli
   - Sayfa yenileme: sahiplik + harcanan para korunur
   - Nitro mavi ekran katmanının CSS bağlantısı
   - Mobil: mağaza ve onay penceresi taşmadan sığar
   ============================================================ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.normalize(path.join(root, rel === '/' ? '/index.html' : rel));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

function profile(level) {
  return {
    v: 1, saveVersion: 2,
    migration: { done: true, migrated: false, backupKey: null, at: 0 },
    notice: { version: 2, pending: false, ack: true },
    prestige: { level, points: 0, runEarned: 0, lifetimeEarned: 0, count: 0, unlocked: {}, pending: null, shop: {} }
  };
}
function worldSave(money) {
  return JSON.stringify({ money, ownedS: [0], upg: {}, items: {}, inv: [], stats: {}, quests: {}, shipIdx: 0,
    hull: 120, hullMax: 120, day: 1, tod: 10, wxName: 'clear', score: 0, everStarted: false });
}
async function seed(page, level, money) {
  const q = { prof: profile(level), save: worldSave(money) };
  await page.addInitScript((q) => {
    if (localStorage.getItem('__gp_seeded')) return;
    localStorage.setItem('__gp_seeded', '1');
    localStorage.setItem('acikdeniz_profile_v2', JSON.stringify(q.prof));
    localStorage.setItem('acikdeniz_worlds_v1', JSON.stringify([{ id: 'wgp', name: 'GP Test', mode: 'normal', seed: 424242, created: 1 }]));
    localStorage.setItem('acikdeniz_world_save_wgp', q.save);
    localStorage.setItem('acikdeniz_lastworld_v1', 'wgp');
    localStorage.setItem('acikdeniz_settings_v1', JSON.stringify({ quality: 'low', volMaster: 0, fps: false }));
  }, q);
}
async function boot(page) {
  await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => {
    const v = document.getElementById('menuVersion');
    return v && v.textContent.includes('1.50.00');
  }, null, { timeout: 60000 });
  await page.waitForTimeout(900);
}
async function openShop(page) {
  await page.evaluate(() => { const b = document.getElementById('btnShop'); if (b) b.click(); });
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('#menuShop button[data-shop="GamePass"]')][0];
    if (b) b.click();
  });
  await page.waitForSelector('.gp-wrap', { timeout: 8000 });
  await page.waitForTimeout(600);   // menü ekranı kayma geçişi (0.45 sn) tamamlansın
}
async function clickCard(page, id) {
  await page.evaluate((id) => {
    const c = document.querySelector('.gp-card[data-gp="' + id + '"]');
    if (c) c.click();
  }, id);
  await page.waitForTimeout(220);
}
async function moneyText(page) { return (await page.locator('#moneyTxt').innerText()).trim(); }
async function savedMoney(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('acikdeniz_world_save_wgp');
    if (!raw) return null;
    try { return JSON.parse(raw).money | 0; } catch (_) { return null; }
  });
}
async function waitSavedMoney(page, expected) {
  await page.waitForFunction((exp) => {
    const raw = localStorage.getItem('acikdeniz_world_save_wgp');
    if (!raw) return false;
    try { return (JSON.parse(raw).money | 0) === exp; } catch (_) { return false; }
  }, expected, { timeout: 10000 });
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); pass++; }
  catch (e) { console.log('  ✘ ' + name + '\n     → ' + (e && e.message)); fail++; }
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  console.log('\n=== GAMEPASS UI TESTLERİ (gerçek uygulama) ===');

  /* ---------- 1) PRESTİJ 1: KİLİTLİ ---------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await seed(page, 1, 200000);
    await boot(page);
    await openShop(page);
    await test('Prestij 1: 10 kart kilitli görünür, satın alma açılmaz', async () => {
      assert.equal(await page.locator('.gp-card').count(), 10);
      assert.equal(await page.locator('.gp-card.gp-locked').count(), 10, 'tüm kartlar kilitli');
      assert.ok((await page.locator('.gp-card.gp-locked .gp-req').first().innerText()).includes('Prestij 2'));
      await clickCard(page, 'smartauto');
      assert.equal(await page.locator('#gpConfirm.open').count(), 0, 'onay penceresi açılmamalı');
      const gp = await page.evaluate(() => localStorage.getItem('acikdeniz_gamepass_v1'));
      assert.equal(gp, null, 'sahiplik yazılmamalı');
    });
    await test('Prestij 1: konsol hatası yok', async () => {
      const filtered = errors.filter(e => !/favicon|Failed to load resource/i.test(e));
      assert.deepEqual(filtered, [], filtered.join(' | '));
    });
    await ctx.close();
  }
/* ---------- 2) PRESTİJ 2 + PARA: SATIN ALMA ---------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await seed(page, 2, 100000);
    await boot(page);
    await test('Prestij 2: bakiye yeterliyken 10 kart satın alınabilir', async () => {
      assert.ok((await moneyText(page)).replace(/\D/g, '') === '100000', 'başlangıç kasası 100.000');
      await openShop(page);
      assert.equal(await page.locator('.gp-card').count(), 10);
      assert.equal(await page.locator('.gp-card.gp-buyable').count(), 10, 'tüm kartlar alınabilir (P2 + 100k)');
    });
    await test('Onay penceresi → satın alma: para düşer, kart AKTİF olur, kayıt yazılır', async () => {
      await clickCard(page, 'money');
      assert.equal(await page.locator('#gpConfirm.open').count(), 1, 'onay penceresi açılmalı');
      assert.ok((await page.locator('#gpConfirm .gp-confirm-title').innerText()).includes('Para Çarpanı'));
      assert.ok((await page.locator('#gpConfirmOk').innerText()).includes('50.000'));
      assert.equal(await page.locator('#gpConfirmOk').isDisabled(), false);
      await page.click('#gpConfirmOk');
      await page.waitForFunction(() => !document.getElementById('gpConfirm').classList.contains('open'));
      await waitSavedMoney(page, 50000);       // gerçek kasa (animasyondan bağımsız) 50.000 ₺
      assert.ok((await page.locator('.gp-card[data-gp="money"]').getAttribute('class')).includes('gp-owned'));
      assert.ok((await page.locator('.gp-card[data-gp="money"] .gp-state').innerText()).includes('AKTİF'));
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('acikdeniz_gamepass_v1')));
      assert.ok(saved && saved.owned && saved.owned.money > 0, 'sahiplik kayda yazılmalı');
    });
    await test('Aynı GamePass ikinci kez alınamaz; yetersiz para engellenir', async () => {
      const before = await savedMoney(page);
      assert.equal(before, 50000);
      await clickCard(page, 'money');
      assert.equal(await page.locator('#gpConfirm.open').count(), 0, 'sahip olunan kart onay açmamalı');
      assert.equal(await savedMoney(page), before, 'para değişmemeli');
      await clickCard(page, 'nitro');
      assert.equal(await page.locator('#gpConfirm.open').count(), 1);
      assert.equal(await page.locator('#gpConfirmOk').isDisabled(), true, 'yetersiz bakiyede Satın Al pasif');
      assert.ok((await page.locator('#gpConfirm .gp-confirm-note').innerText()).includes('Yetersiz'));
      assert.ok((await page.locator('#gpConfirm .gp-cbal').innerText()).includes('50.000'), 'onayda güncel kasa');
      await page.click('#gpConfirm [data-gpcancel]');
      await page.waitForFunction(() => !document.getElementById('gpConfirm').classList.contains('open'));
      await page.waitForTimeout(300);
      assert.equal(await savedMoney(page), before, 'iptal sonrası kasa değişmemeli');
      const hasNitro = await page.evaluate(() => {
        const g = JSON.parse(localStorage.getItem('acikdeniz_gamepass_v1') || '{}');
        return !!(g.owned && g.owned.nitro);
      });
      assert.equal(hasNitro, false);
    });
    await test('Nitro mavi ekran katmanı CSS ile bağlı (nitro-on)', async () => {
      // Sürekli geçiş yerine sınıf→kural eşleşmesini deterministik doğrula (geçişi kapat)
      const r = await page.evaluate(() => {
        const el = document.getElementById('nitroFx');
        el.style.transition = 'none';
        document.body.classList.remove('nitro-on');
        const off = getComputedStyle(el).opacity;
        document.body.classList.add('nitro-on');
        const on = getComputedStyle(el).opacity;
        el.style.transition = '';
        return { off, on };
      });
      assert.equal(r.off, '0', 'nitro-on yokken katman gizli');
      assert.equal(r.on, '1', 'nitro-on iken katman görünür');
      await page.evaluate(() => document.body.classList.remove('nitro-on'));
    });
    await test('Sayfa yenileme: GamePass sahipliği ve harcanan para korunur', async () => {
      await waitSavedMoney(page, 50000);
      await page.waitForTimeout(300);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => {
        const v = document.getElementById('menuVersion');
        return v && v.textContent.includes('1.50.00');
      }, null, { timeout: 60000 });
      await page.waitForTimeout(900);
      assert.equal(await savedMoney(page), 50000, 'harcanan para kayda işlenmiş olmalı');
      assert.ok((await moneyText(page)).replace(/\D/g, '') === '50000', 'kasada 50.000 görünmeli');
      await openShop(page);
      assert.ok((await page.locator('.gp-card[data-gp="money"]').getAttribute('class')).includes('gp-owned'), 'sahiplik korunmalı');
      const owned = await page.locator('.gp-card.gp-owned').count();
      assert.equal(owned, 1, 'yalnızca bir GamePass sahipli');
    });
    await test('Prestij 2: konsol hatası yok', async () => {
      const filtered = errors.filter(e => !/favicon|Failed to load resource/i.test(e));
      assert.deepEqual(filtered, [], filtered.join(' | '));
    });
    await ctx.close();
  }
/* ---------- 3) MOBİL ---------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await seed(page, 2, 100000);
    await boot(page);
    await openShop(page);
    await test('Mobil (yatay): mağaza yatay taşmadan sığar, kartlar dokunulabilir', async () => {
      // Menü ekranı kayma geçişi (transform) bitene kadar bekle — kart görünür alana girsin
      await page.waitForFunction(() => {
        const c = document.querySelector('.gp-card[data-gp="cargo"]');
        if (!c) return false;
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1;
      }, null, { timeout: 10000 });
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      assert.ok(m.sw <= m.iw + 1, 'yatay taşma: ' + m.sw + ' > ' + m.iw);
      const bb = await page.locator('.gp-card[data-gp="cargo"]').boundingBox();
      assert.ok(bb && bb.x >= 0 && bb.x + bb.width <= m.iw + 1,
        'kart ekran içinde değil: x=' + (bb && bb.x) + ' w=' + (bb && bb.width) + ' iw=' + m.iw + ' sw=' + m.sw);
    });
    await test('Mobil (yatay): onay penceresi ekrana sığar, satın alma çalışır', async () => {
      await clickCard(page, 'cargo');
      await page.waitForSelector('#gpConfirm.open', { timeout: 4000 });
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      assert.ok(m.sw <= m.iw + 1, 'onayda yatay taşma');
      const card = await page.locator('#gpConfirm .gp-confirm-card').boundingBox();
      assert.ok(card && card.x >= 0 && card.x + card.width <= m.iw + 1, 'onay kartı ekran içinde');
      const ok = await page.locator('#gpConfirmOk').boundingBox();
      assert.ok(ok && ok.x >= 0 && ok.x + ok.width <= m.iw + 1, 'Satın Al butonu ekran içinde');
      await page.click('#gpConfirmOk');
      await page.waitForFunction(() => !document.getElementById('gpConfirm').classList.contains('open'));
      await waitSavedMoney(page, 75000);        // 100.000 − 25.000 (Kargo +2 Saat)
      assert.ok((await page.locator('.gp-card[data-gp="cargo"]').getAttribute('class')).includes('gp-owned'));
    });
    await ctx.close();
  }

  console.log('\n=== SONUÇ ===');
  console.log('  Başarılı: ' + pass + ' | Başarısız: ' + fail);
  if (fail) { console.log('\n  ✘ Bazı GamePass UI testleri başarısız oldu.\n'); process.exitCode = 1; }
  else console.log('  ✔ Tüm GamePass UI testleri geçti.\n');
} finally {
  await browser.close();
  server.close();
}