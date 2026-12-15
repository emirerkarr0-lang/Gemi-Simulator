#!/usr/bin/env node
/* GLB yapısal doğrulama: manifest'teki her model için chunk/mesh/doku bütünlüğü.
   Kullanım: node tools/validate-glb-assets.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'manifests', 'assets.json'), 'utf8'));

function validate(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error('imza yok');
  const declared = buf.readUInt32LE(8);
  if (declared !== buf.length) throw new Error('boyut uyuşmazlığı ' + declared + '/' + buf.length);
  let off = 12, gltf = null, binLen = 0;
  while (off < buf.length) {
    const clen = buf.readUInt32LE(off), ctype = buf.readUInt32LE(off + 4), start = off + 8;
    if (ctype === 0x4E4F534A) gltf = JSON.parse(buf.subarray(start, start + clen).toString('utf8'));
    else if (ctype === 0x004E4942) binLen = clen;
    off = start + clen;
  }
  if (!gltf) throw new Error('JSON chunk yok');
  const meshes = (gltf.meshes || []).length;
  const prims = (gltf.meshes || []).reduce((s, m) => s + (m.primitives ? m.primitives.length : 0), 0);
  // bufferView sınır kontrolü
  for (const bv of gltf.bufferViews || []) {
    if ((bv.byteOffset || 0) + bv.byteLength > binLen) throw new Error('bufferView taşması');
  }
  // her image: bufferView (gömülü) veya data/uri olmalı
  let embedded = 0, externalUri = 0;
  for (const img of gltf.images || []) {
    if (img.bufferView != null) embedded++;
    else if (img.uri && img.uri.startsWith('data:')) embedded++;
    else if (img.uri) externalUri++;
    else throw new Error('doku kaynağı yok');
  }
  const tris = (gltf.accessors || []).filter(a => a.type === 'SCALAR').reduce((s, a) => s + (a.count || 0), 0) / 3;
  const hasColorTexture = (gltf.materials || []).some(m => m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture);
  return { meshes, prims, embedded, externalUri, hasColorTexture, approxTris: Math.round(tris) };
}

let ok = 0, bad = 0, totalTris = 0;
const byCat = {};
for (const [key, m] of Object.entries(man.models)) {
  const f = path.join(ROOT, m.file);
  try {
    if (!fs.existsSync(f)) throw new Error('dosya yok');
    const r = validate(f);
    totalTris += r.approxTris;
    (byCat[m.category] = byCat[m.category] || { n: 0, tris: 0 }).n++;
    byCat[m.category].tris += r.approxTris;
    ok++;
  } catch (e) { bad++; console.warn('✗ ' + key + ' — ' + e.message); }
}
console.log('=== GLB VALIDATION ===');
console.log('geçerli : ' + ok + ' / ' + (ok + bad));
console.log('başarısız: ' + bad);
console.log('toplam yaklaşık üçgen: ' + totalTris.toLocaleString('tr-TR'));
for (const [c, v] of Object.entries(byCat)) console.log('  ' + c.padEnd(12) + v.n + ' model · ' + v.tris.toLocaleString('tr-TR') + ' tris');
console.log('roller : ' + Object.keys(man.roles).length + ' · eksik beyan: ' + man.missing.length);
process.exit(bad ? 1 : 0);