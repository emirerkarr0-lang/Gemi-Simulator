// Mobil emülasyon testi: touch UI görünür mü, joystick var mı, hata var mı?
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
async function run(label, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2300);
  // Oyun ekranına geç (menüyü gizle) ki touch UI görünsün
  await page.evaluate(() => { const m = document.getElementById('menu'); if (m) m.classList.add('hide'); document.body.classList.remove('in-menu'); });
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const cs = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el) : null; };
    const touch = cs('#touchUI'), rot = cs('#rotateHint');
    const mapBtn = document.querySelector('#touchBtns button[data-need="map"]');
    return {
      touchClass: document.body.classList.contains('touch-ui'),
      touchDisplay: touch ? touch.display : null,
      rotateDisplay: rot ? rot.display : null,
      joy: !!document.querySelector('#joyBase'),
      btnCount: document.querySelectorAll('#touchBtns button').length,
      mapBtnHidden: mapBtn ? getComputedStyle(mapBtn).display === 'none' : null,
      hudTransform: cs('.hud.fixed.top-3.right-3') ? cs('.hud.fixed.top-3.right-3').transform : null,
      uiRoot: !!document.querySelector('#uiScale'),
      uiScaleTransform: cs('#uiScale') ? cs('#uiScale').transform : null,
      menuInside: !!document.querySelector('#uiScale #menu'),
      harborInside: !!document.querySelector('#uiScale #harbor'),
      canvasInside: !!document.querySelector('#uiScale canvas.main'),
      touchOutside: (function(){ var t=document.getElementById('touchUI'); return t ? t.parentElement === document.body : null; })(),
      canvas: (function(){ var c=document.querySelector('canvas.main'); if(!c) return null; var r=c.getBoundingClientRect(); return { parent: (c.parentElement && (c.parentElement.id||c.parentElement.tagName)), w: Math.round(r.width), h: Math.round(r.height), fullscreen: Math.abs(r.width-innerWidth)<3 && Math.abs(r.height-innerHeight)<3 }; })()
    };
  });
  console.log('### ' + label); console.log(JSON.stringify(info, null, 2));
  console.log('=== ERRORS (' + errors.length + ') ==='); for (const e of errors) console.log(' - ' + e);
  await ctx.close();
}
await run('PORTRAIT 390x844', 390, 844);
await run('LANDSCAPE 844x390', 844, 390);
await browser.close(); server.close();