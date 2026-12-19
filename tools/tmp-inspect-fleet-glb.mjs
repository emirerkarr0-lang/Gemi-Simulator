#!/usr/bin/env node
/* GEÇİCİ: yeni filo GLB'lerinin yapısını (bbox, materyal, doku, animasyon) inceler. */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.tmp_shipmodels/public/assets/models/ships';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.glb')).sort((a, b) => parseInt(a) - parseInt(b));

function readGlbJson(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('GLB değil');
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
}

const out = [];
for (const f of files) {
  const j = readGlbJson(path.join(dir, f));
  const nodes = j.nodes || [], meshes = j.meshes || [];
  // node transform tarayıcısı: dünya matrisi (yalnız T/R/S varsayımıyla basit toplama)
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const mats = new Set(), tris = {};
  const walk = (ni, off, scale, rotY) => {
    const n = nodes[ni];
    let t = n.translation || [0, 0, 0], s = n.scale || [1, 1, 1];
    const o = [off[0] + t[0] * scale[0], off[1] + t[1] * scale[1], off[2] + t[2] * scale[2]];
    const sc = [scale[0] * s[0], scale[1] * s[1], scale[2] * s[2]];
    if (n.mesh != null) {
      for (const p of (meshes[n.mesh].primitives || [])) {
        const acc = j.accessors[p.attributes.POSITION];
        if (acc.min && acc.max) {
          for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], o[k] + acc.min[k] * sc[k]); max[k] = Math.max(max[k], o[k] + acc.max[k] * sc[k]); }
        }
        if (p.material != null) mats.add(p.material);
        if (p.indices != null) tris[p.material] = (tris[p.material] || 0) + j.accessors[p.indices].count / 3;
        else tris[p.material] = (tris[p.material] || 0) + acc.count / 3;
      }
    }
    for (const c of (n.children || [])) walk(c, o, sc, rotY);
  };
  for (const sc of (j.scenes || [])) for (const r of (sc.nodes || [])) walk(r, [0, 0, 0], [1, 1, 1], 0);
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(v => +v.toFixed(2));
  const materials = (j.materials || []).map(m => ({
    n: m.name || '',
    alpha: m.alphaMode || 'OPAQUE',
    ds: m.doubleSided === true,
    em: !!m.emissiveFactor && m.emissiveFactor.some(v => v > 0),
    tex: !!(m.pbrMetallicRoughness && (m.pbrMetallicRoughness.baseColorTexture || m.pbrMetallicRoughness.metallicRoughnessTexture))
  }));
  out.push({
    f, bytes: fs.statSync(path.join(dir, f)).size,
    nodes: nodes.length, meshes: meshes.length, materials: materials.length,
    images: (j.images || []).length, textures: (j.textures || []).length,
    anims: (j.animations || []).length, skins: (j.skins || []).length,
    tris: Math.round(Object.values(tris).reduce((a, b) => a + b, 0)),
    bbox: { min: min.map(v => +v.toFixed(2)), max: max.map(v => +v.toFixed(2)), size },
    nodeNames: nodes.map(n => n.name).filter(Boolean).slice(0, 30),
    matNames: materials.map(m => m.n),
    emissive: materials.filter(m => m.em).length,
    doubleSided: materials.filter(m => m.ds).length,
    transparent: materials.filter(m => m.alpha !== 'OPAQUE').length
  });
}
console.log(JSON.stringify(out, null, 1));
