import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://localhost:8123/', { waitUntil: 'load', timeout: 120000 });
await p.waitForTimeout(3500);
await p.evaluate(() => document.getElementById('menuCreateWorld').click());
await p.waitForTimeout(800);
const cdp = await p.context().newCDPSession(p);
await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#worldCreate' });
const ms = await cdp.send('CSS.getMatchedStylesForNode', { nodeId });
const hits = [];
for (const m of ms.matchedCSSRules || []) {
  const props = (m.rule.style.cssProperties || []).filter(c => c.name === 'visibility' || c.name === 'opacity');
  if (props.length) hits.push({ origin: m.rule.origin, url: (m.rule.styleSheetId ? 'sheet' : ''), sel: m.rule.selectorList.text,
    props: props.map(c => c.name + ':' + c.value + (c.important ? ' !important' : '')), inline: m.rule.origin === 'regular' && m.rule.selectorList.text === '' });
}
console.log(JSON.stringify(hits, null, 2));
if (ms.inlineStyle) console.log('inline', JSON.stringify(ms.inlineStyle.cssProperties?.filter(c=>c.name==='visibility'||c.name==='opacity')));
await b.close();