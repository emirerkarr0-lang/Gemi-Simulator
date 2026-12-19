#!/usr/bin/env node
/* GLB içerik denetleyicisi: node adları, mesh/materyal, animasyon, ölçü (bbox).
   Kullanım: node tools/_inspect_glb.mjs <dosya.glb> [<dosya2.glb> ...] */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

function parseGLB(file) {
  const buf = fs.readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB değil: ' + file);
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004E4942) bin = data;
    off += 8 + len + ((4 - (len % 4)) % 4) * 0;
  }
  return { json, bin };
}

function nodeMatrix(n) {
  const m = new THREE.Matrix4();
  if (n.matrix) return m.fromArray(n.matrix);
  const t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  return m.compose(new THREE.Vector3(...t), new THREE.Quaternion(...r), new THREE.Vector3(...s));
}

function inspect(file) {
  const { json, bin } = parseGLB(file);
  const scene = json.scenes[json.scene || 0];
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const nodes = [];
  let meshCount = 0, tri = 0, mats = new Set(), textures = (json.textures || []).length;
  const walk = (idx, parentM) => {
    const n = json.nodes[idx];
    const m = parentM.clone().multiply(nodeMatrix(n));
    nodes.push({ name: n.name || ('#' + idx), hasMesh: n.mesh != null });
    if (n.mesh != null) {
      meshCount++;
      for (const p of json.meshes[n.mesh].primitives) {
        if (p.material != null) mats.add(json.materials[p.material].name || ('mat' + p.material));
        const acc = json.accessors[p.attributes.POSITION];
        if (acc && acc.min && acc.max) {
          for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? acc.max[0] : acc.min[0], i & 2 ? acc.max[1] : acc.min[1], i & 4 ? acc.max[2] : acc.min[2]).applyMatrix4(m);
            box.expandByPoint(v);
          }
        }
        if (p.indices != null) tri += (json.accessors[p.indices].count / 3) | 0;
        else if (acc) tri += (acc.count / 3) | 0;
      }
    }
    for (const c of (n.children || [])) walk(c, m);
  };
  for (const idx of scene.nodes) walk(idx, new THREE.Matrix4());
  const size = new THREE.Vector3(); box.getSize(size);
  const center = new THREE.Vector3(); box.getCenter(center);
  const anims = (json.animations || []).map((a) => ({
    name: a.name || 'anim', channels: a.channels.length,
    targets: [...new Set(a.channels.map((c) => (json.nodes[c.target.node] || {}).name))].slice(0, 6)
  }));
  const matInfo = (json.materials || []).map((mm) => ({
    name: mm.name, color: mm.pbrMetallicRoughness && mm.pbrMetallicRoughness.baseColorFactor,
    tex: !!(mm.pbrMetallicRoughness && mm.pbrMetallicRoughness.baseColorTexture),
    doubleSided: !!mm.doubleSided
  }));
  return {
    file: path.relative(process.cwd(), file).replace(/\\/g, '/'),
    size: size.toArray().map((x) => +x.toFixed(2)),
    center: center.toArray().map((x) => +x.toFixed(2)),
    minY: +box.min.y.toFixed(2), meshes: meshCount, tris: tri, materials: [...mats], matInfo,
    textures, animations: anims, nodes: nodes.map((n) => n.name).slice(0, 14), nodeCount: nodes.length
  };
}

const files = process.argv.slice(2);
for (const f of files) {
  try { console.log(JSON.stringify(inspect(f))); }
  catch (e) { console.log(JSON.stringify({ file: f, error: e.message })); }
}
