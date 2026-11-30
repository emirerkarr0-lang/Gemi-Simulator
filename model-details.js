import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Dokular yerel üretilir: ek asset veya ağ isteği gerekmez.
const textures = new Map();
export function surfaceTexture(kind) {
  if (textures.has(kind)) return textures.get(kind);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = kind === 'canvas' ? '#eee9dd' : '#d7b98e'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i++) {
    ctx.fillStyle = `rgba(53,32,15,${Math.sin(i * 2.31) * 0.035 + 0.045})`;
    ctx.fillRect(i, 0, 1, 256);
  }
  if (kind === 'canvas') {
    ctx.strokeStyle = 'rgba(90,78,57,0.12)'; ctx.lineWidth = 1;
    for (let n = 0; n < 256; n += 4) { ctx.beginPath(); ctx.moveTo(0, n); ctx.lineTo(256, n); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(90,78,57,0.24)';
    for (let n = 0; n < 256; n += 64) { ctx.beginPath(); ctx.moveTo(n, 0); ctx.lineTo(n, 256); ctx.stroke(); }
  } else {
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = '#71563c'; ctx.fillRect(x, 0, 2, 256);
      for (let y = (x / 32 % 2) * 128; y < 256; y += 256) ctx.fillRect(x, y, 32, 2);
      ctx.fillStyle = 'rgba(85,53,28,0.24)';
      for (let n = 5; n < 30; n += 7) ctx.fillRect(x + n, 0, 1, 256);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'deck' ? 0.3 : 1, kind === 'deck' ? 0.16 : 1);
  tex.anisotropy = 4; textures.set(kind, tex); return tex;
}
/* ------------------------------------------------------------
   EK DOKULAR — adalar, limanlar, eşyalar ve yükseltme parçaları için.
   Hepsı canvas ile yerel üretilir; ağ isteği/dosya gerekmez. Tür başına
   bir kez üretilip önbelleğe alınır (repeat ayarı türe bağlıdır).
------------------------------------------------------------ */
const detailTex = new Map();
// küçük yardımcılar
function fillBase(x, col) { x.fillStyle = col; x.fillRect(0, 0, 256, 256); }
function speckle(x, col, alpha, n, size) {
  x.globalAlpha = alpha; x.fillStyle = col;
  for (let i = 0; i < n; i++) { const s = size * (0.5 + Math.random()); x.fillRect(Math.random() * 256, Math.random() * 256, s, s); }
  x.globalAlpha = 1;
}
function grainLines(x, col, alpha, n, vertical) {
  x.globalAlpha = alpha; x.strokeStyle = col; x.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const p = Math.random() * 256;
    x.beginPath();
    if (vertical) { x.moveTo(p, 0); x.lineTo(p + (Math.random() * 6 - 3), 256); }
    else { x.moveTo(0, p); x.lineTo(256, p + (Math.random() * 6 - 3)); }
    x.stroke();
  }
  x.globalAlpha = 1;
}
const DETAIL_SPEC = {
  // arazi üzerine çarpan ince tanecik (vertex renkleri korunur → açık gri taban)
  grain:    { repeat: [72, 72], draw: x => { fillBase(x, '#ffffff'); speckle(x, '#7d8a72', 0.10, 520, 1.6); speckle(x, '#fffdf0', 0.10, 320, 1.4); grainLines(x, '#8b9a86', 0.05, 40, false); } },
  plank:    { repeat: [1, 1],    draw: x => { fillBase(x, '#a9743c'); for (let i = 0; i < 5; i++) { const w = 51; x.fillStyle = '#8a5a2b'; x.fillRect(0, i * w, 256, 3); x.fillStyle = 'rgba(255,225,180,.10)'; x.fillRect(0, i * w + 3, 256, 2); } grainLines(x, '#6d4620', 0.22, 90, true); speckle(x, '#5c3a18', 0.16, 120, 1.8); } },
  plaster:  { repeat: [2, 2],    draw: x => { fillBase(x, '#e9e3d6'); speckle(x, '#b9b0a0', 0.16, 420, 2.2); speckle(x, '#ffffff', 0.16, 260, 2); grainLines(x, '#c9c0b0', 0.07, 26, false); } },
  roof:     { repeat: [3, 3],    draw: x => { fillBase(x, '#8d4a34'); for (let r = 0; r < 8; r++) { const y = r * 32; for (let c2 = 0; c2 < 8; c2++) { const off = (r % 2) * 16; x.fillStyle = (c2 + r) % 2 ? '#7c4030' : '#98553c'; x.fillRect(c2 * 32 + off, y, 30, 29); } x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(0, y + 29, 256, 3); } } },
  stone:    { repeat: [2, 2],    draw: x => { fillBase(x, '#9c9c94'); speckle(x, '#7e7e78', 0.22, 520, 2.4); speckle(x, '#c2c2b8', 0.16, 320, 2); grainLines(x, '#6f6f69', 0.12, 34, false); } },
  rock:     { repeat: [2, 2],    draw: x => { fillBase(x, '#78766f'); speckle(x, '#565550', 0.3, 620, 2.6); speckle(x, '#a8a69e', 0.2, 300, 2.2); grainLines(x, '#4a4944', 0.16, 30, false); } },
  metal:    { repeat: [2, 1],    draw: x => { fillBase(x, '#b9c0c6'); grainLines(x, '#8f979e', 0.22, 150, true); grainLines(x, '#e6ecf0', 0.14, 90, true); speckle(x, '#6f767c', 0.08, 90, 1.6); } },
  bark:     { repeat: [1, 3],    draw: x => { fillBase(x, '#6f5133'); grainLines(x, '#4e3620', 0.3, 120, true); grainLines(x, '#8f6b45', 0.2, 60, true); speckle(x, '#3d2a17', 0.18, 180, 1.8); } },
  leather:  { repeat: [1, 1],    draw: x => { fillBase(x, '#2f3134'); for (let y = 0; y < 256; y += 22) { x.fillStyle = '#23252700'; x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(0, y, 256, 3); x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(0, y + 18, 256, 4); } speckle(x, '#4a4d52', 0.14, 200, 2); } },
  carbon:   { repeat: [2, 2],    draw: x => { fillBase(x, '#24282e'); x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 2; for (let i = -256; i < 256; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke(); } x.strokeStyle = 'rgba(0,0,0,.5)'; for (let i = -256; i < 256; i += 8) { x.beginPath(); x.moveTo(i + 4, 0); x.lineTo(i + 260, 256); x.stroke(); } } },
  paper:    { repeat: [1, 1],    draw: x => { fillBase(x, '#e3d3a8'); speckle(x, '#c8b78c', 0.22, 420, 3); speckle(x, '#f4ecd2', 0.2, 260, 2.6); grainLines(x, '#b9a679', 0.1, 24, false); } },
  scale:    { repeat: [4, 4],    draw: x => { fillBase(x, '#dfe6ea'); for (let r = 0; r < 16; r++) for (let c2 = 0; c2 < 16; c2++) { const off = (r % 2) * 8; x.strokeStyle = 'rgba(70,90,105,.25)'; x.beginPath(); x.arc(c2 * 16 + off, r * 16, 8, 0, Math.PI); x.stroke(); } speckle(x, '#ffffff', 0.12, 160, 1.6); } },
  rope:     { repeat: [3, 3],    draw: x => { fillBase(x, '#b8a57d'); x.strokeStyle = 'rgba(120,100,70,.45)'; x.lineWidth = 3; for (let i = -256; i < 256; i += 12) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke(); } x.strokeStyle = 'rgba(255,240,210,.25)'; x.lineWidth = 2; for (let i = -256; i < 256; i += 12) { x.beginPath(); x.moveTo(i + 6, 0); x.lineTo(i + 262, 256); x.stroke(); } } }
};
export function detailTexture(kind) {
  if (detailTex.has(kind)) return detailTex.get(kind);
  const spec = DETAIL_SPEC[kind] || DETAIL_SPEC.stone;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  spec.draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(spec.repeat[0], spec.repeat[1]); t.anisotropy = 4;
  detailTex.set(kind, t);
  return t;
}
// Malzemeye doku uygular (varsa atlar) — kod kısa kalsın diye yardımcı.
export function withTexture(mat, kind, x = 1, y = null) {
  if (!mat || mat.map) return mat;
  const t = detailTexture(kind);
  if (x !== 1 || y !== null) { const c = t.clone(); c.needsUpdate = true; c.repeat.set(x, y == null ? x : y); mat.map = c; }
  else mat.map = t;
  mat.needsUpdate = true;
  return mat;
}
const material = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m;
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) { return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); }
function sphere(r, mat, x = 0, y = 0, z = 0) { return mesh(new THREE.SphereGeometry(r, 16, 10), mat, x, y, z); }
function cylinder(rt, rb, h, mat, x = 0, y = 0, z = 0) { return mesh(new THREE.CylinderGeometry(rt, rb, h, 12), mat, x, y, z); }
function tube(points, radius, mat) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 3), radius, 5, false), mat);
}

// Yeni statik detayları birleştirir; radar/yelken gibi hareketli parçalara dokunmaz.
function batchDetails(group) {
  const batches = new Map(); group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  group.traverse(o => {
    if (!o.isMesh) return;
    if (!batches.has(o.material)) batches.set(o.material, []);
    batches.get(o.material).push(o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
  });
  group.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); group.clear();
  batches.forEach((geos, mat) => {
    const normalized = geos.map(g => g.index ? g.toNonIndexed() : g);
    const merged = mergeGeometries(normalized, false);
    new Set([...geos, ...normalized]).forEach(g => g.dispose());
    if (merged) { const m = mesh(merged, mat); m.castShadow = m.receiveShadow = true; group.add(m); }
  });
}

export function improveShip(model, index) {
  const { group, L, B, dY } = model, details = new THREE.Group();
  details.name = 'Denizcilik detayları';
  const metal = withTexture(material(index === 0 ? 0xb69654 : 0xb2c3cd, 0.32, 0.72), 'metal', 3, 1);
  const rope = withTexture(material(0xb8a57d, 0.95), 'rope', 4, 4), white = material(0xe7e7dc, 0.72), dark = material(0x1d3444, 0.25, 0.3);
  const widthAt = z => {
    const s = z / (L / 2);
    // Gemi başına incelme katsayısı. Yeni gemiler eklendiğinde tabloda boşluk olursa
    // NaN üretmemesi için güvenli varsayılana (2) düşer.
    const TAPER = [2, 1.5, 2.2, 2.4, 1.7, 2.6, 1.85, 1.65, 2.0, 2.1, 1.8, 2.0, 2.8, 2.6, 2.2, 2.0, 1.9, 1.9, 2.9, 2.5];
    const taper = (TAPER[index] !== undefined) ? TAPER[index] : 2;
    return B / 2 * (1 - Math.pow(Math.max(s, 0), taper)) * (1 - 0.3 * Math.max(-s, 0) ** 2);
  };
  for (const side of [-1, 1]) {
    const rails = [];
    for (let n = 0; n <= 18; n++) {
      const z = -L * 0.44 + n / 18 * L * 0.9;
      const x = side * (index === 4 ? 1.7 + widthAt(z) / B * 2 : widthAt(z) * 0.94);
      const sheer = (index === 0 ? 0.9 : 0.35) * (Math.max(z, 0) / (L / 2)) ** 3;
      const y = dY + 0.25 + sheer; rails.push([x, y + 0.7, z]);
      if (n % 2 === 0) details.add(cylinder(0.035, 0.042, 0.8, metal, x, y + 0.3, z));
    }
    details.add(tube(rails, 0.035, metal), tube(rails.map(([x, y, z]) => [x, y - 0.35, z]), 0.018, index === 0 ? rope : metal));
    for (const z of [-L * 0.35, L * 0.27]) {
      const x = side * widthAt(z) * 0.75;
      details.add(cylinder(0.065, 0.09, 0.18, metal, x, dY + 0.18, z), box(0.32, 0.065, 0.08, metal, x, dY + 0.28, z));
    }
    if (index !== 0) for (let n = 0; n < 3; n++) {
      const z = -L * 0.23 + n * L * 0.16;
      const fender = sphere(0.15, white, side * widthAt(z), dY - 0.1, z); fender.scale.y = 2.8; details.add(fender);
    }
  }
  for (let n = 0; n < 3; n++) {
    const ring = mesh(new THREE.TorusGeometry(0.22 + n * 0.055, 0.025, 5, 20), rope, 0, dY + 0.06, L * 0.24);
    ring.rotation.x = Math.PI / 2; details.add(ring);
  }
  details.add(cylinder(0.16, 0.2, 0.28, metal, 0, dY + 0.22, L * 0.32));
  if (index === 0) {
    for (const z of [-0.8, 3.2]) for (const side of [-1, 1]) {
      const h = z < 0 ? 11 : 9;
      for (let n = 0; n < 12; n++) {
        const t = n / 12, x = side * B * 0.43 * (1 - t);
        details.add(tube([[x, dY + 0.7 + t * h, z - 0.7 * (1 - t)], [x, dY + 0.7 + t * h, z + 0.7 * (1 - t)]], 0.022, rope));
      }
    }
  } else if (index === 2) {
    group.children.slice().forEach(o => {
      const p = o.geometry?.parameters;
      if (!p || p.width !== 1.1 || p.height !== 1.15) return;
      for (const side of [-1, 1]) for (let n = 0; n < 9; n++) {
        details.add(box(0.035, 1.04, 0.06, o.material, o.position.x + side * 0.56, o.position.y, o.position.z - 1.12 + n * 0.28));
      }
    });
  } else if (index === 3) {
    details.add(cylinder(0.42, 0.42, 0.65, dark, 0, dY + 0.4, -4));
    const drum = cylinder(0.45, 0.45, 1.2, metal, 0, dY + 0.65, -4); drum.rotation.z = Math.PI / 2; details.add(drum);
    for (let n = 0; n < 8; n++) {
      const ring = mesh(new THREE.TorusGeometry(0.36, 0.045, 6, 18), rope, -0.4 + n * 0.11, dY + 0.65, -4);
      ring.rotation.y = Math.PI / 2; details.add(ring);
    }
  } else if (index === 5) {
    for (const side of [-1, 1]) {
      details.add(box(0.78, 0.15, 2.3, white, side * 0.64, dY + 0.3, 3.8));
      const pillow = box(0.78, 0.14, 0.6, white, side * 0.64, dY + 0.48, 3); pillow.rotation.x = -0.2; details.add(pillow);
    }
    details.add(sphere(0.32, white, 0.72, dY + 3.2, -3.8));
  } else if (index === 6) {
    // Balıkçı teknesi: bordadan sarkıtılan balık ağı + mantar şamandıralar + ağ serpme kolu
    const xr = -B * 0.46;
    for (let r = 0; r < 6; r++) {                              // ağ (yatık gözler)
      const y = dY - 0.02 - r * 0.15, zc = L * 0.16 - r * 0.06;
      details.add(tube([[xr, y, zc - 0.95], [xr * 1.14, y + 0.04, zc + 0.95]], 0.012, rope));
    }
    for (let c2 = 0; c2 < 5; c2++) {                            // ağ (dikey gözler)
      const zc = -L * 0.03 + c2 * 0.44;
      details.add(tube([[xr, dY, zc], [xr * 1.14, dY - 0.82, zc]], 0.012, rope));
    }
    for (let m = 0; m < 4; m++)                                 // üst yakada mantar şamandıralar
      details.add(sphere(0.075, white, xr * 1.05, dY + 0.03, -L * 0.03 + m * 0.44));
    const boom = cylinder(0.05, 0.06, 2.2, metal, -B * 0.3, dY + 1.9, L * 0.16);
    boom.rotation.z = -0.9; details.add(boom);                  // ağ serpme kolu
    details.add(tube([[-B * 0.3, dY + 1.9, L * 0.16], [xr * 1.1, dY + 0.1, L * 0.18]], 0.01, rope));
  } else if (index === 7) {
    // Buharlı vapur: yolcu güvertesi korkulukları + can simitleri + baca halatları
    const decks = [
      { y: dY + 1.76, hx: B * 0.36, z0: -L * 0.28, z1: L * 0.16 },
      { y: dY + 3.24, hx: B * 0.27, z0: -L * 0.19, z1: L * 0.06 }
    ];
    for (const dk of decks) for (const side of [-1, 1]) {
      const pts = [];
      for (let n = 0; n <= 12; n++) {
        const z = dk.z0 + n / 12 * (dk.z1 - dk.z0);
        pts.push([side * dk.hx, dk.y + 0.5, z]);
      }
      details.add(tube(pts, 0.03, metal), tube(pts.map(([x, y, z]) => [x, y - 0.28, z]), 0.022, metal));
      for (let n = 0; n <= 12; n += 3) {
        const z = dk.z0 + n / 12 * (dk.z1 - dk.z0);
        details.add(cylinder(0.022, 0.026, 0.5, metal, side * dk.hx, dk.y + 0.25, z));
      }
    }
    for (const z of [-L * 0.24, -L * 0.04, L * 0.12]) for (const side of [-1, 1]) {
      const lb = mesh(new THREE.TorusGeometry(0.19, 0.055, 6, 18), white, side * B * 0.37, dY + 1.15, z);
      lb.rotation.y = Math.PI / 2; details.add(lb);             // can simidi (borda üstü)
    }
    for (const side of [-1, 1])
      details.add(tube([[side * 0.5, dY + 6.85, -1.2], [side * B * 0.36, dY + 1.9, -1.2]], 0.012, rope));
  } else if (index === 8) {
    // Yarış teknesi: krom baş tutunma borusu + babalar + kuyruk kanadı
    for (const side of [-1, 1]) {
      const pts = [];
      for (let n = 0; n <= 8; n++) {
        const t = n / 8, x = side * B * 0.42 * (1 - t * 0.72), y = dY + 0.6 + t * 0.2, z = -0.2 + t * L * 0.44;
        pts.push([x, y, z]);
        if (n % 4 === 0) details.add(cylinder(0.024, 0.028, Math.max(0.2, y - dY + 0.02), metal, x, (dY + y) / 2, z));
      }
      details.add(tube(pts, 0.03, metal));
      const cleat = cylinder(0.035, 0.035, 0.44, metal, side * B * 0.36, dY + 0.34, -L * 0.32);
      cleat.rotation.x = Math.PI / 2; details.add(cleat);       // bağlama babası
      details.add(box(0.06, 0.06, 0.12, metal, side * B * 0.36, dY + 0.3, -L * 0.32));
    }
    const fin = box(B * 0.82, 0.05, 0.34, dark, 0, dY + 1.0, -L * 0.42);
    fin.rotation.x = -0.38; details.add(fin);                   // kuyruk kanadı
    for (const side of [-1, 1]) details.add(cylinder(0.04, 0.05, 0.5, metal, side * B * 0.34, dY + 0.66, -L * 0.42));
  } else if (index === 9) {
    // Firkateyn: borda kuşağı + halat babaları + güverte ızgaraları + ırgat
    for (const side of [-1, 1]) {
      const pts = [];
      for (let n = 0; n <= 16; n++) {
        const z = -L * 0.46 + n / 16 * L * 0.92;
        pts.push([side * widthAt(z) * 0.99, dY + 0.14, z]);
      }
      details.add(tube(pts, 0.05, dark));                       // siyah borda kuşağı
      for (let n = 0; n < 5; n++) {
        const z = -L * 0.34 + n * L * 0.17, x = side * widthAt(z) * 0.9;
        details.add(cylinder(0.06, 0.075, 0.32, metal, x, dY + 0.16, z));
        details.add(box(0.42, 0.08, 0.1, metal, x, dY + 0.3, z));   // halat babası
      }
    }
    for (const gz of [L * 0.22, -L * 0.16]) {                   // güverte ızgaraları (lumbuz kapakları)
      details.add(box(1.5, 0.04, 1.1, dark, 0, dY + 0.03, gz));
      for (let n = 0; n < 5; n++) details.add(box(1.5, 0.035, 0.05, metal, 0, dY + 0.06, gz - 0.42 + n * 0.21));
    }
    details.add(cylinder(0.32, 0.4, 0.5, dark, 0, dY + 0.25, L * 0.36));    // ırgat tamburu
    for (let n = 0; n < 8; n++) {                               // ırgat kolları (yıldız)
      const a = n / 8 * 6.283;
      const bar = box(0.86, 0.055, 0.055, metal, Math.cos(a) * 0.42, dY + 0.44, L * 0.36 + Math.sin(a) * 0.42);
      bar.rotation.y = -a; details.add(bar);
    }
  }
  group.add(details); batchDetails(details);
  model.sails.forEach(s => { s.material.map = surfaceTexture('canvas'); s.material.needsUpdate = true; });
  return model;
}

export function palmFrondGeometry() {
  const pos = [], uv = [], indices = [], segments = 12;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, width = Math.sin(Math.PI * t) * 0.48 * (1 - t * 0.55);
    for (let j = -1; j <= 1; j++) {
      pos.push(j * width, 0.45 * Math.sin(t * Math.PI) - 0.65 * t * t - Math.abs(j) * 0.08, t * 3.5);
      uv.push((j + 1) / 2, t);
    }
    if (i < segments) for (let j = 0; j < 2; j++) {
      const a = i * 3 + j; indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(indices); g.computeVertexNormals(); return g;
}

export function gullWingGeometry() {
  const shape = new THREE.Shape(); shape.moveTo(0, 0.15);
  shape.bezierCurveTo(0.45, 0.28, 0.9, 0.1, 1.5, -0.27);
  shape.bezierCurveTo(1.0, -0.2, 0.55, -0.25, 0, -0.18); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(Math.PI / 2); return g;
}

export function detailedChest() {
  const g = new THREE.Group(), lid = new THREE.Group();
  const wood = material(0x92613b, 0.8); wood.map = surfaceTexture('wood');
  const inside = material(0x302117, 0.95), gold = withTexture(material(0xd5ad58, 0.3, 0.72), 'metal', 2, 2), iron = withTexture(material(0x30383d, 0.48, 0.65), 'metal', 3, 3);
  // Gerçek boş iç hacim: kapak açıldığında ahşap blok görünmez.
  g.add(box(1.48, 0.1, 1.04, wood, 0, -0.35, 0), box(1.28, 0.02, 0.84, inside, 0, -0.29, 0));
  for (const s of [-1, 1]) {
    g.add(box(1.48, 0.68, 0.09, wood, 0, 0, s * 0.48), box(0.09, 0.68, 0.9, wood, s * 0.69, 0, 0));
    for (const y of [-0.31, 0.31]) g.add(box(1.51, 0.06, 0.045, gold, 0, y, s * 0.54));
    for (const x of [-0.5, 0.5]) {
      g.add(box(0.075, 0.68, 0.035, gold, x, 0, s * 0.54));
      for (const y of [-0.25, 0.23]) g.add(sphere(0.024, iron, x, y, s * 0.566));
    }
    const handle = mesh(new THREE.TorusGeometry(0.11, 0.024, 6, 16), iron, s * 0.77, 0, 0);
    handle.rotation.y = Math.PI / 2; g.add(handle);
  }
  g.add(box(0.22, 0.26, 0.08, gold, 0, 0.07, 0.57), box(0.04, 0.09, 0.015, iron, 0, 0.04, 0.62));
  lid.position.set(0, 0.34, -0.52);
  // Fıçı biçimli kapak; menteşe arka kenarda kalır.
  const cross = new THREE.Shape(); cross.moveTo(-0.52, 0);
  cross.lineTo(0.52, 0); cross.absellipse(0, 0, 0.52, 0.3, 0, Math.PI, false); cross.closePath();
  const geo = new THREE.ExtrudeGeometry(cross, { depth: 1.48, bevelEnabled: false, curveSegments: 16 });
  geo.rotateY(Math.PI / 2); geo.translate(-0.74, 0, 0.52); lid.add(mesh(geo, wood));
  for (const x of [-0.5, 0.5]) {
    const points = [];
    for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI; points.push([x, Math.sin(a) * 0.31, 0.52 + Math.cos(a) * 0.53]); }
    lid.add(tube(points, 0.035, gold));
    const hinge = cylinder(0.045, 0.045, 0.18, iron, x, 0.34, -0.52); hinge.rotation.z = Math.PI / 2; g.add(hinge);
  }
  const coinMat = material(0xeebc48, 0.3, 0.74);
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4, r = 0.06 + (i % 5) * 0.065;
    const coin = cylinder(0.075, 0.075, 0.025, coinMat, Math.cos(a) * r * 1.5, -0.16 + (i % 3) * 0.04, Math.sin(a) * r);
    coin.rotation.z = Math.sin(i) * 0.25; g.add(coin);
  }
  g.add(lid); batchDetails(lid);
  // Gövdeyi ayrı birleştirerek menteşe animasyonunu koru.
  g.remove(lid); batchDetails(g); g.add(lid); return { g, lid };
}

export function detailedRod(i) {
  const g = new THREE.Group(), rod = new THREE.Group(); rod.rotation.z = 0.5; g.add(rod);
  const length = [4.6, 5.2, 5.8, 6.4, 7.0][i], colors = [0xa77f48, 0x27313c, 0x295f89, 0x624083, 0xd9a441];
  const shaft = withTexture(material(colors[i], i ? 0.4 : 0.85, i ? 0.25 : 0), i === 0 ? 'plank' : 'carbon', i === 0 ? 1 : 3, i === 0 ? 4 : 3);
  const metal = withTexture(material(i > 1 ? 0xc9a550 : 0x9ba8af, 0.3, 0.75), 'metal', 2, 2),
        grip = withTexture(material(i === 0 ? 0x88623f : 0x282c30, 0.95), 'leather', 1, 2);
  rod.add(cylinder(0.012, 0.045, length, shaft, 0, length / 2, 0), cylinder(0.055, 0.06, 0.8, grip, 0, 0.1, 0));
  for (let k = 0; k < 9; k++) rod.add(cylinder(0.057, 0.057, 0.014, metal, 0, -0.22 + k * 0.08, 0));
  for (let k = 1; k <= 5; k++) {
    const y = length * k / 5, r = 0.06 - k * 0.007;
    const ring = mesh(new THREE.TorusGeometry(r, 0.009, 6, 14), metal, 0, y, 0.055);
    rod.add(ring, box(0.015, 0.045, 0.06, metal, 0, y - 0.025, 0.025));
  }
  if (i > 0) {
    rod.add(box(0.05, 0.23, 0.18, metal, 0, 0.35, 0.13));
    const spool = cylinder(0.13 + i * 0.02, 0.13 + i * 0.02, 0.16, metal, 0, 0.25, 0.25); spool.rotation.x = Math.PI / 2; rod.add(spool);
    rod.add(tube([[0.12, 0.25, 0.25], [0.25, 0.25, 0.25], [0.25, 0.1, 0.25]], 0.018, metal), sphere(0.04, grip, 0.25, 0.1, 0.25));
  }
  rod.add(tube([[0, i ? 0.3 : 0.5, 0.28], [0, length * 0.5, 0.055], [0, length, 0.055], [0.2, length - 0.5, 0.08], [0.24, length - 1.35, 0.08]], 0.003, material(0xc6d6d8, 0.4)));
  const hook = mesh(new THREE.TorusGeometry(0.065, 0.01, 6, 16, Math.PI * 1.6), metal, 0.24, length - 1.41, 0.08); rod.add(hook);
  batchDetails(rod); return g;
}

