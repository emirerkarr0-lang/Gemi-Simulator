/* ============================================================
   PRESTİJ — TARAYICI (UI + ANİMASYON) TESTİ
   Çalıştırma:  node tools/prestige-ui-test.mjs
   ------------------------------------------------------------
   tools/prestige-harness.html üzerinde gerçek Chromium ile:
   bildirim → onay → Prestij ekranı → gereksinimler → animasyon
   (4 aşama) → TAMAM → yeniden yükleme (tek seferlik migrasyon)
   ve masaüstü/mobil taşma kontrolleri yapılır.
   ============================================================ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml'
};
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

const LEGACY = {
  acikdeniz_settings_v1: JSON.stringify({ quality: 'mid', volMaster: 0.33, sens: 1.2, fps: true }),
  acikdeniz_mp_v1: JSON.stringify({ name: 'TestKaptan', url: 'wss://example' }),
  acikdeniz_worlds_v1: JSON.stringify([{ id: 'w1', name: 'Eski Dünya', mode: 'normal', seed: 123, created: 1 }]),
  acikdeniz_world_save_w1: JSON.stringify({ money: 777777, ownedS: [0, 4, 19], upg: { engine: 3 } }),
  acikdeniz_lastworld_v1: 'w1'
};
async function seedPage(page) {
  await page.addInitScript((legacy) => {
    if (localStorage.getItem('__prestige_test_seeded')) return;
    localStorage.setItem('__prestige_test_seeded', '1');
    for (const k of Object.keys(legacy)) localStorage.setItem(k, legacy[k]);
  }, LEGACY);
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); pass++; }
  catch (e) { console.log('  ✘ ' + name + '\n     → ' + (e && e.message)); fail++; }
}

const browser = await chromium.launch();
try {
  console.log('\n=== PRESTİJ UI TESTLERİ (Chromium) ===');

  /* ---------- MASAÜSTÜ ---------- */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await seedPage(page);
  await page.goto(base + '/tools/prestige-harness.html');
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });

  await test('Eski oyuncuda bildirim açılır; ayarlar korunur', async () => {
    assert.equal(await page.locator('#prestigeNotice.open').count(), 1, 'bildirim görünür olmalı');
    assert.equal(await page.locator('#prNoticeTitle').innerText(), 'YENİ DÖNEM BAŞLADI!');
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem('acikdeniz_settings_v1')));
    assert.equal(s.volMaster, 0.33); assert.equal(s.quality, 'mid');
    assert.equal(await page.evaluate(() => localStorage.getItem('acikdeniz_world_save_w1')), null, 'eski kayıt silinmeli');
    const bk = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('acikdeniz_backup_v2_')).length);
    assert.equal(bk, 1, 'yedek alınmalı');
  });

  await test('Tamam → bildirim kapanır ve kalıcı olarak işaretlenir', async () => {
    await page.click('#prNoticeOk');
    await page.waitForFunction(() => !document.getElementById('prestigeNotice').classList.contains('open'));
    const p = await page.evaluate(() => JSON.parse(localStorage.getItem('acikdeniz_profile_v2')));
    assert.equal(p.notice.pending, false);
    assert.equal(p.notice.ack, true);
  });

  await test('Prestij ekranı: üst bölüm, gereksinimler, ödüller, devre dışı buton', async () => {
    assert.equal(await page.locator('.pr-wrap').count(), 1);
    assert.equal(await page.locator('.pr-hero .pr-emblem').count(), 1);
    assert.equal(await page.locator('#prDoBtn').isDisabled(), true, 'şartlar eksikken pasif');
    assert.equal(await page.locator('.pr-req').count(), 5);
    const rewards = await page.locator('.pr-rewards .pr-rw').count();
    assert.ok(rewards >= 3 && rewards <= 5, 'ödül kartları 3-5 arası');
    assert.ok((await page.locator('.pr-rewards').innerText()).includes('×1.2'), 'sonraki çarpan gösterilmeli');
    assert.equal(await page.locator('.pr-req.ok').count(), 3, 'tamamlanan şartlar işaretli (yükseltme+kariyer+seviye)');
  });

  await test('Canlı güncelleme: kazanç/gemi şartı tamamlanınca buton aktifleşir', async () => {
    await page.evaluate(() => {
      window.__run.ownedCount = 2;
      window.__P.gain(100000);
      window.__P.refreshLive();
    });
    await page.waitForFunction(() => {
      const b = document.getElementById('prDoBtn');
      return b && !b.disabled && b.classList.contains('ready');
    }, null, { timeout: 5000 });
    assert.equal(await page.locator('.pr-req.ok').count(), 5, 'tüm şartlar yeşil tik');
    assert.equal(await page.locator('.pr-req').first().locator('.pr-tick').isVisible(), true);
  });
await test('PRESTİJ YAP → 4 aşamalı animasyon → TAMAM → ödül bir kez', async () => {
    await page.click('#prDoBtn');
    await page.waitForSelector('#prestigeOverlay.open[data-stage="1"]', { timeout: 5000 });
    assert.ok((await page.locator('.pr-stage-1').innerText()).includes('YENİ BİR DÖNEM BAŞLIYOR'));
    await page.waitForSelector('.pr-stage-4', { timeout: 20000 });
    const txt = await page.locator('.pr-stage-4').innerText();
    assert.ok(txt.includes('PRESTİJ BAŞARILI!'), 'bitiş ekranı');
    assert.ok(txt.toLocaleUpperCase('tr-TR').includes('YENİ PRESTİJ SEVİYESİ'), 'özet alanları');
    const st = await page.evaluate(() => ({ resets: window.__test.resets, applied: window.__test.applied }));
    assert.equal(st.resets, 1, 'sıfırlama tam bir kez');
    assert.equal(st.applied, 1, 'ödül bir kez uygulanmalı');
    const prof = await page.evaluate(() => JSON.parse(localStorage.getItem('acikdeniz_profile_v2')));
    assert.equal(prof.prestige.level, 1);
    assert.equal(prof.prestige.points, 1);
    assert.equal(prof.prestige.pending, null);
    await page.click('#prDoneBtn');
    await page.waitForFunction(() => !document.getElementById('prestigeOverlay').classList.contains('open'));
    assert.equal(await page.evaluate(() => window.__P.level()), 1);
    // TAMAM'dan sonra ikinci kez başlatma → ödül iki kez verilmez (şartlar da sıfırlandı)
    await page.evaluate(() => window.__P.startPrestige());
    assert.equal(await page.evaluate(() => window.__P.points()), 1, 'çift ödül yok');
  });

  await test('Yenileme: migrasyon tekrar etmez, bildirim çıkmaz, seviye korunur', async () => {
    await page.evaluate(() => {
      localStorage.setItem('acikdeniz_world_save_mpw999', JSON.stringify({ money: 4321 }));
      localStorage.setItem('acikdeniz_worlds_v1', JSON.stringify([{ id: 'wn', name: 'Yeni Dönem', mode: 'normal', seed: 7, created: 3 }]));
    });
    await page.reload();
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
    assert.equal(await page.locator('#prestigeNotice.open').count(), 0, 'bildirim tekrar gösterilmemeli');
    assert.equal(await page.evaluate(() => window.__P.level()), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem('acikdeniz_world_save_mpw999')),
      JSON.stringify({ money: 4321 }), 'yeni dönem kaydı korunmalı');
    const bk = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('acikdeniz_backup_v2_')).length);
    assert.equal(bk, 1, 'ikinci migrasyon/yedek olmamalı');
  });

  await test('Masaüstü: yatay taşma yok, buton görünür', async () => {
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert.ok(m.sw <= m.iw + 1, 'yatay taşma: ' + m.sw + ' > ' + m.iw);
    const bb = await page.locator('#prDoBtn').boundingBox();
    assert.ok(bb && bb.width > 200 && bb.height > 40, 'buton ölçüleri');
    assert.ok(bb.x >= 0 && bb.x + bb.width <= 1281, 'buton ekran içinde');
  });

  await test('Masaüstü: konsol hatası yok', async () => {
    assert.deepEqual(errors, [], 'tarayıcı hataları: ' + errors.join(' | '));
  });
  await ctx.close();

  /* ---------- MOBİL ---------- */
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    deviceScaleFactor: 2, reducedMotion: 'reduce'
  });
  const mp = await mctx.newPage();
  const merrors = [];
  mp.on('pageerror', e => merrors.push(String(e)));
  await seedPage(mp);
  await mp.goto(base + '/tools/prestige-harness.html');
  await mp.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
  await mp.click('#prNoticeOk');

  await test('Mobil: bildirim ve Prestij ekranı taşmadan sığar', async () => {
    const m = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert.ok(m.sw <= m.iw + 1, 'yatay taşma: ' + m.sw + ' > ' + m.iw);
    const hero = await mp.locator('.pr-hero').boundingBox();
    assert.ok(hero && hero.width <= m.iw, 'hero genişliği: ' + (hero && hero.width) + ' > ' + m.iw);
    const bb = await mp.locator('#prDoBtn').boundingBox();
    assert.ok(bb && bb.x >= 0 && bb.x + bb.width <= m.iw + 1,
      'buton ekran içinde değil: x=' + (bb && bb.x) + ' w=' + (bb && bb.width) + ' iw=' + m.iw);
    assert.ok(bb.width >= Math.min(280, m.iw - 60), 'mobilde buton geniş');
  });

  await test('Mobil: animasyon aşamaları ekrana sığar', async () => {
    await mp.evaluate(() => {
      window.__run.ownedCount = 2;
      window.__P.gain(100000);
      window.__P.refreshLive();
    });
    await mp.waitForFunction(() => !document.getElementById('prDoBtn').disabled, null, { timeout: 5000 });
    await mp.click('#prDoBtn');
    await mp.waitForSelector('.pr-stage-4', { timeout: 20000 });
    const m = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert.ok(m.sw <= m.iw + 1, 'animasyonda yatay taşma: ' + m.sw + ' > ' + m.iw);
    const bb = await mp.locator('#prDoneBtn').boundingBox();
    assert.ok(bb && bb.x >= 0 && bb.x + bb.width <= m.iw + 1,
      'TAMAM butonu ekran içinde değil: x=' + (bb && bb.x) + ' w=' + (bb && bb.width) + ' iw=' + m.iw);
    await mp.click('#prDoneBtn');
    assert.deepEqual(merrors, [], 'mobil hatalar: ' + merrors.join(' | '));
  });
  await mctx.close();

  console.log('\n=== SONUÇ ===');
  console.log('  Başarılı: ' + pass + ' | Başarısız: ' + fail);
  if (fail) { console.log('\n  ✘ Bazı UI testleri başarısız oldu.\n'); process.exitCode = 1; }
  else console.log('  ✔ Tüm prestij UI testleri geçti.\n');
} finally {
  await browser.close();
  server.close();
}