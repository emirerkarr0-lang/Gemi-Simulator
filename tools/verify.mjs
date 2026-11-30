// Kapsamlı doğrulama: masaüstü yükleme + mağaza + mobil çakışma/yön. (SS ALMAZ)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const root = process.cwd();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { let p = decodeURIComponent((req.url || '/').split('?')[0]); if (p === '/') p = '/index.html'; const fp = path.join(root, p); fs.readFile(fp, (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'Content-Type': types[path.extname(fp).toLowerCase()] || 'application/octet-stream' }); res.end(buf); }); });
await new Promise(r => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch();
const RECTS = { mobhud: '#mobHud', fs: '#fsBtn', minimap: '.hud.fixed.bottom-3.right-3', joy: '#joyBase', btns: '#touchBtns', stats: '.hud.fixed.top-3.right-3', storm: '#stormWarn', dock: '#dockPrompt', quest: '#questTrack' };

function overlapEval(RECTS) {
  const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4; };
  const rects = {}; for (const k in RECTS) { const el = document.querySelector(RECTS[k]); if (vis(el)) { const r = el.getBoundingClientRect(); rects[k] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; } }
  const keys = Object.keys(rects), ov = [];
  const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const a = inter(rects[keys[i]], rects[keys[j]]); if (a > 10) ov.push(keys[i] + '↔' + keys[j] + '=' + Math.round(a)); }
  return { rects, ov };
}

// 1) MASAÜSTÜ + MAĞAZA
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2300);
  const info = await page.evaluate(() => {
    const cs = (s, p) => { const el = document.querySelector(s); return el ? getComputedStyle(el)[p] : null; };
    return { font: cs('body', 'fontFamily'), theme: !!Array.from(document.styleSheets).find(s => (s.href || '').includes('theme.css')), canvas: !!document.querySelector('canvas.main') };
  });
  await page.evaluate(() => { const s = document.getElementById('btnShop'); if (s) s.click(); const b = document.querySelector('#menuShop [data-shop="Eşyalar"]'); if (b) b.click(); });
  await page.waitForTimeout(900);
  const shop = await page.evaluate(() => ({ cards: document.querySelectorAll('#subBody .shop-row, #subBody .shop-photo').length, crane: document.getElementById('subBody')?.textContent?.includes('Kargo Vinci'), bad: document.getElementById('subBody')?.textContent?.includes('Sekstant') || document.getElementById('subBody')?.textContent?.includes('Dürbün') || document.getElementById('subBody')?.textContent?.includes('Can Simidi') }));
  await page.evaluate(() => { const b = document.querySelector('#menuShop [data-shop="Gemi Yükseltmeleri"]'); if (b) b.click(); });
  await page.waitForTimeout(900);
  const upgShop = await page.evaluate(() => ({ cards: document.querySelectorAll('#subBody .shop-row, #subBody .shop-photo').length, autoUnit: document.getElementById('subBody')?.textContent?.includes('Otopilot Kontrol Ünitesi') }));
  await page.evaluate(() => { const b = document.querySelector('#menuShop [data-shop="Olta Mağazası"]'); if (b) b.click(); });
  await page.waitForTimeout(900);
  const rodShop = await page.evaluate(() => ({ cards: document.querySelectorAll('#subBody .shop-row, #subBody .shop-photo').length, titanyum: document.getElementById('subBody')?.textContent?.includes('Titanyum Olta') }));
  console.log('=== DESKTOP ==='); console.log(JSON.stringify({ info, shop, upgShop, rodShop, errors: errors.length })); errors.slice(0, 6).forEach(e => console.log(' - ' + e));
  await ctx.close();
}

// 2) MOBİL YATAY: kontroller + çakışma
async function mobile(label, w, h, portrait) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2200);
  await page.evaluate(() => { const m = document.getElementById('menu'); if (m) m.classList.add('hide'); document.body.classList.remove('in-menu'); });
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ touch: document.getElementById('touchUI') ? getComputedStyle(document.getElementById('touchUI')).display : null, rot: document.getElementById('rotateHint') ? getComputedStyle(document.getElementById('rotateHint')).display : null, scale: document.getElementById('uiScale') ? getComputedStyle(document.getElementById('uiScale')).transform : null }));
  let ov = null;
  if (!portrait) ov = await page.evaluate(overlapEval, RECTS);
  console.log('### ' + label); console.log(JSON.stringify({ st, overlaps: ov ? (ov.ov.length ? ov.ov : 'YOK') : 'n/a', errors: errors.length }));
  await ctx.close();
}
await mobile('LANDSCAPE 844x390', 844, 390, false);
await mobile('LANDSCAPE 667x375', 667, 375, false);
await mobile('TABLET 1024x600', 1024, 600, false);
await mobile('PORTRAIT 390x844', 390, 844, true);
await browser.close(); server.close();