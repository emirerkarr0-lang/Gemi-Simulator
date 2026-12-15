#!/usr/bin/env node
/* GLB asset hattı tarayıcı testi (Playwright). Ekran görüntüsü ALMAZ.
   Önce sunucuyu başlatın:  node tools/serve.mjs 8080
   Sonra:                    node tools/glb-browser-test.mjs
   Ortam: BASE_URL (varsayılan http://localhost:8080) */
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const results = { base: BASE, consoleErrors: [], pageErrors: [], failedRequests: [], glb: [], assetTest: null, gameTest: null };

function isGlb(u) { return /\.(glb|gltf)(\?|#|$)/i.test(u); }

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') results.consoleErrors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => results.pageErrors.push(String(e).slice(0, 300)));
page.on('requestfailed', (r) => results.failedRequests.push(r.url().slice(0, 200) + ' :: ' + ((r.failure() && r.failure().errorText) || '')));
page.on('response', (r) => {
  const u = r.url();
  if (isGlb(u)) results.glb.push({ url: u, status: r.status(), sameOrigin: u.startsWith(BASE) });
});

/* ---- TEST A: WebGL'siz AssetManager çekirdeği ---- */
try {
  await page.goto(BASE + '/tools/asset-test.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  results.assetTest = await page.evaluate(() => window.__run());
} catch (e) { results.assetTest = { ok: false, error: String(e).slice(0, 400) }; }

/* ---- TEST B: Tam oyun entegrasyonu (WebGL gerekir, en iyi çaba) ---- */
try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__glb && window.__glb.am, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const g = window.__glb; if (!g || !g.am) return false;
    const s = g.am.stats; return s.loading === 0 && (s.ready > 0 || s.failed > 0);
  }, null, { timeout: 90000 });
  const stats = await page.evaluate(() => window.__glb.am.getStats());
  const world = await page.evaluate(() => window.__glbBuildWorld ? window.__glbBuildWorld(20240607) : { error: 'hook yok' });
  const tier = await page.evaluate(() => ({ qualityMode: window.__glb.qualityMode, tier: window.__glb.tier, tierIdx: window.__glb.tierIdx }));
  results.gameTest = { stats, world, tier };
} catch (e) { results.gameTest = { ok: false, error: String(e).slice(0, 400) }; }

await browser.close();

/* ---- ÖZET ---- */
const a = results.assetTest || {};
const g = results.gameTest || {};
const thirdParty = results.glb.filter((x) => !x.sameOrigin).map((x) => x.url);
const badGlb = results.glb.filter((x) => x.status >= 400).map((x) => x.url + ' (' + x.status + ')');
console.log(JSON.stringify({
  assetTest: { ok: !!a.ok, ready: a.ready, failed: a.failed, instanceOk: a.instanceOk,
    drawCalls: a.drawCalls, instanceCounts: a.instanceCounts, fallbackOk: a.missingReturnsNull,
    error: a.error },
  gameTest: { ok: !g.error, stats: g.stats, world: g.world, tier: g.tier, error: g.error },
  glbRequests: results.glb.length,
  thirdPartyGlbRequests: thirdParty,
  failedGlbResponses: badGlb,
  consoleErrors: results.consoleErrors.slice(0, 12),
  pageErrors: results.pageErrors.slice(0, 12),
  failedRequests: results.failedRequests.slice(0, 12)
}, null, 2));

const healthy = a.ok && thirdParty.length === 0 && badGlb.length === 0
  && results.pageErrors.length === 0;
process.exit(healthy ? 0 : 1);