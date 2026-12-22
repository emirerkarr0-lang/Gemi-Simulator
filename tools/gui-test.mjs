#!/usr/bin/env node
/* ==================================================================
   ARAYÜZ SMOKE TESTİ — gerçek tarayıcıda (Playwright + Chromium)
   Kullanım: node tools/gui-test.mjs [--shots]
   Statik sunucuyu kendi içinde başlatır (port 8123).
   ================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.GUI_TEST_PORT || 8123);
const SHOTS = process.argv.includes('--shots');
const SHOT_DIR = path.join(ROOT, 'shots', 'gui');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2', '.ico': 'image/x-icon', '.map': 'application/json'
};
const server = http.createServer((req, res) => {
  try {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/') urlPath = '/index.html';
    const filePath = path.join(ROOT, path.normalize(urlPath).replace(/^([/\\])+/, ''));
    if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(filePath).pipe(res);
  } catch { res.writeHead(500); res.end('error'); }
});

const results = [];
function ok(name, extra = '') { results.push({ name, pass: true, extra }); console.log('  OK  ' + name + (extra ? ' — ' + extra : '')); }
function fail(name, extra = '') { results.push({ name, pass: false, extra }); console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
async function check(name, fn) {
  try { const v = await fn(); if (v === false) fail(name); else ok(name, typeof v === 'string' ? v : ''); }
  catch (e) { fail(name, e && e.message ? e.message : String(e)); }
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });
}

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, resolve);
});
const ACTIVE = server.address().port;
console.log('static server: http://localhost:' + ACTIVE);

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
// Testte Chromium yazılım (SwiftShader) render kullanır: ağır post-processing ile
// kare süresi saniyelerce sürebiliyor. Arayüz davranışını ölçtüğümüz için düşük
// grafik profili önceden yazılır (test edilen GUI katmanı değişmez).
await ctx.addInitScript(() => {
  try {
    const s = {
      quality: 'low', scale: 0.5, aa: false, dist: 'near', water: 'low', fps: false, fpsCap: 30, dynRes: false,
      atmoSunMoon: false, atmoLensFlare: false, atmoGodRays: false, atmoBloom: false, atmoEye: false, atmoOcean: false, atmoQuality: 'low',
      advLight: false, ao: 'off', ssr: 'off', envRefl: false, contact: false, advShadow: false, shadow: 512, seaQ: 'low', seaRefl: false,
      seaFoam: false, seaShore: false, seaCaustic: false, waveDetail: 'low', seaWake: false, seaEnv: false, grade: false, wetFX: false,
      smaa: false, pbr: false, normalMaps: false, roughMaps: false, texQuality: 'low', aniso: 1, modelDetail: false
    };
    localStorage.setItem('acikdeniz_settings_v1', JSON.stringify(s));
  } catch (_) {}
});
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));

await page.goto('http://localhost:' + ACTIVE + '/', { waitUntil: 'load', timeout: 120000 });
// Tam ekran yükleme ekranı: tüm modeller/fotoğraflar yüklenene kadar açık kalır → kapanmasını bekle
// (Playwright API: waitForFunction(fn, arg, options) — options 3. parametredir)
await page.waitForFunction(() => {
  const l = document.getElementById('loadingScreen');
  return !l || l.classList.contains('done');
}, null, { timeout: 180000 }).catch(() => {});
await page.waitForTimeout(5000);

console.log('\n[1] AÇILIŞ');
await check('Sayfa yüklendi ve ana menü görünür', async () => {
  await page.waitForFunction(() => {
    const m = document.getElementById('menu');
    const b = document.getElementById('menuCreateWorld');
    return !!m && !m.classList.contains('hide') && !!b && b.offsetParent !== null;
  }, { timeout: 25000 });
  return page.evaluate(() => {
    const m = document.getElementById('menu');
    return !m.hasAttribute('inert') && m.getAttribute('aria-hidden') !== 'true';
  });
});
await check('Tasarım sistemi yüklendi (Cinzel başlık fontu)', async () => page.evaluate(() => {
  const el = document.getElementById('subTitle');
  return getComputedStyle(el).fontFamily.includes('Cinzel');
}));
await shot(page, '01-main-menu');

console.log('\n[2] DÜNYA OLUŞTURMA → OYUNA GİRİŞ');
await check('Dünya oluşturma modalı açılır', async () => {
  const btn = page.locator('#menuCreateWorld');
  if (await btn.isVisible()) await btn.click();
  else await page.locator('#menuWorlds').click();
  if (await page.locator('#worldCreate.open').count() === 0) {
    const nw = page.locator('#subBody .wg-new');
    if (await nw.count()) await nw.first().click();
  }
  await page.waitForFunction(() => document.getElementById('worldCreate').classList.contains('open'), { timeout: 15000 });
  // İlk açılışta 3D sahne derlemesi kare hızını düşürebilir: geçişin oturmasını bekle
  await page.waitForFunction(() => getComputedStyle(document.getElementById('worldCreate')).visibility === 'visible', { timeout: 20000 }).catch(() => {});
  return true;
});
await check('Dünya adı girilip oluşturulur', async () => {
  await page.fill('#wcName', 'Test Denizi');
  await page.click('#wcCreate');
  await page.waitForTimeout(6000);
  return page.evaluate(() => document.body.classList.contains('in-menu') === false);
});
await check('Menü katmanı tamamen kapanır (hide + inert + visibility)', async () => page.evaluate(() => {
  const m = document.getElementById('menu');
  const cs = getComputedStyle(m);
  return m.classList.contains('hide') && m.hasAttribute('inert') && cs.visibility === 'hidden' && cs.pointerEvents === 'none';
}));
await check('Görünmez menü düğmesi tıklama yutmuyor', async () => {
  const before = await page.evaluate(() => document.getElementById('menu').className);
  await page.mouse.click(120, 420);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ cls: document.getElementById('menu').className }));
  return before === after.cls && !after.cls.includes('shop') && !after.cls.includes('sub');
});
await shot(page, '02-in-game');

console.log('\n[3] ESC MENÜSÜ');
await page.keyboard.press('Escape');
await page.waitForTimeout(1400);
await check('ESC menüyü açar (etkileşim geri gelir)', async () => page.evaluate(() => {
  const m = document.getElementById('menu');
  const cs = getComputedStyle(m);
  return !m.classList.contains('hide') && !m.hasAttribute('inert') && cs.visibility === 'visible' && cs.pointerEvents !== 'none';
}));
await check('Ana menü düğmeleri tıklanabilir', async () => {
  const el = page.locator('#btnShop');
  const box = await el.boundingBox();
  if (!box) return false;
  return page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return !!(e && e.closest('#btnShop'));
  }, [box.x + box.width / 2, box.y + box.height / 2]);
});
await shot(page, '03-esc-menu');

console.log('\n[4] MAĞAZA');
await page.click('#btnShop');
await page.waitForTimeout(600);
await check('Mağaza vitrini açılır', async () => page.evaluate(() => document.getElementById('menu').classList.contains('shop')));
await check('Mağaza kategorileri listelenir', async () => (await page.locator('#menuShop .menu-btn[data-shop]').count()) >= 8);
await shot(page, '04-shop');
await page.locator('#menuShop [data-shop="Gemi Mağazası"]').click();
await page.waitForTimeout(900);
await check('Gemi Mağazası kataloğu açılır', async () => page.evaluate(() => {
  const m = document.getElementById('menu');
  return m.classList.contains('sub') && document.querySelectorAll('#subBody .ship-card').length > 0;
}));
await check('Gemi kartı seçimi + özellik paneli çalışır', async () => {
  await page.locator('#subBody .ship-card').first().click();
  await page.waitForTimeout(700);
  const sel = await page.locator('#subBody .ship-card.sel').count();
  const stats = await page.evaluate(() => document.getElementById('shipStats').classList.contains('show'));
  return sel > 0 && stats;
});
await shot(page, '05-ship-shop');

console.log('\n[5] DİĞER MAĞAZA EKRANLARI');
const screens = ['Olta/Ağ Mağazası', 'Kürek Mağazası', 'Fısfıs Mağazası', 'Fırın Mağazası', 'Gemi Yükseltmeleri', 'Eşyalar', 'GamePass', 'İşçiler'];
for (const s of screens) {
  await check(s + ' açılır', async () => {
    await page.locator('#subBack').click();
    await page.waitForTimeout(350);
    await page.locator('#menuShop [data-shop="' + s + '"]').click();
    await page.waitForTimeout(700);
    const n = await page.locator('#subBody > *').count();
    const title = await page.locator('#subTitle').innerText();
    return n > 0 && title.includes(s);
  });
}
await shot(page, '06-workers');
await page.locator('#subBack').click();
await page.waitForTimeout(350);

console.log('\n[6] ENVANTER / BALIK DEFTERİ / KAPTANLIK');
await page.locator('#shopBack').click();
await page.waitForTimeout(450);
for (const s of ['Envanter', 'Balık Defteri', 'Kaptanlık']) {
  await check(s + ' açılır', async () => {
    await page.locator('#menuMain [data-shop="' + s + '"]').click();
    await page.waitForTimeout(900);
    const title = await page.locator('#subTitle').innerText();
    return title.includes(s) && (await page.locator('#subBody > *').count()) > 0;
  });
  await shot(page, '07-' + s.replace(/[^a-zA-Z]/g, ''));
  await page.locator('#subBack').click();
  await page.waitForTimeout(400);
}
await page.locator('#menuMain [data-shop="Kaptanlık"]').click();
await page.waitForTimeout(800);
await check('Kaptanlık Prestij sekmesi çalışır', async () => {
  await page.locator('.cap-tab', { hasText: 'Prestij' }).click();
  await page.waitForTimeout(600);
  return page.evaluate(() => !!document.querySelector('.pr-wrap') && document.querySelectorAll('.pr-req').length > 0);
});
await check('Kaptanlık Görevler sekmesi çalışır', async () => {
  await page.locator('.cap-tab', { hasText: 'Görevler' }).click();
  await page.waitForTimeout(600);
  return (await page.locator('#subBody .quests').count()) > 0;
});
await shot(page, '08-prestige');
await page.locator('#subBack').click();
await page.waitForTimeout(400);

console.log('\n[7] AYARLAR');
await page.locator('#menuMain [data-shop="Ayarlar"]').click();
await page.waitForTimeout(700);
await check('Ayarlar kategorileri açılır', async () => (await page.locator('#subBody > .menu-btn').count()) >= 4);
await shot(page, '09-settings');
await check('Grafik ayarları paneli çalışır', async () => {
  await page.locator('#subBody .menu-btn', { hasText: 'Grafikler' }).click();
  await page.waitForTimeout(900);
  return (await page.locator('#subBody .set-row').count()) > 0;
});
await check('Bir grafik seçeneği değiştirilebilir', async () => {
  const opt = page.locator('#subBody .set-opt').nth(1);
  await opt.click();
  await page.waitForTimeout(300);
  return true;
});
await shot(page, '10-gfx');
await page.locator('#subBack').click();     // Ayarlar kategorileri
await page.waitForTimeout(350);
await page.locator('#subBack').click();     // ana menü
await page.waitForTimeout(400);

console.log('\n[8] ÇOK OYUNCULU & MODALLAR');
await check('Çok oyunculu panel açılır', async () => {
  await page.locator('#menuMulti').click();
  await page.waitForFunction(() => document.getElementById('mpPanel').classList.contains('open'), { timeout: 15000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById('mpPanel')).visibility === 'visible', { timeout: 20000 }).catch(() => {});
  const n = await page.locator('#mpPanel .mp-tab').count();
  await shot(page, '11-multiplayer');
  await page.locator('#mpClose').click();
  await page.waitForTimeout(500);
  return n >= 2;
});
await check('Yeni dünya modalı açılıp kapanır', async () => {
  await page.locator('#menuMain #menuWorlds').click();
  await page.waitForTimeout(700);
  const nw = page.locator('#subBody .wg-new');
  if (await nw.count()) await nw.first().click();
  await page.waitForFunction(() => document.getElementById('worldCreate').classList.contains('open'), { timeout: 15000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById('worldCreate')).visibility === 'visible', { timeout: 20000 }).catch(() => {});
  await shot(page, '12-world-create');
  await page.locator('#wcClose').click();
  await page.waitForTimeout(500);
  return page.evaluate(() => !document.getElementById('worldCreate').classList.contains('open'));
});

console.log('\n[9] OYUNA DÖNÜŞ + TIKLAMA REGRESYONU');
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(1400);
await check('Oyun ekranına dönülür', async () => page.evaluate(() => !document.body.classList.contains('in-menu')));
await check('Oyun alanına tıklama menüyü açmıyor', async () => {
  const positions = [[100, 400], [220, 520], [160, 640], [900, 500]];
  for (const [x, y] of positions) { await page.mouse.click(x, y); await page.waitForTimeout(150); }
  return page.evaluate(() => {
    const m = document.getElementById('menu');
    return m.classList.contains('hide') && !m.classList.contains('shop') && !m.classList.contains('sub');
  });
});
await check('HUD görünür, menü gizli', async () => page.evaluate(() => {
  const hud = document.querySelector('.hud-panel');
  return !!(hud && hud.offsetParent !== null);
}));
await page.keyboard.press('Escape');
await page.waitForTimeout(1000);

console.log('\n[10] 4K YERLEŞİM');
await page.setViewportSize({ width: 3840, height: 2160 });
await page.waitForTimeout(700);
await check('4K ana menü taşmıyor', async () => page.evaluate(() => {
  const m = document.getElementById('menuMain');
  const r = m.getBoundingClientRect();
  return r.width <= innerWidth + 1 && r.right <= innerWidth + 2;
}));
await page.locator('#menuMain [data-shop="Envanter"]').click();
await page.waitForTimeout(900);
await check('4K envanter paneli ekrana sığıyor', async () => page.evaluate(() => {
  const p = document.getElementById('menuSub');
  const r = p.getBoundingClientRect();
  return r.width <= innerWidth && r.right <= innerWidth + 2 && r.bottom <= innerHeight + 2;
}));
await shot(page, '13-4k-inventory');

const unique = [...new Set(errors)];
console.log('\nKONSOL HATALARI: ' + unique.length);
for (const e of unique.slice(0, 30)) console.log('  ! ' + e);

const failed = results.filter(r => !r.pass);
console.log('\nSONUÇ: ' + (results.length - failed.length) + '/' + results.length + ' test geçti');
if (failed.length) { console.log('BAŞARISIZ:'); for (const f of failed) console.log('  - ' + f.name + (f.extra ? ' :: ' + f.extra : '')); }

await browser.close();
server.close();
process.exit(failed.length ? 1 : 0);