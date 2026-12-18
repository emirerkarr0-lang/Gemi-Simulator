import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://localhost:8123/', { waitUntil: 'load', timeout: 120000 });
await p.waitForTimeout(3500);
const res = await p.evaluate(async () => {
  const el = document.getElementById('worldCreate');
  const log = [];
  const t0 = performance.now();
  const mo = new MutationObserver(muts => { for (const m of muts) log.push({ t: Math.round(performance.now() - t0), cls: el.className }); });
  mo.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
  document.getElementById('menuCreateWorld').click();
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 250));
    const cs = getComputedStyle(el);
    samples.push({ t: Math.round(performance.now() - t0), cls: el.className, vis: cs.visibility, op: cs.opacity,
      anims: el.getAnimations().map(a => ({ p: a.transitionProperty || a.animationName, st: a.playState, ct: Math.round(a.currentTime || 0) })) });
  }
  const forced = (() => { el.style.opacity = '1'; el.style.visibility = 'visible'; const cs = getComputedStyle(el); return { vis: cs.visibility, op: cs.opacity }; })();
  return { log: log.slice(0, 20), samples, forced };
});
console.log(JSON.stringify(res, null, 2));
await b.close();