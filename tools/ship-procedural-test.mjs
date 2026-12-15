#!/usr/bin/env node
/* Gemilerin orijinal prosedürel modellere döndüğünü doğrular (GLB gemi izi yok).
   Sunucu: node tools/serve.mjs 8080 → node tools/ship-procedural-test.mjs */
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://localhost:8080';
const errs = [], glbReq = [];
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage',
  '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
page.on('response', (r) => { const u = r.url(); if (/\.glb(\?|#|$)/i.test(u) && /ships_ext|ship\.ext/.test(u)) glbReq.push(u); });
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__glb && window.__glb.am, null, { timeout: 30000 });
await page.waitForFunction(() => { const s = window.__glb.am.stats; return s.loading === 0 && s.ready > 0; }, null, { timeout: 120000 });

const manifest = await page.evaluate(() => {
  const m = window.__glb.am.manifest;
  return { models: Object.keys(m.models).filter((k) => /^ship\.(ext|glb)\./.test(k)),
    roles: Object.keys(m.roles).filter((k) => /^ship\.(model|glb)\./.test(k)) };
});
const scenes = {};
for (const i of [0, 4, 9]) {
  await page.evaluate((n) => window.__glbSelectShip(n), i);
  await page.waitForTimeout(500);
  scenes['ship' + i] = await page.evaluate(() => window.__glbShipScene());
}
const clone = await page.evaluate(() => window.__glbCloneCheck(0));
const info = await page.evaluate(() => window.__glbShipInfo(0));
await browser.close();

const procOk = [0, 4, 9].every((i) => {
  const s = scenes['ship' + i] || {};
  return s.extVisual === false && s.hasGlbChild === false && (s.glbVisible || 0) === 0 && (s.procVisible || 0) > 0;
});
const cleanManifest = manifest.models.length === 0 && manifest.roles.length === 0;
const cloneOk = clone && clone.glbVisible === 0 && clone.procVisible > 0;
const healthy = procOk && cleanManifest && cloneOk && glbReq.length === 0 && errs.length === 0
  && info && info.name === 'Korsan Kalyonu' && Math.abs(info.L - 17) < 1e-6;
console.log(JSON.stringify({ manifest, procOk, cleanManifest, cloneOk, glbShipRequests: glbReq,
  scenes: Object.fromEntries(Object.entries(scenes).map(([k, s]) => [k, { name: s.name, extVisual: s.extVisual,
    hasGlbChild: s.hasGlbChild, glbVisible: s.glbVisible, procVisible: s.procVisible, visibleBBox: s.visibleBBox }])),
  info, errors: errs.slice(0, 6), PASS: healthy }, null, 2));
process.exit(healthy ? 0 : 1);