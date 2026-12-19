#!/usr/bin/env node
/* GEÇİCİ DOĞRULAMA: yeni GLB filo entegrasyonu + eski model modu (Playwright). */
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
const SHOTS = path.join(ROOT, 'shots', 'shipmodels');
fs.mkdirSync(SHOTS, { recursive: true });
const report = {};
process.on('exit', () => {
  try {
    fs.mkdirSync(path.join(ROOT, '.tmp_shipmodels'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, '.tmp_shipmodels', 'verify-report.json'), JSON.stringify(report, null, 1));
  } catch (_) {}
});
const shot = async (page, name) => {
  try { await page.screenshot({ path: path.join(SHOTS, name), timeout: 90000 }); }
  catch (e) { report.shotErrors = (report.shotErrors || []).concat(name + ': ' + e.message); }
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [], warns = [];
page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error') errors.push('console: ' + t);
  else if (/\[GLB\]|\[AssetManager\]/.test(t)) warns.push(t);
});

await page.goto(BASE + '/', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__glb && window.__glb.am && window.__glb.am.manifest, null, { timeout: 120000 });
await page.waitForFunction(() => { const s = window.__glb.am.stats; return s.loading === 0 && s.ready > 0; }, null, { timeout: 120000 });

report.version = await page.evaluate(() => document.getElementById('menuVersion').textContent.trim());
report.mode = await page.evaluate(() => window.__shipModelsDiag().legacy);
report.manifest = await page.evaluate(() => window.__glbShipManifest().map((r) => ({ i: r.i, key: r.key, file: r.file, meta: r.meta })));

// Tüm filo GLB'lerini yükle (kart görselleri için de gerekli)
report.preload = await page.evaluate(async () => {
  const t0 = performance.now();
  const n = await window.__shipModels.preloadAll();
  const d = window.__shipModelsDiag();
  return { loaded: n, ms: Math.round(performance.now() - t0), glbReady: d.glbReady, applied: d.applied, ships: d.ships };
});
report.geo = await page.evaluate(() => {
  const out = [];
  for (let i = 0; i < 23; i++) {
    const g = window.__glbShipGeo(i);
    const m = window.__glbShipInfo(i);
    out.push({ i, name: m ? m.name : null, L: m ? m.L : null, B: m ? m.B : null,
      tris: g ? g.tris : null, meshes: g ? g.meshes : null, mats: g ? g.materials : null,
      size: g ? g.size : null, hasGLB: m ? m.hasGLB : null, hidden: m ? m.hidden : null });
  }
  return out;
});

// Oyuncu gemisi (GLB modu)
await page.evaluate(() => { window.__glbSelectShip(0); });
await page.waitForFunction(() => window.__glbShipScene().hasGlbChild, null, { timeout: 30000 });
report.playerShip = await page.evaluate(() => window.__glbShipScene());
report.diagNew = await page.evaluate(() => { const d = window.__shipModelsDiag(); return { legacy: d.legacy, glbReady: d.glbReady, applied: d.applied }; });

await page.waitForTimeout(1500);
await shot(page, '01-new-mode-scene.png');

// --- ESKİ MODEL MODU ---
report.switchLegacy = await page.evaluate(() => window.__setShipModelMode(true, true));
await page.waitForTimeout(900);
report.playerShipLegacy = await page.evaluate(() => window.__glbShipScene());
report.diagLegacy = await page.evaluate(() => {
  const d = window.__shipModelsDiag();
  return { legacy: d.legacy, glbReady: d.glbReady, applied: d.applied,
    templates: [...window.__glb.am.cache.keys()].filter((k) => /^fleet\.ship\./.test(k)).length };
});
await shot(page, '02-legacy-mode-scene.png');

// Ayar kalıcılığı: localStorage
report.storage = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { legacyShipModels: s.legacyShipModels };
});

// --- YENİ MODA GERİ DÖN ---
report.switchBack = await page.evaluate(() => window.__setShipModelMode(false, true));
await page.waitForFunction(() => window.__glbShipScene().hasGlbChild, null, { timeout: 60000 });
report.playerShipBack = await page.evaluate(() => window.__glbShipScene());

// Gemi mağazası kart görselleri (yeni mod)
await page.evaluate(() => window.__glbSelectShip(0));
await page.evaluate(() => {
  const b = document.querySelector('#menu .menu-btn[data-shop="Gemi Mağazası"]');
  if (b) b.click();
});
await page.waitForTimeout(8000);
report.cards = await page.evaluate(() => {
  const imgs = [...document.querySelectorAll('.ship-card img')];
  return { count: imgs.length, filled: imgs.filter((im) => im.src && im.src.length > 200).length,
    sample: imgs.slice(0, 4).map((im) => ({ i: im.closest('.ship-card').dataset.i, len: (im.src || '').length,
      kind: (im.src || '').slice(0, 22) })) };
});
await shot(page, '03-ship-shop-new.png');

// Eski modda kart görselleri (hazır PNG)
report.switchLegacy2 = await page.evaluate(() => window.__setShipModelMode(true, false));
await page.waitForTimeout(3000);
report.cardsLegacy = await page.evaluate(() => {
  const imgs = [...document.querySelectorAll('.ship-card img')];
  return { count: imgs.length, png: imgs.filter((im) => /assets\/photos\/ship/.test(im.src)).length,
    sample: imgs.slice(0, 4).map((im) => ({ i: im.closest('.ship-card').dataset.i, src: (im.src || '').slice(-26) })) };
});
await shot(page, '04-ship-shop-legacy.png');

// Ayarlar ekranı: yeni satır görünüyor mu?
await page.evaluate(() => window.__setShipModelMode(false, true));
await page.evaluate(() => {
  const mn = document.getElementById('menu'); if (mn) mn.classList.remove('hide');
  const b = document.querySelector('#menu .menu-btn[data-shop="Ayarlar"]'); if (b) b.click();
});
await page.waitForTimeout(1200);
await page.evaluate(() => { const c = document.querySelectorAll('.gfx-cat'); if (c[3]) c[3].click(); });
await page.waitForTimeout(900);
report.settingsRow = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.set-row')];
  const row = rows.find((r) => /Eski Gemi Modellerini Kullan/.test(r.textContent));
  const note = [...document.querySelectorAll('.gfx-note')].map((n) => n.textContent).find((t) => /Three\.js modellerini/.test(t));
  return { found: !!row, selected: row ? (row.querySelector('.set-opt.sel') || {}).textContent : null,
    options: row ? [...row.querySelectorAll('.set-opt')].map((b) => b.textContent) : [],
    note: note ? note.slice(0, 110) : null };
});
await shot(page, '05-settings-toggle.png');

// Sayfa yenilendikten sonra ayar korunuyor mu?
await page.evaluate(() => window.__setShipModelMode(true, true));
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__glb && window.__glb.am && window.__glb.am.manifest, null, { timeout: 120000 });
await page.waitForTimeout(1500);
report.afterReload = await page.evaluate(() => ({
  legacy: window.__shipModelsDiag().legacy,
  shipsCat: window.__glb.cats.ships,
  playerGlb: !!(window.__glbShipScene && window.__glbShipScene().hasGlbChild)
}));

report.errors = errors.slice(0, 20);
report.warns = warns.slice(0, 10);
await browser.close();
server.close();
fs.writeFileSync(path.join(ROOT, '.tmp_shipmodels', 'verify-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ok: errors.length === 0, errors: errors.length, preload: report.preload,
  player: report.playerShip, legacy: report.playerShipLegacy, back: report.playerShipBack,
  cards: report.cards, cardsLegacy: report.cardsLegacy, settings: report.settingsRow, reload: report.afterReload }, null, 1));
