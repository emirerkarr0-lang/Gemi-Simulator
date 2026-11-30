// Statik sunucu + Playwright yükleme/stil kontrolü (SS ALMAZ).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const fp = path.join(root, p);
  if (!fp.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(fp, (e, buf) => {
    if (e) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

try {
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(3000);

  const info = await page.evaluate(() => {
    const cs = (s, p) => { const el = document.querySelector(s); return el ? getComputedStyle(el)[p] : null; };
    const rootS = getComputedStyle(document.documentElement);
    return {
      bodyFont: cs('body', 'fontFamily'),
      panelBg: (cs('#fishPanel', 'backgroundImage') || '').slice(0, 40),
      accentVar: rootS.getPropertyValue('--accent').trim(),
      themeLoaded: !!Array.from(document.styleSheets).find(s => (s.href || '').includes('theme.css')),
      motionLoaded: !!Array.from(document.styleSheets).find(s => (s.href || '').includes('motion.css')),
      menuBtnAnim: (() => { const el = document.querySelector('#menuMain .menu-btn'); return el ? getComputedStyle(el).animationName : null; })(),
      navHasSvg: !!document.querySelector('.hb-navbtn .ico svg'),
      logoHasSvg: !!document.querySelector('.menu-logo .logo-ico'),
      hasCanvas: !!document.querySelector('canvas.main'),
      fontsStatus: document.fonts ? document.fonts.status : 'n/a'
    };
  });

  const probe = await page.evaluate(() => {
    const out = {};
    const bg = (s) => { const el = document.querySelector(s); return el ? (getComputedStyle(el).backgroundImage || '').slice(0, 34) : null; };
    const col = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).color : null; };
    const wc = document.getElementById('worldCreate'); if (wc) { wc.classList.add('open'); out.wcCard = bg('.wc-card'); out.wcCardAnim = getComputedStyle(document.querySelector('.wc-card')).animationName; wc.classList.remove('open'); }
    const h = document.getElementById('harbor'); if (h) { h.classList.add('open'); h.setAttribute('data-screen', 'home'); out.hbDock = bg('.hb-dock'); out.hbNav = bg('.hb-navbtn'); out.hbTitle = col('#harborTitle'); h.classList.remove('open'); }
    const mp = document.getElementById('mpPanel'); if (mp) { mp.classList.add('open'); out.mpCard = bg('.mp-card'); mp.classList.remove('open'); }
    const qd = document.getElementById('questDone'); if (qd) { qd.classList.add('open'); out.qdCard = bg('.qd-card'); qd.classList.remove('open'); }
    out.menuLogo = col('.menu-logo');
    out.minimapRadius = getComputedStyle(document.getElementById('minimap')).borderRadius;
    return out;
  });

  const probe2 = await page.evaluate(() => {
    const out = {};
    const box = document.createElement('div');
    box.innerHTML = '<div class="ship-card"></div><div class="set-row"></div><div class="qcard"></div>' +
      '<div class="inv-card"></div><div class="fb-card"></div><div class="wg-card"></div><div class="cap-row"></div>' +
      '<div class="borsa-row"></div><div class="hb-prod"></div><div class="hb-cargo"></div><div class="sk-quit"></div>';
    document.body.appendChild(box);
    const q = (s) => box.querySelector(s);
    const bg = (s) => (getComputedStyle(q(s)).backgroundImage || '').slice(0, 26);
    out.shipCard = bg('.ship-card'); out.setRow = bg('.set-row'); out.qcard = bg('.qcard');
    out.invCard = bg('.inv-card'); out.fbCard = bg('.fb-card'); out.wgCard = bg('.wg-card');
    out.capRow = bg('.cap-row'); out.hbProd = bg('.hb-prod'); out.hbCargo = bg('.hb-cargo');
    box.remove();
    return out;
  });

  console.log('=== INFO ==='); console.log(JSON.stringify(info, null, 2));
  console.log('=== PROBE ==='); console.log(JSON.stringify(probe, null, 2));
  console.log('=== COMPONENTS ==='); console.log(JSON.stringify(probe2, null, 2));
  console.log('=== ERRORS (' + errors.length + ') ===');
  for (const e of errors) console.log(' - ' + e);
} catch (err) {
  console.log('FAILED:', err && err.message);
  for (const e of errors) console.log(' - ' + e);
} finally {
  await browser.close();
  server.close();
}