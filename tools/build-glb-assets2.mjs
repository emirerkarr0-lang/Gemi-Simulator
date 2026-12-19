#!/usr/bin/env node
/* ============================================================================
   AÇIK DENİZ — GLB ASSET BUILDER #2 (genişletme paketi)  (ESKİ HAT — ÇALIŞTIRMAYIN)
   ----------------------------------------------------------------------------
   ⚠️ UYARI: Kenney kitlerini repoda olmayan `%TEMP%\gemikits2` klasöründen okur
   (kaynak kitler yoksa çalışmaz) ve manifesti 2 boşluk girintisiyle yeniden yazar
   (gereksiz git farkı). Güncel model yolu `public/assets/models/**`; manifest
   `assets/manifests/assets.json` elle/araçla güncellenir.
   ----------------------------------------------------------------------------
   Kenney CC0 kitlerinden (city-kit-industrial, modular-cave-kit, mini-shop,
   survival-kit, animated-characters-protagonists) seçilmiş modelleri
   assets/models/ altına kopyalar, dokuları GLB içine gömer ve MEVCUT
   assets/manifests/assets.json manifestine EKLER (silmez).

   Kullanım: node tools/build-glb-assets2.mjs
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'models');
const MANIFEST = path.join(ROOT, 'assets', 'manifests', 'assets.json');
const LICDIR = path.join(OUT, '_licenses');
const KITS = path.join(process.env.TEMP || '/tmp', 'gemikits2');

/* --- GLB doku gömme (build #1 ile aynı) --- */
function readGlb(file) {
  const buf = fs.readFileSync(file);
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4), start = off + 8;
    const chunk = buf.subarray(start, start + clen);
    if (ctype === 0x4E4F534A) json = JSON.parse(chunk.toString('utf8'));
    else if (ctype === 0x004E4942) bin = Buffer.from(chunk);
    off = start + clen;
  }
  return { gltf: json, bin: bin || Buffer.alloc(0) };
}
const pad4 = (x) => (x + 3) & ~3;
function writeGlb(file, gltf, bin) {
  let s = Buffer.from(JSON.stringify(gltf), 'utf8');
  s = Buffer.concat([s, Buffer.alloc(pad4(s.length) - s.length, 0x20)]);
  const b = Buffer.concat([bin, Buffer.alloc(pad4(bin.length) - bin.length)]);
  const total = 12 + 8 + s.length + (b.length ? 8 + b.length : 0);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(s.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
  const parts = [head, jh, s];
  if (b.length) { const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004E4942, 4); parts.push(bh, b); }
  fs.writeFileSync(file, Buffer.concat(parts));
}
function embedTextures(glbFile, texDir) {
  const { gltf, bin } = readGlb(glbFile);
  let binOut = bin, external = 0;
  for (const img of gltf.images || []) {
    if (!img.uri || img.uri.startsWith('data:')) continue;
    const texFile = path.join(texDir, img.uri.replace(/[\\/]+/g, path.sep));
    if (!fs.existsSync(texFile)) throw new Error('Doku yok: ' + texFile);
    const data = fs.readFileSync(texFile);
    const aligned = Buffer.concat([binOut, Buffer.alloc((4 - (binOut.length % 4)) % 4)]);
    const byteOffset = aligned.length;
    gltf.bufferViews = gltf.bufferViews || [];
    gltf.buffers = gltf.buffers && gltf.buffers.length ? gltf.buffers : [{ byteLength: 0 }];
    gltf.bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length });
    img.bufferView = gltf.bufferViews.length - 1;
    img.mimeType = 'image/png';
    delete img.uri;
    binOut = Buffer.concat([aligned, data]);
    gltf.buffers[0].byteLength = binOut.length;
    external++;
  }
  if (external) writeGlb(glbFile, gltf, binOut);
  return external;
}

/* --- KIT TANIMLARI --- */
const KITDEF = {
  city: { dir: path.join(KITS, 'city-kit-industrial', 'Models', 'GLB format'), tex: 'Models/GLB format', source: 'Kenney City Kit Industrial', lic: 'city-kit-industrial' },
  cave: { dir: path.join(KITS, 'modular-cave-kit', 'Models', 'GLB format'), tex: 'Models/GLB format', source: 'Kenney Modular Cave Kit', lic: 'modular-cave-kit' },
  shop: { dir: path.join(KITS, 'mini-shop', 'Models', 'GLB format'), tex: 'Models/GLB format', source: 'Kenney Mini Shop', lic: 'mini-shop' },
  survival: { dir: path.join(KITS, 'survival-kit', 'Models', 'GLB format'), tex: 'Models/GLB format', source: 'Kenney Survival Kit', lic: 'survival-kit' },
  chars: { dir: path.join(KITS, 'animated-characters-protagonists', 'Animations', 'GLB format'), tex: '', source: 'Kenney Animated Characters', lic: 'animated-characters-protagonists' }
};

/* category → [ [kit, fileName], ... ] */
const CATALOG = {
  port_buildings: [
    ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'].map((x) => ['city', 'building-' + x]),
    ['city', 'shipping-container-a'], ['city', 'shipping-container-b'], ['city', 'shipping-container-c'],
    ['city', 'water-tower'], ['city', 'detail-tank'], ['city', 'chimney-medium'], ['city', 'windmill']
  ],
  caves: [['cave', 'gate-rock'], ['cave', 'gate'], ['cave', 'room-large'], ['cave', 'room-small'],
    ['cave', 'room-corner'], ['cave', 'corridor']],
  shop: [['shop', 'display-fruit'], ['shop', 'display-flowers'], ['shop', 'display-bread'],
    ['shop', 'shelf-boxes'], ['shop', 'shelf-bags'], ['shop', 'shelf-end'], ['shop', 'shopping-cart'],
    ['shop', 'hand-truck'], ['shop', 'cash-register'], ['shop', 'column']],
  tools: [['survival', 'tool-axe'], ['survival', 'tool-axe-upgraded'], ['survival', 'tool-pickaxe'],
    ['survival', 'tool-pickaxe-upgraded'], ['survival', 'tool-shovel'], ['survival', 'tool-hammer'],
    ['survival', 'workbench'], ['survival', 'workbench-anvil'], ['survival', 'campfire-fishing-stand'],
    ['survival', 'resource-wood'], ['survival', 'resource-stone'], ['survival', 'resource-planks'],
    ['survival', 'bucket']],
  fish: [['survival', 'fish'], ['survival', 'fish-large']],
  characters: [['chars', 'idle'], ['chars', 'walk']]
};

/* --- KOPYALA + GÖM --- */
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(LICDIR, { recursive: true });
const models = {};
let copied = 0, embedded = 0;
const failed = [];
const PREFIX = { city: 'city.', cave: 'cave.', shop: 'shop.', survival: 'survival.', chars: 'chars.' };

for (const [category, list] of Object.entries(CATALOG)) {
  const dstDir = path.join(OUT, category);
  fs.mkdirSync(dstDir, { recursive: true });
  for (const [kit, fileName] of list) {
    const kd = KITDEF[kit];
    const src = path.join(kd.dir, fileName + '.glb');
    if (!fs.existsSync(src)) { failed.push({ file: kit + '/' + fileName, reason: 'kaynak yok' }); continue; }
    const dst = path.join(dstDir, kit + '-' + fileName + '.glb');
    fs.copyFileSync(src, dst);
    let emb = 0;
    try { emb = embedTextures(dst, kd.dir); } catch (e) { failed.push({ file: fileName, reason: e.message }); }
    embedded += emb; copied++;
    models[PREFIX[kit] + fileName] = {
      file: 'assets/models/' + category + '/' + kit + '-' + fileName + '.glb',
      category, source: kd.source, license: 'CC0-1.0',
      bytes: fs.statSync(dst).size, embeddedTexture: emb > 0, animated: kit === 'chars'
    };
  }
}
for (const slug of ['city-kit-industrial', 'modular-cave-kit', 'mini-shop', 'survival-kit', 'animated-characters-protagonists']) {
  const src = path.join(KITS, slug, 'License.txt');
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(LICDIR, 'License-' + slug + '.txt'));
}

/* --- YENİ ROLLER --- */
const pk = (kit, f) => PREFIX[kit] + f;
function role(id, category, variants, note) {
  const v = variants.filter((k) => models[k]);
  if (!v.length) return null;
  return { id, category, variants: v, lods: { low: v[0], medium: v[0], high: v[0], ultra: v[0] }, note: note || '' };
}
const newRoles = [
  role('cave.entrance', 'caves', [pk('cave', 'gate-rock'), pk('cave', 'gate')], 'kaya mağara girişi'),
  role('port.building', 'port_buildings', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'].map((x) => pk('city', 'building-' + x))),
  role('port.container', 'port_buildings', [pk('city', 'shipping-container-a'), pk('city', 'shipping-container-b'), pk('city', 'shipping-container-c')]),
  role('port.industrial', 'port_buildings', [pk('city', 'water-tower'), pk('city', 'detail-tank'), pk('city', 'chimney-medium'), pk('city', 'windmill')]),
  role('market.goods', 'shop', [pk('shop', 'display-fruit'), pk('shop', 'display-flowers'), pk('shop', 'display-bread'), pk('shop', 'shelf-boxes'), pk('shop', 'shelf-bags')]),
  role('market.cart', 'shop', [pk('shop', 'shopping-cart'), pk('shop', 'hand-truck')]),
  role('prop.workbench', 'tools', [pk('survival', 'workbench'), pk('survival', 'workbench-anvil')]),
  role('prop.fishstand', 'tools', [pk('survival', 'campfire-fishing-stand')]),
  role('fish.small', 'fish', [pk('survival', 'fish')]),
  role('fish.large', 'fish', [pk('survival', 'fish-large')]),
  role('tool.axe', 'tools', [pk('survival', 'tool-axe'), pk('survival', 'tool-axe-upgraded')]),
  role('tool.pickaxe', 'tools', [pk('survival', 'tool-pickaxe'), pk('survival', 'tool-pickaxe-upgraded')]),
  role('tool.shovel', 'tools', [pk('survival', 'tool-shovel')]),
  role('tool.hammer', 'tools', [pk('survival', 'tool-hammer')]),
  role('npc.idle', 'characters', [pk('chars', 'idle')], 'animasyonlu (idle)'),
  role('npc.walk', 'characters', [pk('chars', 'walk')], 'animasyonlu (walk)')
].filter(Boolean);

/* --- MANİFESTE EKLE (mevcut korunur) --- */
const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
man.models = man.models || {};
for (const [k, v] of Object.entries(models)) man.models[k] = v;
man.roles = man.roles || {};
for (const r of newRoles) man.roles[r.id] = r;
man.licenses = man.licenses || {};
Object.assign(man.licenses, {
  'Kenney City Kit Industrial': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/city-kit-industrial', file: 'assets/models/_licenses/License-city-kit-industrial.txt' },
  'Kenney Modular Cave Kit': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/modular-cave-kit', file: 'assets/models/_licenses/License-modular-cave-kit.txt' },
  'Kenney Mini Shop': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/mini-shop', file: 'assets/models/_licenses/License-mini-shop.txt' },
  'Kenney Survival Kit': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/survival-kit', file: 'assets/models/_licenses/License-survival-kit.txt' },
  'Kenney Animated Characters': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/animated-characters-protagonists', file: 'assets/models/_licenses/License-animated-characters-protagonists.txt' }
});
man.missing = man.missing || [];
if (!man.missing.some((m) => m.id === 'fish.species')) {
  man.missing.push({ id: 'fish.species', category: 'fish', status: 'missing',
    reason: 'Yalnız 2 statik balık GLB (survival fish/fish-large) var; tür çeşitliliği + yüzme animasyonlu okul balıkları için lisansı doğrulanmış 3D set sağlanamadı. Okul balıkları prosedürel animasyonlu instancing olarak korunuyor.' });
}
if (!man.missing.some((m) => m.id === 'ship.semireal.lod')) {
  man.missing.push({ id: 'ship.semireal.lod', category: 'ship', status: 'missing',
    reason: '23 gemiye özgü yarı-gerçekçi GLB ve LOD sürümleri doğrulanmış ücretsiz kaynaklarda yok; filo şu an prosedürel (fizik korunuyor).' });
}
man.counts = {
  models: Object.keys(man.models).length, roles: Object.keys(man.roles).length,
  missing: man.missing.length,
  embeddedTextures: ((man.counts && man.counts.embeddedTextures) || 0) + embedded,
  failed: ((man.counts && man.counts.failed) || 0) + failed.length
};
man.generatedAt = new Date().toISOString();
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 2));

console.log('=== GLB ASSET BUILD #2 ===');
console.log('kopyalanan: ' + copied + ' · gömülen doku: ' + embedded + ' · yeni rol: ' + newRoles.length);
console.log('manifest model: ' + Object.keys(man.models).length + ' · rol: ' + Object.keys(man.roles).length);
if (failed.length) { console.warn('başarısız: ' + failed.length); failed.forEach((f) => console.warn('  - ' + f.file + ' : ' + f.reason)); }