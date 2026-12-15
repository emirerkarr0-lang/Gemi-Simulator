#!/usr/bin/env node
/* PHASE 2 — çevre dekorasyonu yerleşim doğrulaması (Playwright, ekran görüntüsü YOK).
   Sunucu: node tools/serve.mjs 8080   →   node tools/glb-place-test.mjs
   Kontroller: denizde=0, havada=0, ada dışı=0, çakışma=0, liman dışı=0; seed determinizmi. */
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://localhost:8080';
const SEED = 20240607;
const errors = { console: [], page: [], thirdPartyGlb: [], failed: [] };

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage',
  '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.console.push(m.text().slice(0, 240)); });
page.on('pageerror', (e) => errors.page.push(String(e).slice(0, 240)));
page.on('requestfailed', (r) => errors.failed.push(r.url().slice(0, 160)));
page.on('response', (r) => { const u = r.url(); if (/\.(glb|gltf)(\?|#|$)/i.test(u) && !u.startsWith(BASE)) errors.thirdPartyGlb.push(u); });

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__glb && window.__glb.am, null, { timeout: 30000 });
await page.waitForFunction(() => { const s = window.__glb.am.stats; return s.loading === 0 && s.ready > 0; }, null, { timeout: 90000 });

async function run(tier, seed) {
  await page.evaluate((t) => window.__glb.setQualityMode(t), tier);
  const world = await page.evaluate((sd) => window.__glbBuildWorld(sd), seed);
  const v = await page.evaluate(() => window.__glbValidatePlacement());
  const sig = await page.evaluate(() => (window.__glb.placements || [])
    .map((p) => p.kind + ':' + p.role + ':' + (Math.round(p.wx * 100) / 100) + ':' + (Math.round(p.wz * 100) / 100)).join('|'));
  return { tier, seed, world, v, sig };
}

const results = [];
results.push(await run('low', SEED));
const high1 = await run('high', SEED);
results.push(high1);
const high2 = await run('high', SEED);           // determinizm: aynı seed → aynı yerleşim
results.push(await run('ultra', SEED));
await page.evaluate(() => window.__glb.setQualityMode('auto'));
const autoWorld = await page.evaluate((sd) => window.__glbBuildWorld(sd), SEED);
const autoV = await page.evaluate(() => window.__glbValidatePlacement());
results.push({ tier: 'auto', seed: SEED, world: autoWorld, v: autoV });

await browser.close();

const sum = results.reduce((a, r) => ({
  sea: a.sea + r.v.sea, floating: a.floating + r.v.floating, outsideIsland: a.outsideIsland + r.v.outsideIsland,
  overlaps: a.overlaps + r.v.overlaps, harborOutside: a.harborOutside + r.v.harborOutside,
  buildingOverlap: a.buildingOverlap + (r.v.buildingOverlap || 0), pierOverlap: a.pierOverlap + (r.v.pierOverlap || 0),
  total: a.total + r.v.total
}), { sea: 0, floating: 0, outsideIsland: 0, overlaps: 0, harborOutside: 0, buildingOverlap: 0, pierOverlap: 0, total: 0 });

const determinism = high1.sig === high2.sig && high1.sig.length > 0;
const hasHarborProps = results.some((r) => (r.v.byKind.deck || 0) > 0);
const healthy = sum.sea === 0 && sum.floating === 0 && sum.outsideIsland === 0 && sum.overlaps === 0
  && sum.harborOutside === 0 && sum.buildingOverlap === 0 && sum.pierOverlap === 0
  && determinism && hasHarborProps
  && errors.page.length === 0 && errors.thirdPartyGlb.length === 0;

console.log(JSON.stringify({
  perRun: results.map((r) => ({ tier: r.tier, placements: r.v.total, byKind: r.v.byKind,
    sea: r.v.sea, floating: r.v.floating, outsideIsland: r.v.outsideIsland, overlaps: r.v.overlaps,
    harborOutside: r.v.harborOutside, buildingOverlap: r.v.buildingOverlap, pierOverlap: r.v.pierOverlap,
    islands: r.world.islands, harborGroups: r.world.harborGroups })),
  totals: sum, determinism, hasHarborProps,
  errors: { console: errors.console.slice(0, 8), page: errors.page.slice(0, 8),
    thirdPartyGlb: errors.thirdPartyGlb, failedRequests: errors.failed.slice(0, 8) },
  PASS: healthy
}, null, 2));
process.exit(healthy ? 0 : 1);