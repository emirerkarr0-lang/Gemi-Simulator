#!/usr/bin/env node
/* Astra (gemi dışı) GLB entegrasyonu + "Eski Nesne Modellerini Kullan" doğrulaması (Playwright).
   Kullanım: node tools/_verify-astra.mjs */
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
  '.txt': 'text/plain; charset=utf-8' };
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
function summary(o) {
  const d0 = o.world.diag;
  return {
    default: { objectsEnabled: o.defaultDiag.objectsEnabled, astraTotal: o.defaultDiag.astraTotal,
      readyKeys: o.defaultDiag.readyKeys, missing: o.defaultDiag.missingKeys, roleMissing: o.defaultDiag.roleMissing,
      fishGlb: d0.fishGlb, fishTotal: d0.fish.length, sea: d0.sea, shark: d0.shark, kraken: d0.kraken,
      chests: d0.chests, chestTints: d0.chestTints, openChest: d0.openChest, barrel: d0.barrel,
      cargo: d0.cargo, cargoVip: d0.cargoVip, rods: d0.rods, paddles: d0.paddles, sprayers: d0.sprayers,
      furnaces: d0.furnaces, captains: d0.captains, ingotWorkers: d0.ingotWorkers, items: d0.items,
      oresGlb: d0.ores.filter((x) => x === 'glb').length, ingotsGlb: d0.ingots.filter((x) => x === 'glb').length,
      upg: d0.upg, anvil: d0.anvil, money: d0.money, harborNpc: d0.harborNpc,
      treasureModels: d0.treasureModels, fishSchools: d0.fishSchools, fishMeshVisible: d0.fishMeshVisible,
      amCache: d0.amCache, calls: d0.renderCalls, tris: d0.triangles },
    world: o.world.r, placement: o.placement,
    rows: o.rows.map((r) => r.t + '=' + r.sel),
    afterLegacy: { stored: o.afterLegacy.stored, objectsEnabled: o.afterLegacy.diag.objectsEnabled,
      fishGlb: o.afterLegacy.diag.fishGlb, fishSchools: o.afterLegacy.diag.fishSchools,
      fishMeshVisible: o.afterLegacy.diag.fishMeshVisible, readyKeys: o.afterLegacy.diag.readyKeys,
      amCache: o.afterLegacy.diag.amCache, catsIslands: o.afterLegacy.diag.cats.islands,
      decorIslands: o.afterLegacy.diag.decorIslands, treasureModels: o.afterLegacy.diag.treasureModels.slice(0, 4) },
    backToNew: { stored: o.backToNew.stored, objectsEnabled: o.backToNew.diag.objectsEnabled,
      fishGlb: o.backToNew.diag.fishGlb, fishSchools: o.backToNew.diag.fishSchools,
      readyKeys: o.backToNew.diag.readyKeys, amCache: o.backToNew.diag.amCache },
    combos: o.combos, errors: o.errors
  };
}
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
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 300000 });
  if (settings) {
    await page.evaluate((s) => { try { localStorage.setItem('acikdeniz_settings_v1', JSON.stringify(s)); } catch (_) {} }, settings);
    await page.reload({ waitUntil: 'load', timeout: 300000 });
  }
  await page.waitForFunction(() => window.__glb && window.__glb.am && window.__glb.am.manifest, null, { timeout: 300000 });
  await page.waitForFunction(() => { const g = window.__glb; return !g.objectsEnabled || g._objLoaded; }, null, { timeout: 300000 }).catch(() => {});
  await page.waitForTimeout(2000);
}
await boot(null);

out.defaultDiag = await page.evaluate(() => window.__objectModelsDiag());
out.world = await page.evaluate(() => {
  const r = window.__glbBuildWorld(20240607);
  return { r, diag: window.__objectModelsDiag() };
});
out.placement = await page.evaluate(() => window.__glbValidatePlacement());
await page.screenshot({ path: path.join(SHOTS, 'astra-01-world.png'), timeout: 90000 }).catch(() => {});
fs.writeFileSync(path.join(ROOT, 'tools', '_verify-astra-part1.json'), JSON.stringify(out, null, 1));

/* ---- Ayar satırı ---- */
await page.evaluate(() => { const b = document.querySelector('#menu .menu-btn[data-shop="Ayarlar"]'); if (b) b.click(); });
await page.waitForTimeout(900);
await page.evaluate(() => { const b = [...document.querySelectorAll('.menu-btn')].find((x) => /Grafikler/.test(x.textContent)); if (b) b.click(); });
await page.waitForTimeout(1200);
await page.evaluate(() => { const c = [...document.querySelectorAll('.gfx-cat')].find((b) => /3D Modeller/.test(b.textContent)); if (c) c.click(); });
await page.waitForTimeout(900);
out.rows = await page.evaluate(() => [...document.querySelectorAll('.set-row')].map((r) => ({
  t: (r.querySelector('.set-t') || {}).textContent || '', sel: (r.querySelector('.set-opt.sel') || {}).textContent || null })));
await page.screenshot({ path: path.join(SHOTS, 'astra-02-settings.png'), timeout: 90000 }).catch(() => {});

/* ---- Açık → eski nesne modu (sayfa yenilemeden) ---- */
out.clickOn = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Nesne Modellerini Kullan/.test(r.textContent));
  if (!row) return 'row yok';
  const btn = [...row.querySelectorAll('.set-opt')].find((b) => b.textContent === 'Açık');
  if (!btn) return 'btn yok';
  btn.click(); return 'tıklandı';
});
await page.waitForTimeout(2500);
out.afterLegacy = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { stored: s.legacyObjectModels, storedShip: s.legacyShipModels, diag: window.__objectModelsDiag() };
});
await page.screenshot({ path: path.join(SHOTS, 'astra-03-legacy.png'), timeout: 90000 }).catch(() => {});

/* ---- Kapalı'ya geri dön ---- */
out.clickOff = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Nesne Modellerini Kullan/.test(r.textContent));
  if (row) { const b = [...row.querySelectorAll('.set-opt')].find((x) => x.textContent === 'Kapalı'); if (b) b.click(); }
  return 'ok';
});
await page.waitForFunction(() => { const g = window.__glb; return !g.objectsEnabled || g._objLoaded; }, null, { timeout: 180000 }).catch(() => {});
await page.waitForTimeout(2000);
out.backToNew = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { stored: s.legacyObjectModels, diag: window.__objectModelsDiag() };
});

/* ---- Kalıcılık + 4 kombinasyon ---- */
const combos = [
  { name: 'yeniGemi_yeniNesne', ship: false, obj: false },
  { name: 'yeniGemi_eskiNesne', ship: false, obj: true },
  { name: 'eskiGemi_yeniNesne', ship: true, obj: false },
  { name: 'eskiGemi_eskiNesne', ship: true, obj: true }
];
out.combos = {};
for (const c of combos) {
  await boot({ legacyShipModels: c.ship, legacyObjectModels: c.obj });
  out.combos[c.name] = await page.evaluate(() => {
    const d = window.__objectModelsDiag();
    const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
    return { storedShip: s.legacyShipModels, storedObj: s.legacyObjectModels,
      shipLegacy: d.shipLegacy, objectsEnabled: d.objectsEnabled,
      catsShips: d.cats.ships, catsIslands: d.cats.islands, fishGlb: d.fishGlb, fishTotal: d.fish.length,
      barrel: d.barrel, paddleGlb: d.paddles.filter((x) => x === 'glb').length,
      chestGlb: d.chests.filter((x) => x.model === 'glb').length, readyKeys: d.readyKeys,
      decorBuilt: d.decorBuilt, decorIslands: d.decorIslands, fishSchools: d.fishSchools,
      fishMeshVisible: d.fishMeshVisible, amCache: d.amCache, calls: d.renderCalls, tris: d.triangles };
  });
  await page.screenshot({ path: path.join(SHOTS, 'astra-combo-' + c.name + '.png'), timeout: 90000 }).catch(() => {});
}
out.errors = errors.slice(0, 15);
await browser.close(); server.close();
fs.writeFileSync(path.join(ROOT, 'tools', '_verify-astra.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(summary(out), null, 1));