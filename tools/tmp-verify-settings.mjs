#!/usr/bin/env node
/* GEÇİCİ: Ayarlar → Grafik → 3D Modeller içindeki yeni satırı doğrular (Playwright). */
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
const out = {};
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(BASE + '/', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__glb && window.__glb.am && window.__glb.am.manifest, null, { timeout: 120000 });
await page.waitForTimeout(2000);

// Ayarlar → Grafikler & Atmosfer → 3D Modeller kategorisi
await page.evaluate(() => { const b = document.querySelector('#menu .menu-btn[data-shop="Ayarlar"]'); if (b) b.click(); });
await page.waitForTimeout(900);
out.settingsMenu = await page.evaluate(() => [...document.querySelectorAll('#subBody .menu-btn, #menuSub .menu-btn')].map((b) => b.textContent.trim()).slice(0, 8));
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.menu-btn')].find((x) => /Grafikler/.test(x.textContent));
  if (b) b.click();
});
await page.waitForTimeout(1200);
out.gfxCats = await page.evaluate(() => [...document.querySelectorAll('.gfx-cat')].map((b) => b.textContent.trim()));
await page.evaluate(() => {
  const c = [...document.querySelectorAll('.gfx-cat')].find((b) => /3D Modeller/.test(b.textContent));
  if (c) c.click();
});
await page.waitForTimeout(900);
out.rows = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.set-row')].map((r) => ({ t: r.querySelector('.set-t').textContent.trim(),
    sel: (r.querySelector('.set-opt.sel') || {}).textContent || null,
    opts: [...r.querySelectorAll('.set-opt')].map((b) => b.textContent) }));
  const note = [...document.querySelectorAll('.gfx-note')].map((n) => n.textContent)
    .find((t) => /Three\.js modellerini/.test(t));
  return { rows, note };
});
try { await page.screenshot({ path: path.join(SHOTS, '05-settings-toggle.png'), timeout: 60000 }); } catch (e) { out.shotErr = e.message; }

// Satırı tıkla → AÇIK (eski mod) → localStorage + GLB davranışı
out.clicked = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Gemi Modellerini Kullan/.test(r.textContent));
  if (!row) return 'row yok';
  const btn = [...row.querySelectorAll('.set-opt')].find((b) => b.textContent === 'Açık');
  if (!btn) return 'btn yok';
  btn.click();
  return 'tıklandı';
});
await page.waitForTimeout(1500);
out.afterClick = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  const d = window.__shipModelsDiag();
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Gemi Modellerini Kullan/.test(r.textContent));
  return { legacySetting: s.legacyShipModels, shipsCat: window.__glb.cats.ships, diagLegacy: d.legacy,
    selected: row ? (row.querySelector('.set-opt.sel') || {}).textContent : null };
});
// Kapalı'ya geri dön
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => /Eski Gemi Modellerini Kullan/.test(r.textContent));
  if (row) { const b = [...row.querySelectorAll('.set-opt')].find((x) => x.textContent === 'Kapalı'); if (b) b.click(); }
});
await page.waitForTimeout(1500);
out.backToNew = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('acikdeniz_settings_v1') || '{}');
  return { legacySetting: s.legacyShipModels, shipsCat: window.__glb.cats.ships, legacy: window.__shipModelsDiag().legacy };
});
out.errors = errors.slice(0, 10);
await browser.close(); server.close();
fs.writeFileSync(path.join(ROOT, '.tmp_shipmodels', 'settings-report.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
