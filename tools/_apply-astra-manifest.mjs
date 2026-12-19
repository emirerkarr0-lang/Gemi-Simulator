#!/usr/bin/env node
/* ASTRA (gemi dışı) GLB setini manifeste işler.
   ------------------------------------------------------------
   public/rapor.txt satırları:
     Ad | assets/models/<kategori>/<dosya>.glb | Kaynak | ...
   • Kaynak !== 'Yeni'  → aynı Kenney/CC0 modelinin yeni (yeniden renklendirilmiş)
     sürümü: mevcut manifest anahtarının `file` alanı public/ altına taşınır.
   • Kaynak === 'Yeni'  → tamamen yeni model: `astra.<kategori>.<slug>` anahtarı eklenir.
   Çalıştırma: node tools/_apply-astra-manifest.mjs */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MF = path.join(ROOT, 'assets', 'manifests', 'assets.json');
const m = JSON.parse(fs.readFileSync(MF, 'utf8'));
const lines = fs.readFileSync(path.join(ROOT, 'public', 'rapor.txt'), 'utf8').split(/\r?\n/);
const rows = [];
for (const l of lines) {
  const p = l.split('|').map((s) => s.trim());
  if (p.length >= 4 && p[1].startsWith('assets/models/')) rows.push({ ad: p[0], file: p[1], kaynak: p[2], clip: p[6] || '0' });
}
const byFile = new Map();
for (const [k, v] of Object.entries(m.models)) byFile.set(v.file, k);

let repointed = 0, added = 0;
const missing = [];
for (const r of rows) {
  const newFile = 'public/' + r.file;
  const abs = path.join(ROOT, newFile);
  if (!fs.existsSync(abs)) { missing.push(newFile); continue; }
  const bytes = fs.statSync(abs).size;
  if (r.kaynak !== 'Yeni') {
    const k = byFile.get('assets/models/' + r.kaynak);
    if (!k) { missing.push('anahtar yok: ' + r.kaynak); continue; }
    m.models[k].file = newFile;
    m.models[k].bytes = bytes;
    m.models[k].astra = 1;
    repointed++;
  } else {
    const parts = r.file.replace(/^assets\/models\//, '').split('/');
    const cat = parts[0], slug = parts[parts.length - 1].replace(/\.glb$/i, '');
    const key = 'astra.' + cat + '.' + slug;
    m.models[key] = {
      file: newFile, category: 'astra-' + cat, source: 'Astra (özel üretim)',
      license: 'proprietary', bytes, embeddedTexture: true,
      animated: (parseInt(r.clip, 10) || 0) > 0, title: r.ad
    };
    added++;
  }
}
/* ---- Yeni roller (ada/liman/çevre/atölye) — GLB dekor + nesne sistemi kullanır ---- */
const role = (id, category, variants) => ({ id, category, variants, lods: {}, note: '' });
const A = (cat, slug) => 'astra.' + cat + '.' + slug;
if (!m.roles['veg.islandpalm']) {
  m.roles['veg.islandpalm'] = role('veg.islandpalm', 'vegetation', [A('environment', 'ada-palmiyesi'), A('environment', 'yelpaze-palmiyesi')]);
  m.roles['veg.islandtree'] = role('veg.islandtree', 'vegetation', [A('environment', 'genis-yaprakli-agac'), A('environment', 'ada-cami')]);
  m.roles['veg.islandbush'] = role('veg.islandbush', 'vegetation', [A('environment', 'ada-calisi'), A('environment', 'egrelti-otu')]);
  m.roles['veg.islandgrass'] = role('veg.islandgrass', 'vegetation', [A('environment', 'ada-cimeni')]);
  m.roles['veg.deadtree'] = role('veg.deadtree', 'vegetation', [A('environment', 'kuru-agac')]);
  m.roles['rock.coast'] = role('rock.coast', 'rocks', [A('environment', 'kiyi-tasi'), A('environment', 'volkanik-kaya'), A('environment', 'tortul-kaya')]);
  m.roles['rock.seastack'] = role('rock.seastack', 'rocks', [A('environment', 'deniz-sutunu')]);
  m.roles['env.seaarch'] = role('env.seaarch', 'environment', [A('environment', 'deniz-kemeri')]);
  m.roles['env.crystal'] = role('env.crystal', 'environment', [A('environment', 'kristal-kumesi')]);
  m.roles['env.ice'] = role('env.ice', 'environment', [A('environment', 'buz-kutlesi')]);
  m.roles['env.pond'] = role('env.pond', 'environment', [A('environment', 'ada-goleti')]);
  m.roles['life.gull'] = role('life.gull', 'environment', [A('environment', 'marti')]);
  m.roles['life.crab'] = role('life.crab', 'environment', [A('environment', 'yengec')]);
  m.roles['port.lighthouse'] = role('port.lighthouse', 'harbor', [A('harbor', 'deniz-feneri')]);
  m.roles['port.pier'] = role('port.pier', 'harbor', [A('harbor', 'ahsap-iskele')]);
  m.roles['port.warehouse'] = role('port.warehouse', 'harbor', [A('harbor', 'liman-deposu')]);
  m.roles['port.stall'] = role('port.stall', 'harbor', [A('harbor', 'pazar-tezgahi')]);
  m.roles['port.sign'] = role('port.sign', 'harbor', [A('harbor', 'liman-tabelasi')]);
  m.roles['port.harborflag'] = role('port.harborflag', 'harbor', [A('harbor', 'liman-bayragi')]);
  m.roles['port.buoy'] = role('port.buoy', 'harbor', [A('harbor', 'liman-samandirasi')]);
  m.roles['port.lamp'] = role('port.lamp', 'harbor', [A('harbor', 'iskele-feneri')]);
  m.roles['port.piling'] = role('port.piling', 'harbor', [A('harbor', 'iskele-kazigi')]);
  m.roles['port.rope'] = role('port.rope', 'harbor', [A('harbor', 'halat-korkuluk')]);
  m.roles['port.gate'] = role('port.gate', 'harbor', [A('harbor', 'giris-taki')]);
  m.roles['prop.anchor'] = role('prop.anchor', 'harbor', [A('equipment', 'capa')]);
  m.roles['prop.binocular'] = role('prop.binocular', 'harbor', [A('equipment', 'durbun')]);
  m.roles['prop.stabilizer'] = role('prop.stabilizer', 'harbor', [A('equipment', 'hiz-dengeleyici')]);
  m.roles['prop.buoy'] = role('prop.buoy', 'harbor', [A('equipment', 'olta-samandirasi')]);
  m.roles['prop.bilgepump'] = role('prop.bilgepump', 'harbor', [A('equipment', 'sintine-pompasi')]);
  m.roles['prop.crane'] = role('prop.crane', 'harbor', [A('equipment', 'yuk-vinci')]);
  m.roles['prop.bucket'] = role('prop.bucket', 'interior', [A('equipment', 'survival-bucket')]);
  m.roles['prop.tools'] = role('prop.tools', 'interior', [A('equipment', 'survival-tool-hammer'), A('equipment', 'survival-tool-axe'),
    A('equipment', 'survival-tool-pickaxe'), A('equipment', 'survival-tool-shovel')]);
  m.roles['ws.room'] = role('ws.room', 'interior', [A('workshop', 'atolye-odasi')]);
  m.roles['ws.furnace'] = role('ws.furnace', 'interior', [A('workshop', 'atolye-ocagi'), A('workshop', 'eritme-istasyonu')]);
  m.roles['ws.bench'] = role('ws.bench', 'interior', [A('workshop', 'atolye-tezgahi'), A('workshop', 'survival-workbench')]);
  m.roles['ws.anvil'] = role('ws.anvil', 'interior', [A('workshop', 'demirci-orsu'), A('workshop', 'survival-workbench-anvil')]);
  m.roles['ws.vise'] = role('ws.vise', 'interior', [A('workshop', 'mengene')]);
  m.roles['ws.tools'] = role('ws.tools', 'interior', [A('workshop', 'cekic-askisi'), A('workshop', 'boru-hatti')]);
  m.roles['ws.lamp'] = role('ws.lamp', 'interior', [A('workshop', 'asma-lamba'), A('workshop', 'atolye-lambasi')]);
  m.roles['ws.wash'] = role('ws.wash', 'interior', [A('workshop', 'cevher-yikama-tezgahi')]);
  m.roles['ws.press'] = role('ws.press', 'interior', [A('workshop', 'kulce-presi')]);
  m.roles['ws.metal'] = role('ws.metal', 'interior', [A('workshop', 'eritme-potasi'), A('workshop', 'metal-cubuk'), A('workshop', 'metal-levha')]);
  m.roles['cave.room'] = role('cave.room', 'caves', ['cave.room-large', 'cave.room-small', 'cave.room-corner', 'cave.corridor']);
}

m.counts = {
  ...(m.counts || {}),
  models: Object.keys(m.models).length,
  roles: Object.keys(m.roles).length,
  astraAdded: added, astraRepointed: repointed
};
m.generatedAt = new Date().toISOString();
fs.writeFileSync(MF, JSON.stringify(m, null, 1));
console.log(JSON.stringify({ rows: rows.length, added, repointed, missing: missing.slice(0, 10), missingCount: missing.length,
  models: Object.keys(m.models).length, roles: Object.keys(m.roles).length }, null, 1));
