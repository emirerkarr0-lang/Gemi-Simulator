import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://localhost:8123/', { waitUntil: 'load', timeout: 120000 });
await p.waitForTimeout(3500);
await p.evaluate(() => document.getElementById('menuCreateWorld').click());
await p.waitForTimeout(900);
const info = await p.evaluate(() => {
  const el = document.getElementById('worldCreate');
  const cs = getComputedStyle(el);
  const bs = getComputedStyle(document.body);
  const hs = getComputedStyle(document.documentElement);
  return {
    el: { vis: cs.visibility, op: cs.opacity, anim: cs.animationName, trans: cs.transitionProperty + ' ' + cs.transitionDuration },
    body: { cls: document.body.className, vis: bs.visibility, op: bs.opacity },
    html: { vis: hs.visibility, op: hs.opacity },
    anims: el.getAnimations().map(a => ({ type: a.constructor.name, prop: a.transitionProperty || a.animationName, state: a.playState })),
    parent: el.parentElement.tagName
  };
});
console.log(JSON.stringify(info, null, 2));
await b.close();