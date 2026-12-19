#!/usr/bin/env node
/* ============================================================================
   AÇIK DENİZ — GLB ASSET BUILDER  (ESKİ HAT — ÇALIŞTIRMAYIN)
   ----------------------------------------------------------------------------
   ⚠️ UYARI: Bu betik `assets/manifests/assets.json` manifestini SIFIRDAN yazar.
   Güncel manifestteki `astra.*` (Astra GLB) ve `fleet.ship.*` (filo) kayıtları
   SİLİNİR → oyunun modelleri bozulur. Ayrıca Kenney kitlerini repoda olmayan
   `%TEMP%\gemikits` klasöründen okur (kaynak kitler yoksa zaten çalışmaz).
   Güncel model yolu: `public/assets/models/**` (manifest oraya bakar).
   Yeni model eklemek için: tools/glb-preview.mjs (incele) + assets.json (elle).
   ----------------------------------------------------------------------------
   Kenney (CC0) kitlerinden seçilmiş 3D modelleri projenin KENDİ assets/models/
   dizinine kopyalar, harici Textures/ bağımlılıklarını GLB içine gömer ve
   assets/manifests/assets.json manifestini üretir.

   Kullanım:
     node tools/build-glb-assets.mjs
     node tools/build-glb-assets.mjs --pirate "<...>\\pirate" --nature "<...>\\nature"

   Kaynak (CC0 1.0): https://kenney.nl/assets/pirate-kit  ·  nature-kit
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'models');
const MANIFEST = path.join(ROOT, 'assets', 'manifests', 'assets.json');
const LICDIR = path.join(OUT, '_licenses');

const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const PIRATE = argOf('--pirate') || path.join(process.env.TEMP || '/tmp', 'gemikits', 'pirate');
const NATURE = argOf('--nature') || path.join(process.env.TEMP || '/tmp', 'gemikits', 'nature');
const PIRATE_GLB = path.join(PIRATE, 'Models', 'GLB format');
const NATURE_GLB = path.join(NATURE, 'Models', 'GLTF format');

/* --- GLB oku/yaz + doku gömme --- */
function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error('Geçersiz GLB: ' + file);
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
  const images = gltf.images || [];
  let binOut = bin, external = 0;
  for (const img of images) {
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
    img.mimeType = /\.jpe?g$/i.test(img.uri) ? 'image/jpeg' : 'image/png';
    delete img.uri;
    binOut = Buffer.concat([aligned, data]);
    gltf.buffers[0].byteLength = binOut.length;
    external++;
  }
  if (external) writeGlb(glbFile, gltf, binOut);
  return external;
}

/* --- KATALOG: hangi modeller hangi kategoriye --- */
const PIRATE_MAP = {
  ships: ['ship-small', 'ship-medium', 'ship-large', 'ship-pirate-small', 'ship-pirate-medium',
    'ship-pirate-large', 'ship-ghost', 'ship-wreck'],
  ports: ['structure-platform-dock', 'structure-platform-dock-small', 'structure-platform',
    'structure-platform-small', 'structure-roof', 'structure', 'structure-fence',
    'structure-fence-sides', 'crate', 'crate-bottles', 'barrel', 'chest', 'bottle',
    'bottle-large', 'cannon', 'cannon-mobile', 'cannon-ball', 'tower-base', 'tower-base-door',
    'tower-middle', 'tower-middle-windows', 'tower-roof', 'tower-top', 'tower-complete-small',
    'tower-complete-large', 'tower-watch', 'flag', 'flag-pennant', 'flag-high', 'flag-pirate',
    'flag-pirate-high', 'mast', 'mast-ropes', 'tool-paddle', 'tool-shovel'],
  vegetation: ['palm-bend', 'palm-straight', 'palm-detailed-bend', 'palm-detailed-straight',
    'grass', 'grass-patch', 'grass-plant'],
  rocks: ['rocks-a', 'rocks-b', 'rocks-c', 'rocks-sand-a', 'rocks-sand-b', 'rocks-sand-c'],
  environment: ['patch-grass', 'patch-sand', 'patch-grass-foliage', 'patch-sand-foliage', 'hole']
};
const NATURE_MAP = {
  vegetation: ['tree_palm', 'tree_palmTall', 'tree_palmShort', 'tree_palmBend',
    'tree_palmDetailedShort', 'tree_palmDetailedTall', 'tree_pineTallA', 'tree_pineRoundA',
    'tree_oak', 'tree_default', 'tree_detailed', 'tree_fat', 'tree_thin', 'tree_small',
    'tree_blocks', 'plant_bush', 'plant_bushLarge', 'plant_bushSmall', 'plant_flatShort',
    'plant_flatTall', 'flower_redA', 'flower_yellowA', 'flower_purpleA', 'mushroom_red',
    'mushroom_tan', 'cactus_short', 'cactus_tall', 'grass_large', 'grass_leafs', 'log',
    'log_large', 'log_stack', 'lily_small', 'lily_large'],
  rocks: ['rock_largeA', 'rock_largeB', 'rock_largeC', 'rock_largeD', 'rock_smallA',
    'rock_smallB', 'rock_smallC', 'rock_smallD', 'rock_tallA', 'rock_tallB', 'rock_tallC',
    'stone_largeA', 'stone_largeB', 'stone_smallA', 'stone_smallB'],
  environment: ['cliff_block_rock', 'cliff_stone', 'cliff_rock', 'cliff_cave_rock',
    'cliff_top_rock', 'cliff_waterfall_rock', 'ground_grass', 'platform_beach', 'platform_grass',
    'platform_stone'],
  props: ['pot_large', 'pot_small', 'statue_column', 'statue_obelisk', 'statue_head',
    'statue_ring', 'sign', 'tent_detailedClosed', 'tent_smallClosed', 'campfire_logs']
};

/* --- KOPYALA + GÖM --- */
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
fs.mkdirSync(LICDIR, { recursive: true });

const models = {};
let copied = 0, embedded = 0;
const failed = [];

function copyOne(srcDir, texDir, fileName, category, source, keyPrefix) {
  const src = path.join(srcDir, fileName + '.glb');
  if (!fs.existsSync(src)) { failed.push({ file: fileName, reason: 'kaynak yok' }); return null; }
  const dstDir = path.join(OUT, category);
  fs.mkdirSync(dstDir, { recursive: true });
  const dst = path.join(dstDir, fileName + '.glb');
  fs.copyFileSync(src, dst);
  let emb = 0;
  try { emb = embedTextures(dst, texDir); embedded += emb; }
  catch (e) { failed.push({ file: fileName, reason: e.message }); }
  copied++;
  const key = keyPrefix + fileName;
  models[key] = { file: 'assets/models/' + category + '/' + fileName + '.glb', category, source,
    license: 'CC0-1.0', bytes: fs.statSync(dst).size, embeddedTexture: emb > 0 };
  return key;
}
for (const [category, list] of Object.entries(PIRATE_MAP))
  for (const f of list) copyOne(PIRATE_GLB, PIRATE_GLB, f, category, 'Kenney Pirate Kit', 'pirate.');
for (const [category, list] of Object.entries(NATURE_MAP))
  for (const f of list) copyOne(NATURE_GLB, NATURE_GLB, f, category, 'Kenney Nature Kit', 'nature.');
for (const [src, name] of [[path.join(PIRATE, 'License.txt'), 'License-PirateKit.txt'],
  [path.join(NATURE, 'License.txt'), 'License-NatureKit.txt']])
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(LICDIR, name));

/* --- ROL TANIMLARI (oyun bu id'leri kullanır) --- */
const p = (x) => 'pirate.' + x, nn = (x) => 'nature.' + x;
function role(id, category, variants, note) {
  const v = variants.filter((k) => models[k]);
  if (!v.length) return null;
  return { id, category, variants: v,
    lods: { low: v[0], medium: v[0], high: v[0], ultra: v[0] }, note: note || '' };
}
const roles = {};
[
  role('veg.palm', 'vegetation', [p('palm-detailed-straight'), p('palm-detailed-bend'), p('palm-straight'), p('palm-bend'), nn('tree_palm'), nn('tree_palmTall'), nn('tree_palmDetailedTall')]),
  role('veg.tree', 'vegetation', [nn('tree_oak'), nn('tree_default'), nn('tree_detailed'), nn('tree_fat'), nn('tree_thin'), nn('tree_small')]),
  role('veg.pine', 'vegetation', [nn('tree_pineTallA'), nn('tree_pineRoundA')]),
  role('veg.bush', 'vegetation', [nn('plant_bush'), nn('plant_bushLarge'), nn('plant_bushSmall'), nn('plant_flatShort'), nn('plant_flatTall')]),
  role('veg.flower', 'vegetation', [nn('flower_redA'), nn('flower_yellowA'), nn('flower_purpleA')]),
  role('veg.cactus', 'vegetation', [nn('cactus_short'), nn('cactus_tall')]),
  role('veg.grass', 'vegetation', [p('grass'), p('grass-patch'), nn('grass_large'), nn('grass_leafs')]),
  role('veg.log', 'vegetation', [nn('log'), nn('log_large'), nn('log_stack')]),
  role('rock.cluster', 'rocks', [p('rocks-a'), p('rocks-b'), p('rocks-c')]),
  role('rock.beach', 'rocks', [p('rocks-sand-a'), p('rocks-sand-b'), p('rocks-sand-c')]),
  role('rock.large', 'rocks', [nn('rock_largeA'), nn('rock_largeB'), nn('rock_largeC'), nn('rock_largeD')]),
  role('rock.small', 'rocks', [nn('rock_smallA'), nn('rock_smallB'), nn('rock_smallC'), nn('rock_smallD')]),
  role('rock.tall', 'rocks', [nn('rock_tallA'), nn('rock_tallB'), nn('rock_tallC')]),
  role('rock.stone', 'rocks', [nn('stone_largeA'), nn('stone_largeB'), nn('stone_smallA'), nn('stone_smallB')]),
  role('port.dock', 'ports', [p('structure-platform-dock'), p('structure-platform-dock-small')]),
  role('port.platform', 'ports', [p('structure-platform'), p('structure-platform-small')]),
  role('port.barrel', 'ports', [p('barrel')]),
  role('port.crate', 'ports', [p('crate'), p('crate-bottles')]),
  role('port.chest', 'ports', [p('chest')]),
  role('port.bottle', 'ports', [p('bottle'), p('bottle-large')]),
  role('port.tower', 'ports', [p('tower-complete-small'), p('tower-complete-large'), p('tower-watch')]),
  role('port.towerPart', 'ports', [p('tower-base'), p('tower-middle'), p('tower-roof'), p('tower-top')]),
  role('port.flag', 'ports', [p('flag-pirate'), p('flag-pirate-high'), p('flag'), p('flag-high')]),
  role('port.cannon', 'ports', [p('cannon'), p('cannon-mobile')]),
  role('prop.pot', 'props', [nn('pot_large'), nn('pot_small')]),
  role('prop.statue', 'props', [nn('statue_column'), nn('statue_obelisk'), nn('statue_ring')]),
  role('prop.sign', 'props', [nn('sign')]),
  role('prop.tent', 'props', [nn('tent_detailedClosed'), nn('tent_smallClosed')]),
  role('prop.campfire', 'props', [nn('campfire_logs')]),
  role('env.patch', 'environment', [p('patch-grass'), p('patch-sand'), p('patch-grass-foliage'), p('patch-sand-foliage')]),
  role('env.cliff', 'environment', [nn('cliff_block_rock'), nn('cliff_stone'), nn('cliff_rock'), nn('cliff_cave_rock')])
].filter(Boolean).forEach((r) => { roles[r.id] = r; });

/* --- EKSİK VARLIKLAR (dürüst beyan) --- */
const missing = [
  { id: 'ship.semireal.<0-22>', category: 'ship', status: 'missing',
    reason: '23 gemilik filo için gemi-başına yarı-gerçekçi GLB bu turda sağlanmadı. Şu an prosedürel FLEET (fleet-models.js) fallback kullanılıyor. Pirate Kit gemileri stilize low-poly olup modern filoya birebir eşlenemez.' },
  { id: 'ship.lod.ultra', category: 'ship', status: 'missing',
    reason: 'Mevcut GLB gemilerinin ayrı LOD geometri sürümleri yok; en yakın mevcut model kullanılır.' },
  { id: 'island.terrain.<biome>', category: 'island', status: 'missing',
    reason: 'Ada arazi/kıyı taban meshleri prosedürel motordan (PROJECT ARCHIPELAGO) üretilmeye devam ediyor. Hazır yarı-gerçekçi ada/arazi GLB seti bu turda eklenmedi.' },
  { id: 'island.cave', category: 'island', status: 'missing',
    reason: 'Mağara iç modelleri sağlanmadı. Nature Kit cliff_cave_rock yalnızca dış kaya bloğu verir.' },
  { id: 'veg.lod.tiers', category: 'vegetation', status: 'missing',
    reason: 'Kenney modellerinde LOD sürümleri yok; tek model tüm kalite seviyelerinde kullanılır (fallback kuralı).' }
];

/* --- MANİFEST --- */
const manifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  basePath: 'assets/',
  generator: 'tools/build-glb-assets.mjs',
  licenses: {
    'Kenney Pirate Kit': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/pirate-kit', file: 'assets/models/_licenses/License-PirateKit.txt' },
    'Kenney Nature Kit': { license: 'CC0-1.0', url: 'https://kenney.nl/assets/nature-kit', file: 'assets/models/_licenses/License-NatureKit.txt' }
  },
  counts: { models: Object.keys(models).length, roles: Object.keys(roles).length, missing: missing.length, embeddedTextures: embedded, failed: failed.length },
  models, roles, missing, failed
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

console.log('=== GLB ASSET BUILD ===');
console.log('kopyalanan model : ' + copied);
console.log('gömülen doku     : ' + embedded);
console.log('rol              : ' + Object.keys(roles).length);
console.log('manifest         : ' + path.relative(ROOT, MANIFEST));
if (failed.length) { console.warn('UYARI — başarısız: ' + failed.length); failed.forEach((f) => console.warn('  - ' + f.file + ' : ' + f.reason)); }