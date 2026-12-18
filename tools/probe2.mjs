import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://localhost:8123/', { waitUntil: 'load', timeout: 120000 });
await p.waitForTimeout(3500);
await p.evaluate(() => document.getElementById('menuCreateWorld').click());
await p.waitForTimeout(800);
const out = await p.evaluate(async () => {
  const el = document.getElementById('worldCreate');
  const snap = () => { const cs = getComputedStyle(el); return { vis: cs.visibility, op: cs.opacity, matches: el.matches('#worldCreate.open') }; };
  const before = snap();
  const link = [...document.querySelectorAll('link[rel=stylesheet]')].find(l => (l.href || '').includes('gui.css'));
  const res = { before, hasLink: !!link };
  if (link) {
    link.disabled = true;
    await new Promise(r => setTimeout(r, 120));
    res.withoutGui = snap();
    link.disabled = false;
    await new Promise(r => setTimeout(r, 120));
    res.withGuiAgain = snap();
  }
  return res;
});
console.log(JSON.stringify(out, null, 2));
await b.close();