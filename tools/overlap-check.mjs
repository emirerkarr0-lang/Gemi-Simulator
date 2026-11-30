// Mobil yatay HUD çakışma testi (ekran görüntüsü YOK; bounding-box kesişimi).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]); if (p === '/') p = '/index.html';
  const fp = path.join(root, p);
  fs.readFile(fp, (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'Content-Type': types[path.extname(fp).toLowerCase()] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch();

const RECTS = {
  mobhud: '#mobHud',
  minimap: '.hud.fixed.bottom-3.right-3',
  joy: '#joyBase',
  btns: '#touchBtns',
  fish: '#fishPanel',
  stats: '.hud.fixed.top-3.right-3',
  storm: '#stormWarn',
  dock: '#dockPrompt',
  quest: '#questTrack'
};

async function run(label, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2200);
  await page.evaluate(() => { const m = document.getElementById('menu'); if (m) m.classList.add('hide'); document.body.classList.remove('in-menu'); });
  await page.waitForTimeout(400);
  const out = await page.evaluate((RECTS) => {
    const vis = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    };
    const rects = {};
    for (const k in RECTS) { const el = document.querySelector(RECTS[k]); if (vis(el)) { const r = el.getBoundingClientRect(); rects[k] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; } }
    const keys = Object.keys(rects), overlaps = [];
    const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const area = inter(rects[keys[i]], rects[keys[j]]);
      if (area > 10) overlaps.push(keys[i] + '↔' + keys[j] + ' =' + Math.round(area) + 'px²');
    }
    return { rects, overlaps };
  }, RECTS);
  console.log('### ' + label);
  console.log('  rects: ' + JSON.stringify(out.rects));
  console.log('  OVERLAPS: ' + (out.overlaps.length ? out.overlaps.join(' | ') : 'YOK ✓'));
  console.log('  ERRORS: ' + errors.length);
  await ctx.close();
}

await run('LANDSCAPE 844x390', 844, 390);
await run('LANDSCAPE 667x375', 667, 375);
await run('LANDSCAPE 915x412', 915, 412);
await browser.close(); server.close();