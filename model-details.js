import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================
   PBR DOKU MOTORU — prosedürel · önbellekli · çok haritalı
   ------------------------------------------------------------
   Her yüzey türü için:
     • Albedo / Base Color (sRGB)
     • Normal Map          (linear)
     • Roughness Map       (linear)
     • Metalness Map       (linear)  — yalnız metal yüzeyler
   Çözünürlük kaliteye bağlı: 256 / 512 / 1024 / 2048.
   Her (tür|boyut) BİR kez üretilir → kare başına doku üretimi YOK.
   script.js → configureTextures() ile kalite/anahtarları ayarlar.
============================================================ */
const QSIZE = { low: 256, mid: 512, high: 1024, ultra: 2048 };
const TEXQ = { quality: 'high', normal: true, rough: true, pbr: true, aniso: 8 };
const pbrCache = new Map();
const varCache = new Map();      // aynı (tür|boyut|repeat) için paylaşılan klon setleri
function nowSize() { return QSIZE[TEXQ.quality] || 1024; }
function disposeSet(set) { if (!set) return; for (const k in set) { const t = set[k]; if (t && t.dispose) { try { t.dispose(); } catch (_) {} } } }
export function configureTextures(o = {}) {
  let dirty = false;
  if (o.quality && QSIZE[o.quality] && o.quality !== TEXQ.quality) { TEXQ.quality = o.quality; dirty = true; }
  if (typeof o.normal === 'boolean') TEXQ.normal = o.normal;
  if (typeof o.rough === 'boolean') TEXQ.rough = o.rough;
  if (typeof o.pbr === 'boolean') { if (o.pbr !== TEXQ.pbr) dirty = true; TEXQ.pbr = o.pbr; }
  if (typeof o.aniso === 'number') TEXQ.aniso = Math.max(1, Math.min(16, o.aniso | 0));
  if (dirty) { pbrCache.forEach(disposeSet); pbrCache.clear(); varCache.forEach(disposeSet); varCache.clear(); }
}
export function textureSettings() { return TEXQ; }
function mkCanvas(size) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }
function toTex(canvas, srgb, rep, aniso) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.max(1, aniso || TEXQ.aniso);
  if (rep) t.repeat.set(rep[0], rep[1]);
  t.needsUpdate = true;
  return t;
}
// Height (gri) haritasından Sobel tabanlı normal haritası üretir.
function normalFromHeight(hCan, strength) {
  const s = hCan.width, src = hCan.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, s, s).data;
  const out = mkCanvas(s), octx = out.getContext('2d'), img = octx.createImageData(s, s);
  const st = strength || 2;
  const H = (x, y) => src[(((((y % s) + s) % s) * s) + ((((x % s) + s) % s))) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * st, dy = (H(x, y + 1) - H(x, y - 1)) * st;
    const il = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    const nx = -dx * il, ny = -dy * il, nz = il;
    const i = (y * s + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0); return out;
}
// Height haritasından roughness/metalness (gri) türetir: yüzey detayıyla uyumlu pürüzlülük.
function deriveGray(hCan, base, amp) {
  const s = hCan.width, src = hCan.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, s, s).data;
  const out = mkCanvas(s), o = out.getContext('2d'), img = o.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const h = src[i * 4] / 255; let v = base + (h - 0.5) * amp; v = v < 0 ? 0 : v > 1 ? 1 : v;
    const g = (v * 255) | 0; img.data[i * 4] = g; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = g; img.data[i * 4 + 3] = 255;
  }
  o.putImageData(img, 0, 0); return out;
}
const RR = (a, b) => a + Math.random() * (b - a);
function fill(x, c, s) { x.fillStyle = c; x.fillRect(0, 0, s, s); }
function speckle(x, c, a, n, sz, s) { x.globalAlpha = a; x.fillStyle = c; for (let i = 0; i < n; i++) { const q = sz * (0.5 + Math.random()); x.fillRect(Math.random() * s, Math.random() * s, q, q); } x.globalAlpha = 1; }
function grainLines(x, c, a, n, vert, s) { x.globalAlpha = a; x.strokeStyle = c; x.lineWidth = 1; for (let i = 0; i < n; i++) { const p = Math.random() * s; x.beginPath(); if (vert) { x.moveTo(p, 0); x.lineTo(p + RR(-3, 3), s); } else { x.moveTo(0, p); x.lineTo(s, p + RR(-3, 3)); } x.stroke(); } x.globalAlpha = 1; }

// Renk (albedo) çizimleri — tür başına. Eski 256 tabanlı çizimler s/256 ölçeğiyle çalışır.
function colorDraw(kind, x, s) {
  const u = s / 256, sc = n => Math.round(n * u);
  switch (kind) {
    case 'grain': fill(x, '#ffffff', s); speckle(x, '#7d8a72', 0.10, sc(520), 1.6 * u, s); speckle(x, '#fffdf0', 0.10, sc(320), 1.4 * u, s); grainLines(x, '#8b9a86', 0.05, 40, false, s); break;
    case 'plank': fill(x, '#a9743c', s); { const w = s / 5; for (let i = 0; i < 5; i++) { x.fillStyle = '#8a5a2b'; x.fillRect(0, i * w, s, 3 * u); x.fillStyle = 'rgba(255,225,180,.10)'; x.fillRect(0, i * w + 3 * u, s, 2 * u); } } grainLines(x, '#6d4620', 0.22, 90, true, s); speckle(x, '#5c3a18', 0.16, 120, 1.8 * u, s); break;
    case 'wood': fill(x, '#b07a3e', s); { const w = s / 4; for (let i = 0; i < 4; i++) { x.fillStyle = '#875528'; x.fillRect(0, i * w, s, 3 * u); x.fillStyle = 'rgba(255,230,190,.10)'; x.fillRect(0, i * w + 3.5 * u, s, 2 * u); } } grainLines(x, '#6b4620', 0.26, 120, true, s); for (let k = 0; k < 4; k++) { const cx = RR(0, s), cy = RR(0, s); x.strokeStyle = 'rgba(60,38,16,.35)'; x.lineWidth = 1.5 * u; for (let r = 2 * u; r < 9 * u; r += 2 * u) { x.beginPath(); x.ellipse(cx, cy, r, r * 0.62, 0, 0, 6.283); x.stroke(); } } speckle(x, '#5a3916', 0.14, 120, 1.6 * u, s); break;
    case 'deck': fill(x, '#c69a63', s); { const w = s / 6; for (let i = 0; i < 6; i++) { x.fillStyle = '#8f6634'; x.fillRect(0, i * w, s, 4 * u); } } grainLines(x, '#7a5528', 0.22, 150, true, s); speckle(x, '#6e4a1f', 0.12, 140, 1.6 * u, s); break;
    case 'canvas': fill(x, '#eee9dd', s); { x.strokeStyle = 'rgba(90,78,57,0.10)'; x.lineWidth = 1; for (let n = 0; n < s; n += 4 * u) { x.beginPath(); x.moveTo(0, n); x.lineTo(s, n); x.stroke(); } x.strokeStyle = 'rgba(90,78,57,0.20)'; for (let n = 0; n < s; n += 32 * u) { x.beginPath(); x.moveTo(n, 0); x.lineTo(n, s); x.stroke(); } } speckle(x, '#c9c0a8', 0.10, 140, 1.6 * u, s); break;
    case 'cloth': fill(x, '#cdc6b8', s); { x.strokeStyle = 'rgba(80,74,62,.10)'; for (let n = 0; n < s; n += 3 * u) { x.beginPath(); x.moveTo(0, n); x.lineTo(s, n); x.stroke(); x.beginPath(); x.moveTo(n, 0); x.lineTo(n, s); x.stroke(); } } speckle(x, '#a89e8c', 0.10, 160, 1.6 * u, s); break;
    case 'plaster': fill(x, '#e9e3d6', s); speckle(x, '#b9b0a0', 0.16, sc(420), 2.2 * u, s); speckle(x, '#ffffff', 0.16, sc(260), 2 * u, s); grainLines(x, '#c9c0b0', 0.07, 26, false, s); break;
    case 'roof': fill(x, '#8d4a34', s); { const t = s / 8; for (let r = 0; r < 8; r++) { const y = r * t; for (let c2 = 0; c2 < 8; c2++) { const off = (r % 2) * (t / 2); x.fillStyle = ((c2 + r) % 2) ? '#7c4030' : '#98553c'; x.fillRect(c2 * t + off, y, t - 2 * u, t - 2 * u); } x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(0, y + t - 3 * u, s, 3 * u); } } break;
    case 'stone': fill(x, '#9c9c94', s); speckle(x, '#7e7e78', 0.22, sc(520), 2.4 * u, s); speckle(x, '#c2c2b8', 0.16, sc(320), 2 * u, s); grainLines(x, '#6f6f69', 0.12, 34, false, s); break;
    case 'rock': fill(x, '#78766f', s); speckle(x, '#565550', 0.30, sc(620), 2.6 * u, s); speckle(x, '#a8a69e', 0.20, sc(300), 2.2 * u, s); grainLines(x, '#4a4944', 0.16, 30, false, s); break;
    case 'metal': fill(x, '#b9c0c6', s); grainLines(x, '#8f979e', 0.22, 150, true, s); grainLines(x, '#e6ecf0', 0.14, 90, true, s); speckle(x, '#6f767c', 0.08, 90, 1.6 * u, s); break;
    case 'bark': fill(x, '#6f5133', s); grainLines(x, '#4e3620', 0.30, 120, true, s); grainLines(x, '#8f6b45', 0.20, 60, true, s); speckle(x, '#3d2a17', 0.18, 180, 1.8 * u, s); break;
    case 'leather': fill(x, '#2f3134', s); { const y2 = s / 12; for (let y = 0; y < s; y += y2) { x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(0, y, s, 3 * u); x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(0, y + y2 - 4 * u, s, 4 * u); } } speckle(x, '#4a4d52', 0.14, 200, 2 * u, s); break;
    case 'carbon': fill(x, '#24282e', s); { x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 2 * u; for (let i = -s; i < s; i += 8 * u) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + s, s); x.stroke(); } x.strokeStyle = 'rgba(0,0,0,.5)'; for (let i = -s; i < s; i += 8 * u) { x.beginPath(); x.moveTo(i + 4 * u, 0); x.lineTo(i + s + 4 * u, s); x.stroke(); } } break;
    case 'paper': fill(x, '#e3d3a8', s); speckle(x, '#c8b78c', 0.22, sc(420), 3 * u, s); speckle(x, '#f4ecd2', 0.20, sc(260), 2.6 * u, s); grainLines(x, '#b9a679', 0.10, 24, false, s); break;
    case 'scale': fill(x, '#dfe6ea', s); { const t = s / 16; for (let r = 0; r < 16; r++) for (let c2 = 0; c2 < 16; c2++) { const off = (r % 2) * (t / 2); x.strokeStyle = 'rgba(70,90,105,.25)'; x.beginPath(); x.arc(c2 * t + off, r * t, t / 2, 0, Math.PI); x.stroke(); } } speckle(x, '#ffffff', 0.12, 160, 1.6 * u, s); break;
    case 'rope': fill(x, '#b8a57d', s); { x.strokeStyle = 'rgba(120,100,70,.45)'; x.lineWidth = 3 * u; for (let i = -s; i < s; i += 12 * u) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + s, s); x.stroke(); } x.strokeStyle = 'rgba(255,240,210,.25)'; x.lineWidth = 2 * u; for (let i = -s; i < s; i += 12 * u) { x.beginPath(); x.moveTo(i + 6 * u, 0); x.lineTo(i + s + 6 * u, s); x.stroke(); } } break;
    case 'sand': fill(x, '#e6d3a3', s); speckle(x, '#cdb88a', 0.20, sc(700), 1.6 * u, s); speckle(x, '#fbf3dc', 0.18, sc(400), 1.4 * u, s); { x.strokeStyle = 'rgba(180,160,120,.14)'; x.lineWidth = 1; for (let n = 0; n < s; n += 10 * u) { x.beginPath(); x.moveTo(0, n); x.lineTo(s, n + RR(-4, 4) * u); x.stroke(); } } break;
    case 'dirt': fill(x, '#6b5334', s); speckle(x, '#4a3a22', 0.30, sc(600), 2.4 * u, s); speckle(x, '#8a6f45', 0.22, sc(360), 2 * u, s); speckle(x, '#3a2c18', 0.18, 140, 3 * u, s); break;
    case 'leaf': fill(x, '#3f7a35', s); speckle(x, '#2f5f28', 0.24, sc(500), 2.4 * u, s); speckle(x, '#63a04a', 0.20, sc(320), 2 * u, s); { x.strokeStyle = 'rgba(20,50,18,.35)'; x.lineWidth = 1.4 * u; for (let n = 0; n < 24; n++) { const p = RR(0, s); x.beginPath(); x.moveTo(p, 0); x.lineTo(p + RR(-10, 10) * u, s); x.stroke(); } } break;
    case 'marble': fill(x, '#e8e6e0', s); speckle(x, '#cfcabf', 0.16, sc(300), 2.6 * u, s); { x.strokeStyle = 'rgba(90,90,100,.22)'; x.lineWidth = 1.4 * u; for (let n = 0; n < 14; n++) { let px = RR(0, s), py = 0; x.beginPath(); x.moveTo(px, py); while (py < s) { px += RR(-16, 16) * u; py += RR(10, 26) * u; x.lineTo(px, py); } x.stroke(); } } break;
    case 'glass': fill(x, '#cfe6ee', s); speckle(x, '#eaf7fb', 0.10, 120, 3 * u, s); break;
    case 'fish': fill(x, '#7fa8c0', s); speckle(x, '#5d86a0', 0.24, sc(420), 2.2 * u, s); { const t = s / 14; for (let r = 0; r < 14; r++) for (let c2 = 0; c2 < 14; c2++) { const off = (r % 2) * (t / 2); x.strokeStyle = 'rgba(40,70,90,.22)'; x.beginPath(); x.arc(c2 * t + off, r * t, t / 2.2, 0, Math.PI); x.stroke(); } } speckle(x, '#e8f2f7', 0.12, 140, 1.6 * u, s); break;
    default: fill(x, '#9c9c94', s); speckle(x, '#7e7e78', 0.20, sc(400), 2.4 * u, s);
  }
}
// Yükseklik (height) çizimleri — normal haritası ve roughness türetimi için gri ton.
function heightDraw(kind, x, s) {
  const u = s / 256, sc = n => Math.round(n * u);
  const hl = (col, p, thick) => { x.fillStyle = col; x.fillRect(0, p, s, Math.max(1, thick)); };
  switch (kind) {
    case 'plank': case 'wood': case 'deck': {
      fill(x, '#8a8a8a', s);
      const npl = (kind === 'deck') ? 6 : 4, w = s / npl;
      for (let i = 0; i < npl; i++) { hl('#4a4a4a', i * w, 3 * u); hl('#c4c4c4', i * w + 3 * u, 2 * u); }
      grainLines(x, '#5a5a5a', 0.4, kind === 'wood' ? 120 : 90, true, s); grainLines(x, '#c8c8c8', 0.3, 40, true, s);
      if (kind === 'wood') for (let k = 0; k < 4; k++) { const cx = RR(0, s), cy = RR(0, s); x.strokeStyle = '#3a3a3a'; x.lineWidth = 2 * u; for (let r = 2 * u; r < 9 * u; r += 2 * u) { x.beginPath(); x.arc(cx, cy, r, 0, 6.283); x.stroke(); } }
      break;
    }
    case 'stone': case 'rock': fill(x, '#808080', s); speckle(x, '#5a5a5a', 0.5, sc(700), 3 * u, s); speckle(x, '#c0c0c0', 0.5, sc(500), 2.6 * u, s); grainLines(x, '#3a3a3a', 0.4, 40, false, s); break;
    case 'metal': fill(x, '#b4b4b4', s); grainLines(x, '#8a8a8a', 0.5, 180, true, s); grainLines(x, '#d0d0d0', 0.4, 120, true, s); break;
    case 'rope': fill(x, '#909090', s); { x.strokeStyle = '#5a5a5a'; x.lineWidth = 4 * u; for (let i = -s; i < s; i += 12 * u) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + s, s); x.stroke(); } x.strokeStyle = '#c8c8c8'; x.lineWidth = 2 * u; for (let i = -s; i < s; i += 12 * u) { x.beginPath(); x.moveTo(i + 6 * u, 0); x.lineTo(i + s + 6 * u, s); x.stroke(); } } break;
    case 'canvas': case 'cloth': fill(x, '#9a9a9a', s); { x.strokeStyle = '#6a6a6a'; for (let n = 0; n < s; n += 4 * u) { x.beginPath(); x.moveTo(0, n); x.lineTo(s, n); x.stroke(); } for (let n = 0; n < s; n += 4 * u) { x.beginPath(); x.moveTo(n, 0); x.lineTo(n, s); x.stroke(); } } break;
    case 'scale': case 'fish': fill(x, '#909090', s); { const t = s / 16; for (let r = 0; r < 16; r++) for (let c2 = 0; c2 < 16; c2++) { const off = (r % 2) * (t / 2); x.strokeStyle = '#5a5a5a'; x.lineWidth = 1.6 * u; x.beginPath(); x.arc(c2 * t + off, r * t, t / 2, 0, Math.PI); x.stroke(); } } break;
    case 'sand': fill(x, '#a0a0a0', s); speckle(x, '#808080', 0.5, sc(500), 1.6 * u, s); speckle(x, '#c0c0c0', 0.5, sc(500), 1.6 * u, s); break;
    case 'dirt': fill(x, '#808080', s); speckle(x, '#505050', 0.6, sc(600), 2.6 * u, s); speckle(x, '#b0b0b0', 0.5, sc(360), 2 * u, s); break;
    case 'leaf': fill(x, '#9a9a9a', s); { x.strokeStyle = '#5a5a5a'; x.lineWidth = 1.6 * u; for (let n = 0; n < 30; n++) { const p = RR(0, s); x.beginPath(); x.moveTo(p, 0); x.lineTo(p + RR(-8, 8) * u, s); x.stroke(); } } break;
    case 'marble': fill(x, '#b0b0b0', s); { x.strokeStyle = '#808080'; x.lineWidth = 1.4 * u; for (let n = 0; n < 12; n++) { let px = RR(0, s), py = 0; x.beginPath(); x.moveTo(px, py); while (py < s) { px += RR(-14, 14) * u; py += RR(12, 24) * u; x.lineTo(px, py); } x.stroke(); } } break;
    case 'carbon': fill(x, '#9a9a9a', s); { x.strokeStyle = '#6a6a6a'; x.lineWidth = 2 * u; for (let i = -s; i < s; i += 8 * u) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + s, s); x.stroke(); } } break;
    case 'roof': fill(x, '#909090', s); { const t = s / 8; for (let r = 0; r < 8; r++) { const y = r * t; for (let c2 = 0; c2 < 8; c2++) { const off = (r % 2) * (t / 2); x.fillStyle = ((c2 + r) % 2) ? '#7a7a7a' : '#a6a6a6'; x.fillRect(c2 * t + off + 1, y + 1, t - 3 * u, t - 3 * u); } } } break;
    case 'leather': fill(x, '#909090', s); speckle(x, '#6a6a6a', 0.5, sc(300), 3 * u, s); speckle(x, '#b8b8b8', 0.5, sc(240), 3 * u, s); break;
    case 'bark': fill(x, '#808080', s); grainLines(x, '#4a4a4a', 0.6, 150, true, s); grainLines(x, '#c0c0c0', 0.5, 70, true, s); break;
    default: fill(x, '#a0a0a0', s); speckle(x, '#7a7a7a', 0.5, sc(400), 2.4 * u, s); speckle(x, '#c4c4c4', 0.5, sc(300), 2 * u, s);
  }
}
const SPEC = {
  wood:    { repeat: [1, 1],       rough: 0.80, metal: 0.00, nrm: 2.4 },
  deck:    { repeat: [0.3, 0.16],  rough: 0.85, metal: 0.00, nrm: 2.2 },
  plank:   { repeat: [1, 1],       rough: 0.82, metal: 0.00, nrm: 2.4 },
  canvas:  { repeat: [1, 1],       rough: 0.90, metal: 0.00, nrm: 1.6 },
  cloth:   { repeat: [2, 2],       rough: 0.90, metal: 0.00, nrm: 1.6 },
  grain:   { repeat: [72, 72],     rough: 0.95, metal: 0.00, nrm: 1.3 },
  plaster: { repeat: [2, 2],       rough: 0.92, metal: 0.00, nrm: 1.2 },
  stone:   { repeat: [2, 2],       rough: 0.90, metal: 0.00, nrm: 1.8 },
  rock:    { repeat: [2, 2],       rough: 0.95, metal: 0.00, nrm: 2.4 },
  roof:    { repeat: [3, 3],       rough: 0.85, metal: 0.00, nrm: 1.7 },
  metal:   { repeat: [2, 1],       rough: 0.35, metal: 0.85, nrm: 1.5 },
  bark:    { repeat: [1, 3],       rough: 0.95, metal: 0.00, nrm: 2.4 },
  leather: { repeat: [1, 1],       rough: 0.85, metal: 0.00, nrm: 1.6 },
  carbon:  { repeat: [2, 2],       rough: 0.35, metal: 0.40, nrm: 1.3 },
  paper:   { repeat: [1, 1],       rough: 0.90, metal: 0.00, nrm: 1.0 },
  scale:   { repeat: [4, 4],       rough: 0.45, metal: 0.20, nrm: 1.5 },
  rope:    { repeat: [3, 3],       rough: 0.95, metal: 0.00, nrm: 2.2 },
  sand:    { repeat: [48, 48],     rough: 0.95, metal: 0.00, nrm: 1.1 },
  dirt:    { repeat: [40, 40],     rough: 0.95, metal: 0.00, nrm: 1.4 },
  leaf:    { repeat: [3, 3],       rough: 0.80, metal: 0.00, nrm: 1.4 },
  marble:  { repeat: [2, 2],       rough: 0.25, metal: 0.15, nrm: 1.1 },
  glass:   { repeat: [1, 1],       rough: 0.08, metal: 0.05, nrm: 0.5 },
  fish:    { repeat: [1, 1],       rough: 0.40, metal: 0.25, nrm: 1.4 }
};
// Ultra profilde doku boyutu YALNIZ önemli yüzeylerde 2048; diğerleri 1024 (GPU belleği güvenli).
const IMPORTANT = { wood: 1, deck: 1, plank: 1, metal: 1, stone: 1, rock: 1 };
function pbrSet(kind) {
  const full = nowSize();
  const size = (full >= 2048 && !IMPORTANT[kind]) ? 1024 : full;
  const key = kind + '|' + size + '|' + (TEXQ.pbr ? 1 : 0);
  if (pbrCache.has(key)) return pbrCache.get(key);
  const spec = SPEC[kind] || SPEC.stone;
  const colCan = mkCanvas(size); colorDraw(kind, colCan.getContext('2d'), size);
  const set = { map: toTex(colCan, true, spec.repeat) };
  if (TEXQ.pbr) {
    const hCan = mkCanvas(Math.min(size, 1024)); heightDraw(kind, hCan.getContext('2d', { willReadFrequently: true }), hCan.width);
    set.normalMap = toTex(normalFromHeight(hCan, spec.nrm), false, spec.repeat);
    if (TEXQ.rough) set.roughnessMap = toTex(deriveGray(hCan, spec.rough, 0.5), false, spec.repeat);
    if (spec.metal > 0.01) set.metalnessMap = toTex(deriveGray(hCan, spec.metal, 0.18), false, spec.repeat);
  }
  pbrCache.set(key, set);
  return set;
}
// Albedo (renk) dokusu — surfaceTexture/detailTexture eski imzalarıyla korunur.
export function surfaceTexture(kind) { return pbrSet(kind).map; }
export function detailTexture(kind) { return pbrSet(kind).map; }
function cloneRep(t, x, y) { if (!t) return t; const c = t.clone(); c.needsUpdate = true; c.anisotropy = TEXQ.aniso; c.repeat.set(x, y == null ? x : y); return c; }
// Aynı (tür|boyut|repeat) kombinasyonu için klonları BİR kez üret ve paylaş → doku çoğalması yok.
function variantSet(kind, x, y) {
  const size = (nowSize() >= 2048 && !IMPORTANT[kind]) ? 1024 : nowSize();
  const ry = (y == null) ? x : y;
  const key = kind + '|' + size + '|' + (TEXQ.pbr ? 1 : 0) + '|' + x + '|' + ry;
  if (varCache.has(key)) return varCache.get(key);
  const base = pbrSet(kind), v = { map: cloneRep(base.map, x, ry) };
  if (base.normalMap) v.normalMap = cloneRep(base.normalMap, x, ry);
  if (base.roughnessMap) v.roughnessMap = cloneRep(base.roughnessMap, x, ry);
  if (base.metalnessMap) v.metalnessMap = cloneRep(base.metalnessMap, x, ry);
  varCache.set(key, v);
  return v;
}
// Malzemeye PBR haritalarını uygular (zaten dokuluysa atlar). PBR kapalıysa yalnız albedo.
export function applyPBR(mat, kind, x, y) {
  if (!mat) return mat;
  mat.userData = mat.userData || {};
  mat.userData.__pbr = { kind, x, y };          // yeniden uygulama için türü hatırla
  if (mat.map) return mat;
  const spec = SPEC[kind] || SPEC.stone;
  const custom = !(x === undefined || (x === 1 && (y === null || y === undefined)));
  const set = custom ? variantSet(kind, x, y) : pbrSet(kind);
  if (TEXQ.pbr) {
    if (TEXQ.normal && set.normalMap) { mat.normalMap = set.normalMap; const ns = Math.min(2.0, Math.max(0.45, spec.nrm * 0.85)); mat.normalScale = new THREE.Vector2(ns, ns); }
    if (TEXQ.rough && set.roughnessMap) mat.roughnessMap = set.roughnessMap;
    if (set.metalnessMap) mat.metalnessMap = set.metalnessMap;
  }
  if (set.map) mat.map = set.map;
  mat.needsUpdate = true;
  return mat;
}
/* PBR haritalarını GÜNCEL kalite/anahtarlara göre yeniden uygular veya kaldırır.
   Profil/kalite değişince MEVCUT malzemelerde de PBR doğru duruma gelir (ultra'da geri gelir). */
export function refreshPBR(mat) {
  const info = mat && mat.userData && mat.userData.__pbr;
  if (!mat || !info) return;
  const spec = SPEC[info.kind] || SPEC.stone;
  const custom = !(info.x === undefined || (info.x === 1 && (info.y === null || info.y === undefined)));
  const set = custom ? variantSet(info.kind, info.x, info.y) : pbrSet(info.kind);
  if (TEXQ.pbr) {
    if (TEXQ.normal && set.normalMap) { mat.normalMap = set.normalMap; const ns = Math.min(2.0, Math.max(0.45, spec.nrm * 0.85)); mat.normalScale = new THREE.Vector2(ns, ns); }
    else { mat.normalMap = null; }
    mat.roughnessMap = (TEXQ.rough && set.roughnessMap) ? set.roughnessMap : null;
    mat.metalnessMap = set.metalnessMap || null;
  } else {
    mat.normalMap = null; mat.roughnessMap = null; mat.metalnessMap = null;
  }
  if (set.map) mat.map = set.map;
  mat.needsUpdate = true;
}
export function withTexture(mat, kind, x = 1, y = null) { return applyPBR(mat, kind, x, y); }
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
  const wood = applyPBR(material(0x92613b, 0.8), 'wood', 1, 1);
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