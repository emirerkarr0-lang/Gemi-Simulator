#!/usr/bin/env node
/* Favicon PNG üretici (geliştirme yardımcısı).
   Kaynak: favicon.svg (mm-emblem) → çıktı: favicon.png (180x180, SVG favicon
   desteklemeyen tarayıcılar ve iOS apple-touch-icon için yedek).
   Kullanım: node tools/make-favicon.mjs */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'favicon.svg');
const OUT = path.join(ROOT, 'favicon.png');
const SIZE = 180;

const svg = fs.readFileSync(SRC, 'utf8');
const html = '<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;background:transparent}' +
  'svg{display:block;width:' + SIZE + 'px;height:' + SIZE + 'px}</style></head><body>' + svg + '</body></html>';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: OUT, omitBackground: true });
await browser.close();

const bytes = fs.statSync(OUT).size;
console.log(JSON.stringify({ out: OUT, size: SIZE + 'x' + SIZE, bytes }, null, 2));
