#!/usr/bin/env node
/* GEÇİCİ: "Eski Nesne Modellerini Kullan" ayarı + GLB nesne entegrasyonu doğrulaması (Playwright). */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const server = await new Promise((res) => {
  const s = http.createServer((req, r) => {
    let u = decodeURIComponent((req.url || '/').split('?')[0]);
    if (u === '/') u = '/index.html';
    const fp = path.join(ROOT, u);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(r);
  });
  s.listen(0, '127.0.0.1', () => res(s));
});
const BASE = 'http://127.0.0.1:' + server.address().port;
const SHOTS = path.join(ROOT, 'tools', '_shots');
fs.mkdirSync(SHOTS, { recursive: true });
const out = {};
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

async function boot(settings) {
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 180000 });
  if (settings) {
    await page.evaluate((s) => { try { localStorage.setItem('acikdeniz_settings_v1', JSON.stringify(s)); } catch (_) {} }, settings);
    await page.reload({ waitUntil: 'load', timeout: 180000 });
  }
  await page.waitForFunction(() => window.__glb && window.__glb.am && window.__glb.am.manifest, null, { timeout: 180000 });
  await page.waitForTimeout(2500);
}
await boot(null);

// 1) Yeni mod (varsayılan)
out.defaultMode = await page.evaluate(() => window.__objectModelsDiag());
out.world = await page.evaluate(() => {
  const r = window.__glbBuildWorld(20240607);
  return { r, diag: window.__objectModelsDiag() };
});
out.placement = await page.evaluate(() => window.__glbValidatePlacement());
await page.screenshot({ path: path.join(SHOTS, 'obj-01-world.png'), timeout: 60000 }).catch(() => {});

// 2) Ayar satırı
await page.evaluate(() => { const b = document.querySelector('#menu .menu-btn[data-shop="Ayarlar"]'); if (b) b.click(); });
await page.waitForTimeout(900);
await page.evaluate(() => { const b = [...document.querySelectorAll('.menu-btn')].find((x) => /Grafikler/.test(x.textContent)); if (b) b.click(); });
await page.waitForTimeout(1200);
await page.evaluate(() => { const c = [...document.querySelectorAll('.gfx-cat')].find((b) => /3D Modeller/.test(b.textContent)); if (c) c.click(); });
await page.waitForTimeout(900);
out.rows = await page.evaluate(() => [...document.querySelectorAll('.set-row')].map((r) => ({
  t: r.querySelector('.set-t').textContent.trim(), sel: (r.querySelector('.set-opt.sel') || {}).textContent || null })));
await page.screenshot({ path: path.join(SHOTS, 'obj-02-settings.png'), timeout: 60000 }).catch(() => {});

// 3) Açık'a tıkla → eski nesne modu (sayfa yenilemeden)
out.click = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Nesne Modellerini Kullan/.test(r.textContent));
  if (!row) return 'row yok';
  const btn = [...row.querySelectorAll('.set-opt')].find((b) => b.textContent === 'Açık');
  if (!btn) return 'btn yok';
  btn.click();
  return 'tıklandı';
});
await page.waitForTimeout(2200);
out.afterLegacy = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { stored: s.legacyObjectModels, storedShip: s.legacyShipModels, diag: window.__objectModelsDiag() };
});

// 4) Kapalı'ya geri dön
out.clickBack = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Nesne Modellerini Kullan/.test(r.textContent));
  if (row) { const b = [...row.querySelectorAll('.set-opt')].find((x) => x.textContent === 'Kapalı'); if (b) b.click(); }
  return 'ok';
});
await page.waitForFunction(() => window.__glb.am && window.__glb.am.template('survival.fish'), null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(1500);
out.backToNew = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { stored: s.legacyObjectModels, diag: window.__objectModelsDiag() };
});

// 5) KALICILIK + 4 KOMBİNASYON
const combos = [
  { name: 'yeni-gemi_yeni-nesne', ship: false, obj: false },
  { name: 'yeni-gemi_eski-nesne', ship: false, obj: true },
  { name: 'eski-gemi_yeni-nesne', ship: true, obj: false },
  { name: 'eski-gemi_eski-nesne', ship: true, obj: true }
];
out.combos = {};
for (const c of combos) {
  await boot({ legacyShipModels: c.ship, legacyObjectModels: c.obj });
  out.combos[c.name] = await page.evaluate(() => {
    const d = window.__objectModelsDiag();
    const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
    return { storedShip: s.legacyShipModels, storedObj: s.legacyObjectModels,
      shipLegacy: d.shipLegacy, shipUseNew: d.shipUseNew, objectsEnabled: d.objectsEnabled,
      catsShips: d.cats.ships, catsIslands: d.cats.islands, fishGlb: d.fishGlb, fishTotal: d.fish.length,
      barrel: d.barrelModel, paddle: d.paddleModel, chest: d.chests[0].model, readyKeys: d.readyKeys,
      decorBuilt: d.decorBuilt, fishSchools: d.fishSchools, fishMeshVisible: d.fishMeshVisible };
  });
}
out.errors = errors.slice(0, 12);
await browser.close(); server.close();
fs.writeFileSync(path.join(ROOT, 'tools', '_verify-objects.json'), JSON.stringify(out, null, 1));
const d0 = out.defaultMode, dL = out.afterLegacy.diag, dB = out.backToNew.diag;
console.log(JSON.stringify({
  defaultObjectsEnabled: d0.objectsEnabled, readyKeys: d0.readyKeys, missing: d0.missingKeys,
  fishGlb: d0.fishGlb, fishTotal: d0.fish.length, chests: d0.chests, openChest: d0.openChest,
  barrel: d0.barrelModel, paddle: d0.paddleModel, cargoGlb: d0.cargoGlb,
  treasureModels: d0.treasureModels.slice(0, 6), fishSchools: d0.fishSchools, fishMeshVisible: d0.fishMeshVisible,
  world: out.world.r, placement: out.placement,
  rows: out.rows.map((r) => r.t + '=' + r.sel),
  afterLegacy: { stored: out.afterLegacy.stored, objectsEnabled: dL.objectsEnabled, fishGlb: dL.fishGlb,
    fishSchools: dL.fishSchools, fishMeshVisible: dL.fishMeshVisible, readyKeys: dL.readyKeys,
    amCache: dL.amCache, catsIslands: dL.cats.islands, decorIslands: dL.decorIslands,
    treasureModels: dL.treasureModels.slice(0, 4), barrel: dL.barrelModel, paddle: dL.paddleModel },
  backToNew: { stored: out.backToNew.stored, objectsEnabled: dB.objectsEnabled, fishGlb: dB.fishGlb,
    fishSchools: dB.fishSchools, readyKeys: dB.readyKeys, amCache: dB.amCache },
  combos: out.combos, errors: out.errors
}, null, 1));
