#!/usr/bin/env node
/* GLB dekorasyon geometrisi tanılaması (Playwright, ekran görüntüsü YOK).
   Sunucu: node tools/serve.mjs 8080   →   node tools/glb-inspect.mjs */
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://localhost:8080';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage',
  '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__glb && window.__glb.am, null, { timeout: 30000 });
await page.waitForFunction(() => { const s = window.__glb.am.stats; return s.loading === 0 && s.ready > 0; }, null, { timeout: 90000 });
const world = await page.evaluate(() => window.__glbBuildWorld(20240607));
const info = await page.evaluate(() => {
  const g = window.__glb, am = g.am, out = { instanced: [], templates: {}, holders: 0, harborChildCounts: [], overlayLeft: !!document.getElementById('glbLoad') };
  let totalInstances = 0, badMatrices = 0;
  g.group.traverse((o) => {
    if (!o.isInstancedMesh) return;
    const a = o.instanceMatrix.array; let minY = 1e9, maxY = -1e9, nan = 0;
    for (let i = 0; i < o.count; i++) {
      const y = a[i * 16 + 13];
      if (!Number.isFinite(y)) { nan++; continue; }
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    badMatrices += nan; totalInstances += o.count;
    out.instanced.push({ count: o.count, minY: +minY.toFixed(2), maxY: +maxY.toFixed(2),
      bsRadius: o.boundingSphere ? +o.boundingSphere.radius.toFixed(1) : null, nan });
  });
  for (const key of [...am.cache.keys()].filter((k) => am.template(k)).slice(0, 14)) {
    const t = am.template(key);
    out.templates[key] = { x: +t.size.x.toFixed(2), y: +t.size.y.toFixed(2), z: +t.size.z.toFixed(2) };
  }
  out.travelers = g.islandItems.length; out.harbors = g.harborGroups.length;
  for (const hg of g.harborGroups) out.harborChildCounts.push(hg.children.length);
  out.totalInstances = totalInstances; out.badMatrices = badMatrices;
  out.tier = g.tier; out.qualityMode = g.qualityMode;
  return out;
});
await browser.close();
console.log(JSON.stringify({ world, info }, null, 2));