import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:8123/', { waitUntil: 'load', timeout: 120000 }).catch(async () => {
  await p.goto('http://localhost:8080/', { waitUntil: 'load', timeout: 120000 });
});
await p.waitForTimeout(4000);
const dump = async (sel) => p.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return { s, missing: true };
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return { s, cls: el.className, display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
    pe: cs.pointerEvents, pos: cs.position, z: cs.zIndex,
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    parent: el.parentElement ? el.parentElement.id || el.parentElement.tagName : null };
}, sel);
console.log('start', await dump('#menuStart'), await dump('#menuCreateWorld'));
await p.evaluate(() => { const b2 = document.getElementById('menuCreateWorld'); if (b2) b2.click(); });
await p.waitForTimeout(1200);
console.log('worldCreate', await dump('#worldCreate'), await dump('#worldCreate .wc-card'));
console.log('animations', await p.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').map(a => (a.animationName || a.id || 'anim')).slice(0, 10)));
await b.close();