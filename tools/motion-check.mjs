// Animasyon teşhis: normal vs reducedMotion + menü geçişinde çalışıyor mu?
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

async function run(label, reducedMotion) {
  const ctx = await browser.newContext({ reducedMotion, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const gs = (s, p) => { const el = document.querySelector(s); return el ? getComputedStyle(el)[p] : null; };
    return {
      reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
      mainBtnName: gs('#menuMain .menu-btn', 'animationName'),
      mainBtnDur: gs('#menuMain .menu-btn', 'animationDuration'),
      mainBtnDelay: gs('#menuMain .menu-btn', 'animationDelay'),
      mainBtnPlay: (() => { const b = document.querySelector('#menuMain .menu-btn'); return document.getAnimations().filter(a => a.effect && a.effect.target === b).map(a => a.playState); })()
    };
  });
  // mağaza menüsüne geç
  await page.evaluate(() => document.getElementById('menu').classList.add('shop'));
  await page.waitForTimeout(90);
  const shop = await page.evaluate(() => {
    const b = document.querySelector('#menuShop .menu-btn');
    const gs = getComputedStyle(b);
    return { shopName: gs.animationName, shopDur: gs.animationDuration, shopPlay: document.getAnimations().filter(a => a.effect && a.effect.target === b).map(a => a.playState), runningTotal: document.getAnimations().filter(a => a.playState === 'running').length };
  });
  // Aç/kapat: giriş görünür mü, çıkışta display gecikmeli gizleniyor mu?
  await page.evaluate(() => document.getElementById('worldCreate').classList.add('open'));
  await page.waitForTimeout(400);
  const openState = await page.evaluate(() => { const w = document.getElementById('worldCreate'); const cs = getComputedStyle(w); return { opacity: cs.opacity, visibility: cs.visibility, pe: cs.pointerEvents }; });
  await page.evaluate(() => document.getElementById('worldCreate').classList.remove('open'));
  await page.waitForTimeout(80);
  const closingState = await page.evaluate(() => { const w = document.getElementById('worldCreate'); const cs = getComputedStyle(w); return { opacity: cs.opacity, visibility: cs.visibility }; });
  await page.waitForTimeout(420);
  const closedState = await page.evaluate(() => { const w = document.getElementById('worldCreate'); const cs = getComputedStyle(w); return { opacity: cs.opacity, visibility: cs.visibility }; });
  console.log('### ' + label);
  console.log(JSON.stringify({ info, shop, openState, closingState, closedState }, null, 2));
  await ctx.close();
}

await run('NORMAL', 'no-preference');
await run('REDUCED', 'reduce');
await browser.close();
server.close();