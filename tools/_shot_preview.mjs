#!/usr/bin/env node
/* GLB önizleme sayfasını ekran görüntüsüne çevirir (geliştirme yardımcısı).
   Kullanım: node tools/_shot_preview.mjs <out.png> <files-comma> [view] [cols] [cell] */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || 'tools/_preview.png';
const files = process.argv[3] || '';
const view = process.argv[4] || 'front';
const cols = process.argv[5] || '5';
const cell = process.argv[6] || '300';
const PORT = 8137;

const srv = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), String(PORT)], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = `http://localhost:${PORT}/tools/_glb_preview.html?files=${encodeURIComponent(files)}&view=${view}&cols=${cols}&cell=${cell}`;
await page.goto(url, { waitUntil: 'load', timeout: 90000 });
try { await page.waitForFunction('window.__ready === true', null, { timeout: 60000 }); }
catch (e) { errors.push('timeout: ' + e.message); }
await page.waitForTimeout(500);
await page.screenshot({ path: out, fullPage: true });
console.log(JSON.stringify({ out, errors: errors.slice(0, 8) }));
await browser.close();
srv.kill();