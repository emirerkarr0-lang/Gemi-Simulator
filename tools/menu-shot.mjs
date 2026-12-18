#!/usr/bin/env node
/* Ana menü ekran görüntüsü aracı (geliştirme yardımcısı).
   Kullanım: node tools/menu-shot.mjs [url] [çıktı-öneki] [genişlik] [yükseklik] [bekleme-ms]
   Örnek:    node tools/menu-shot.mjs http://localhost:8123/ shots/menu 1920 1080 6000 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:8123/';
const prefix = process.argv[3] || 'menu-shot';
const W = Number(process.argv[4] || 1920);
const H = Number(process.argv[5] || 1080);
const WAIT = Number(process.argv[6] || 6000);

const outDir = path.dirname(path.resolve(prefix));
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForTimeout(WAIT);
await page.screenshot({ path: prefix + '-' + W + 'x' + H + '.png' });
const info = await page.evaluate(() => ({
  title: document.title,
  bodyClass: document.body.className,
  menuClass: document.getElementById('menu')?.className,
  fov: document.getElementById('fpsTxt')?.textContent || '',
  fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight).slice(0, 20)
}));
console.log(JSON.stringify({ info, errors }, null, 2));
await browser.close();
