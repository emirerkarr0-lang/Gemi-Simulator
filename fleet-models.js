import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { withTexture, applyPBR, surfaceTexture } from './model-details.js?v=32';

/* ============================================================================
   PROJECT FLEET REBORN — GEMİ FİLOSU MODEL MOTORU
   ----------------------------------------------------------------------------
   Bu modül oyundaki 23 geminin TAMAMINI sıfırdan, kendine özgü geometriyle
   üretir. Hiçbir gemi başka bir geminin gövdesini/üst yapısını tekrar kullanmaz.

   Katmanlar:
     1) MATH / MALZEME / HIZLI MESH YARDIMCILARI
     2) PARAMETRİK GÖVDE MOTORU  (shipHull)  → loft + baş/kıç profili + UV + bulwark
     3) DETAY KÜTÜPHANESİ        (korkuluk, lümbuz, baca, direk, vinç, top, havuz…)
     4) ORTAK BAĞLAMA            (mergeStatics · sail · flag · model sözleşmesi)
     5) 23 BAĞIMSIZ GEMİ İNŞACISI
   ========================================================================== */

/* ============================================================
   1) YARDIMCILAR
   ============================================================ */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
// Malzeme: pürüzlülük/metal oranlı PBR (düz renk; doku gerektiğinde withTexture ile sarılır)
export const M = (c, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
// Aydınlatılmış pencere/cam (düşük ışıkta parlar) — gölge ALMAZ (işaretlenir).
const WINDOW = new THREE.MeshStandardMaterial({ color: 0x1b2a36, emissive: 0xffc46a, emissiveIntensity: 0.55, roughness: 0.28, metalness: 0.25 });
const WINDOW_COOL = new THREE.MeshStandardMaterial({ color: 0x16303c, emissive: 0x8fd6ff, emissiveIntensity: 0.4, roughness: 0.28, metalness: 0.25 });
// Koyu tintli cam (lüks yatlar / modern köprüler)
const GLASS = new THREE.MeshStandardMaterial({ color: 0x0d1a24, roughness: 0.06, metalness: 0.62, transparent: true, opacity: 0.72 });
const GLASS_LIGHT = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.42 });
// Seyir fenerleri
const NAV_RED = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2020, emissiveIntensity: 2 });
const NAV_GREEN = new THREE.MeshStandardMaterial({ color: 0x005500, emissive: 0x20ff40, emissiveIntensity: 2 });
const NO_SHADOW = o => { o.userData.noShadow = true; if (o.isMesh) o.castShadow = false; return o; };

// Rounded box (ölçüye göre yuvarlatma) — parametreler saklanır.
const mbox = (w, h, d, mat, x = 0, y = 0, z = 0) => {
  const radius = Math.min(w, h, d) * 0.09;
  const geo = Math.min(w, h, d) > 0.12 ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d);
  Object.assign(geo.parameters, { width: w, height: h, depth: d });
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m;
};
const mcyl = (rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 12) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); return m; };
const mcone = (r, h, mat, x = 0, y = 0, z = 0, seg = 12) => { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat); m.position.set(x, y, z); return m; };
const msph = (r, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat); m.position.set(x, y, z); return m; };
const mplane = (w, h, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, sx, sy), mat); m.position.set(x, y, z); return m; };
const mtorus = (r, t, mat, x = 0, y = 0, z = 0, seg = 20) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, seg), mat); m.position.set(x, y, z); return m; };
// İnce boru: nokta listesinden Catmull-Rom eğrisi → düzgün hatlar/halatlar.
function mtube(points, radius, mat, seg = 6, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])), closed, 'catmullrom', 0.4);
  const n = Math.max(10, points.length * 4);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, n, radius, seg, closed), mat);
}
// Yatay boru (X ekseni boyunca)
const hcyl = (r, len, mat, x = 0, y = 0, z = 0, seg = 12) => { const m = mcyl(r, r, len, mat, x, y, z, seg); m.rotation.z = Math.PI / 2; return m; };
const zcyl = (r, len, mat, x = 0, y = 0, z = 0, seg = 12) => { const m = mcyl(r, r, len, mat, x, y, z, seg); m.rotation.x = Math.PI / 2; return m; };

// Statik detayları malzemeye göre TEK mesh'e indir (draw call ↓). Hareketli parçalar
// (props/radar/yelken) ve userData.dynamic işaretli nesneler korunur.
export function mergeStatics(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const staticRoots = [];
  group.traverse(o => {
    if (o === group) return;
    if (o.userData && o.userData.dynamic) return;
    if (o.isMesh) staticRoots.push(o);
  });
  const batches = new Map(), invM = new THREE.Matrix4();
  for (const o of staticRoots) {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) continue;
    const key = o.material;
    if (!batches.has(key)) batches.set(key, []);
    invM.multiplyMatrices(inv, o.matrixWorld);
    batches.get(key).push(o.geometry.clone().applyMatrix4(invM.clone()));
  }
  for (const o of staticRoots) { if (o.parent) o.parent.remove(o); o.geometry.dispose(); }
  // Tüm geometrileri {position, normal, uv} kümesine normalize et → birleştirme güvenli.
  const normalize = g => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out.getAttribute('color')) out.deleteAttribute('color');
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    if (!out.getAttribute('uv')) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    if (out.getAttribute('tangent')) out.deleteAttribute('tangent');
    return out;
  };
  batches.forEach((geos, mat) => {
    const normalized = geos.map(normalize);
    const merged = mergeGeometries(normalized, false);
    new Set([...geos, ...normalized]).forEach(g => g.dispose());
    if (merged) { const m = new THREE.Mesh(merged, mat); m.castShadow = m.receiveShadow = true; group.add(m); }
  });
  return group;
}

// Model seviyesinde statik birleştirme: detay grubu (kalite anahtarı) ve hareketli
// parçalar (yelken/bayrak/radar/pervane) KORUNUR; kalan tüm statik mesh'ler
// malzemeye göre tek mesh'e indirilir → gemi başına draw call sayısı düşer.
function mergeModelStatics(g, extra) {
  // Hareketli alt grupları KENDİ içlerinde birleştir (dönme eksenleri korunur).
  for (const r of [extra.radar, ...(extra.baseProps || [])]) { if (r && r.traverse) { try { mergeStatics(r); } catch (e) {} } }
  const dyn = new Set();
  const mark = o => { if (o && o.traverse) o.traverse(c => dyn.add(c)); };
  (extra.sails || []).forEach(mark);
  (extra.flags || []).forEach(mark);
  mark(extra.radar);
  (extra.baseProps || []).forEach(mark);
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const inDetails = o => { let p = o.parent; while (p && p !== g) { if (p.name === 'Denizcilik detayları') return true; p = p.parent; } return false; };
  const batches = new Map(), victims = [], invM = new THREE.Matrix4();
  g.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    if (dyn.has(o) || inDetails(o)) return;
    if (o.material && o.material.vertexColors) return;          // gövde renkleri korunur
    if (Array.isArray(o.material)) return;
    if (o.userData && o.userData.dynamic) return;
    if (!batches.has(o.material)) batches.set(o.material, []);
    invM.multiplyMatrices(inv, o.matrixWorld);
    batches.get(o.material).push(o.geometry.clone().applyMatrix4(invM.clone()));
    victims.push(o);
  });
  if (!victims.length) return g;
  for (const o of victims) { if (o.parent) o.parent.remove(o); o.geometry.dispose(); }
  const normalize = g2 => {
    const out = g2.index ? g2.toNonIndexed() : g2;
    if (out.getAttribute('color')) out.deleteAttribute('color');
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    if (!out.getAttribute('uv')) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  };
  batches.forEach((geos, mat) => {
    const normalized = geos.map(normalize);
    const merged = mergeGeometries(normalized, false);
    new Set([...geos, ...normalized]).forEach(x => x.dispose());
    if (merged) { const mm = new THREE.Mesh(merged, mat); mm.castShadow = mm.receiveShadow = true; g.add(mm); }
  });
  return g;
}

/* ============================================================
   YELKEN / BAYRAK (updateShip ile aynı sözleşme)
   ============================================================ */
function makeSail(fn, color, size, kind, sx = 10, sy = 8) {
  const geo = new THREE.PlaneGeometry(1, 1, sx, sy);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  const us = new Float32Array(p.count), vs = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = uv.getY(i); us[i] = u; vs[i] = v;
    const xy = fn(u, v); p.setXYZ(i, xy[0], xy[1], 0);
  }
  const sailMat = new THREE.MeshStandardMaterial({ color, roughness: 0.82, side: THREE.DoubleSide });
  applyPBR(sailMat, 'canvas', 1, 1);
  const mesh = new THREE.Mesh(geo, sailMat);
  mesh.material.userData = { part: 'sail', base: new THREE.Color(color) };
  mesh.userData = { us, vs, size, kind };
  mesh.castShadow = true;
  return mesh;
}
function makeFlag(w, h, draw) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 72;
  const x = c.getContext('2d'); draw(x, 128, 72);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 10, 4); geo.translate(w / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
  mesh.material.userData = { part: 'flag', base: new THREE.Color(0xffffff) };
  mesh.userData = { base: geo.attributes.position.array.slice(), w };
  return mesh;
}
// Hazır bayrak çizimleri (tekrar kullanılır)
const FLAG_TR = (x, w, h) => { x.fillStyle = '#e30a17'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath(); x.arc(w * 0.38, h / 2, h * 0.27, 0, 7); x.fill(); x.fillStyle = '#e30a17'; x.beginPath(); x.arc(w * 0.44, h / 2, h * 0.215, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = '24px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('★', w * 0.58, h / 2 + 2); };
const FLAG_STRIPE = (a, b) => (x, w, h) => { x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.fillRect(0, h * 0.42, w, h * 0.16); };

export { makeSail, makeFlag };

/* ============================================================
   2) PARAMETRİK GÖVDE MOTORU  (shipHull)
   ------------------------------------------------------------
   Gerçek bir tekne gövdesi gibi istasyonlar boyunca loft edilir:
   baş/kıç profilleri, sheer, flare/tumblehome, chine, omurga yükselmesi,
   baş/kıç sarkması (raked stem & overhang) ve UV'li güverte.
   Dönüş: { mesh, deck, deckY, hw, wAt, L, B, D, top }
   ============================================================ */
export function shipHull(o) {
  const L = o.L, B = o.B;
  const D = o.D ?? B * 0.55;
  const top = o.top ?? D * 0.5;                       // güverte yüksekliği (su hattı y=0)
  const bowP = o.bowP ?? 1.8;                         // pruva dolgunluğu (yüksek = dolgun)
  const sternTaper = o.sternTaper ?? 0.25;
  const sternExp = o.sternExp ?? 2.0;                 // yüksek = dolu kıç (transom)
  const sheerBow = o.sheerBow ?? 0.5;
  const sheerStern = o.sheerStern ?? 0.25;
  const sheerExp = o.sheerExp ?? 3;
  const keelRise = o.keelRise ?? 0.5;
  const sternRise = o.sternRise ?? 0;
  const flare = o.flare ?? 0;
  const tumblehome = o.tumblehome ?? 0;
  const chine = o.chine ?? 0.25;
  const bilge = o.bilge ?? 0.78;
  const bowRake = o.bowRake ?? 0;
  const sternOverhang = o.sternOverhang ?? 0;
  const ST = o.ST ?? 60, PT = o.PT ?? 24;
  const cBot = o.cBot ?? 0x232b33, cTop = o.cTop ?? 0xd9dee3, cTrim = o.cTrim ?? 0x1b2630;
  const cTransom = o.cTransom ?? cTrim;
  const deckColor = o.deckColor ?? 0x9b7a4b;
  const bootStripe = o.bootStripe !== false;
  const m = PT * 2 + 1;
  const pos = [], col = [], idx = [];
  const cb = new THREE.Color(cBot), ct = new THREE.Color(cTop), cr = new THREE.Color(cTrim), tmp = new THREE.Color();
  const shTop = (1 + flare * 0.9) * (1 - tumblehome);
  const wAt = z => {
    const s = clamp(z / (L / 2), -1, 1), sp = Math.max(s, 0), sn = Math.max(-s, 0);
    return (B / 2) * (1 - Math.pow(sp, bowP)) * (1 - sternTaper * Math.pow(sn, sternExp));
  };
  const hw = z => wAt(z) * shTop;                     // güverte seviyesindeki yarım genişlik
  const yTopOf = (sp, sn) => top + sheerBow * Math.pow(sp, sheerExp) + sheerStern * sn * sn;
  let lastTop = top;
  for (let i = 0; i <= ST; i++) {
    const s = i / ST * 2 - 1, z0 = s * L / 2, sp = Math.max(s, 0), sn = Math.max(-s, 0);
    const w = wAt(z0);
    const yTop = yTopOf(sp, sn);
    let depth = D * (1 - keelRise * sp * sp) - sternRise * sn * sn * D;
    depth = Math.max(depth, D * 0.28);
    const yBot = yTop - depth;
    if (i === 0) lastTop = yTop;
    for (let j = -PT; j <= PT; j++) {
      const t = j / PT, u = Math.abs(t), phi = u * Math.PI / 2;
      const round = Math.pow(Math.sin(phi), bilge);
      const hard = Math.pow(u, 0.55);
      let shape = round * (1 - chine) + hard * chine;
      shape *= (1 + flare * Math.pow(u, 2.4)) * (1 - tumblehome * Math.pow(u, 2.2));
      const x = Math.sign(t) * w * shape;
      const y = yTop - depth * Math.cos(phi);
      const f = (y - yBot) / depth;
      const z = z0 + bowRake * Math.pow(sp, 1.3) * f - sternOverhang * Math.pow(sn, 1.3) * f;
      pos.push(x, y, z);
      if (y < 0.06) tmp.copy(cb);
      else if (y > yTop - 0.52 && y < yTop - 0.30) tmp.copy(cr);
      else if (bootStripe && y >= 0.06 && y < 0.20) tmp.copy(cr);
      else tmp.copy(ct);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let i = 0; i < ST; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + 1, c = (i + 1) * m + j, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const ci = pos.length / 3;
  const ct2 = new THREE.Color(cTransom);
  pos.push(0, lastTop - 0.35, -L / 2 - 0.001); col.push(ct2.r, ct2.g, ct2.b);
  for (let j = 0; j < m - 1; j++) idx.push(ci, j, j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.06, side: THREE.DoubleSide }));
  mesh.material.userData = { part: 'hull', base: new THREE.Color(0xffffff) };
  const deckY = top - 0.16;
  const deck = makeDeck(L, deckY, hw, sheerBow, sheerStern, sheerExp, bowRake, sternOverhang, deckColor);
  // Güverte yüzeyinin verilen z'deki yüksekliği (sheer dahil) — korkuluk/üst yapı yerleşimi için.
  const deckSurf = z => {
    const s = clamp(z / (L / 2), -1, 1), sp = Math.max(s, 0), sn = Math.max(-s, 0);
    return deckY + sheerBow * Math.pow(sp, sheerExp) * 0.92 + sheerStern * sn * sn * 0.92;
  };
  return { mesh, deck, deckY, hw, wAt, yTopOf, deckSurf, L, B, D, top };
}
const deckYof = top => top - 0.16;
// Gövde güverte kenarı: korkuluk/borda için düzgün nokta dizisi (sheer'i izler).
export function gunwale(H, o = {}) {
  const side = o.side ?? 1, n = o.n ?? 16;
  const z0 = o.z0 ?? -H.L / 2 * 0.95, z1 = o.z1 ?? H.L / 2 * 0.95;
  const inset = o.inset ?? 0.95, dy = o.dy ?? 0, sp = o.spread ?? 0;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const z = z0 + (z1 - z0) * i / n;
    pts.push([side * (H.hw(z) * inset + sp), H.deckSurf(z) + dy, z]);
  }
  return pts;
}

/* ---- ORTAK MALZEMELER (paylaşımlı → draw call ve bellek dostu) ---- */
const STEEL = withTexture(M(0xb0b9c1, 0.34, 0.86), 'metal', 3, 1);
const STEEL_D = withTexture(M(0x8b949c, 0.42, 0.78), 'metal', 2, 2);
const ALU = M(0xc4cad0, 0.3, 0.82);
const DARK = M(0x22282e, 0.55, 0.35);
const WHITE = M(0xf1f4f7, 0.5);
const BLACK = M(0x14181c, 0.5, 0.22);
const BRASS = withTexture(M(0xc9a24a, 0.3, 0.9), 'metal', 2, 2);
const GOLD = M(0xcaa24a, 0.28, 0.92);
const WOOD = withTexture(M(0x8a5a2b, 0.78), 'plank', 1, 3);
const WOOD_D = withTexture(M(0x6b4423, 0.8), 'wood', 1, 1);
const ROPE = withTexture(M(0xb8a57d, 0.95), 'rope', 4, 4);
const RUBBER = M(0x1c1f22, 0.85, 0.05);

/* ============================================================
   UV'li güverte (tahta plak yönü doğru)
   ============================================================ */
function makeDeck(L, deckY, hw, sheerBow, sheerStern, sheerExp, bowRake, sternOverhang, deckColor) {
  const N = 60, dpos = [], duv = [], didx = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N * 2 - 1, z = s * L / 2, sp = Math.max(s, 0), sn = Math.max(-s, 0);
    const hwd = hw(z) * 0.96;
    const dy = deckY + sheerBow * Math.pow(sp, sheerExp) * 0.92 + sheerStern * sn * sn * 0.92;
    const oz = bowRake * Math.pow(sp, 1.3) - sternOverhang * Math.pow(sn, 1.3);
    dpos.push(-hwd, dy, z + oz, hwd, dy, z + oz);
    duv.push(0, z / L * 4, 1, z / L * 4);
  }
  for (let i = 0; i < N; i++) { const a = i * 2; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
  dg.setAttribute('uv', new THREE.Float32BufferAttribute(duv, 2));
  dg.setIndex(didx); dg.computeVertexNormals();
  const deckMat = new THREE.MeshStandardMaterial({ color: deckColor, roughness: 0.86, side: THREE.DoubleSide });
  // Güverte dokusu rengin türüne göre seçilir: sıcak ahşap tonları → tahta plak,
  // nötr/gri tonlar → ince non-slip yüzey. Böylece modern gemiler ahşap gibi görünmez.
  const _hsl = {}; new THREE.Color(deckColor).getHSL(_hsl);
  const isWood = _hsl.h > 0.03 && _hsl.h < 0.14 && _hsl.s > 0.24;
  applyPBR(deckMat, isWood ? 'deck' : 'grain', 0.3, 0.16);
  deckMat.userData = { part: 'deck', base: new THREE.Color(deckColor) };
  return new THREE.Mesh(dg, deckMat);
}

/* ============================================================
   3) DETAY KÜTÜPHANESİ
   ============================================================ */
// Korkuluk: üst kuşak + ara kuşak + dikmeler. pts = kuşak tepesi (güvertede y) noktaları.
function rails(pts, opts = {}) {
  const grp = new THREE.Group();
  const mat = opts.mat || STEEL, r = opts.r ?? 0.036, h = opts.h ?? 0.66, every = opts.every ?? 3;
  grp.add(mtube(pts, r, mat, 4));
  grp.add(mtube(pts.map(p => [p[0], p[1] - h * 0.55, p[2]]), r * 0.66, mat, 4));
  const deckPts = opts.deckPts || pts.map(p => [p[0], p[1] - h, p[2]]);
  for (let i = 0; i < pts.length; i += every) {
    const p = pts[i], d = deckPts[Math.min(i, deckPts.length - 1)];
    grp.add(mcyl(r * 0.85, r * 1.0, p[1] - d[1], mat, p[0], (p[1] + d[1]) / 2, p[2], 6));
  }
  return grp;
}
// Yan korkuluk çifti (iki borda birden) — geminin gövde şeklini izler.
function sideRails(H, opts = {}) {
  const grp = new THREE.Group();
  for (const sd of [-1, 1]) {
    const pts = gunwale(H, { side: sd, n: opts.n ?? 16, z0: opts.z0, z1: opts.z1, inset: opts.inset ?? 0.94, dy: opts.dy ?? 0.66 });
    grp.add(rails(pts, { mat: opts.mat, r: opts.r, h: opts.h ?? 0.66, every: opts.every ?? 2,
      deckPts: pts.map(p => [p[0], p[1] - 0.66, p[2]]) }));
  }
  return grp;
}
// Denizci merdiveni
function ladder(x, y, z, h, mat = STEEL, w = 0.42, rungs = 8, rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY;
  const n = Math.max(3, rungs);
  for (const sd of [-1, 1]) g.add(mcyl(0.025, 0.025, h, mat, sd * w / 2, h / 2, 0, 6));
  for (let i = 0; i < n; i++) g.add(hcyl(0.018, w, mat, 0, (i + 0.5) / n * h, 0, 6));
  return g;
}
// Lumbuz sırası (gövde yanındaki yuvarlak pencereler)
function portholeRow(H, y, zs, sd, mat = STEEL, glass = GLASS_LIGHT, r = 0.16) {
  const g = new THREE.Group();
  for (const z of zs) {
    const x = sd * (H.wAt(z) * 0.999);
    const ring = mtorus(r, 0.045, mat, 0, 0, 0, 14); ring.rotation.y = Math.PI / 2;
    const glassM = new THREE.Mesh(new THREE.CircleGeometry(r * 0.82, 16), glass); glassM.rotation.y = Math.PI / 2 * sd;
    NO_SHADOW(glassM);
    const gg = new THREE.Group(); gg.position.set(x, y, z); gg.add(ring, glassM);
    g.add(gg);
  }
  return g;
}
// Kısa cam panel (köprü/pencere bandı)
const winStrip = (w, h, d, mat, x = 0, y = 0, z = 0) => NO_SHADOW(mbox(w, h, d, mat, x, y, z));
// Bağlama babası + halat
function bollard(x, y, z, mat = STEEL) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mcyl(0.075, 0.09, 0.26, mat, 0, 0.13, 0, 8), hcyl(0.05, 0.34, mat, 0, 0.28, 0, 8));
  return g;
}
// Filika (can salı) + matafora
function lifeboat(x, y, z, L = 2.2, mat = WHITE, rotZ = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.z = rotZ;
  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, L - 0.5, 4, 10), mat);
  hull.rotation.z = Math.PI / 2; hull.scale.set(1, 0.62, 1); g.add(hull);
  g.add(mbox(L - 0.4, 0.06, 0.5, M(0xd7b43a, 0.6), 0, 0.06, 0));
  return g;
}
function davit(x, y, z, arm = 0.9, mat = STEEL_D, sd = 1) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mcyl(0.06, 0.07, 1.0, mat, 0, 0.5, 0, 6));
  const a = mcyl(0.05, 0.05, arm, mat, sd * arm * 0.4, 1.05, 0, 6); a.rotation.z = -sd * 1.15; g.add(a);
  g.add(mtube([[sd * arm * 0.75, 1.42, 0], [sd * arm * 0.75, 0.6, 0]], 0.012, ROPE, 4));
  return g;
}
// Baca (funnel): konik gövde + siyah üst kapak + renk bandı + halat ıstıraları
function funnel(x, y, z, rb, rt, h, mat = WHITE, band = 0xd9a01a, cap = BLACK) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mcyl(rt, rb, h, mat, 0, h / 2, 0, 16));
  g.add(mcyl(rt + 0.03, rt + 0.03, 0.22, cap, 0, h - 0.06, 0, 16));
  if (band != null) g.add(mcyl(rb * 0.97, rb * 0.99, 0.3, M(band, 0.5), 0, h * 0.66, 0, 16));
  [-1, 1].forEach(sd => g.add(mtube([[sd * (rb + 0.03), h + 0.1, 0.05], [sd * (rb + 0.03), h * 0.2, 0.05]], 0.012, ROPE, 4)));
  return g;
}
// Direk (konik) + istralya halatları
function mast(x, y, z, h, mat = ALU, r0 = 0.05, r1 = 0.11) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mcyl(r0, r1, h, mat, 0, h / 2, 0, 8));
  return g;
}
function rig(a, b, mat = M(0x9aa2aa, 0.6), r = 0.012) { return mtube([a, b], r, mat, 4); }
// Dönen radar anteni (updateShip m.radar.rotation.y ile döndürür)
function radarUnit(scale = 1) {
  const k = scale, g = new THREE.Group();
  g.add(mcyl(0.06 * k, 0.09 * k, 0.5 * k, STEEL, 0, 0.25 * k, 0, 8));
  g.add(mbox(1.55 * k, 0.13 * k, 0.2 * k, STEEL, 0, 0.55 * k, 0));
  g.add(mbox(0.3 * k, 0.2 * k, 0.3 * k, DARK, 0, 0.5 * k, 0));
  g.add(mcyl(0.1 * k, 0.14 * k, 0.1 * k, BRASS, 0, 0.03 * k, 0, 12));
  return g;
}
// Pervane ünitesi (Z ekseninde döner)
function propUnit(r, blades) {
  const p = new THREE.Group();
  const hub = mcyl(r * 0.3, r * 0.34, r * 0.5, BRASS, 0, 0, 0, 10); hub.rotation.x = Math.PI / 2; p.add(hub);
  for (let i = 0; i < blades; i++) {
    const a = i / blades * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.BoxGeometry(r * 0.14, r * 0.86, 0.03), STEEL);
    b.position.set(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, 0);
    b.rotation.z = a + 0.5; p.add(b);
  }
  return p;
}
// Konteyner istifi (renkli, kademeli)
function containers(g, x0, y, z0, cols, rows, hgt, w = 1.1, h = 1.15, d = 2.5, gap = 0.12) {
  const pal = [0xc0392b, 0x2980b9, 0xe67e22, 0x27ae60, 0x8e44ad, 0xf1c40f, 0x16a085, 0x34495e];
  const pmat = containers._m || (containers._m = pal.map(c => M(c, 0.62, 0.08)));   // renk başına TEK materyal, tüm çağrılarda paylaşılır
  for (let c = 0; c < cols; c++) for (let k = 0; k < hgt; k++) {
    const n = Math.max(1, rows - (k > 0 ? 1 : 0));
    for (let r = 0; r < n; r++) {
      const mat = pmat[(c * 3 + r + k * 2) % pal.length];
      g.add(mbox(w, h, d, mat, x0 + c * (w + gap), y + k * (h + 0.02), z0 + r * (d + 0.06)));
    }
  }
}
// Portal / döner vinç
function crane(x, y, z, h, boom, mat = M(0xd9a01a, 0.5, 0.3), rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY;
  g.add(mbox(0.5, 0.4, 0.5, mat, 0, 0.2, 0));
  g.add(mcyl(0.1, 0.14, h, mat, 0, h / 2, 0, 8));
  g.add(mbox(0.14, 0.14, boom, mat, 0, h, boom * 0.42));
  g.add(mtube([[0, h, boom * 0.85], [0, h * 0.55, boom * 0.95]], 0.012, ROPE, 4));
  g.add(mbox(0.22, 0.22, 0.22, STEEL, 0, h * 0.5, boom * 0.95));
  return g;
}
// Top kulesi (dekoratif, dönebilir)
function turret(x, y, z, s = 1, mat = M(0x8d99a6, 0.45, 0.4), rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY;
  g.add(mcyl(0.62 * s, 0.74 * s, 0.34 * s, mat, 0, 0.17 * s, 0, 16));
  const t = new THREE.Group(); t.position.y = 0.36 * s; t.add(mbox(0.9 * s, 0.5 * s, 1.1 * s, mat, 0, 0, 0));
  for (const sd of [-1, 1]) t.add(zcyl(0.07 * s, 1.9 * s, DARK, sd * 0.16 * s, 0.06 * s, 0.85 * s, 8));
  g.add(t);
  return g;
}
// Füze lançeri / VLS (dekoratif)
function missileBox(x, y, z, cols, rows, mat = M(0x3a444e, 0.5, 0.35), rot = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rot;
  g.add(mbox(cols * 0.34 + 0.1, rows * 0.34 + 0.1, 1.5, mat, 0, 0, 0));
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const cap = zcyl(0.13, 0.12, STEEL, (c - (cols - 1) / 2) * 0.34, (r - (rows - 1) / 2) * 0.34, 0.78, 10);
    g.add(cap);
  }
  return g;
}
// Helikopter pisti (H işaretli)
function helipad(x, y, z, r, mat = DARK, mark = M(0xf2f4f6, 0.6)) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mcyl(r, r, 0.1, mat, 0, 0, 0, 28));
  const ring = mtorus(r * 0.9, 0.05, mark, 0, 0.07, 0, 40); ring.rotation.x = -Math.PI / 2; g.add(ring);
  g.add(mbox(0.2, 0.02, r * 1.1, mark, -r * 0.22, 0.08, 0));
  g.add(mbox(0.2, 0.02, r * 1.1, mark, r * 0.22, 0.08, 0));
  g.add(mbox(r * 0.62, 0.02, 0.2, mark, 0, 0.08, 0));
  return g;
}
// Havuz (şeffaf su yüzeyi)
function pool(x, y, z, w, d, edge = WHITE) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mbox(w + 0.24, 0.28, d + 0.24, edge, 0, -0.02, 0));
  const water = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d),
    new THREE.MeshStandardMaterial({ color: 0x2aa5d8, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.1 }));
  NO_SHADOW(water); water.position.y = 0.14; g.add(water);
  return g;
}
// Şezlong / güneşlenme yatağı
function lounger(x, y, z, rotY = 0, mat = WHITE, cush = M(0xdfe6ec, 0.7)) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY;
  g.add(mbox(0.62, 0.12, 1.7, mat, 0, 0.23, 0));
  const back = mbox(0.62, 0.1, 0.6, cush, 0, 0.35, -0.72); back.rotation.x = -0.5; g.add(back);
  g.add(mbox(0.6, 0.06, 1.5, cush, 0, 0.3, 0.06));
  return g;
}
// Halat ırgatı (windlass)
function windlass(x, y, z, mat = STEEL_D) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mbox(0.7, 0.3, 0.55, mat, 0, 0.15, 0));
  g.add(hcyl(0.16, 0.8, BRASS, 0, 0.36, 0, 12));
  g.add(mcyl(0.12, 0.12, 0.5, DARK, 0, 0.36, 0, 8));
  return g;
}
// Çapa (pruva yanı)
function anchorGrp(x, y, z, mat = DARK) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(hcyl(0.05, 0.5, mat, 0, 0, 0, 8));
  g.add(mtube([[-0.24, -0.2, 0], [0, 0.05, 0], [0.24, -0.2, 0]], 0.05, mat, 5));
  const a1 = mcone(0.07, 0.2, mat, -0.26, -0.24, 0, 6); a1.rotation.z = 0.6; g.add(a1);
  const a2 = mcone(0.07, 0.2, mat, 0.26, -0.24, 0, 6); a2.rotation.z = -0.6; g.add(a2);
  return g;
}
// Ağ makarası / tambur (X ekseninde döner → userData.axisX)
function drumNet(x, y, z, r, w, mat = STEEL_D, wrapMat = M(0x6d7b6a, 0.85), blades = 10) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.userData.axisX = true;
  const core = mcyl(r, r, w, mat, 0, 0, 0, 14); core.rotation.z = Math.PI / 2; g.add(core);
  for (let i = 0; i < blades; i++) {
    const a = i / blades * Math.PI * 2;
    const b = mbox(0.07, r * 0.9, w * 0.92, wrapMat, 0, Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5);
    b.rotation.x = a; g.add(b);
  }
  return g;
}
// Iskele/çalışma ızgarası (kafes yüzey)
function meshPanel(w, d, col = 0x2b3640, div = 8) {
  const geo = new THREE.PlaneGeometry(w, d, div, div);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, wireframe: true, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; return m;
}
// Ağ / file yüzeyi (dolu, hafif şeffaf)
function netPanel(w, d, col = 0x2b4a3a) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 1, 1),
    new THREE.MeshStandardMaterial({ color: col, roughness: 0.95, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; return m;
}

/* ============================================================
   5) GEMİ İNŞACILARI — her gemi kendine özgü gövde + üst yapı
   ============================================================ */

/* 0) KORSAN KALYONU — yüksek kıç kasara, clipper pruva, 3 direk */
function buildGalleon() {
  const L = 17, B = 5.2;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.5, top: 1.7, bowP: 1.55, sternTaper: 0.30, sternExp: 1.5,
    sheerBow: 1.15, sheerStern: 1.5, sheerExp: 2.3, keelRise: 0.6, chine: 0.12, bilge: 0.9,
    bowRake: 1.3, cBot: 0x4a1410, cTop: 0x7c4a26, cTrim: 0xc9a24a, cTransom: 0x5a3418, deckColor: 0xb08048 });
  const dY = H.deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const gGold = M(0xc9a24a, 0.35, 0.55), gDark = M(0x3d2614, 0.85), gIron = M(0x1a1a1a, 0.45, 0.7);
  // ---- pruva baş bodoslama figürü + gojen direği
  const fig = msph(0.34, gGold, 0, dY + 0.15, L / 2 + 0.5); fig.scale.set(0.8, 1.4, 1.1); g.add(fig);
  const bs = mcyl(0.1, 0.17, 5.2, gDark, 0, dY + 0.9, L / 2 + 1.9, 8); bs.rotation.x = 1.18; g.add(bs);
  const fs = makeSail((u, v) => [u * 2.5 * (1 - v), v * 4.4], 0xe8dcc0, 2.5, 'fa', 8, 10);
  fs.position.set(0, dY + 1.2, L / 2 + 2.9); fs.rotation.y = Math.PI / 2; fs.scale.set(1, 0.5, 1);
  fs.userData.fixedScale = true; g.add(fs); sails.push(fs);
  // ---- baş kasara (yükseltilmiş pruva güvertesi)
  g.add(mbox(3.4, 0.9, 3.4, WOOD_D, 0, dY + 0.42, 5.1));
  det.add(mbox(3.5, 0.14, 3.5, WOOD, 0, dY + 0.9, 5.1));
  for (let i = 0; i < 3; i++) det.add(winStrip(0.5, 0.4, 0.05, WINDOW, -1 + i, dY + 0.45, 6.72));
  // ---- kıç kasara: iki katmanlı, altın bantlı, balkonlu
  g.add(mbox(4.1, 1.5, 4.4, WOOD_D, 0, dY + 0.75, -L / 2 + 2.5));
  g.add(mbox(4.3, 0.16, 4.6, WOOD, 0, dY + 1.55, -L / 2 + 2.5));
  g.add(mbox(0.12, 1.5, 4.4, gGold, 2.06, dY + 0.75, -L / 2 + 2.5), mbox(0.12, 1.5, 4.4, gGold, -2.06, dY + 0.75, -L / 2 + 2.5));
  g.add(mbox(3.0, 1.15, 2.6, WOOD_D, 0, dY + 2.15, -L / 2 + 1.6));
  g.add(mbox(3.3, 0.14, 2.9, WOOD, 0, dY + 2.78, -L / 2 + 1.6));
  for (let i = 0; i < 5; i++) det.add(winStrip(0.46, 0.55, 0.05, WINDOW, -1.4 + i * 0.7, dY + 0.95, -L / 2 + 0.28));
  for (let i = 0; i < 3; i++) det.add(winStrip(0.5, 0.5, 0.05, WINDOW, -0.8 + i * 0.8, dY + 2.2, -L / 2 + 0.28));
  g.add(mbox(4.4, 0.2, 0.5, gGold, 0, dY + 2.85, -L / 2 + 0.35));
  // kıç fenerler
  for (const sd of [-1, 1]) { const lamp = msph(0.2, M(0xffcc66, 0.3, 0.2), sd * 1.5, dY + 3.15, -L / 2 + 1.2); lamp.material.emissive = new THREE.Color(0xffaa44); lamp.material.emissiveIntensity = 0.6; g.add(lamp); }
  // ---- toplar (borda boyunca portlar)
  for (let i = 0; i < 5; i++) { const z = -0.4 + i * 1.65; for (const sd of [-1, 1]) {
    const x = sd * (H.wAt(z) - 0.35);
    det.add(mcyl(0.14, 0.19, 1.15, gIron, x, dY + 0.42, z, 8).rotateZ(Math.PI / 2));
    det.add(mbox(0.5, 0.28, 0.55, gDark, sd * (H.wAt(z) - 0.7), dY + 0.24, z));
  } }
  // ---- direkler + kare yelkenler
  const rigging = [];
  const masts = [
    { z: 4.6, h: 11.5, y0: dY + 0.5, yards: [[5.2, 4.6, 3.4], [8.8, 3.4, 2.8]] },
    { z: -0.6, h: 14.5, y0: dY, yards: [[6.4, 5.6, 4.0], [10.4, 4.4, 3.2]] },
    { z: -5.2, h: 9.5, y0: dY + 2.1, yards: [[4.6, 3.6, 2.6]] }
  ];
  masts.forEach(ms => {
    g.add(mcyl(0.13, 0.22, ms.h, WOOD_D, 0, ms.y0 + ms.h / 2, ms.z, 10));
    ms.yards.forEach(([yy, w, h]) => {
      const yd = hcyl(0.07, w + 0.9, gDark, 0, dY + yy, ms.z + 0.1, 6); det.add(yd);
      const s = makeSail((u, v) => [(u - 0.5) * w, -(1 - v) * h], 0xefe5c8, w, 'sq');
      s.position.set(0, dY + yy - h / 2, ms.z + 0.18); g.add(s); sails.push(s);
    });
    if (ms.z === -5.2) {
      const miz = makeSail((u, v) => [u * 3.4 * (1 - 0.5 * v), v * 5.2], 0xe8dcc0, 3.4, 'fa');
      miz.position.set(0, dY + 4.0, ms.z - 0.2); miz.rotation.y = Math.PI / 2; g.add(miz); sails.push(miz);
    }
    rigging.push([0, ms.y0 + ms.h, ms.z]);
  });
  det.add(rig([0, dY + 15, -0.6], [0, dY + 1.6, L / 2 + 3.6]));
  det.add(rig([0, dY + 15, -0.6], [0, dY + 3.4, -L / 2 + 0.6]));
  det.add(rig([0, dY + 12, 4.6], [0, dY + 1.6, L / 2 + 3.4]));
  for (const sd of [-1, 1]) { det.add(rig([0, dY + 15, -0.6], [sd * (H.wAt(-0.6) - 0.15), dY + 0.5, -0.2])); det.add(rig([0, dY + 12, 4.6], [sd * (H.wAt(4.6) - 0.15), dY + 1.2, 4.8])); }
  det.add(sideRails(H, { n: 18, z0: -L * 0.44, z1: L * 0.34, dy: 0.7, h: 0.7, every: 3 }));
  // ---- bayraklar
  const jr = makeFlag(2.2, 1.3, (x, w, h) => { x.fillStyle = '#0d0d10'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '52px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('☠', w / 2, h / 2 + 3); });
  jr.position.set(0, dY + 15.4, -0.6); g.add(jr); flags.push(jr);
  const fl2 = makeFlag(1.5, 0.85, (x, w, h) => { x.fillStyle = '#b01818'; x.fillRect(0, 0, w, h); });
  fl2.position.set(0, dY + 12.6, -5.2); g.add(fl2); flags.push(fl2);
  const lamp = new THREE.PointLight(0xffaa55, 0, 38, 2); lamp.position.set(0, dY + 3.4, -L / 2 + 2.2); g.add(lamp); lights.push(lamp);
  det.add(msph(0.12, NAV_RED, H.hw(L * 0.36), dY + 1.9, L * 0.34), msph(0.12, NAV_GREEN, -H.hw(L * 0.36), dY + 1.9, L * 0.34));
  det.add(windlass(0, dY + 0.05, L * 0.28));
  addDetails(g, det);
  return model('Korsan Kalyonu', g, L, B, dY, { kind: 'sail', maxSpeed: 12, turn: 0.5, minF: 0.06, up0: 0.5, up1: 2.0, heel: 0.2,
    minThr: 0, sails, flags, lights, lampI: 30, hullBase: 120, accel: 0.9 });
}

// Oyun fizik motorunun beklediği model nesnesi (eksik alanlar güvenli varsayılana düşer).
function model(name, g, L, B, dY, extra = {}) {
  // Statikleri birleştir (yelken/bayrak/radar/pervane ve detay grubu korunur) → draw call ↓
  try { mergeModelStatics(g, extra); } catch (e) { console.warn('fleet merge:', name, e); }
  return Object.assign({
    name, group: g, L, B, dY, kind: 'engine',
    maxSpeed: 18, turn: 0.5, minF: 1, up0: 0, up1: 1, heel: 0,
    minThr: -0.35, sails: [], flags: [], lights: [], lampI: 24,
    smoke: null, hullBase: 120, accel: 1, boost: 1
  }, extra);
}
// İnce detayları (korkuluk, halat, pencere, ekipman) tek gruba topla ve birleştir.
// Bu grup adı 'Denizcilik detayları' → düşük grafik ayarında gizlenir.
function addDetails(mainG, detG) {
  detG.name = 'Denizcilik detayları';
  mergeStatics(detG);
  mainG.add(detG);
  return detG;
}
// Gemi gövdesini + güvertesini gruba ekler; dY döndürür.
function mountHull(g, o) {
  const H = shipHull(o);
  g.add(H.mesh, H.deck);
  H.group = g;
  return H;
}
// Gövdeyi verilen merkeze (x/z) kaydırarak ekler → katamaran/trimaran için.
function hullAt(g, o, dx = 0, dz = 0) {
  const H = shipHull(o);
  const grp = new THREE.Group(); grp.position.set(dx, 0, dz);
  grp.add(H.mesh, H.deck);
  g.add(grp);
  H.grp = grp; H.dx = dx; H.dz = dz;
  return H;
}

/* 5) LÜKS YAT — akıcı gövde, tam boy cam bandı, flybridge + hardtop */
function buildYacht() {
  const L = 17.5, B = 4.8;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.0, top: 1.6, bowP: 2.4, sternTaper: 0.14, sternExp: 2.6,
    sheerBow: 0.55, sheerStern: 0.28, sheerExp: 3.2, keelRise: 0.55, sternRise: 0.3, chine: 0.3, bilge: 0.72,
    flare: 0.06, bowRake: 0.85, sternOverhang: 0.45,
    cBot: 0x0d1c2b, cTop: 0xf7f9fb, cTrim: 0xcaa24a, cTransom: 0xf1f4f7, deckColor: 0xd7c39a });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf8fafc, 0.42), teak = M(0xb08a52, 0.72), dark = M(0x1a222b, 0.6);
  // ---- ana salon (tam boy cam) + üst güverte
  g.add(mbox(3.9, 1.45, 8.0, WC, 0, dY + 0.72, -2.2));
  det.add(winStrip(0.06, 0.68, 7.2, GLASS, 1.98, dY + 0.82, -2.2), winStrip(0.06, 0.68, 7.2, GLASS, -1.98, dY + 0.82, -2.2));
  det.add(winStrip(3.4, 0.62, 0.06, GLASS, 0, dY + 0.8, 1.82));
  g.add(mbox(3.6, 0.14, 7.2, teak, 0, dY + 1.48, -2.2));
  // ---- üst köprü (flybridge) + hardtop
  g.add(mbox(2.9, 1.05, 3.4, WC, 0, dY + 2.05, -2.6));
  det.add(winStrip(2.5, 0.5, 0.06, GLASS, 0, dY + 2.15, -0.86));
  for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.46, 3.0, GLASS, sd * 1.47, dY + 2.12, -2.6));
  g.add(mbox(3.3, 0.12, 4.0, WC, 0, dY + 2.62, -2.4));                    // hardtop
  for (const sd of [-1, 1]) g.add(mcyl(0.045, 0.045, 1.1, ALU, sd * 1.5, dY + 3.12, -4.0, 6));
  g.add(mbox(3.1, 0.1, 1.9, teak, 0, dY + 1.5, -6.0));                    // kıç güneşlenme
  // ---- pruva güneşlenme minderi + baş demir ırgatı
  det.add(mbox(2.6, 0.16, 2.4, M(0xe8ddd0, 0.7), 0, dY + 0.18, L * 0.32));
  det.add(windlass(0, dY + 0.04, L * 0.44, ALU), anchorGrp(1.8, dY + 0.02, L * 0.46));
  // ---- kıç havuzluk (oturma + masa) + yüzme platformu
  g.add(mbox(3.4, 0.12, 2.6, teak, 0, dY + 0.12, -L * 0.36));
  det.add(mbox(2.2, 0.1, 0.8, dark, 0, dY + 0.55, -L * 0.40));
  for (const sd of [-1, 1]) det.add(mbox(0.7, 0.42, 1.6, dark, sd * 1.3, dY + 0.35, -L * 0.30));
  g.add(mbox(3.2, 0.14, 1.1, teak, 0, dY - 0.12, -L / 2 - 0.55));          // yüzme platformu
  // ---- radar kemeri + antenler
  const arch = mbox(0.1, 0.1, 3.4, WC, 0, dY + 3.3, -4.2); arch.rotation.z = 0; g.add(arch);
  for (const sd of [-1, 1]) g.add(mcyl(0.06, 0.06, 0.6, WC, sd * 1.7, dY + 3.0, -4.2, 6));
  const radar = radarUnit(0.85); radar.position.set(0, dY + 3.45, -4.2); g.add(radar);
  det.add(sideRails(H, { n: 14, z0: -L * 0.28, z1: L * 0.40, dy: 0.62, h: 0.6, inset: 0.94, every: 2, mat: ALU }));
  det.add(portholeRow(H, dY - 0.2, [-6.5, 0.5, 3.5], 1, ALU, GLASS_LIGHT, 0.13), portholeRow(H, dY - 0.2, [-6.5, 0.5, 3.5], -1, ALU, GLASS_LIGHT, 0.13));
  const fl = makeFlag(1.1, 0.7, FLAG_STRIPE('#0b1a2a', '#4fd1ff')); fl.position.set(0, dY + 3.9, -4.2); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xfff0d0, 0, 34, 2); lamp.position.set(0, dY + 2.0, 1); g.add(lamp); lights.push(lamp);
  det.add(msph(0.1, NAV_RED, H.hw(L * 0.3), dY + 0.8, L * 0.3), msph(0.1, NAV_GREEN, -H.hw(L * 0.3), dY + 0.8, L * 0.3));
  addDetails(g, det);
  return model('Lüks Yat', g, L, B, dY, { maxSpeed: 24, turn: 0.5, minF: 1, minThr: -0.35,
    flags, lights, lampI: 24, smoke: new THREE.Vector3(0, dY + 0.3, -L * 0.46), radar, hullBase: 95, accel: 1.35 });
}

/* 6) BALIKÇI TEKNESİ — kısa çalışma teknesi, teal boyalı, ağ tamburu */
function buildFishingBoat() {
  const L = 12.5, B = 3.9;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 2.3, top: 1.15, bowP: 1.9, sternTaper: 0.22, sternExp: 2.9,
    sheerBow: 0.62, sheerStern: 0.45, sheerExp: 2.8, keelRise: 0.5, chine: 0.42, bilge: 0.66,
    cBot: 0x123c4a, cTop: 0x2f7d8c, cTrim: 0xe9e3d2, cTransom: 0x1d4a55, deckColor: 0xa87f4c });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf2f5f7, 0.5), teal = M(0x2f7d8c, 0.55), wood = M(0x8a5a2b, 0.75);
  // ---- kamara (köşk) + ön cam + teal çatı
  g.add(mbox(2.2, 1.3, 2.6, WC, 0, dY + 0.65, -2.4));
  g.add(mbox(2.4, 0.14, 2.8, teal, 0, dY + 1.36, -2.4));
  det.add(winStrip(1.7, 0.5, 0.06, WINDOW, 0, dY + 0.88, -1.08));
  for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.42, 1.7, WINDOW, sd * 1.12, dY + 0.9, -2.4));
  // ---- direk + projektör + anten
  g.add(mcyl(0.05, 0.08, 5.0, STEEL_D, 0, dY + 2.5, -3.2, 8));
  det.add(mcyl(0.24, 0.16, 0.3, M(0xfff6cc, 0.35), 0, dY + 4.95, -3.0, 10));
  det.add(mcyl(0.02, 0.02, 1.4, STEEL_D, 0.5, dY + 5.5, -3.2, 4));
  // ---- ağ tamburu (döner) + pot hauler + balık kasaları
  const drum = drumNet(0, dY + 0.58, 2.2, 0.46, 1.5, STEEL_D, M(0x6d7b6a, 0.85), 10); g.add(drum);
  g.add(mbox(0.4, 0.5, 0.4, STEEL_D, 1.2, dY + 0.3, 0.9));
  g.add(hcyl(0.14, 0.5, BRASS, 1.2, dY + 0.66, 0.9, 10));
  for (let i = 0; i < 4; i++) det.add(mbox(0.72, 0.5, 0.72, M(0xd97a2a, 0.65), (i % 2 ? 1 : -1) * 0.8, dY + 0.27, 0.2 + i * 0.85));
  const np = netPanel(2.0, 1.6, 0x3c5a45); np.position.set(0, dY + 0.06, 3.6); det.add(np);
  // ---- can simidi + radar + korkuluklar
  const ring = mtorus(0.28, 0.085, M(0xe9e3d2, 0.6), 0, dY + 1.5, -2.4, 18); ring.rotation.x = 1.1; g.add(ring);
  const radar = radarUnit(0.6); radar.position.set(0, dY + 1.55, -2.4); g.add(radar);
  det.add(sideRails(H, { n: 12, z0: -L * 0.44, z1: L * 0.40, dy: 0.6, h: 0.6, r: 0.028, every: 2, mat: STEEL_D }));
  // ---- egzoz + bayrak + ışıklar
  g.add(mcyl(0.11, 0.13, 1.1, STEEL_D, 0.85, dY + 1.6, -3.2, 8));
  const fl = makeFlag(1.15, 0.72, (x, w, h) => { x.fillStyle = '#0f7a8a'; x.fillRect(0, 0, w, h); x.fillStyle = '#eafcff'; x.beginPath(); x.ellipse(w * 0.5, h * 0.55, w * 0.2, h * 0.28, 0, 0, 7); x.fill(); });
  fl.position.set(0, dY + 4.9, -3.2); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe0a8, 0, 26, 2); lamp.position.set(0, dY + 2.0, -2.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.1, NAV_RED, H.hw(L * 0.32), dY + 0.5, L * 0.32), msph(0.1, NAV_GREEN, -H.hw(L * 0.32), dY + 0.5, L * 0.32));
  addDetails(g, det);
  return model('Balıkçı Teknesi', g, L, B, dY, { maxSpeed: 14, turn: 0.72, minF: 1, minThr: -0.3,
    flags, lights, lampI: 16, smoke: new THREE.Vector3(0, dY + 2.2, -3.2), radar, hullBase: 95, accel: 1.25, baseProps: [drum] });
}

// Yan çark (paddle wheel) — X ekseninde döner (userData.axisX → updateShip döndürür)
function paddleWheel(r, blades, matW = WOOD, matS = STEEL_D) {
  const w = new THREE.Group(); w.userData.axisX = true;
  w.add(hcyl(r * 0.2, r * 2.1, matS, 0, 0, 0, 12));
  for (const sd of [-1, 1]) { const rim = mtorus(r, r * 0.06, matS, sd * 0.52, 0, 0, 24); rim.rotation.y = Math.PI / 2; w.add(rim); }
  for (let i = 0; i < blades; i++) {
    const a = i / blades * Math.PI * 2, cy = Math.cos(a) * r * 0.8, cz = Math.sin(a) * r * 0.8;
    for (const sd of [-1, 1]) { const b = mbox(0.05, r * 0.46, 0.92, matW, sd * 0.46, cy, cz); b.rotation.x = a; w.add(b); }
    const sp = mbox(0.06, r * 0.8, 0.08, matS, 0, Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44); sp.rotation.x = a; w.add(sp);
  }
  return w;
}

/* 7) BUHARLI VAPUR — iki yan çark, iki katlı yolcu kamarası, klasik baca */
function buildPaddleSteamer() {
  const L = 26, B = 6.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.2, top: 2.0, bowP: 2.2, sternTaper: 0.16, sternExp: 2.4,
    sheerBow: 0.65, sheerStern: 0.5, sheerExp: 2.6, keelRise: 0.5, chine: 0.35, bilge: 0.7, flare: 0.05,
    bowRake: 0.5, sternOverhang: 0.3,
    cBot: 0x191a1e, cTop: 0xd9d3c6, cTrim: 0xb01515, cTransom: 0xd9d3c6, deckColor: 0xb98f52 });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf6f4ef, 0.5), steel = M(0x8d99a6, 0.4, 0.6), red = M(0xb01515, 0.55);
  // ---- ana yolcu salonu (uzun) + üst salon
  g.add(mbox(4.6, 1.6, 12.5, WC, 0, dY + 0.8, -1.4));
  g.add(mbox(4.9, 0.16, 12.8, steel, 0, dY + 1.68, -1.4));
  g.add(mbox(3.5, 1.4, 7.2, WC, 0, dY + 2.4, -1.6));
  g.add(mbox(3.8, 0.14, 7.5, steel, 0, dY + 3.16, -1.6));
  for (let i = 0; i < 8; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.55, 0.85, WINDOW, sd * 2.32, dY + 0.85, -6.6 + i * 1.3));
  for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.5, 0.8, WINDOW, sd * 1.76, dY + 2.45, -4.2 + i * 1.35));
  // ---- köprü (baş taraf) + düdük
  g.add(mbox(3.0, 1.15, 2.6, WC, 0, dY + 3.75, 3.4));
  g.add(mbox(3.3, 0.14, 2.8, steel, 0, dY + 4.38, 3.4));
  det.add(winStrip(2.5, 0.55, 0.06, WINDOW_COOL, 0, dY + 3.95, 4.72));
  g.add(mcyl(0.07, 0.07, 0.8, BRASS, 0, dY + 4.4, 2.2, 8));
  // ---- baca (klasik, kırmızı-siyah) + buhar borusu
  g.add(funnel(0, dY + 3.2, -1.2, 0.55, 0.42, 3.6, M(0xd9d3c6, 0.5), 0xb01515, BLACK));
  g.add(mcyl(0.08, 0.08, 1.2, BRASS, 1.1, dY + 4.6, -1.2, 8));
  // ---- yan çarklar + yuvalar
  const wheels = [];
  for (const sd of [-1, 1]) {
    const w = paddleWheel(2.05, 8); w.position.set(sd * (B / 2 + 0.35), dY - 0.3, 0.6); g.add(w); wheels.push(w);
    g.add(mboxes(sd));
  }
  function mboxes(sd) {
    const grp = new THREE.Group();
    grp.add(mbox(0.34, 1.5, 3.4, WC, sd * (B / 2 + 0.4), dY + 1.5, 0.6));
    grp.add(mbox(0.06, 0.9, 1.4, red, sd * (B / 2 + 0.59), dY + 1.6, 0.6));
    return grp;
  }
  // ---- baş kasara (yükseltilmiş) + ırgat
  g.add(mbox(2.8, 0.7, 2.8, WC, 0, dY + 0.35, L * 0.40));
  det.add(windlass(0, dY + 0.72, L * 0.42, steel));
  det.add(sideRails(H, { n: 18, z0: -L * 0.44, z1: L * 0.40, dy: 0.62, h: 0.62, every: 2, mat: M(0xe8e6dc, 0.6) }));
  // üst güverte korkulukları
  for (const sd of [-1, 1]) {
    const pts = []; for (let i = 0; i <= 10; i++) pts.push([sd * 1.85, dY + 3.9, -5 + i * 1.0]);
    det.add(rails(pts, { mat: M(0xe8e6dc, 0.6), h: 0.6, every: 2 }));
  }
  // ---- can simitleri + bayrak + ışık
  for (const z of [-5, -1, 3]) for (const sd of [-1, 1]) { const lb = mtorus(0.2, 0.06, M(0xe9e3d2, 0.6), sd * (H.hw(z) + 0.02), dY + 1.2, z, 16); lb.rotation.y = Math.PI / 2; g.add(lb); }
  g.add(mast(0, dY + 2.2, -9.5, 3.2, steel, 0.05, 0.07));
  const fl = makeFlag(1.4, 0.9, FLAG_TR); fl.position.set(0, dY + 3.8, -9.5); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe2b0, 0, 42, 2); lamp.position.set(0, dY + 4.4, 1.5); g.add(lamp); lights.push(lamp);
  det.add(msph(0.13, NAV_RED, H.hw(L * 0.36), dY + 0.7, L * 0.36), msph(0.13, NAV_GREEN, -H.hw(L * 0.36), dY + 0.7, L * 0.36));
  addDetails(g, det);
  return model('Buharlı Vapur', g, L, B, dY, { maxSpeed: 16, turn: 0.38, minF: 1, minThr: -0.3,
    flags, lights, lampI: 26, smoke: new THREE.Vector3(0, dY + 7.0, -1.2), hullBase: 145, accel: 0.8, baseProps: wheels });
}

/* 8) YARIŞ TEKNESİ — belirgin sportif kokpit, kavisli motor kapağı, kırmızı şeritler */
function buildSpeedboat() {
  const L = 11, B = 2.9;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 1.5, top: 0.75, bowP: 1.35, sternTaper: 0.33, sternExp: 2.1,
    sheerBow: 0.34, sheerStern: 0.06, sheerExp: 3.4, keelRise: 0.72, chine: 0.85, bilge: 0.45, flare: 0.16,
    bowRake: 0.5, cBot: 0x101a26, cTop: 0xf2f4f6, cTrim: 0xd42a24, cTransom: 0xf2f4f6, deckColor: 0xcfd5da });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf7f9fb, 0.3), red = M(0xd42a24, 0.32), dark = M(0x1c242c, 0.5), chrome = STEEL, seatM = M(0x2a3a48, 0.6), coam = M(0x3c4750, 0.55);
  // ---- kavisli motor kapağı (alçak) + havalandırma + kırmızı kuşak
  const hatch = new THREE.Mesh(new THREE.CapsuleGeometry(0.52, 2.1, 6, 12), WC);
  hatch.rotation.z = Math.PI / 2; hatch.scale.set(1, 0.6, 1); hatch.position.set(0, dY + 0.26, -2.5); g.add(hatch);
  det.add(mbox(1.55, 0.06, 2.2, red, 0, dY + 0.5, -2.5));
  for (let i = 0; i < 4; i++) det.add(mbox(1.15, 0.03, 0.07, dark, 0, dY + 0.46, -3.3 + i * 0.5));
  // ---- kokpit: U biçimli koaming + döşeme + ön cam + gösterge paneli
  det.add(mbox(2.2, 0.05, 2.8, M(0x2b3540, 0.9), 0, dY + 0.03, -0.4));
  for (const sd of [-1, 1]) det.add(mbox(0.12, 0.38, 2.6, coam, sd * 1.02, dY + 0.2, -0.4));
  det.add(mbox(2.05, 0.36, 0.12, coam, 0, dY + 0.19, -1.7));
  const dws = winStrip(1.75, 0.42, 0.06, GLASS_LIGHT, 0, dY + 0.62, 0.92); dws.rotation.x = -0.55; g.add(dws);
  for (const sd of [-1, 1]) { const sw = winStrip(0.06, 0.4, 1.0, GLASS_LIGHT, sd * 0.92, dY + 0.55, 0.42); sw.rotation.z = sd * 0.28; sw.rotation.y = -sd * 0.5; g.add(sw); }
  det.add(mbox(1.85, 0.16, 0.4, dark, 0, dY + 0.5, 0.72));
  det.add(mtorus(0.17, 0.028, dark, -0.42, dY + 0.62, 0.42, 16).rotateX(-0.45));
  det.add(mcyl(0.035, 0.035, 0.4, chrome, -0.42, dY + 0.5, 0.55, 8));
  // ---- koltuklar (baş dayamalı)
  for (const sd of [-1, 1]) {
    det.add(mbox(0.5, 0.13, 0.5, seatM, sd * 0.44, dY + 0.3, -0.3));
    det.add(mbox(0.5, 0.52, 0.12, seatM, sd * 0.44, dY + 0.58, -0.58));
    det.add(mbox(0.34, 0.12, 0.1, seatM, sd * 0.44, dY + 0.88, -0.58));
  }
  // ---- kıç: ikiz egzoz + trim tabanları + yarış kanadı
  for (const sd of [-1, 1]) { det.add(zcyl(0.07, 0.32, chrome, sd * 0.3, dY + 0.16, -L * 0.45, 8)); det.add(mbox(0.3, 0.03, 0.6, STEEL_D, sd * 0.35, dY - 0.08, -L * 0.44)); }
  const fin = mbox(1.9, 0.04, 0.32, dark, 0, dY + 0.66, -L * 0.45); fin.rotation.x = -0.3; g.add(fin);
  // ---- baş: krom tutunma borusu + babalar + çapa
  det.add(sideRails(H, { n: 10, z0: L * 0.06, z1: L * 0.44, dy: 0.4, h: 0.4, r: 0.022, every: 2, mat: chrome }));
  det.add(bollard(0.82, dY + 0.02, -L * 0.30, chrome), bollard(-0.82, dY + 0.02, -L * 0.30, chrome));
  det.add(anchorGrp(0, dY - 0.02, L * 0.46, chrome));
  // ---- borda sürtme kuşağı + çift kırmızı şerit + radar + bayrak
  for (const sd of [-1, 1]) {
    const pts = []; for (let i = 0; i <= 8; i++) { const z = -L * 0.46 + i / 8 * L * 0.9; pts.push([sd * (H.wAt(z) + 0.02), dY - 0.12, z]); }
    det.add(mtube(pts, 0.035, dark, 4));
    det.add(mbox(0.02, 0.05, 4.6, red, sd * (B * 0.49), dY - 0.24, -0.4));
    det.add(mbox(0.02, 0.03, 4.6, red, sd * (B * 0.49), dY - 0.33, -0.4));
  }
  const radar = radarUnit(0.45); radar.position.set(0, dY + 0.52, -3.5); g.add(radar);
  const fl = makeFlag(0.9, 0.55, (x, w, h) => { x.fillStyle = '#d42a24'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '26px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('★', w / 2, h / 2 + 1); });
  fl.position.set(0, dY + 1.0, -L * 0.47); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xfff0c0, 0, 22, 2); lamp.position.set(0, dY + 0.6, -1.6); g.add(lamp); lights.push(lamp);
  det.add(msph(0.08, NAV_RED, H.hw(L * 0.3), dY + 0.34, L * 0.3), msph(0.08, NAV_GREEN, -H.hw(L * 0.3), dY + 0.34, L * 0.3));
  addDetails(g, det);
  return model('Yarış Teknesi', g, L, B, dY, { maxSpeed: 30, turn: 0.95, minF: 1, minThr: -0.3,
    flags, lights, lampI: 12, smoke: new THREE.Vector3(0, dY + 0.5, -L * 0.46), radar, hullBase: 70, accel: 1.5 });
}

/* 9) YELKENLİ FIRKATEYN — üç direkli büyük yelkenli savaş gemisi, çift top sırası */
function buildFrigate() {
  const L = 28, B = 7.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 4.4, top: 2.2, bowP: 1.7, sternTaper: 0.30, sternExp: 1.5,
    sheerBow: 1.0, sheerStern: 1.1, sheerExp: 2.4, keelRise: 0.55, chine: 0.15, bilge: 0.9,
    bowRake: 1.6, cBot: 0x4a1a10, cTop: 0x2c4a6e, cTrim: 0xe8dcb8, cTransom: 0x5a3a1e, deckColor: 0xb08a52 });
  const dY = H.deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const gGold = M(0xc9a24a, 0.35, 0.6), gDark = M(0x33240f, 0.85), gIron = M(0x1a1a1a, 0.45, 0.7);
  // ---- baş bodoslama + gojen
  const fig = mcone(0.3, 1.0, gGold, 0, dY + 0.3, L / 2 + 0.4, 8); fig.rotation.x = Math.PI / 2; g.add(fig);
  const bs = mcyl(0.11, 0.19, 6.4, gDark, 0, dY + 1.3, L / 2 + 2.4, 8); bs.rotation.x = 1.2; g.add(bs);
  const fs = makeSail((u, v) => [u * 3.2 * (1 - v), v * 6.0], 0xf6f2e6, 3.2, 'fa', 8, 10);
  fs.position.set(0, dY + 1.5, L / 2 + 3.6); fs.rotation.y = Math.PI / 2; fs.scale.set(1, 0.55, 1); fs.userData.fixedScale = true; g.add(fs); sails.push(fs);
  // ---- kıç galeri (yüksek, altın süslemeli, pencereli)
  g.add(mbox(5.6, 2.0, 4.4, WOOD_D, 0, dY + 1.0, -L / 2 + 2.6));
  g.add(mbox(5.8, 0.16, 4.6, WOOD, 0, dY + 2.02, -L / 2 + 2.6));
  for (const y of [0.55, 1.45]) g.add(mbox(5.7, 0.12, 4.5, gGold, 0, dY + y, -L / 2 + 2.6));
  for (let i = 0; i < 6; i++) det.add(winStrip(0.5, 0.5, 0.05, WINDOW, -2 + i * 0.8, dY + 1.0, -L / 2 + 0.38));
  for (const sd of [-1, 1]) g.add(mbox(0.14, 2.0, 4.4, gGold, sd * 2.83, dY + 1.0, -L / 2 + 2.6));
  // ---- baş kasara
  g.add(mbox(3.4, 1.0, 3.6, WOOD_D, 0, dY + 0.5, L * 0.36));
  det.add(mbox(3.5, 0.12, 3.7, WOOD, 0, dY + 1.0, L * 0.36));
  // ---- iki sıra top (üst ve alt batarya)
  for (let row = 0; row < 2; row++) for (let i = 0; i < 9; i++) {
    const z = -8 + i * 1.9; for (const sd of [-1, 1]) {
      const x = sd * (H.wAt(z) - 0.3), y = dY + (row ? 1.45 : 0.45);
      det.add(mcyl(0.12, 0.16, 1.0, gIron, x, y, z, 8).rotateZ(Math.PI / 2));
      det.add(mbox(0.42, 0.24, 0.5, gDark, sd * (H.wAt(z) - 0.62), y - 0.16, z));
    }
  }
  // ---- üç direk + kare yelken takımı
  const masts = [
    { z: 8.5, h: 12.5, y0: dY + 0.6, yards: [[5.4, 5.0, 3.6], [9.2, 3.8, 3.0]] },
    { z: 1.0, h: 17.5, y0: dY, yards: [[6.6, 6.4, 4.4], [11.0, 5.2, 3.6], [14.6, 4.0, 2.8]] },
    { z: -7.0, h: 13.5, y0: dY + 2.0, yards: [[6.0, 4.8, 3.4], [10.0, 3.6, 2.6]] }
  ];
  masts.forEach(ms => {
    g.add(mcyl(0.14, 0.24, ms.h, WOOD_D, 0, ms.y0 + ms.h / 2, ms.z, 10));
    ms.yards.forEach(([yy, w, h]) => {
      det.add(hcyl(0.07, w + 0.9, gDark, 0, dY + yy, ms.z + 0.1, 6));
      const s = makeSail((u, v) => [(u - 0.5) * w, -(1 - v) * h], 0xf4efe0, w, 'sq');
      s.position.set(0, dY + yy - h / 2, ms.z + 0.18); g.add(s); sails.push(s);
    });
  });
  // ---- halatlar (bowsprit + direkler arası)
  det.add(rig([0, dY + 18, 1.0], [0, dY + 1.8, L / 2 + 4.6]));
  det.add(rig([0, dY + 18, 1.0], [0, dY + 3.6, -L / 2 + 0.6]));
  det.add(rig([0, dY + 13, 8.5], [0, dY + 1.8, L / 2 + 4.2]));
  det.add(rig([0, dY + 13, -7.0], [0, dY + 3.6, -L / 2 + 0.6]));
  for (const sd of [-1, 1]) {
    det.add(rig([0, dY + 18, 1.0], [sd * (H.wAt(1) - 0.2), dY + 0.6, 1.2]));
    det.add(rig([0, dY + 13, 8.5], [sd * (H.wAt(8.5) - 0.2), dY + 1.2, 8.5]));
    det.add(rig([0, dY + 13, -7.0], [sd * (H.wAt(-7) - 0.2), dY + 1.6, -7]));
  }
  // ---- fileli korkuluklar (hammock netting)
  det.add(sideRails(H, { n: 20, z0: -L * 0.44, z1: L * 0.30, dy: 0.72, h: 0.7, every: 3, mat: M(0x9aa2aa, 0.6) }));
  // ---- bayraklar + ışıklar
  const fl = makeFlag(2.4, 1.4, FLAG_TR); fl.position.set(0, dY + 17.2, 1.0); g.add(fl); flags.push(fl);
  const fl2 = makeFlag(1.6, 0.95, FLAG_STRIPE('#16233c', '#e8dcb8')); fl2.position.set(0, dY + 12.4, 8.5); g.add(fl2); flags.push(fl2);
  const lamp = new THREE.PointLight(0xffd9a0, 0, 44, 2); lamp.position.set(0, dY + 3.2, -L / 2 + 2.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.13, NAV_RED, H.hw(L * 0.3), dY + 1.0, L * 0.3), msph(0.13, NAV_GREEN, -H.hw(L * 0.3), dY + 1.0, L * 0.3));
  det.add(windlass(0, dY + 0.05, L * 0.30));
  addDetails(g, det);
  return model('Yelkenli Firkateyn', g, L, B, dY, { kind: 'sail', maxSpeed: 20, turn: 0.32, minF: 0.1, up0: 0.4, up1: 1.7, heel: 0.3,
    minThr: 0, sails, flags, lights, lampI: 32, hullBase: 155, accel: 0.85 });
}

/* 10) HÜCUMBOT — keskin dalga-yaran pruva, kompakt köprü, baş top + kıç lançer */
function buildPatrolBoat() {
  const L = 14, B = 3.6;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 1.9, top: 1.0, bowP: 1.35, sternTaper: 0.28, sternExp: 2.4,
    sheerBow: 0.62, sheerStern: 0.14, sheerExp: 3.2, keelRise: 0.72, chine: 0.88, bilge: 0.45, flare: 0.14,
    bowRake: 0.75, cBot: 0x12171f, cTop: 0x99a4ad, cTrim: 0xff6a1a, cTransom: 0x2a323a, deckColor: 0x78837f });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const grey = M(0x8d99a6, 0.45, 0.4), dark = M(0x1c2630, 0.5, 0.3), orange = M(0xff6a1a, 0.5);
  // ---- kompakt köprü (eğimli cam) + kanatlar
  g.add(mbox(2.3, 0.9, 3.6, grey, 0, dY + 0.45, -0.9));
  g.add(mbox(2.5, 0.1, 3.8, dark, 0, dY + 0.94, -0.9));
  const ws = winStrip(2.1, 0.55, 0.07, WINDOW_COOL, 0, dY + 0.72, 0.92); ws.rotation.x = -0.45; g.add(ws);
  for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.45, 2.6, WINDOW_COOL, sd * 1.18, dY + 0.65, -0.9));
  // ---- baş top kulesi + kıç füze lançeri
  g.add(turret(0, dY + 0.03, L * 0.30, 0.75, grey, 0));
  g.add(missileBox(0, dY + 0.32, -L * 0.28, 2, 2, dark, 0));
  // ---- direk: radar + anten + düdük
  g.add(mcyl(0.05, 0.08, 3.2, STEEL_D, 0, dY + 2.0, -1.4, 8));
  const radar = radarUnit(0.8); radar.position.set(0, dY + 3.7, -1.4); g.add(radar);
  det.add(mcyl(0.015, 0.015, 1.3, STEEL_D, -0.4, dY + 4.5, -1.4, 4), mcyl(0.015, 0.015, 1.0, STEEL_D, 0.4, dY + 4.3, -1.4, 4));
  // ---- ikiz egzoz + dümen + RIB (kıç)
  for (const sd of [-1, 1]) det.add(zcyl(0.1, 0.4, BLACK, sd * 0.5, dY - 0.05, -L * 0.46, 8));
  const rib = lifeboat(0, dY + 0.2, -L * 0.38, 2.6, M(0x2a323a, 0.6)); g.add(rib);
  det.add(mbox(1.2, 0.35, 2.9, dark, 0, dY + 0.14, -L * 0.38));
  // ---- turuncu şerit + korkuluklar + babalar
  for (const sd of [-1, 1]) det.add(mbox(0.03, 0.12, 6.4, orange, sd * (B * 0.5), dY - 0.1, 0.2));
  det.add(sideRails(H, { n: 12, z0: -L * 0.30, z1: L * 0.24, dy: 0.55, h: 0.55, r: 0.024, every: 2, mat: STEEL_D }));
  det.add(bollard(0.9, dY, L * 0.30, STEEL_D), bollard(-0.9, dY, L * 0.30, STEEL_D));
  det.add(windlass(0, dY + 0.02, L * 0.42, STEEL_D));
  const fl = makeFlag(0.9, 0.55, FLAG_STRIPE('#1f2a33', '#ff6a1a')); fl.position.set(0, dY + 3.0, -1.4); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe6b0, 0, 30, 2); lamp.position.set(0, dY + 1.1, -0.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.09, NAV_RED, H.hw(L * 0.3), dY + 0.42, L * 0.3), msph(0.09, NAV_GREEN, -H.hw(L * 0.3), dY + 0.42, L * 0.3));
  addDetails(g, det);
  return model('Hücumbot', g, L, B, dY, { maxSpeed: 32, turn: 0.9, minF: 1, minThr: -0.32,
    flags, lights, lampI: 16, smoke: new THREE.Vector3(0, dY + 0.35, -L * 0.46), radar, hullBase: 80, accel: 1.45 });
}

/* 11) SÜRAT KATAMARANI — iki planlama gövdesi, geniş sportif platform, çift motor */
function buildSpeedCatamaran() {
  const L = 15, B = 5.6, HALF = 1.55;
  const g = new THREE.Group();
  const hullOpt = { L, B: 2.2, D: 1.5, top: 0.8, bowP: 1.3, sternTaper: 0.38, sternExp: 2.1,
    sheerBow: 0.46, sheerStern: 0.08, sheerExp: 3.4, keelRise: 0.75, chine: 0.9, bilge: 0.42, flare: 0.12, bowRake: 0.6,
    cBot: 0x0f1620, cTop: 0xe8edf2, cTrim: 0x16d0ff, cTransom: 0x0f1620, deckColor: 0x2b3540 };
  const Hs = [hullAt(g, hullOpt, -HALF), hullAt(g, hullOpt, HALF)];
  const dY = Hs[0].deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf4f7fa, 0.35), dark = M(0x1c242c, 0.5), cyan = M(0x16d0ff, 0.35), steel = STEEL;
  // ---- bağlantı platformu (geniş) + sportif köprü
  g.add(mbox(3.5, 0.18, 10.0, WC, 0, dY + 0.09, -0.4));
  g.add(mbox(3.6, 0.06, 9.8, cyan, 0, dY + 0.2, -0.4));
  g.add(mbox(2.7, 0.85, 4.4, WC, 0, dY + 0.55, -1.2));
  g.add(mbox(2.8, 0.1, 4.5, dark, 0, dY + 1.0, -1.2));
  const ws = winStrip(2.5, 0.6, 0.07, GLASS_LIGHT, 0, dY + 0.8, 1.0); ws.rotation.x = -0.5; g.add(ws);
  for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.5, 3.2, GLASS, sd * 1.36, dY + 0.65, -1.2));
  // ---- kıç güneşlenme minderleri + arka kemer (spoiler)
  for (const sd of [-1, 1]) det.add(mbox(0.85, 0.16, 2.0, M(0xdfe6ec, 0.7), sd * 0.75, dY + 0.28, -4.2));
  const arch = mtube([[-1.5, dY + 1.1, -5.2], [0, dY + 1.4, -5.4], [1.5, dY + 1.1, -5.2]], 0.05, steel, 6); g.add(arch);
  // ---- çift dıştan motor + pervane
  const props = [];
  for (const sd of [-1, 1]) {
    g.add(mbox(0.42, 0.6, 0.5, dark, sd * HALF, dY + 0.1, -L / 2 + 0.2));
    g.add(mcyl(0.08, 0.1, 0.9, steel, sd * HALF, dY - 0.45, -L / 2 + 0.15, 8));
    const pr = propUnit(0.24, 3); pr.position.set(sd * HALF, dY - 0.9, -L / 2 + 0.05); g.add(pr); props.push(pr);
  }
  // ---- iki gövde korkuluğu + babalar + ırgat
  Hs.forEach(H => { for (const sd of [-1, 1]) H.grp.add(rails(gunwale(H, { side: sd, n: 8, z0: L * 0.02, z1: L * 0.46, dy: 0.4, r: 0.02 }), { mat: steel, h: 0.4, every: 2 })); });
  det.add(bollard(1.4, dY + 0.2, -L * 0.36, steel), bollard(-1.4, dY + 0.2, -L * 0.36, steel));
  det.add(windlass(0, dY + 0.2, L * 0.32, steel));
  const fl = makeFlag(0.9, 0.55, FLAG_STRIPE('#0e1a24', '#16d0ff')); fl.position.set(0, dY + 1.5, -5.3); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xdff2ff, 0, 28, 2); lamp.position.set(0, dY + 0.7, -1.2); g.add(lamp); lights.push(lamp);
  det.add(msph(0.08, NAV_RED, HALF + 0.7, dY + 0.5, L * 0.4), msph(0.08, NAV_GREEN, -HALF - 0.7, dY + 0.5, L * 0.4));
  addDetails(g, det);
  return model('Sürat Katamaranı', g, L, B, dY, { maxSpeed: 34, turn: 0.7, minF: 1, minThr: -0.32,
    flags, lights, lampI: 14, smoke: new THREE.Vector3(0, dY + 0.2, -L * 0.46), hullBase: 85, accel: 1.4, baseProps: props });
}

/* 12) KONTEYNER GEMİSİ — çok uzun gövde, renkli konteyner blokları, yüksek kıç köprü */
function buildContainerShip() {
  const L = 30, B = 8.0;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 4.2, top: 2.6, bowP: 3.0, sternTaper: 0.16, sternExp: 3.2,
    sheerBow: 0.75, sheerStern: 0.1, sheerExp: 2.6, keelRise: 0.55, chine: 0.5, bilge: 0.58, flare: 0.05,
    bowRake: 0.6, cBot: 0x5a1210, cTop: 0x22384f, cTrim: 0xdfe6ec, cTransom: 0x16283a, deckColor: 0x3a4650 });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xeef2f4, 0.5), grey = M(0x6b747c, 0.6), steel = STEEL_D;
  // ---- kıç süper yapı (5 katman) + köprü kanatları
  g.add(mbox(6.4, 3.6, 4.4, WC, 0, dY + 1.8, -L * 0.35));
  g.add(mbox(6.6, 0.18, 4.6, grey, 0, dY + 3.65, -L * 0.35));
  g.add(mbox(5.2, 1.6, 3.4, WC, 0, dY + 4.55, -L * 0.36));
  g.add(mbox(8.4, 0.18, 1.9, grey, 0, dY + 5.42, -L * 0.34));               // geniş köprü kanatları
  g.add(mbox(4.0, 1.0, 2.6, WC, 0, dY + 6.0, -L * 0.37));
  for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.5, 0.85, WINDOW, sd * 3.21, dY + 1.1 + (i % 3) * 0.9, -L * 0.35 - 1.3 + i * 0.66));
  det.add(winStrip(4.4, 0.6, 0.06, WINDOW_COOL, 0, dY + 4.7, -L * 0.36 + 1.72));
  det.add(winStrip(3.4, 0.5, 0.06, WINDOW_COOL, 0, dY + 6.1, -L * 0.37 + 1.32));
  // ---- baca (yüksek) + radar + can salları
  g.add(funnel(0, dY + 6.0, -L * 0.42, 1.0, 0.8, 4.2, WC, 0x16a085, BLACK));
  g.add(mast(0, dY + 6.5, -L * 0.31, 6.5, grey, 0.09, 0.15));
  const radar = radarUnit(1.15); radar.position.set(0, dY + 12.4, -L * 0.31); g.add(radar);
  for (const sd of [-1, 1]) { g.add(lifeboat(sd * 3.0, dY + 3.9, -L * 0.30, 2.8, M(0xff8c1a, 0.6))); det.add(davit(sd * 3.0, dY + 3.85, -L * 0.31, 1.0, steel, sd)); }
  // ---- renkli konteyner blokları (5 sıra, kademeli istif)
  const bayZ = [8.4, 4.6, 0.8, -3.0, -6.8];
  bayZ.forEach((z, bi) => {
    det.add(mbox(6.6, 0.16, 3.7, grey, 0, dY + 0.08, z));                   // lashing platformu
    const cols = 5, rows = 3, hgt = 2 + (bi % 2);
    containers(det, -(cols - 1) * 1.22 / 2, dY + 0.18, z - (rows - 1) * 2.56 / 2, cols, rows, hgt);
  });
  // ---- baş kasara + ambar + baş direk + demir ırgatı
  g.add(mbox(5.6, 0.6, 3.6, WC, 0, dY + 0.3, L * 0.40));
  det.add(windlass(0, dY + 0.62, L * 0.44, steel), anchorGrp(2.6, dY + 0.5, L * 0.46), anchorGrp(-2.6, dY + 0.5, L * 0.46));
  g.add(mast(0, dY + 0.6, L * 0.36, 5.6, grey, 0.08, 0.14));
  // ---- korkuluk + aydınlatma direkleri
  det.add(sideRails(H, { n: 18, z0: -L * 0.30, z1: L * 0.40, dy: 0.68, h: 0.68, every: 3 }));
  for (const z of [7, 2, -3]) for (const sd of [-1, 1]) det.add(mcyl(0.05, 0.06, 4.2, steel, sd * (B * 0.44), dY + 2.1, z, 6));
  const fl = makeFlag(1.4, 0.9, FLAG_STRIPE('#22384f', '#dfe6ec')); fl.position.set(0, dY + 7.2, L * 0.36); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe8c0, 0, 46, 2); lamp.position.set(0, dY + 4, -L * 0.2); g.add(lamp); lights.push(lamp);
  det.add(msph(0.14, NAV_RED, H.hw(L * 0.34), dY + 1.1, L * 0.34), msph(0.14, NAV_GREEN, -H.hw(L * 0.34), dY + 1.1, L * 0.34));
  addDetails(g, det);
  return model('Konteyner Gemisi', g, L, B, dY, { maxSpeed: 16, turn: 0.28, minF: 1, minThr: -0.35,
    flags, lights, lampI: 28, smoke: new THREE.Vector3(0, dY + 10.2, -L * 0.42), radar, hullBase: 210, accel: 0.6 });
}

/* 13) PETROL TANKERİ — düz yük güvertesi, yuvarlak tank kapakları, boru hatları */
function buildOilTanker() {
  const L = 32, B = 8.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 4.4, top: 2.6, bowP: 2.7, sternTaper: 0.14, sternExp: 3.0,
    sheerBow: 0.6, sheerStern: 0.22, sheerExp: 2.6, keelRise: 0.55, chine: 0.55, bilge: 0.55, flare: 0.04,
    bowRake: 0.5, cBot: 0x5a1212, cTop: 0x242c33, cTrim: 0xd9a01a, cTransom: 0xd9a01a, deckColor: 0x6d757c });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xece6d6, 0.5), grey = M(0x6b747c, 0.6), steel = STEEL_D, pipeM = withTexture(M(0x8f9aa2, 0.4, 0.7), 'metal', 2, 2);
  const red = M(0xb3201b, 0.5), orange = M(0xff8c1a, 0.6);
  const zS = -L * 0.35;
  // ---- kıç süper yapı (kademeli) + köprü kanatları
  g.add(mbox(6.2, 2.8, 4.6, WC, 0, dY + 1.4, zS));
  g.add(mbox(6.4, 0.18, 4.8, grey, 0, dY + 2.9, zS));
  g.add(mbox(5.0, 1.6, 3.4, WC, 0, dY + 3.75, zS - 0.3));
  g.add(mbox(7.6, 0.18, 1.9, grey, 0, dY + 4.62, zS + 0.2));
  for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.5, 0.8, WINDOW, sd * 3.11, dY + 1.3 + (i % 3) * 0.8, zS - 1.4 + i * 0.9));
  det.add(winStrip(4.2, 0.55, 0.06, WINDOW_COOL, 0, dY + 3.9, zS + 1.42));
  // ---- baca + radar + can salları
  g.add(funnel(0, dY + 5.6, zS - 1.6, 0.95, 0.78, 3.6, WC, 0xd9a01a, BLACK));
  g.add(mast(0, dY + 5.8, zS + 0.8, 5.4, grey, 0.08, 0.14));
  const radar = radarUnit(1.05); radar.position.set(0, dY + 10.9, zS + 0.8); g.add(radar);
  for (const sd of [-1, 1]) { g.add(lifeboat(sd * 2.4, dY + 2.2, zS - 1.2, 2.4, orange)); det.add(davit(sd * 2.4, dY + 2.15, zS - 1.9, 0.9, steel, sd)); }
  // ---- ana güverte: yuvarlak tank kapakları
  const hatZ = [-6.5, -2.5, 1.5, 5.5, 9.5];
  hatZ.forEach(z => {
    det.add(mbox(5.4, 0.26, 3.6, grey, 0, dY + 0.13, z));
    det.add(mcyl(1.55, 1.78, 0.78, WC, 0, dY + 0.66, z, 20));
    det.add(mcyl(0.18, 0.18, 0.7, steel, 0, dY + 1.12, z, 10));
    det.add(mtorus(1.2, 0.08, red, 0, dY + 1.05, z, 22).rotateX(Math.PI / 2));
  });
  // ---- manifold boru hattı (iki hat) + vana çarkları
  for (const x of [-1.7, 1.7]) det.add(zcyl(0.19, L * 0.46, pipeM, x, dY + 0.82, 1.5, 10));
  hatZ.forEach(z => {
    det.add(hcyl(0.11, 3.4, pipeM, 0, dY + 0.82, z, 8));
    for (const x of [-1.7, 1.7]) { const wheel = mtorus(0.24, 0.06, red, x, dY + 1.12, z, 16); wheel.rotation.x = Math.PI / 2; det.add(wheel); }
  });
  // ---- yürüyüş yolu (catwalk) + korkulukları
  det.add(mbox(1.0, 0.08, 17.0, steel, 0, dY + 1.1, 1.5));
  for (const x of [-0.6, 0.6]) det.add(mbox(0.05, 0.6, 17.0, steel, x, dY + 1.4, 1.5));
  for (let k = 0; k < 7; k++) for (const x of [-0.6, 0.6]) det.add(mbox(0.06, 0.7, 0.06, steel, x, dY + 1.35, -6.5 + k * 2.7));
  // ---- baş kasara + dalgakıran + ırgat
  g.add(mbox(6.2, 0.55, 4.0, WC, 0, dY + 0.28, L * 0.40));
  const bw = mbox(5.8, 0.9, 0.3, steel, 0, dY + 0.6, L * 0.31); bw.rotation.x = -0.5; g.add(bw);
  det.add(windlass(0, dY + 0.58, L * 0.45, steel), anchorGrp(2.7, dY + 0.5, L * 0.47), anchorGrp(-2.7, dY + 0.5, L * 0.47));
  det.add(sideRails(H, { n: 16, z0: -L * 0.30, z1: L * 0.34, dy: 0.66, h: 0.66, every: 3 }));
  const fl = makeFlag(1.3, 0.85, FLAG_STRIPE('#242c33', '#d9a01a')); fl.position.set(0, dY + 6.6, L * 0.32); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe8c0, 0, 48, 2); lamp.position.set(0, dY + 4, -4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.15, NAV_RED, H.hw(L * 0.36), dY + 1.0, L * 0.36), msph(0.15, NAV_GREEN, -H.hw(L * 0.36), dY + 1.0, L * 0.36));
  addDetails(g, det);
  return model('Petrol Tankeri', g, L, B, dY, { maxSpeed: 14, turn: 0.24, minF: 1, minThr: -0.35,
    flags, lights, lampI: 30, smoke: new THREE.Vector3(0, dY + 9.4, zS - 1.6), radar, hullBase: 240, accel: 0.5 });
}

/* 14) YOLCU FERİBOTU — geniş gövde, araç güvertesi, çok katlı yolcu salonu */
function buildFerry() {
  const L = 24, B = 6.6;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.0, top: 1.9, bowP: 2.8, sternTaper: 0.1, sternExp: 3.4,
    sheerBow: 0.45, sheerStern: 0.4, sheerExp: 2.6, keelRise: 0.5, chine: 0.4, bilge: 0.62, flare: 0.06,
    bowRake: 0.4, cBot: 0x1a2430, cTop: 0xf2f4f6, cTrim: 0x1f6fd0, cTransom: 0xf2f4f6, deckColor: 0x59636b });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf2f5f8, 0.5), grey = M(0x6b747c, 0.6), blue = M(0x1f6fd0, 0.5), orange = M(0xff8c1a, 0.6);
  // ---- araç güvertesi yan duvarları + karanlık açıklıklar
  for (const sd of [-1, 1]) {
    det.add(mbox(0.14, 1.15, L * 0.66, WC, sd * (B * 0.47), dY + 0.58, 0));
    det.add(mbox(0.05, 0.72, L * 0.58, M(0x0a1018, 0.5), sd * (B * 0.485), dY + 0.62, 0));
  }
  // ---- yolcu salonu (2 kat) — büyük camlar
  g.add(mbox(5.0, 1.9, 12.0, WC, 0, dY + 1.9, -1.4));
  g.add(mbox(5.2, 0.16, 12.3, grey, 0, dY + 2.9, -1.4));
  for (let i = 0; i < 10; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.8, 0.95, GLASS_LIGHT, sd * 2.52, dY + 1.95, -6.8 + i * 1.2));
  g.add(mbox(4.2, 1.3, 8.6, WC, 0, dY + 3.6, -2.0));
  g.add(mbox(4.4, 0.14, 8.8, grey, 0, dY + 4.28, -2.0));
  for (let i = 0; i < 8; i++) for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.5, 0.8, WINDOW, sd * 2.11, dY + 3.62, -6.0 + i * 1.05));
  // ---- köprü (baş) + kanatlar + vizör
  g.add(mbox(3.8, 1.3, 3.2, WC, 0, dY + 4.4, 3.8));
  g.add(mbox(5.8, 0.16, 1.8, grey, 0, dY + 5.1, 3.6));
  det.add(winStrip(3.2, 0.6, 0.06, WINDOW_COOL, 0, dY + 4.55, 5.42));
  const visor = mbox(3.9, 1.3, 0.32, grey, 0, dY + 0.85, L * 0.47); visor.rotation.x = -0.35; g.add(visor);
  // ---- iki baca + radar
  for (const x of [-2.0, 2.0]) g.add(funnel(x, dY + 4.0, -5.2, 0.55, 0.45, 2.6, M(0x1a3a6b, 0.5), 0xffffff, BLACK));
  const radar = radarUnit(1.0); radar.position.set(0, dY + 5.3, 3.8); g.add(radar);
  // ---- filikalar/can salları + rampalar
  for (const sd of [-1, 1]) {
    g.add(lifeboat(sd * 2.5, dY + 3.15, -2.6, 2.6, orange));
    det.add(davit(sd * 2.5, dY + 3.1, -3.5, 0.9, STEEL_D, sd));
  }
  for (const z of [L * 0.46, -L * 0.46]) { const rp = mbox(3.2, 0.3, 2.4, grey, 0, dY + 0.18, z); rp.rotation.x = z > 0 ? -0.12 : 0.12; g.add(rp); }
  // ---- korkuluklar + babalar + yolcu bankları (üst güverte)
  det.add(sideRails(H, { n: 18, z0: -L * 0.44, z1: L * 0.42, dy: 0.66, h: 0.66, every: 3 }));
  det.add(bollard(2.4, dY, L * 0.36), bollard(-2.4, dY, L * 0.36), bollard(2.4, dY, -L * 0.40), bollard(-2.4, dY, -L * 0.40));
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) det.add(mbox(0.5, 0.35, 1.4, blue, sd * 1.2, dY + 0.3, 0.5 + i * 2.0));
  const fl = makeFlag(1.3, 0.85, FLAG_STRIPE('#1f6fd0', '#ffffff')); fl.position.set(0, dY + 5.7, -5.2); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe8c0, 0, 44, 2); lamp.position.set(0, dY + 3, 1); g.add(lamp); lights.push(lamp);
  det.add(msph(0.13, NAV_RED, H.hw(L * 0.40), dY + 0.9, L * 0.40), msph(0.13, NAV_GREEN, -H.hw(L * 0.40), dY + 0.9, L * 0.40));
  addDetails(g, det);
  return model('Yolcu Feribotu', g, L, B, dY, { maxSpeed: 20, turn: 0.4, minF: 1, minThr: -0.35,
    flags, lights, lampI: 26, smoke: new THREE.Vector3(0, dY + 6.4, -5.2), radar, hullBase: 175, accel: 0.7 });
}

/* 15) TROL TEKNESİ — baş köşk, kıç A-gantri, ağ makarası ve endüstriyel güverte */
function buildTrawler() {
  const L = 18, B = 5.0;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 2.6, top: 1.4, bowP: 2.0, sternTaper: 0.14, sternExp: 3.2,
    sheerBow: 0.55, sheerStern: 0.5, sheerExp: 2.6, keelRise: 0.5, chine: 0.5, bilge: 0.6, flare: 0.06,
    bowRake: 0.4, cBot: 0x12332e, cTop: 0x2e6b5a, cTrim: 0xdad2be, cTransom: 0x1d4c42, deckColor: 0x8a6a3c });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xece7da, 0.5), teal = M(0x2e6b5a, 0.55), steel = STEEL_D, dark = M(0x20262c, 0.6);
  // ---- yüksek baş köşk (2 kat) + geniş camlar
  g.add(mbox(3.2, 1.7, 3.6, WC, 0, dY + 0.85, L * 0.16));
  g.add(mbox(3.4, 0.16, 3.8, teal, 0, dY + 1.78, L * 0.16));
  g.add(mbox(2.7, 1.1, 2.4, WC, 0, dY + 2.3, L * 0.14));
  g.add(mbox(2.9, 0.14, 2.6, teal, 0, dY + 2.9, L * 0.14));
  det.add(winStrip(2.4, 0.55, 0.06, WINDOW_COOL, 0, dY + 2.4, L * 0.14 + 1.22));
  for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.5, 2.6, WINDOW, sd * 1.62, dY + 1.1, L * 0.16));
  // ---- baca + direk + projektör
  g.add(funnel(0.9, dY + 2.9, -0.4, 0.4, 0.32, 2.0, teal, 0xdad2be, BLACK));
  g.add(mast(0, dY + 3.3, -L * 0.02, 6.0, steel, 0.06, 0.1));
  det.add(mcyl(0.2, 0.14, 0.28, M(0xfff6cc, 0.35), 0, dY + 5.6, -L * 0.02, 10));
  // ---- kıç A-gantri (ağ) — iki eğik bacak + üst bar
  for (const sd of [-1, 1]) {
    const leg = mcyl(0.1, 0.14, 5.2, steel, sd * 1.6, dY + 2.4, -L * 0.36, 10); leg.rotation.x = 0.32; g.add(leg);
    det.add(mtube([[sd * 1.6, dY + 0.2, -L * 0.30], [sd * 1.6, dY + 4.9, -L * 0.42]], 0.06, steel, 5));
  }
  g.add(mbox(3.6, 0.16, 0.16, steel, 0, dY + 4.95, -L * 0.42));
  // ---- ağ makarası (döner) + ırgatlar + balık kasaları
  const drum = drumNet(0, dY + 0.75, -L * 0.24, 0.55, 2.4, steel, M(0x6d7b6a, 0.85), 12); g.add(drum);
  for (const sd of [-1, 1]) { g.add(mbox(0.5, 0.5, 0.6, steel, sd * 1.4, dY + 0.3, -L * 0.16)); g.add(hcyl(0.13, 0.4, BRASS, sd * 1.4, dY + 0.62, -L * 0.16, 8)); }
  for (const x of [-1.2, 1.2]) det.add(mbox(0.8, 0.6, 0.8, M(0x9c6b33, 0.7), x, dY + 0.32, L * 0.02));
  det.add(mbox(3.4, 0.18, 2.4, M(0x1b2a2a, 0.6), 0, dY + 0.09, -L * 0.10));   // ambar kapağı
  // ---- güverte ağı + korkuluklar + can simidi
  const np = netPanel(2.6, 2.0, 0x2b4a3a); np.position.set(0, dY + 0.06, -L * 0.14); det.add(np);
  det.add(sideRails(H, { n: 16, z0: -L * 0.44, z1: L * 0.34, dy: 0.64, h: 0.64, every: 2, mat: steel }));
  const ring = mtorus(0.26, 0.075, M(0xe9e3d2, 0.6), 1.3, dY + 1.4, -1.2, 18); ring.rotation.y = Math.PI / 2; g.add(ring);
  const radar = radarUnit(0.7); radar.position.set(0, dY + 3.0, L * 0.16); g.add(radar);
  const fl = makeFlag(1.1, 0.72, (x, w, h) => { x.fillStyle = '#2e6b5a'; x.fillRect(0, 0, w, h); x.fillStyle = '#eafcff'; x.beginPath(); x.ellipse(w * 0.5, h * 0.55, w * 0.22, h * 0.28, 0, 0, 7); x.fill(); });
  fl.position.set(0, dY + 5.6, -L * 0.02); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe0a8, 0, 30, 2); lamp.position.set(0, dY + 2.2, L * 0.16); g.add(lamp); lights.push(lamp);
  det.add(msph(0.11, NAV_RED, H.hw(L * 0.34), dY + 0.6, L * 0.34), msph(0.11, NAV_GREEN, -H.hw(L * 0.34), dY + 0.6, L * 0.34));
  addDetails(g, det);
  return model('Trol Teknesi', g, L, B, dY, { maxSpeed: 15, turn: 0.55, minF: 1, minThr: -0.3,
    flags, lights, lampI: 20, smoke: new THREE.Vector3(0, dY + 4.9, -0.4), radar, hullBase: 140, accel: 0.85, baseProps: [drum] });
}

/* 16) AHŞAP GULET — uzun zarif ahşap gövde, geniş kıç güverte, iki direk */
function buildGulet() {
  const L = 18, B = 4.6;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 2.5, top: 1.3, bowP: 1.85, sternTaper: 0.10, sternExp: 3.0,
    sheerBow: 0.95, sheerStern: 0.55, sheerExp: 2.4, keelRise: 0.5, chine: 0.2, bilge: 0.85,
    bowRake: 1.1, sternOverhang: 0.2,
    cBot: 0x4a2c14, cTop: 0x8a5a2b, cTrim: 0xd9b877, cTransom: 0x6b4423, deckColor: 0xcaa06a });
  const dY = H.deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const W2 = withTexture(M(0x8a5a2b, 0.7, 0.12), 'plank', 1, 3), Wdark = WOOD_D;
  // ---- gövde kaplama şeritleri (ahşap kaburga hissi)
  for (const y of [0.55, 1.0]) for (const sd of [-1, 1]) {
    const pts = []; for (let i = 0; i <= 12; i++) { const z = -L * 0.46 + i / 12 * L * 0.9; pts.push([sd * (H.wAt(z) + 0.01), dY - y, z]); }
    det.add(mtube(pts, 0.045, Wdark, 4));
  }
  // ---- uzun ahşap kamara (alçak) + küçük pencereler
  g.add(mbox(3.1, 0.95, 6.2, W2, 0, dY + 0.48, -0.6));
  g.add(mbox(3.25, 0.12, 6.4, Wdark, 0, dY + 1.0, -0.6));
  for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) det.add(winStrip(0.05, 0.34, 0.62, WINDOW, sd * 1.58, dY + 0.55, -2.5 + i * 1.3));
  // ---- geniş kıç güverte (güneşlenme + yemek alanı)
  g.add(mbox(3.5, 0.14, 4.6, W2, 0, dY + 0.08, -L * 0.30));
  for (const sd of [-1, 1]) det.add(mbox(1.2, 0.16, 2.0, M(0xd9cbb2, 0.85), sd * 0.9, dY + 0.22, -L * 0.30));
  det.add(mbox(1.6, 0.1, 0.9, Wdark, 0, dY + 0.55, -L * 0.20));                  // yemek masası
  for (const sd of [-1, 1]) det.add(mbox(0.34, 0.4, 0.34, Wdark, 0, dY + 0.3, -L * 0.20 + sd * 0.9));
  // ---- ana direk + gaff/randa yelkeni, mizzen direk
  const mz = 0.4, mh = 14.5;
  g.add(mcyl(0.11, 0.17, mh, Wdark, 0, dY + mh / 2, mz, 10));
  const gaff = hcyl(0.06, 4.6, Wdark, 0, dY + 10.2, mz - 1.8, 6); gaff.rotation.y = Math.PI / 2; det.add(gaff);
  const boom = hcyl(0.06, 4.2, Wdark, 0, dY + 1.5, mz - 1.7, 6); boom.rotation.y = Math.PI / 2; det.add(boom);
  const main = makeSail((u, v) => [(u - 0.5) * 4.9 * (0.72 + 0.28 * v), (v - 1) * 8.2], 0xf3ead2, 4.9, 'sq');
  main.position.set(0, dY + 9.8, mz - 1.5); g.add(main); sails.push(main);
  const jib = makeSail((u, v) => [u * 3.1 * (1 - v), v * 9.0], 0xf6f0dd, 3.1, 'fa');
  jib.position.set(0, dY + 0.8, L / 2 + 0.6); jib.rotation.y = Math.PI / 2; g.add(jib); sails.push(jib);
  const mz2 = -6.2, mh2 = 8.5;
  g.add(mcyl(0.08, 0.12, mh2, Wdark, 0, dY + mh2 / 2, mz2, 8));
  const miz = makeSail((u, v) => [u * 3.0 * (1 - 0.4 * v), v * 5.4], 0xf0e6cf, 3.0, 'fa');
  miz.position.set(0, dY + 3.0, mz2 - 0.2); miz.rotation.y = Math.PI / 2; g.add(miz); sails.push(miz);
  det.add(rig([0, dY + mh, mz], [0, dY + 0.6, L / 2 + 0.8], Wdark, 0.014));
  det.add(rig([0, dY + mh, mz], [0, dY + 0.8, -L / 2 + 0.6], Wdark, 0.014));
  // ---- baş bodoslama + korkuluklar (ahşap) + pirinç detaylar
  const bs = mcyl(0.09, 0.14, 3.2, Wdark, 0, dY + 1.1, L / 2 + 0.9, 8); bs.rotation.x = 1.25; g.add(bs);
  det.add(sideRails(H, { n: 16, z0: -L * 0.44, z1: L * 0.36, dy: 0.66, h: 0.62, every: 2, mat: Wdark }));
  det.add(bollard(1.1, dY + 0.14, L * 0.34, BRASS), bollard(-1.1, dY + 0.14, L * 0.34, BRASS));
  det.add(mtorus(0.2, 0.05, BRASS, 1.1, dY + 1.5, -L * 0.32, 16));
  const fl = makeFlag(1.1, 0.72, FLAG_STRIPE('#8a5a2b', '#d9b877')); fl.position.set(0, dY + mh - 0.4, mz); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffdcae, 0, 30, 2); lamp.position.set(0, dY + 1.3, -0.6); g.add(lamp); lights.push(lamp);
  det.add(msph(0.1, NAV_RED, H.hw(L * 0.3), dY + 0.7, L * 0.3), msph(0.1, NAV_GREEN, -H.hw(L * 0.3), dY + 0.7, L * 0.3));
  addDetails(g, det);
  return model('Ahşap Gulet', g, L, B, dY, { kind: 'sail', maxSpeed: 18, turn: 0.55, minF: 0.14, up0: 0.35, up1: 1.5, heel: 0.3,
    minThr: 0, sails, flags, lights, lampI: 18, hullBase: 110, accel: 0.95 });
}

/* 17) TRİMARAN — ana gövde + iki yan denge gövdesi + aka kolları, modern yelken */
function buildTrimaran() {
  const L = 16, B = 6.0;
  const g = new THREE.Group();
  const mainOpt = { L, B: 2.6, D: 2.0, top: 1.0, bowP: 1.55, sternTaper: 0.30, sternExp: 2.2,
    sheerBow: 0.5, sheerStern: 0.12, sheerExp: 3.0, keelRise: 0.6, chine: 0.55, bilge: 0.55, flare: 0.08,
    bowRake: 0.6, cBot: 0x0c1a26, cTop: 0xf6f8fa, cTrim: 0xff3d6e, cTransom: 0x0c1a26, deckColor: 0x2b3540 };
  const outOpt = { L: L * 0.72, B: 1.2, D: 1.3, top: 0.7, bowP: 1.5, sternTaper: 0.36, sternExp: 2.2,
    sheerBow: 0.35, sheerStern: 0.1, sheerExp: 3.0, keelRise: 0.7, chine: 0.6, bilge: 0.5,
    cBot: 0x0c1a26, cTop: 0xf6f8fa, cTrim: 0xff3d6e, cTransom: 0x0c1a26, deckColor: 0x2b3540 };
  const Hm = hullAt(g, mainOpt, 0, 0);
  const Ho = [hullAt(g, outOpt, -2.25, 0.5), hullAt(g, outOpt, 2.25, 0.5)];
  Ho.forEach(H => H.grp.position.y = -0.12);
  const dY = Hm.deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const white = M(0xf6f8fa, 0.35), dark = M(0x1c242c, 0.5), pink = M(0xff3d6e, 0.35);
  // ---- aka kolları (outrigger bağlantısı) + trambolinler
  for (const z of [1.6, -1.6]) {
    const arm = hcyl(0.07, 2.3, STEEL_D, 0, dY + 0.1, z, 6); g.add(arm);
    for (const sd of [-1, 1]) det.add(mcyl(0.05, 0.05, 0.5, STEEL_D, sd * 1.6, dY + 0.05, z, 6));
  }
  for (const sd of [-1, 1]) { const tp = netPanel(1.6, L * 0.55, 0x2b3640); tp.position.set(sd * 1.15, dY + 0.18, -0.2); g.add(tp); }
  // ---- ana gövde üstü dar kamara + kokpit
  g.add(mbox(1.6, 0.5, 3.4, white, 0, dY + 0.25, -1.0));
  g.add(mbox(1.75, 0.1, 3.6, dark, 0, dY + 0.52, -1.0));
  det.add(winStrip(0.05, 0.28, 2.6, GLASS, 0.82, dY + 0.3, -1.0), winStrip(0.05, 0.28, 2.6, GLASS, -0.82, dY + 0.3, -1.0));
  g.add(mbox(1.2, 0.3, 1.4, dark, 0, dY + 0.12, -3.2));
  // ---- döner kanat direk + ana yelken + flok
  const mz = -0.3, mh = 17.5;
  g.add(mcyl(0.07, 0.13, mh, dark, 0, dY + mh / 2, mz, 10));
  const main = makeSail((u, v) => [(u - 0.5) * 5.2 * (0.8 + 0.2 * v), -(1 - v) * 11.5], 0xf7f9fb, 5.2, 'sq');
  main.position.set(0, dY + 10.8, mz + 0.14); g.add(main); sails.push(main);
  const jib = makeSail((u, v) => [u * 2.9 * (1 - v), v * 9.8], 0xeaf2ff, 2.9, 'fa');
  jib.position.set(0, dY + 1.0, 6.0); jib.rotation.y = Math.PI / 2; g.add(jib); sails.push(jib);
  det.add(rig([0, dY + mh, mz], [0, dY + 0.8, L / 2 - 0.4], BOND(), 0.012));
  det.add(rig([0, dY + mh, mz], [0, dY + 0.8, -L / 2 + 0.4], BOND(), 0.012));
  // ---- korkuluklar + babalar + yan gövde üstü
  det.add(sideRails(Hm, { n: 12, z0: -L * 0.44, z1: L * 0.36, dy: 0.48, h: 0.46, r: 0.02, every: 2, mat: STEEL }));
  Ho.forEach(H => { for (const sd of [-1, 1]) H.grp.add(rails(gunwale(H, { side: sd, n: 6, z0: -H.L * 0.4, z1: H.L * 0.42, dy: 0.36, r: 0.016 }), { mat: STEEL, h: 0.34, every: 2 })); });
  det.add(bollard(0.8, dY + 0.02, -L * 0.36, STEEL), bollard(-0.8, dY + 0.02, -L * 0.36, STEEL));
  const fl = makeFlag(1.0, 0.6, (x, w, h) => { x.fillStyle = '#ff3d6e'; x.fillRect(0, 0, w, h); });
  fl.position.set(0, dY + mh - 0.5, mz); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xe6f2ff, 0, 28, 2); lamp.position.set(0, dY + 1.3, -0.3); g.add(lamp); lights.push(lamp);
  det.add(msph(0.09, NAV_RED, 3.0, dY + 0.5, L * 0.3), msph(0.09, NAV_GREEN, -3.0, dY + 0.5, L * 0.3));
  addDetails(g, det);
  return model('Trimaran', g, L, B, dY, { kind: 'sail', maxSpeed: 28, turn: 0.7, minF: 0.15, up0: 0.35, up1: 1.5, heel: 0.4,
    minThr: 0, sails, flags, lights, lampI: 16, hullBase: 90, accel: 1.25 });
}

/* 18) SAVAŞ FIRKATEYNİ — uzun keskin gövde, açılı gizli üst yapı, çok katmanlı köprü */
function buildDestroyer() {
  const L = 34, B = 8.6;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 4.4, top: 2.4, bowP: 3.0, sternTaper: 0.18, sternExp: 2.6,
    sheerBow: 0.9, sheerStern: 0.3, sheerExp: 2.6, keelRise: 0.6, chine: 0.72, bilge: 0.5, flare: 0.05,
    bowRake: 0.5, cBot: 0x2a2f33, cTop: 0x6f7c88, cTrim: 0x2f3a44, cTransom: 0x3a444e, deckColor: 0x40484f });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const grey = M(0x76828c, 0.5, 0.35), dark = M(0x2a3036, 0.6, 0.3), steel = STEEL, glass = M(0x14232c, 0.18, 0.7);
  // ---- baş top kulesi (büyük) + ön VLS
  g.add(turret(0, dY + 0.05, L * 0.32, 1.15, grey, 0));
  g.add(missileBox(0, dY + 0.32, L * 0.21, 3, 3, dark, 0));
  // ---- açılı gizli üst yapı (kademeli, içe yatık)
  g.add(mbox(6.4, 1.5, L * 0.30, grey, 0, dY + 0.75, L * 0.03));
  g.add(mbox(5.4, 1.4, L * 0.20, grey, 0, dY + 2.15, L * 0.02));
  g.add(mbox(4.4, 1.25, 6.0, grey, 0, dY + 3.4, L * 0.01));
  const br = mbox(4.8, 0.16, 6.4, dark, 0, dY + 4.06, L * 0.01); br.rotation.x = 0; g.add(br);
  // köprü cam bandı (açılı) + kanatlar
  const wsb = winStrip(4.0, 0.55, 0.07, glass, 0, dY + 3.55, L * 0.01 + 3.05); wsb.rotation.x = -0.35; g.add(wsb);
  g.add(mbox(7.4, 0.16, 1.6, grey, 0, dY + 3.3, L * 0.01 + 2.4));
  // ---- direk: döner radar + faz dizi panelleri + düdük
  g.add(mcyl(0.12, 0.18, 7.0, steel, 0, dY + 5.2, L * 0.01 - 1.4, 8));
  const radar = radarUnit(1.3); radar.position.set(0, dY + 12.0, L * 0.01 - 1.4); g.add(radar);
  for (const sd of [-1, 1]) { const pa = mbox(0.1, 1.5, 1.6, M(0x3a444e, 0.5, 0.4), sd * 2.25, dY + 4.1, L * 0.01 - 1.0); pa.rotation.z = -sd * 0.2; det.add(pa); }
  det.add(mcyl(0.02, 0.02, 2.0, steel, 0.4, dY + 6.2, L * 0.01 - 1.4, 4));
  // ---- baca (gizli, üst yapı içinde) + egzoz kapakları
  g.add(mbox(2.6, 1.0, 2.8, dark, 0, dY + 4.55, L * 0.01 - 2.8));
  g.add(mcyl(0.5, 0.55, 0.24, BLACK, 0, dY + 5.1, L * 0.01 - 2.8, 12));
  // ---- kıç: hangar + helipad + CIWS
  g.add(mbox(4.6, 1.7, 5.0, grey, 0, dY + 0.85, -L * 0.30));
  g.add(mbox(4.8, 0.14, 5.2, dark, 0, dY + 1.74, -L * 0.30));
  g.add(helipad(0, dY + 0.06, -L * 0.43, 2.6, M(0x3a444e, 0.6)));
  g.add(missileBox(0, dY + 1.0, -L * 0.16, 2, 2, dark, 0));
  det.add(mcyl(0.32, 0.38, 0.42, M(0xd8dde2, 0.5), 0, dY + 4.7, -L * 0.12, 12));
  // ---- borda: su üstü torpido lançerleri + can salları + babalar
  for (const sd of [-1, 1]) {
    det.add(hcyl(0.14, 1.0, dark, sd * (B * 0.44), dY + 0.5, -L * 0.06, 8));
    g.add(lifeboat(sd * 2.6, dY + 1.95, -L * 0.22, 2.0, M(0xff7a1a, 0.6)));
    det.add(davit(sd * 2.6, dY + 1.9, -L * 0.235, 0.8, steel, sd));
    for (let i = 0; i < 4; i++) det.add(bollard(sd * (H.wAt(-L * 0.2 + i * 3) - 0.35), dY, -L * 0.2 + i * 3, steel));
  }
  det.add(sideRails(H, { n: 20, z0: -L * 0.30, z1: L * 0.34, dy: 0.62, h: 0.6, every: 3, mat: steel }));
  const fl = makeFlag(1.5, 0.95, FLAG_TR); fl.position.set(0, dY + 12.6, L * 0.01 - 1.4); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xfff0c0, 0, 50, 2); lamp.position.set(0, dY + 3.2, 0); g.add(lamp); lights.push(lamp);
  det.add(msph(0.15, NAV_RED, H.hw(L * 0.32), dY + 1.0, L * 0.32), msph(0.15, NAV_GREEN, -H.hw(L * 0.32), dY + 1.0, L * 0.32));
  det.add(windlass(0, dY + 0.04, L * 0.40, steel));
  addDetails(g, det);
  return model('Savaş Firkateyni', g, L, B, dY, { maxSpeed: 22, turn: 0.3, minF: 1, minThr: -0.35,
    flags, lights, lampI: 34, smoke: new THREE.Vector3(0, dY + 5.2, L * 0.01 - 2.8), radar, hullBase: 260, accel: 0.75 });
}

/* 19) MEGA YAT — üç yaşam katı, havuzlu kıç, geniş güneşlenme güverteleri */
function buildMegaYacht() {
  const L = 28, B = 6.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.4, top: 1.8, bowP: 2.6, sternTaper: 0.12, sternExp: 2.8,
    sheerBow: 0.6, sheerStern: 0.24, sheerExp: 3.0, keelRise: 0.55, sternRise: 0.32, chine: 0.32, bilge: 0.72, flare: 0.06,
    bowRake: 0.95, sternOverhang: 0.55,
    cBot: 0x0b1622, cTop: 0xf7f9fb, cTrim: 0xcaa24a, cTransom: 0xf1f4f7, deckColor: 0xd7c39a });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xfafcfe, 0.4), teak = M(0xb08a52, 0.72), gold = GOLD, dark = M(0x14202c, 0.6);
  // ---- 1. kat: ana salon (uzun panoramik cam)
  g.add(mbox(5.1, 1.5, 13.5, WC, 0, dY + 0.75, -3.6));
  det.add(winStrip(0.06, 0.75, 12.4, GLASS, 2.58, dY + 0.85, -3.6), winStrip(0.06, 0.75, 12.4, GLASS, -2.58, dY + 0.85, -3.6));
  det.add(winStrip(4.6, 0.7, 0.06, GLASS, 0, dY + 0.85, 3.18));
  g.add(mbox(5.25, 0.16, 13.8, teak, 0, dY + 1.56, -3.6));
  // ---- 2. kat: üst salon + açık güverte
  g.add(mbox(4.2, 1.35, 9.0, WC, 0, dY + 2.3, -5.2));
  det.add(winStrip(0.06, 0.62, 8.2, GLASS, 2.13, dY + 2.35, -5.2), winStrip(0.06, 0.62, 8.2, GLASS, -2.13, dY + 2.35, -5.2));
  g.add(mbox(4.35, 0.14, 9.2, teak, 0, dY + 3.02, -5.2));
  // ---- 3. kat: köprü + güneşlenme (hardtop)
  g.add(mbox(3.3, 1.15, 4.6, WC, 0, dY + 3.7, -6.8));
  det.add(winStrip(3.0, 0.55, 0.06, GLASS, 0, dY + 3.8, -4.48));
  g.add(mbox(3.6, 0.14, 6.4, WC, 0, dY + 4.3, -6.6));                       // hardtop
  for (const sd of [-1, 1]) g.add(mcyl(0.05, 0.05, 0.9, ALU, sd * 1.7, dY + 3.8, -9.4, 6));
  // ---- kıç: havuz + güneşlenme + tender garajı
  g.add(pool(0, dY + 0.2, -L * 0.41, 2.6, 2.4));
  for (const x of [-1.5, 1.5]) det.add(lounger(x, dY + 0.06, -L * 0.33, 0));
  g.add(mbox(5.4, 0.14, 3.6, teak, 0, dY + 0.06, -L * 0.36));
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) det.add(lounger(sd * 1.3, dY + 3.1, -7.4 + i * 1.6, 0));
  // ---- pruva: tender + güneşlenme + demir ırgatı
  det.add(lifeboat(0, dY + 0.35, L * 0.24, 2.6, WC));
  det.add(mbox(3.4, 0.16, 2.2, M(0xe8ddd0, 0.7), 0, dY + 0.16, L * 0.36));
  det.add(windlass(0, dY + 0.04, L * 0.45, ALU), anchorGrp(2.2, dY + 0.02, L * 0.47), anchorGrp(-2.2, dY + 0.02, L * 0.47));
  // ---- direk: radar + uydu kubbesi (döner değil) + antenler
  g.add(mcyl(0.08, 0.12, 5.0, WC, 0, dY + 4.5, -8.6, 8));
  const radar = radarUnit(0.95); radar.position.set(0, dY + 8.8, -8.6); g.add(radar);
  det.add(msph(0.34, WC, 0.9, dY + 7.2, -8.6), mcyl(0.03, 0.03, 1.4, ALU, -0.8, dY + 6.4, -8.6, 4));
  // ---- korkuluklar + borda lumbuzları + altın bant
  det.add(sideRails(H, { n: 18, z0: -L * 0.30, z1: L * 0.40, dy: 0.6, h: 0.58, inset: 0.95, every: 2, mat: ALU }));
  det.add(portholeRow(H, dY - 0.15, [-9, -4, 1, 5], 1, gold, GLASS_LIGHT, 0.12), portholeRow(H, dY - 0.15, [-9, -4, 1, 5], -1, gold, GLASS_LIGHT, 0.12));
  const fl = makeFlag(1.2, 0.8, FLAG_STRIPE('#0b1622', '#caa24a')); fl.position.set(0, dY + 9.2, -8.6); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xfff4e0, 0, 40, 2); lamp.position.set(0, dY + 2.2, 0); g.add(lamp); lights.push(lamp);
  det.add(msph(0.12, NAV_RED, H.hw(L * 0.34) + 0.1, dY + 0.9, L * 0.34), msph(0.12, NAV_GREEN, -H.hw(L * 0.34) - 0.1, dY + 0.9, L * 0.34));
  addDetails(g, det);
  return model('Mega Yat', g, L, B, dY, { maxSpeed: 27, turn: 0.42, minF: 1, minThr: -0.35,
    flags, lights, lampI: 30, smoke: new THREE.Vector3(0, dY + 0.3, -L * 0.44), radar, hullBase: 150, accel: 1.15 });
}

/* 20) JET SÜRAT 900 — açık kokpit + kanopi, gri-metal gövde, cyan grafik, ikiz jet */
function buildJetSpeed() {
  const L = 11, B = 2.9;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 1.5, top: 0.75, bowP: 1.28, sternTaper: 0.40, sternExp: 2.0,
    sheerBow: 0.36, sheerStern: 0.05, sheerExp: 3.6, keelRise: 0.78, chine: 0.95, bilge: 0.35, flare: 0.16,
    bowRake: 0.6, cBot: 0x0e1418, cTop: 0x54708a, cTrim: 0x16d0ff, cTransom: 0x3e505e, deckColor: 0x54697a });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const grey = M(0x7d94a6, 0.38, 0.3), cf = withTexture(M(0x53687a, 0.42, 0.25), 'carbon', 2, 2),
        cyan = M(0x16d0ff, 0.28), dark = M(0x16202a, 0.5), seatM = M(0x243440, 0.62);
  // ---- gövde üstü kaplama + cyan grafik şeritler
  g.add(mbox(2.25, 0.18, 5.6, cf, 0, dY + 0.1, -1.4));
  for (const sd of [-1, 1]) { det.add(mbox(0.03, 0.16, 4.4, cyan, sd * (B * 0.5), dY - 0.14, -0.7)); det.add(mbox(0.03, 0.05, 4.4, cyan, sd * (B * 0.5), dY - 0.02, -0.7)); }
  // ---- alçak kanopi (cam) + çerçeve + katlanır rüzgârlık
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 12), GLASS_LIGHT);
  canopy.scale.set(1.5, 0.5, 1.9); canopy.position.set(0, dY + 0.48, -0.3); NO_SHADOW(canopy); g.add(canopy);
  det.add(mbox(1.5, 0.06, 1.7, dark, 0, dY + 0.78, -0.35));
  const ws = winStrip(1.6, 0.36, 0.06, GLASS_LIGHT, 0, dY + 0.6, 0.95); ws.rotation.x = -0.62; g.add(ws);
  // ---- kokpit: döşeme + iki kova koltuk + dümen + gösterge
  det.add(mbox(2.1, 0.05, 2.2, M(0x6b7d8c, 0.85), 0, dY + 0.03, -0.5));
  for (const sd of [-1, 1]) {
    det.add(mbox(0.46, 0.12, 0.46, seatM, sd * 0.42, dY + 0.3, -0.45));
    det.add(mbox(0.46, 0.48, 0.11, seatM, sd * 0.42, dY + 0.56, -0.72));
  }
  det.add(mtorus(0.16, 0.026, dark, 0, dY + 0.62, 0.5, 16).rotateX(-0.45));
  det.add(mbox(1.7, 0.14, 0.34, dark, 0, dY + 0.5, 0.78));
  // ---- ikiz jet tahrik (kıç): metal meme + cyan halka + impeller
  const props = [];
  for (const sd of [-1, 1]) {
    g.add(mcyl(0.17, 0.21, 0.7, grey, sd * 0.42, dY - 0.2, -L * 0.45, 12).rotateX(Math.PI / 2));
    det.add(mtorus(0.17, 0.035, cyan, sd * 0.42, dY - 0.2, -L * 0.52, 14).rotateX(Math.PI / 2));
    const imp = propUnit(0.15, 4); imp.position.set(sd * 0.42, dY - 0.2, -L * 0.44); g.add(imp); props.push(imp);
  }
  // ---- kıç kanadı + cyan endplate + stop lambası barı
  const wing = mbox(2.35, 0.05, 0.34, cf, 0, dY + 0.66, -L * 0.45); wing.rotation.x = -0.22; g.add(wing);
  for (const sd of [-1, 1]) det.add(mbox(0.04, 0.22, 0.18, cyan, sd * 1.05, dY + 0.54, -L * 0.44));
  det.add(mbox(1.7, 0.04, 0.05, cyan, 0, dY + 0.36, -L * 0.49));
  // ---- motor kapağı + hava girişleri (motor bölümü güçlü görünür)
  det.add(mbox(1.9, 0.22, 1.5, grey, 0, dY + 0.3, -2.9));
  for (const sd of [-1, 1]) det.add(mbox(0.16, 0.14, 0.9, dark, sd * 0.85, dY + 0.38, -2.9));
  // ---- pruva: cyan göz + krom baba + korkuluk
  det.add(anchorGrp(0, dY - 0.04, L * 0.47, cyan));
  det.add(bollard(0.68, dY + 0.02, -L * 0.34, STEEL), bollard(-0.68, dY + 0.02, -L * 0.34, STEEL));
  const fl = makeFlag(0.9, 0.55, FLAG_STRIPE('#33434f', '#16d0ff')); fl.position.set(0, dY + 1.0, -L * 0.47); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0x8fe8ff, 0, 24, 2); lamp.position.set(0, dY + 0.5, -1.6); g.add(lamp); lights.push(lamp);
  det.add(msph(0.07, NAV_RED, H.hw(L * 0.32), dY + 0.34, L * 0.32), msph(0.07, NAV_GREEN, -H.hw(L * 0.32), dY + 0.34, L * 0.32));
  addDetails(g, det);
  return model('Jet Sürat 900', g, L, B, dY, { maxSpeed: 37, turn: 0.98, minF: 1, minThr: -0.3,
    flags, lights, lampI: 12, smoke: new THREE.Vector3(0, dY + 0.3, -L * 0.47), hullBase: 92, accel: 1.55, baseProps: props });
}

/* 21) FIRTINA KATAMARANI — yüksek dalga-yaran çift gövde, kapalı kabin + flybridge */
function buildStormCatamaran() {
  const L = 15, B = 5.6, HALF = 1.5;
  const g = new THREE.Group();
  const hullOpt = { L, B: 2.3, D: 1.9, top: 0.8, bowP: 1.35, sternTaper: 0.3, sternExp: 2.4,
    sheerBow: 0.62, sheerStern: 0.1, sheerExp: 3.0, keelRise: 0.78, chine: 0.92, bilge: 0.4, flare: 0.1, bowRake: 0.7,
    cBot: 0x0b1418, cTop: 0x39494f, cTrim: 0xff8c1a, cTransom: 0x0b1418, deckColor: 0x2a343a };
  const Hs = [hullAt(g, hullOpt, -HALF), hullAt(g, hullOpt, HALF)];
  const dY = Hs[0].deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xd6dde2, 0.42), dark = M(0x1a2429, 0.55), orange = M(0xff8c1a, 0.45), steel = STEEL_D;
  // ---- geniş platform + kapalı kabin (büyük, tam genişlik cam)
  g.add(mbox(3.6, 0.22, 9.6, WC, 0, dY + 0.11, -0.6));
  g.add(mbox(3.2, 1.25, 5.6, WC, 0, dY + 0.75, -1.4));
  det.add(winStrip(0.06, 0.72, 5.0, GLASS, 1.63, dY + 0.85, -1.4), winStrip(0.06, 0.72, 5.0, GLASS, -1.63, dY + 0.85, -1.4));
  det.add(winStrip(2.9, 0.68, 0.06, GLASS, 0, dY + 0.85, 1.42));
  g.add(mbox(3.4, 0.14, 5.9, dark, 0, dY + 1.44, -1.4));
  // ---- flybridge + T-top + radar kemeri
  g.add(mbox(2.4, 0.85, 2.8, WC, 0, dY + 1.95, -2.4));
  det.add(winStrip(2.1, 0.45, 0.06, GLASS, 0, dY + 2.05, -0.98));
  g.add(mbox(2.9, 0.12, 3.6, WC, 0, dY + 2.45, -2.4));
  for (const sd of [-1, 1]) g.add(mcyl(0.05, 0.05, 0.9, ALU, sd * 1.3, dY + 2.95, -3.6, 6));
  const arch = mtube([[-1.4, dY + 2.5, -4.3], [0, dY + 2.75, -4.5], [1.4, dY + 2.5, -4.3]], 0.05, steel, 6); g.add(arch);
  const radar = radarUnit(0.8); radar.position.set(0, dY + 2.6, -4.4); g.add(radar);
  // ---- kıç havuzluk + güneşlenme + çift motor
  g.add(mbox(3.2, 0.14, 2.8, M(0x2a343a, 0.7), 0, dY + 0.16, -L * 0.36));
  for (const sd of [-1, 1]) det.add(mbox(0.8, 0.18, 1.8, M(0xbfc9cf, 0.75), sd * 0.7, dY + 0.3, -L * 0.36));
  const props = [];
  for (const sd of [-1, 1]) {
    g.add(mbox(0.4, 0.55, 0.5, dark, sd * HALF, dY + 0.12, -L / 2 + 0.2));
    const pr = propUnit(0.22, 4); pr.position.set(sd * HALF, dY - 0.7, -L / 2 + 0.05); g.add(pr); props.push(pr);
  }
  // ---- korkuluklar + kalın usturmaçalar + babalar
  Hs.forEach(H => { for (const sd of [-1, 1]) H.grp.add(rails(gunwale(H, { side: sd, n: 8, z0: L * 0.06, z1: L * 0.46, dy: 0.44, r: 0.022 }), { mat: steel, h: 0.42, every: 2 })); });
  for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.08, 8, 14), RUBBER); f.position.set(sd * (HALF + 1.1), dY - 0.3, -3 + i * 2.6); f.rotation.y = Math.PI / 2; g.add(f); }
  det.add(bollard(1.3, dY + 0.2, -L * 0.38, steel), bollard(-1.3, dY + 0.2, -L * 0.38, steel));
  det.add(windlass(0, dY + 0.22, L * 0.33, steel));
  const fl = makeFlag(0.95, 0.58, FLAG_STRIPE('#39494f', '#ff8c1a')); fl.position.set(0, dY + 2.9, -4.4); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffd6a0, 0, 30, 2); lamp.position.set(0, dY + 1.1, -1.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.08, NAV_RED, HALF + 0.9, dY + 0.55, L * 0.4), msph(0.08, NAV_GREEN, -HALF - 0.9, dY + 0.55, L * 0.4));
  addDetails(g, det);
  return model('Fırtına Katamaranı', g, L, B, dY, { maxSpeed: 38, turn: 0.8, minF: 1, minThr: -0.32,
    flags, lights, lampI: 18, smoke: new THREE.Vector3(0, dY + 0.25, -L * 0.47), radar, hullBase: 96, accel: 1.5, baseProps: props });
}

/* 22) KRALİYET İNCİSİ — filo amiral gemisi: 4 güverte, pruva helipad, havuz, altın detaylar */
function buildRoyalPearl() {
  const L = 28, B = 6.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.6, top: 1.8, bowP: 2.8, sternTaper: 0.1, sternExp: 3.0,
    sheerBow: 0.65, sheerStern: 0.26, sheerExp: 3.0, keelRise: 0.55, sternRise: 0.34, chine: 0.3, bilge: 0.74, flare: 0.07,
    bowRake: 1.0, sternOverhang: 0.6,
    cBot: 0x0a1424, cTop: 0x14284a, cTrim: 0xd8b45a, cTransom: 0x14284a, deckColor: 0xd7c39a });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xfbfdff, 0.38), teak = M(0xb08a52, 0.7), gold = M(0xd8b45a, 0.26, 0.95), navy = M(0x14284a, 0.5);
  // ---- 1. güverte: ana salon (altın kuşaklı, panoramik)
  g.add(mbox(5.2, 1.6, 12.0, WC, 0, dY + 0.8, -4.2));
  det.add(winStrip(0.06, 0.8, 11.0, GLASS, 2.63, dY + 0.9, -4.2), winStrip(0.06, 0.8, 11.0, GLASS, -2.63, dY + 0.9, -4.2));
  g.add(mbox(5.35, 0.1, 12.2, gold, 0, dY + 1.62, -4.2));
  g.add(mbox(5.3, 0.16, 12.4, teak, 0, dY + 1.72, -4.2));
  // ---- 2. güverte: üst salon + açık veranda
  g.add(mbox(4.4, 1.45, 8.4, WC, 0, dY + 2.5, -5.6));
  det.add(winStrip(0.06, 0.7, 7.6, GLASS, 2.23, dY + 2.6, -5.6), winStrip(0.06, 0.7, 7.6, GLASS, -2.23, dY + 2.6, -5.6));
  g.add(mbox(4.55, 0.1, 8.6, gold, 0, dY + 3.26, -5.6));
  g.add(mbox(4.5, 0.14, 8.8, teak, 0, dY + 3.34, -5.6));
  // ---- 3. güverte: köprü + sahip katı (jakuzili)
  g.add(mbox(3.8, 1.4, 5.6, WC, 0, dY + 3.85, -6.6));
  det.add(winStrip(3.4, 0.6, 0.06, GLASS, 0, dY + 3.95, -3.82));
  det.add(winStrip(0.06, 0.6, 4.8, GLASS, 1.93, dY + 3.95, -6.6), winStrip(0.06, 0.6, 4.8, GLASS, -1.93, dY + 3.95, -6.6));
  g.add(mbox(3.95, 0.1, 5.8, gold, 0, dY + 4.6, -6.6));
  // ---- 4. güverte: güneşlenme + havuz
  g.add(mbox(3.0, 0.14, 5.0, teak, 0, dY + 4.72, -6.4));
  g.add(pool(0, dY + 4.95, -5.4, 1.8, 1.8));
  for (const sd of [-1, 1]) for (let i = 0; i < 2; i++) det.add(lounger(sd * 1.0, dY + 4.78, -7.6 + i * 1.4, 0));
  // ---- ikiz altın kuşaklı baca + kristal direk
  for (const x of [-1.2, 1.2]) g.add(funnel(x, dY + 4.7, -8.6, 0.5, 0.42, 2.4, navy, 0xd8b45a, BLACK));
  g.add(mcyl(0.09, 0.13, 6.0, WC, 0, dY + 5.0, -9.4, 8));
  const radar = radarUnit(1.0); radar.position.set(0, dY + 10.2, -9.4); g.add(radar);
  det.add(msph(0.36, M(0xd8b45a, 0.2, 1.0), 0, dY + 8.4, -9.4));
  // ---- pruva: HELİPAD + altın taç amblem + demir ırgatı
  g.add(helipad(0, dY + 0.2, L * 0.30, 2.5, M(0x1a2a3a, 0.6), M(0xfbfdff, 0.6)));
  const crown = new THREE.Group(); crown.position.set(0, dY + 0.6, L * 0.475);
  crown.add(mcyl(0.26, 0.3, 0.18, gold, 0, 0, 0, 14));
  for (let i = -2; i <= 2; i++) { const p = mcone(0.07, 0.28, gold, i * 0.13, 0.2, 0, 6); crown.add(p); }
  crown.add(msph(0.06, gold, 0, 0.38, 0)); g.add(crown);
  det.add(windlass(0, dY + 0.24, L * 0.44, gold), anchorGrp(2.3, dY + 0.22, L * 0.46, gold), anchorGrp(-2.3, dY + 0.22, L * 0.46, gold));
  // ---- cam asansör (katlar arası şeffaf kule)
  const elev = mcyl(0.4, 0.4, 4.4, GLASS, 1.9, dY + 2.4, -1.6, 16); NO_SHADOW(elev); g.add(elev);
  det.add(mtorus(0.4, 0.04, gold, 1.9, dY + 0.3, -1.6, 16).rotateX(Math.PI / 2));
  // ---- altın korkuluklar + lumbuzlar + filikalar
  det.add(sideRails(H, { n: 18, z0: -L * 0.28, z1: L * 0.34, dy: 0.6, h: 0.58, inset: 0.95, every: 2, mat: gold }));
  det.add(portholeRow(H, dY - 0.12, [-9, -5, -1, 3], 1, gold, GLASS_LIGHT, 0.12), portholeRow(H, dY - 0.12, [-9, -5, -1, 3], -1, gold, GLASS_LIGHT, 0.12));
  for (const sd of [-1, 1]) { g.add(lifeboat(sd * 2.4, dY + 2.2, -3.0, 2.4, WC)); det.add(davit(sd * 2.4, dY + 2.15, -3.9, 0.9, STEEL_D, sd)); }
  const fl = makeFlag(1.4, 0.95, FLAG_STRIPE('#14284a', '#d8b45a')); fl.position.set(0, dY + 10.6, -9.4); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xfff4e0, 0, 46, 2); lamp.position.set(0, dY + 2.4, 0); g.add(lamp); lights.push(lamp);
  det.add(msph(0.14, NAV_RED, H.hw(L * 0.34) + 0.1, dY + 0.95, L * 0.34), msph(0.14, NAV_GREEN, -H.hw(L * 0.34) - 0.1, dY + 0.95, L * 0.34));
  addDetails(g, det);
  return model('Kraliyet İncisi', g, L, B, dY, { maxSpeed: 42, turn: 1.12, minF: 1, minThr: -0.32,
    flags, lights, lampI: 34, smoke: new THREE.Vector3(0, dY + 7.2, -8.6), radar, hullBase: 340, accel: 1.75, boost: 1 });
}

/* ==== BUILDER-END ==== */
// builders dizisi (script.js) ile aynı sırada: 0..22
export const SHIP_BUILDERS = [
  buildGalleon, buildSloop, buildFreighter, buildTugboat, buildCatamaran, buildYacht,
  buildFishingBoat, buildPaddleSteamer, buildSpeedboat, buildFrigate,
  buildPatrolBoat, buildSpeedCatamaran, buildContainerShip, buildOilTanker, buildFerry,
  buildTrawler, buildGulet, buildTrimaran, buildDestroyer, buildMegaYacht,
  buildJetSpeed, buildStormCatamaran, buildRoyalPearl
];
export const FLEET_MODEL_COUNT = SHIP_BUILDERS.length;

function buildCatamaran() {
  const L = 13, B = 6.0, HALF = 1.95;
  const g = new THREE.Group();
  const hullOpt = { L, B: 2.1, D: 1.9, top: 1.0, bowP: 1.5, sternTaper: 0.30, sternExp: 2.2,
    sheerBow: 0.55, sheerStern: 0.12, sheerExp: 3.0, keelRise: 0.52, chine: 0.42, bilge: 0.7,
    cBot: 0x0d2432, cTop: 0xf6f8fa, cTrim: 0x1fa2ff, cTransom: 0x0d2432, deckColor: 0xb99a6a };
  const Hs = [hullAt(g, hullOpt, -HALF), hullAt(g, hullOpt, HALF)];
  const dY = Hs[0].deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf8fafc, 0.45), teak = M(0xb98f52, 0.72), blue = M(0x1fa2ff, 0.4);
  // ---- bağlantı güvertesi (bridgedeck) + trambolin
  g.add(mbox(3.7, 0.22, 8.6, WC, 0, dY + 0.11, -0.9));
  g.add(mbox(3.5, 0.14, 8.4, teak, 0, dY + 0.24, -0.9));
  g.add(netPanel(3.3, 2.8, 0x2b3640)); g.children[g.children.length - 1].position.set(0, dY + 0.26, 4.4);
  // ---- salon (panoramik cam) + gölgelik
  g.add(mbox(3.2, 1.05, 4.6, WC, 0, dY + 0.75, -1.4));
  det.add(winStrip(0.05, 0.7, 4.2, GLASS, 1.62, dY + 0.8, -1.4), winStrip(0.05, 0.7, 4.2, GLASS, -1.62, dY + 0.8, -1.4));
  det.add(winStrip(3.0, 0.7, 0.05, GLASS, 0, dY + 0.8, 0.92));
  g.add(mbox(3.4, 0.12, 4.9, WC, 0, dY + 1.32, -1.4));
  g.add(mbox(3.5, 0.1, 2.4, WC, 0, dY + 1.95, -3.0));                 // bimini
  for (const sd of [-1, 1]) g.add(mcyl(0.04, 0.04, 0.7, ALU, sd * 1.5, dY + 1.6, -3.9, 6));
  // ---- dümen/anchor donanımı + babalar
  det.add(windlass(0, dY + 0.24, L * 0.30, ALU));
  det.add(bollard(1.2, dY + 0.24, -L * 0.40), bollard(-1.2, dY + 0.24, -L * 0.40));
  // ---- direk + ana yelken + flok
  const mz = -0.2, mh = 15.5;
  g.add(mcyl(0.09, 0.15, mh, ALU, 0, dY + mh / 2, mz, 10));
  const main = makeSail((u, v) => [(u - 0.5) * 5.4 * (0.82 + 0.18 * v), -(1 - v) * 10.4], 0xf7f9fb, 5.4, 'sq');
  main.position.set(0, dY + 10.0, mz + 0.14); g.add(main); sails.push(main);
  const jib = makeSail((u, v) => [u * 2.9 * (1 - v), v * 9.4], 0xeaf2ff, 2.9, 'fa');
  jib.position.set(0, dY + 1.0, 5.6); jib.rotation.y = Math.PI / 2; g.add(jib); sails.push(jib);
  det.add(rig([0, dY + mh, mz], [0, dY + 0.9, L / 2 - 0.4], BOND(), 0.012));
  det.add(rig([0, dY + mh, mz], [0, dY + 0.9, -L / 2 + 0.4], BOND(), 0.012));
  // ---- iki gövdenin korkulukları (gövde şeklini izler, grup içinde)
  Hs.forEach(H => { for (const sd of [-1, 1]) H.grp.add(rails(gunwale(H, { side: sd, n: 10, z0: L * 0.02, z1: L * 0.44, dy: 0.62, r: 0.026 }), { mat: ALU, h: 0.6, every: 2 })); });
  det.add(sideRails(Hs[0], { n: 8, z0: -L * 0.44, z1: -L * 0.06, dy: 0.5, r: 0.022, mat: ALU, every: 2 }));
  const fl = makeFlag(1.0, 0.6, FLAG_STRIPE('#1fa2ff', '#0d2432')); fl.position.set(0, dY + mh - 0.5, mz); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffe6c0, 0, 28, 2); lamp.position.set(0, dY + 1.4, -1.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.1, NAV_RED, HALF + 0.9, dY + 0.6, L * 0.36), msph(0.1, NAV_GREEN, -HALF - 0.9, dY + 0.6, L * 0.36));
  addDetails(g, det);
  return model('Katamaran', g, L, B, dY, { kind: 'sail', maxSpeed: 20, turn: 0.7, minF: 0.16, up0: 0.35, up1: 1.4, heel: 0.34,
    minThr: 0, sails, flags, lights, lampI: 16, hullBase: 100, accel: 1.2 });
}
function buildTugboat() {
  const L = 12, B = 4.4;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 2.6, top: 1.5, bowP: 2.6, sternTaper: 0.1, sternExp: 3.6,
    sheerBow: 0.55, sheerStern: 0.35, sheerExp: 3.0, keelRise: 0.42, chine: 0.55, bilge: 0.6, flare: 0.12,
    cBot: 0x12202e, cTop: 0xe0600f, cTrim: 0x111417, cTransom: 0x111417, deckColor: 0x4a5560 });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf0f2f4, 0.5), orange = M(0xe0600f, 0.55), grey = M(0x70777e, 0.6);
  // ---- kalın lastik usturmaça kuşağı (borda boyunca) + çit yastıkları
  for (let i = 0; i < 6; i++) { const z = -L * 0.32 + i * L * 0.13; for (const sd of [-1, 1]) {
    const x = sd * (H.wAt(z) + 0.09);
    const f = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.12, 8, 16), RUBBER);
    f.position.set(x, dY - 0.75, z); f.rotation.y = Math.PI / 2; g.add(f);
  } }
  for (const sd of [-1, 1]) g.add(mtube(gunwale(H, { side: sd, n: 8, dy: -0.05, inset: 1.02 }), 0.13, RUBBER, 6));
  // ---- gövde (2 kat) — denizci köşkü yüksek
  g.add(mbox(3.4, 1.7, 3.0, WC, 0, dY + 0.85, -1.0));
  g.add(mbox(3.6, 0.16, 3.2, grey, 0, dY + 1.78, -1.0));
  g.add(mbox(2.9, 1.2, 2.2, WC, 0, dY + 2.4, -1.2));
  g.add(mbox(3.1, 0.16, 2.4, orange, 0, dY + 3.05, -1.2));
  // köşk camları (tam çevre) + üst vizör
  det.add(winStrip(2.7, 0.62, 0.06, WINDOW_COOL, 0, dY + 2.5, -0.08));
  det.add(winStrip(2.1, 0.55, 0.06, WINDOW, 0, dY + 1.0, 0.52));
  for (const sd of [-1, 1]) det.add(winStrip(0.06, 0.55, 1.9, WINDOW_COOL, sd * 1.47, dY + 2.5, -1.2));
  const visor = mbox(3.1, 0.3, 0.5, orange, 0, dY + 2.98, 0.05); visor.rotation.x = 0.5; g.add(visor);
  // ---- iki egzoz borusu (hafif yatık)
  for (const sd of [-1, 1]) { const st = mcyl(0.24, 0.3, 2.1, grey, sd * 0.95, dY + 3.9, -2.3, 12); st.rotation.z = sd * 0.1; g.add(st); g.add(mcyl(0.26, 0.26, 0.3, BLACK, sd * 0.95, dY + 4.9, -2.3, 12)); }
  // ---- kıç çekme vinci + kanca + halat
  g.add(mbox(1.7, 0.5, 1.1, grey, 0, dY + 0.3, -L * 0.40));
  g.add(hcyl(0.3, 1.5, STEEL, 0, dY + 0.72, -L * 0.40, 14));
  det.add(mtube([[0, dY + 0.72, -L * 0.40], [0, dY + 0.55, -L * 0.55], [0, 0.4, -L * 0.75]], 0.045, STEEL_D, 5));
  det.add(msph(0.16, STEEL_D, 0, 0.45, -L * 0.76));
  // ---- baş ırgat + fire monitoru + korkuluk
  det.add(windlass(0, dY + 0.05, L * 0.33, grey));
  g.add(mcyl(0.09, 0.12, 1.5, M(0xb3201b, 0.5), 0, dY + 3.9, -L * 0.42, 10));
  det.add(sideRails(H, { n: 10, z0: -L * 0.40, z1: L * 0.34, dy: 0.62, h: 0.62, every: 3, mat: STEEL_D }));
  const ra = radarUnit(0.8); ra.position.set(0, dY + 3.3, -1.2); g.add(ra);
  det.add(bollard(1.5, dY, -L * 0.30, grey), bollard(-1.5, dY, -L * 0.30, grey));
  const fl = makeFlag(1.0, 0.6, FLAG_STRIPE('#d9560f', '#1a1d20')); fl.position.set(0, dY + 4.2, -1.2); g.add(fl); flags.push(fl);
  const lamp = new THREE.PointLight(0xffd9a0, 0, 30, 2); lamp.position.set(0, dY + 3.2, -1); g.add(lamp); lights.push(lamp);
  det.add(msph(0.11, NAV_RED, H.hw(L * 0.36), dY + 0.7, L * 0.34), msph(0.11, NAV_GREEN, -H.hw(L * 0.36), dY + 0.7, L * 0.34));
  addDetails(g, det);
  return model('Römorkör', g, L, B, dY, { maxSpeed: 15, turn: 0.85, minF: 1, minThr: -0.3,
    flags, lights, lampI: 22, smoke: new THREE.Vector3(0, dY + 4.9, -2.3), radar: ra, hullBase: 140, accel: 1.0 });
}


/* 1) YELKENLİ YAT (SLOOP) — ince pruva, kanatlı omurga, tek direk */
function buildSloop() {
  const L = 10.5, B = 3.1;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 2.3, top: 0.95, bowP: 1.3, sternTaper: 0.42, sternExp: 1.6,
    sheerBow: 0.5, sheerStern: 0.16, sheerExp: 3.2, keelRise: 0.62, chine: 0.35, bilge: 0.7, flare: 0.05,
    bowRake: 0.55, cBot: 0x2a2f3a, cTop: 0xf6f7f8, cTrim: 0x1e3a8a, cTransom: 0x1e3a8a, deckColor: 0xc19a62 });
  const dY = H.deckY, sails = [], flags = [], lights = [], det = new THREE.Group();
  const hullWhite = M(0xfafbfc, 0.35), alu = M(0xc8ccd0, 0.3, 0.82), teak = M(0xb98f52, 0.72), navy = M(0x1e3a8a, 0.4);
  // ---- omurga: fin + torpido bulb
  g.add(mbox(0.12, H.D + 1.4, 2.6, M(0x2b3138, 0.5), 0, dY - H.D - 0.35, 0.4));
  const bulb = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.0, 4, 10), M(0x2b3138, 0.45, 0.3));
  bulb.rotation.x = Math.PI / 2; bulb.position.set(0, dY - H.D - 1.05, 0.5); g.add(bulb);
  // ---- kamara (uzun, koyu cam bantlı) + kokpit
  g.add(mbox(2.0, 0.62, 3.8, hullWhite, 0, dY + 0.31, -0.5));
  det.add(winStrip(0.06, 0.26, 3.2, GLASS, 1.01, dY + 0.4, -0.5), winStrip(0.06, 0.26, 3.2, GLASS, -1.01, dY + 0.4, -0.5));
  g.add(mbox(2.1, 0.1, 3.9, teak, 0, dY + 0.64, -0.5));
  g.add(mbox(1.6, 0.36, 1.5, navy, 0, dY + 0.17, -2.6));           // kokpit teknesi
  det.add(mtorus(0.2, 0.032, DARK, 0, dY + 0.52, -2.3, 18).rotateY(Math.PI / 2));  // dümen
  det.add(mcyl(0.04, 0.05, 0.6, alu, 0, dY + 0.3, -2.3, 8));
  // ---- güverte donanımı: ırgat, babalar, matafora, güneşlik kemeri
  det.add(windlass(0, dY + 0.02, L * 0.34, alu));
  det.add(bollard(0.75, dY, -L * 0.42, alu), bollard(-0.75, dY, -L * 0.42, alu));
  const arch = new THREE.Group(); arch.add(mtube([[-1.0, dY + 1.5, -2.7], [0, dY + 1.75, -2.85], [1.0, dY + 1.5, -2.7]], 0.04, alu, 6)); g.add(arch);
  // ---- direk, bumba, vang, istralyalar
  const mz = 0.8, mh = 13.2;
  g.add(mcyl(0.06, 0.1, mh, alu, 0, dY + mh / 2, mz, 8));
  const boom = mcyl(0.055, 0.055, 4.2, alu, 0, dY + 1.35, mz - 2.2, 6); boom.rotation.x = Math.PI / 2; g.add(boom);
  det.add(rig([0, dY + 1.35, mz - 2.2], [0, dY + 4.6, mz + 0.05], BOND(), 0.014));   // vang
  det.add(rig([0, dY + mh, mz], [0, dY + 0.5, L / 2 + 0.5], BOND(), 0.012));
  det.add(rig([0, dY + mh, mz], [0, dY + 0.6, -L / 2 + 0.6], BOND(), 0.012));
  det.add(rig([0, dY + 2.2, mz], [1.2, dY + 0.2, -3.2], alu, 0.012), rig([0, dY + 2.2, mz], [-1.2, dY + 0.2, -3.2], alu, 0.012));
  const main = makeSail((u, v) => [u * 4.6 * (1 - v * 0.96), v * 11.4], 0xfcfcfd, 4.6, 'fa', 8, 12);
  main.position.set(0, dY + 1.35, mz + 0.06); main.rotation.y = Math.PI / 2; g.add(main); sails.push(main);
  const jib = makeSail((u, v) => [u * 3.5 * (1 - v) + (4.6 - mz) * v, v * 11.2], 0xeef4ff, 3.5, 'fa', 8, 12);
  jib.position.set(0, dY + 0.4, L / 2 + 0.5); jib.rotation.y = Math.PI / 2; g.add(jib); sails.push(jib);
  // ---- korkuluk / can halatı (iç direkler) — tekne boyunca
  det.add(sideRails(H, { n: 14, z0: -L * 0.46, z1: L * 0.42, dy: 0.62, h: 0.6, inset: 0.9, r: 0.022, every: 2, mat: alu }));
  const pen = makeFlag(0.9, 0.34, (x, w, h) => { x.fillStyle = '#e62020'; x.fillRect(0, 0, w, h); });
  pen.position.set(0, dY + 13.0, mz); g.add(pen); flags.push(pen);
  const lamp = new THREE.PointLight(0xffe0a0, 0, 26, 2); lamp.position.set(0, dY + 1.4, -2.4); g.add(lamp); lights.push(lamp);
  det.add(msph(0.09, NAV_RED, 1.1, dY + 0.4, L * 0.36), msph(0.09, NAV_GREEN, -1.1, dY + 0.4, L * 0.36));
  addDetails(g, det);
  return model('Yelkenli Yat', g, L, B, dY, { kind: 'sail', maxSpeed: 16, turn: 0.75, minF: 0.18, up0: 0.3, up1: 1.3, heel: 0.42,
    minThr: 0, sails, flags, lights, lampI: 14, hullBase: 85, accel: 1.1 });
}
// çelik tel (istralya) malzemesi
function BOND() { return M(0x9aa2aa, 0.5, 0.5); }

/* 2) YÜK GEMİSİ (ŞİLEP) — dolgun gövde, yükseltilmiş baş kasara, kıçüstü kamara */
function buildFreighter() {
  const L = 21, B = 5.6;
  const g = new THREE.Group();
  const H = mountHull(g, { L, B, D: 3.6, top: 2.4, bowP: 3.0, sternTaper: 0.20, sternExp: 3.0,
    sheerBow: 0.8, sheerStern: 0.1, sheerExp: 2.6, keelRise: 0.55, chine: 0.45, bilge: 0.62,
    cBot: 0x7a1313, cTop: 0x1d3557, cTrim: 0xdfe6ec, cTransom: 0x12283f, deckColor: 0x56606a });
  const dY = H.deckY, flags = [], lights = [], det = new THREE.Group();
  const WC = M(0xf2f2f2, 0.5), grey = M(0x70777e, 0.6), hatch = M(0x4a5560, 0.62, 0.15);
  // ---- yükseltilmiş baş kasara + borda duvarı
  g.add(mbox(4.6, 0.55, 3.2, grey, 0, dY + 0.27, L * 0.42));
  g.add(mbox(4.7, 0.1, 3.3, WC, 0, dY + 0.57, L * 0.42));
  det.add(windlass(0, dY + 0.6, L * 0.47), anchorGrp(2.3, dY + 0.5, L * 0.44), anchorGrp(-2.3, dY + 0.5, L * 0.44));
  // ---- ambar kapakları (yükseltilmiş, koamingli)
  [6.8, 2.6, -1.6, -5.4].forEach(z => {
    det.add(mbox(3.9, 0.18, 3.3, grey, 0, dY + 0.09, z));
    g.add(mbox(3.6, 0.42, 3.0, hatch, 0, dY + 0.32, z));
    for (let i = 0; i < 4; i++) det.add(mbox(3.6, 0.05, 0.06, STEEL_D, 0, dY + 0.55, z - 1.2 + i * 0.8));
  });
  // ---- kıçüstü kamara (3 katman) + köprü kanatları
  g.add(mbox(4.2, 2.5, 3.2, WC, 0, dY + 1.25, -7.5));
  g.add(mbox(4.4, 0.16, 3.4, grey, 0, dY + 2.55, -7.5));
  g.add(mbox(3.4, 1.4, 2.4, WC, 0, dY + 3.25, -7.7));
  g.add(mbox(5.6, 0.18, 1.7, grey, 0, dY + 3.95, -6.9));                   // köprü kanatları
  for (let i = 0; i < 4; i++) det.add(winStrip(0.06, 0.5, 0.85, WINDOW, 2.11, dY + 3.35, -8.5 + i * 1.1));
  for (let i = 0; i < 4; i++) det.add(winStrip(0.06, 0.5, 0.85, WINDOW, -2.11, dY + 3.35, -8.5 + i * 1.1));
  det.add(winStrip(3.2, 0.55, 0.06, WINDOW_COOL, 0, dY + 3.35, -6.5));
  det.add(winStrip(3.9, 0.4, 0.06, WINDOW, 0, dY + 1.6, -5.88));
  // ---- baca + radar direği + can salları
  g.add(funnel(0, dY + 2.9, -8.7, 0.9, 0.72, 3.4, WC, 0x1d3557));
  g.add(mast(0, dY + 3.5, -6.2, 5.0, grey, 0.07, 0.12));
  const radar = radarUnit(1.0); radar.position.set(0, dY + 8.2, -6.2); g.add(radar);
  for (const sd of [-1, 1]) {
    g.add(lifeboat(sd * 2.4, dY + 2.35, -6.2, 2.4, M(0xff7a1a, 0.6)));
    det.add(davit(sd * 2.4, dY + 2.3, -6.9, 0.9, STEEL_D, sd));
  }
  // ---- vinçler (yeşil-sarı) + korkuluklar
  [4.6, 0.5].forEach(z => { g.add(crane(B * 0.5 + 0.15, dY + 0.4, z, 3.4, 3.2, M(0xd9a01a, 0.5, 0.3), Math.PI)); g.add(crane(-B * 0.5 - 0.15, dY + 0.4, z, 3.4, 3.2, M(0xd9a01a, 0.5, 0.3), Math.PI)); });
  det.add(sideRails(H, { n: 16, z0: -L * 0.30, z1: L * 0.36, dy: 0.7, h: 0.7, every: 3 }));
  g.add(mast(0, dY + 0.5, L * 0.30, 5.4, grey, 0.08, 0.14));
  const tr = makeFlag(1.3, 0.85, FLAG_TR); tr.position.set(0, dY + 6.0, L * 0.30); g.add(tr); flags.push(tr);
  const lamp = new THREE.PointLight(0xffe8c0, 0, 40, 2); lamp.position.set(0, dY + 4.5, -5); g.add(lamp); lights.push(lamp);
  det.add(msph(0.12, NAV_RED, H.hw(L * 0.3), dY + 1.4, L * 0.3), msph(0.12, NAV_GREEN, -H.hw(L * 0.3), dY + 1.4, L * 0.3));
  det.add(portholeRow(H, dY - 0.95, [-8.6, -6.8, -5.0, 2.0, 5.0], 1), portholeRow(H, dY - 0.95, [-8.6, -6.8, -5.0, 2.0, 5.0], -1));
  addDetails(g, det);
  return model('Yük Gemisi', g, L, B, dY, { maxSpeed: 18, turn: 0.33, minF: 1, minThr: -0.35,
    flags, lights, lampI: 26, smoke: new THREE.Vector3(0, dY + 6.6, -8.7), radar, hullBase: 150, accel: 0.75 });
}







