#!/usr/bin/env node
/* Kapsam & yükleyici testi: yeni GLB modelleri yükleniyor mu, animasyonlu NPC var mı,
   kategori geçişleri güvenli fallback veriyor mu, performans sayaçları makul mü?
   Sunucu: node tools/serve.mjs 8080  →  node tools/glb-coverage-test.mjs */
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://localhost:8080';
const SEED = 20240607;
const errors = { console: [], page: [], thirdParty: [] };
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage',
  '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.console.push(m.text().slice(0, 220)); });
page.on('pageerror', (e) => errors.page.push(String(e).slice(0, 220)));
page.on('response', (r) => { const u = r.url(); if (/\.(glb|gltf)(\?|#|$)/i.test(u) && !u.startsWith(BASE)) errors.thirdParty.push(u); });

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__glb && window.__glb.am, null, { timeout: 30000 });
await page.waitForFunction(() => { const s = window.__glb.am.stats; return s.loading === 0 && (s.ready > 0 || s.failed > 0); }, null, { timeout: 120000 });

const stats = await page.evaluate(() => window.__glb.am.getStats());
const loaded = await page.evaluate(() => {
  const am = window.__glb.am, out = {};
  for (const r of ['cave.entrance', 'port.building', 'port.container', 'port.industrial',
    'market.goods', 'market.cart', 'prop.workbench', 'prop.fishstand', 'npc.idle', 'fish.small', 'tool.axe']) {
    const vs = am.roleVariants(r); out[r] = vs.filter((k) => am.template(k)).length + '/' + vs.length;
  }
  return out;
});
const world = await page.evaluate((sd) => window.__glbBuildWorld(sd), SEED);
const cov = await page.evaluate(() => {
  const P = window.__glb.placements || [], c = {};
  for (const p of P) c[p.role] = (c[p.role] || 0) + 1;
  return { total: P.length, roles: c, mixers: (window.__glb.am._mixers || []).length };
});
const perf = await page.evaluate(() => window.__glb.getPerf());
// Kategori geçişleri: Adalar kapat → ada dekoru 0, liman dekoru korunmalı (fallback güvenli)
const toggled = await page.evaluate((sd) => {
  window.__glb.setCat('islands', false);
  window.__glbBuildWorld(sd);
  let isl = 0, deck = 0;
  for (const p of (window.__glb.placements || [])) { if (p.kind === 'island') isl++; if (p.kind === 'deck') deck++; }
  window.__glb.setCat('islands', true);
  window.__glbBuildWorld(sd);
  return { islandsOff: { island: isl, deck }, islandsBack: (window.__glb.placements || []).length };
}, SEED);
await browser.close();

const coverRoles = cov.roles || {};
const hasCave = (coverRoles['cave.entrance'] || 0) > 0;
const hasBuilding = (coverRoles['port.building'] || 0) > 0;
const hasNpc = ((coverRoles['npc.idle'] || 0) > 0) && cov.mixers > 0;
const healthy = stats.ready >= 100 && stats.failed === 0 && hasCave && hasNpc
  && toggled.islandsOff.island === 0 && toggled.islandsOff.deck > 0
  && errors.page.length === 0 && errors.thirdParty.length === 0;
console.log(JSON.stringify({
  loaded: stats, roleLoad: loaded,
  world, coverage: { total: cov.total, cave: coverRoles['cave.entrance'] || 0,
    building: coverRoles['port.building'] || 0, container: coverRoles['port.container'] || 0,
    industrial: coverRoles['port.industrial'] || 0, market: coverRoles['market.goods'] || 0,
    workbench: coverRoles['prop.workbench'] || 0, fishstand: coverRoles['prop.fishstand'] || 0,
    npc: coverRoles['npc.idle'] || 0, mixers: cov.mixers },
  perf, toggled,
  errors: { console: errors.console.slice(0, 6), page: errors.page.slice(0, 6), thirdParty: errors.thirdParty },
  PASS: healthy
}, null, 2));
process.exit(healthy ? 0 : 1);