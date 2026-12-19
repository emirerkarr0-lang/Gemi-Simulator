/* ============================================================
   FİLO GLB ÜRETİCİSİ (Project Fleet Reborn — Forge)
   ------------------------------------------------------------
   Bu dosya, `assets/models/ships/fleet-XX-*.glb` modellerinin TEK
   kaynağıdır (`node tools/build-fleet-glb.mjs` ile derlenir).

   DİNAMİK PARÇALAR: Oyun içinde hareket eden parçalar (yelken, bayrak,
   dümen, dümen çarkı, yan çark, pervane) statik gövde batch'ine KARIŞMAZ.
   Her biri kendi pivotlu düğümünde toplanır: `DYN_SAIL_*`, `DYN_FLAG_*`,
   `DYN_RUDDER*`, `DYN_WHEEL`, `DYN_PADDLE_*`, `DYN_PROP_*`.
   Oyun bu düğümleri döndürerek animasyon üretir (script.js → GLB.animateParts).
   ============================================================ */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const V = (...p) => new T.Vector3(...p),
  pi = Math.PI,
  signs = [-1, 1];
function tex(type) {
  const cv = document.createElement("canvas"),
    n = (cv.width = cv.height = 512),
    c = cv.getContext("2d");
  let seed = 77;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = "#f8eee2";
  c.fillRect(0, 0, n, n);
  if (type === "wood")
    for (let i = 0; i < 4800; i++) {
      let y = rand() * 512,
        x = rand() * 512;
      c.strokeStyle = `rgba(51,15,0,${rand() * 0.22})`;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 20, y + rand() * 6 - 3, x + rand() * 120, y);
      c.stroke();
    }
  if (type === "skull" || type === "sail") {
    c.strokeStyle = "#bea074";
    c.lineWidth = 5;
    c.strokeRect(9, 9, 494, 494);
    c.lineWidth = 2;
    c.strokeRect(18, 18, 476, 476);
    if (type === "skull") {
      c.fillStyle = "#aa1723";
      c.fillRect(0, 0, 512, 512);
      c.strokeRect(13, 13, 486, 486);
      c.fillStyle = c.strokeStyle = "#ffe7b1";
      c.lineWidth = 18;
      for (const s of signs) {
        c.beginPath();
        c.moveTo(256 - s * 132, 378);
        c.lineTo(256 + s * 132, 257);
        c.stroke();
        for (let k of signs)
          for (let j of signs) {
            c.beginPath();
            c.arc(256 + k * s * 132, 317 - k * 60 + j * 10, 13, 0, pi * 2);
            c.fill();
          }
      }
      c.beginPath();
      c.ellipse(256, 193, 100, 99, 0, 0, 2 * pi);
      c.fill();
      for (let i = -2; i <= 2; i++)
        c.fillRect(246 + 24 * i, 240, 20, 72 - Math.abs(i) * 6);
      c.fillStyle = "#500917";
      for (let s of signs) {
        c.beginPath();
        c.ellipse(256 + s * 43, 209, 31, 24, -s * 0.25, 0, pi * 2);
        c.fill();
      }
      c.beginPath();
      c.moveTo(256, 230);
      c.lineTo(242, 257);
      c.lineTo(270, 257);
      c.fill();
    }
    for (let i = 0; i <= 512; i++) {
      let a = 0.09 + 0.08 * Math.sin((i * pi) / 32);
      c.fillStyle = `rgba(40,10,5,${i % 64 < 2 ? 0.28 : a})`;
      c.fillRect(i, 0, 1, 512);
    }
  }
  let im = c.getImageData(0, 0, n, n);
  for (let i = 0; i < im.data.length; i += 4) {
    let d = rand() * 23;
    for (let j = 0; j < 3; j++) im.data[i + j] -= d;
  }
  c.putImageData(im, 0, 0);
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.SRGBColorSpace;
  t.name = type;
  return t;
}
const textures = {};
export function build({ id: i, name, L, B, kind }) {
  const group = new T.Group();
  group.name = name;
  let batches = new Map();
  /* ---- DİNAMİK PARÇA TOPLAMA ----
     beginDyn/endDyn arasındaki parçalar statik batch'e gitmez; pivotu merkez
     alan tek bir düğümde materyal bazında birleştirilir. Dünya koordinatı
     korunur: düğüm konumu = pivot × S, ölçek = S, geometri = (parça − pivot). */
  const dynGroups = [];
  let dynCur = null, flagN = 0;
  function beginDyn(name, pivot) {
    if (dynCur) return;                       // iç içe dinamik blok yok
    dynCur = { name, px: pivot[0] || 0, py: pivot[1] || 0, pz: pivot[2] || 0, batches: new Map() };
  }
  function endDyn() {
    if (!dynCur) return;
    const d = dynCur; dynCur = null;
    const grp = new T.Group();
    grp.name = d.name;
    grp.position.set(d.px, d.py, d.pz);
    for (const [m, parts] of d.batches) grp.add(new T.Mesh(mergeGeometries(parts), m));
    group.add(grp);
    dynGroups.push(grp);
  }
  function mat(color, type = "paint", metal = 0.1, glow = 0) {
    return new T.MeshStandardMaterial({
      color: "#" + color,
      map: (textures[type] ??= tex(type)),
      metalness: metal,
      roughness: metal > 0.25 ? 0.34 : 0.72,
      side: T.DoubleSide,
      emissive: glow,
    });
  }
  const W = (10 * B) / L,
    sail = kind === "sail",
    pir = i === 0,
    war = pir || i === 9,
    classic = war || i === 16;
  // sheer, stem sharpness, transom, freeboard, keel, finish, livery
  let [rise, sharp, tail, D, K, hue, accent] = [
    [1.32, 0.72, 0.67, 2.55, 1.68, "4d2519", "a30b1b"],
    [0.4, 0.8, 0.52, 1.25, 0.91, "f4efe5", "2767ab"],
    [0.65, 0.48, 0.78, 2.3, 1.4, "22405a", "ed952c"],
    [0.85, 0.52, 0.74, 2, 1.6, "173747", "e25728"],
    [0.38, 0.96, 0.63, 1.4, 0.98, "f9f6e7", "1babae"],
    [0.61, 0.85, 0.82, 1.45, 0.9, "ffffff", "233955"],
    [0.86, 0.66, 0.56, 1.96, 1.25, "1b696d", "ea8c35"],
    [0.33, 0.68, 0.72, 1.38, 0.85, "fff4d6", "b92219"],
    [0.5, 1.1, 0.92, 0.86, 0.61, "df2924", "fff5d9"],
    [0.93, 0.64, 0.62, 2.28, 1.35, "172941", "eed3a2"],
    [0.67, 0.92, 0.89, 1.32, 0.9, "455a63", "d69e49"],
    [0.45, 0.87, 0.86, 0.99, 0.66, "176cb4", "ffffff"],
    [0.47, 0.49, 0.93, 2.1, 1.46, "195373", "df5b2a"],
    [0.26, 0.44, 0.84, 1.85, 1.66, "8d231a", "ffb026"],
    [0.46, 0.58, 0.93, 1.8, 1.15, "194473", "399994"],
    [0.92, 0.55, 0.8, 2.24, 1.34, "963a2a", "e3ac49"],
    [0.74, 0.71, 0.73, 1.63, 1.1, "854224", "dfc08f"],
    [0.22, 1.18, 0.68, 1.12, 0.85, "202f49", "e9412e"],
    [0.63, 0.88, 0.66, 1.37, 1.05, "586978", "9ba9ae"],
    [0.62, 0.78, 0.89, 1.67, 0.96, "20364e", "deab5c"],
    [0.36, 1.31, 0.83, 0.73, 0.56, "222835", "ff690e"],
    [0.32, 1.04, 0.97, 0.85, 0.63, "343041", "c1ff37"],
    [0.72, 0.7, 0.76, 1.84, 1.03, "fcf2df", "dda555"],
  ][i];
  const hull = mat(hue, classic ? "wood" : "paint"),
    trim = mat(accent),
    gold = mat("ffbf54", "paint", 0.49),
    black = mat("17151b"),
    iron = mat("364351", "paint", 0.43),
    wood = mat("884520", "wood"),
    deck = mat("cf9051", "wood"),
    white = mat("fff9e9"),
    glass = mat("17354a", "paint", 0.38, 0x03121a),
    light = mat("ffd58b", "paint", 0, 0xff8d22),
    rope = mat("37231a"),
    brass = classic ? gold : trim,
    rail = classic ? wood : white;
  function put(g, m, p = [0, 0, 0], q) {
    if (q) g.applyQuaternion(q);
    g.translate(...p);
    if (dynCur) {                        // dinamik parça → pivot etrafında topla
      g.translate(-dynCur.px, -dynCur.py, -dynCur.pz);
      if (!dynCur.batches.has(m)) dynCur.batches.set(m, []);
      dynCur.batches.get(m).push(g);
      return;
    }
    if (!batches.has(m)) batches.set(m, []);
    batches.get(m).push(g);
  }
  function box(m, x, y, z, w, h, l, angle = 0) {
    let g = new T.BoxGeometry(w, h, l);
    g.rotateX(angle);
    put(g, m, [x, y, z]);
  }
  function rod(m, a, b, r = 0.035, r2 = r, n = 8) {
    let A = V(...a),
      v = V(...b).sub(A);
    if (v.length() < 0.0001) return;
    put(
      new T.CylinderGeometry(r2, r, v.length(), n),
      m,
      A.addScaledVector(v, 0.5).toArray(),
      new T.Quaternion().setFromUnitVectors(V(0, 1, 0), v.normalize()),
    );
  }
  function ring(m, x, y, z, r, t, axis = 0) {
    const g = new T.TorusGeometry(r, t, 6, 20);
    if (axis === 1) g.rotateY(pi / 2);
    if (axis === 2) g.rotateX(pi / 2);
    put(g, m, [x, y, z]);
  }
  function skin(m, u, v, fn) {
    let g = new T.PlaneGeometry(1, 1, u, v),
      p = g.attributes.position;
    for (let b = 0; b <= v; b++)
      for (let a = 0; a <= u; a++)
        p.setXYZ(b * (u + 1) + a, ...fn(a / u, b / v));
    g.computeVertexNormals();
    put(g, m);
  }
  let multi = [4, 11, 17, 21].includes(i),
    fast = [8, 11, 20, 21].includes(i),
    top = (z) =>
      D +
      rise *
        (Math.max(0, z / 10) ** 3 +
          (war ? 1.14 : 0.32) * Math.max(0, -z / 10) ** 3),
    beam = (z) =>
      Math.max(
        0.025,
        (1 - Math.max(0, z / 10) ** 2.5) ** sharp *
          (1 - (1 - tail) * Math.max(0, -z / 10) ** 2),
      );
  function body(cx, w, len) {
    const pt = (s, t, v) => {
      let z = t * 20 - 10;
      return [
        cx + s * w * beam(z) * (0.068 + 0.932 * v ** (classic ? 0.46 : 0.32)),
        -K + (K + top(z)) * v,
        z * len * (0.84 + 0.16 * v),
      ];
    };
    for (let s of signs) {
      for (let b = 0; b < 10; b++) {
        let m =
          b < 3
            ? classic
              ? wood
              : i === 13
                ? black
                : matKeel
            : b === 3
              ? brass
              : hull;
        skin(m, 28, 2, (t, v) => pt(s, t, (b + v) * 0.1));
        if (classic)
          skin(black, 28, 1, (t, v) => {
            let p = pt(s, t, (b + v * 0.06) * 0.1);
            p[0] += s * 0.012;
            return p;
          });
      }
      for (let t of [0, 1]) skin(hull, 2, 12, (u, v) => pt(s * u, t, v));
      for (let j = 0; j < 28; j++) {
        let z = j / 1.4 - 10,
          z2 = (j + 1) / 1.4 - 10;
        let p = (zz, h) => [cx + s * w * beam(zz), top(zz) + h, zz * len];
        rod(brass, p(z, 0), p(z2, 0), classic ? 0.097 : 0.054);
        if (classic) {
          rod(hull, p(z, 0.13), p(z2, 0.13), 0.13);
          rod(gold, p(z, 0.25), p(z2, 0.25), 0.045);
        }
        if (!fast && j > 0 && j < 27) {
          rod(rail, p(z, 0.02), p(z, 0.67), 0.04);
          for (let y of [0.39, 0.67])
            rod(y === 0.67 ? brass : rail, p(z, y), p(z2, y), 0.032);
        }
      }
    }
    skin(black, 24, 1, (u, v) => pt(2 * v - 1, u, 0));
    for (let k = 0; k < 14; k++)
      skin(k % 2 ? deck : plank, 32, 1, (t, v) => pt((k + v) / 7 - 1, t, 1));
  }
  const plank = mat("e4ab70", "wood"),
    matKeel = mat("882b22");
  if (multi) {
    for (let s of signs) body(s * W * 0.774, W * 0.226, i === 17 ? 0.79 : 1);
    if (i === 17) body(0, W * 0.27, 1);
    box(hull, 0, D - 0.23, 0, 1.55 * W, 0.5, 12);
    box(deck, 0, D + 0.03, 0, 1.52 * W, 0.08, 11.8);
  } else body(0, W, 1);
  function lantern(x, y, z) {
    rod(light, [x, y, z], [x, y + 0.45, z], 0.15, 0.21);
    rod(gold, [x, y + 0.45, z], [x, y + 0.65, z], 0.29, 0.05);
    rod(black, [x, y - 0.12, z], [x, y, z], 0.08, 0.21);
    for (let s of signs)
      rod(black, [x + s * 0.14, y, z], [x + s * 0.19, y + 0.45, z], 0.026);
  }
  function cabin(z, y, w, h, l, m = white, slant = 0.3) {
    box(m, 0, y + h * 0.29, z, w, h * 0.58, l);
    box(glass, 0, y + h * 0.75, z - slant * 0.5, w * 0.97, h * 0.4, l - slant);
    box(m, 0, y + h, z - slant * 0.45, w + 0.19, 0.15, l + 0.16 - slant);
    for (let s of signs) {
      for (let j = 0; j <= Math.ceil(l); j++) {
        let a = z - l / 2 + (j * (l - slant)) / Math.ceil(l);
        rod(
          m,
          [s * w * 0.49, y + h * 0.5, a],
          [s * w * 0.49, y + h, a - 0.14],
          0.068,
        );
      }
      for (let x = -0.48; x < 0.51; x += 0.24)
        rod(
          m,
          [x * w, y + h * 0.5, z + s * l * 0.5 - (s === 1 ? slant : 0)],
          [x * w, y + h, z + s * l * 0.5 - (s === 1 ? slant : 0)],
          0.055,
        );
    }
    return y + h;
  }
  function flag(y, z, m, size = 1) {
    beginDyn("DYN_FLAG_" + flagN++, [0, y, z]);   // pivot = direk tepesi (dalgalanma)
    skin(m, 16, 4, (u, v) => [
      0.32 * Math.sin(8 * u) * size,
      y - (v * 1.05 + 0.22 * Math.sin(4 * u)) * size,
      z - (u * 2.6 - 0.42 * (1 - Math.abs(2 * v - 1)) * u ** 5) * size,
    ]);
    endDyn();
  }
  function mast(z, y, h) {
    rod(iron, [0, y, z], [0, y + h, z], 0.15, 0.05);
    for (let s of signs) {
      rod(iron, [s * 0.8, y, z], [0, y + h * 0.72, z], 0.07);
      rod(white, [0, y + h * 0.6, z], [s * 1.3, y + h * 0.6, z], 0.06);
    }
    box(white, 0, y + h * 0.87, z, 1.53, 0.22, 0.32);
    flag(y + h, z, trim, 0.65);
  }
  function wheel(x, y, z, r) {
    ring(wood, x, y, z, r, 0.068);
    for (let j = 0; j < 10; j++)
      rod(
        gold,
        [x, y, z],
        [
          x + 1.25 * r * Math.cos((j * pi) / 5),
          y + 1.25 * r * Math.sin((j * pi) / 5),
          z,
        ],
        0.036,
      );
    rod(wood, [x, y - r * 1.7, z], [x, y, z], 0.11);
  }
  /* Dümen çarkı — çark göbeği pivot; oyun dümen açısıyla döndürür (DYN_WHEEL).
     Ayak/consol sabittir (dönmez). */
  function dynWheel(x, y, z, r) {
    beginDyn("DYN_WHEEL", [x, y, z]);
    ring(wood, x, y, z, r, 0.068);
    for (let j = 0; j < 10; j++)
      rod(
        gold,
        [x, y, z],
        [
          x + 1.25 * r * Math.cos((j * pi) / 5),
          y + 1.25 * r * Math.sin((j * pi) / 5),
          z,
        ],
        0.036,
      );
    endDyn();
    rod(wood, [x, y - r * 1.7, z], [x, y, z], 0.11);
  }
  // Underwater fittings use the same local waterline as the hull loft.
  if (!fast) {
    for (let x of multi ? [-0.774 * W, 0.774 * W] : [0]) {
      const f = i === 17 ? 0.79 : 1;
      rod(iron, [x, 0.25, -9.8 * f], [x, -K, -9.8 * f], 0.098);
      /* Dümen — hücum kenarı (ön) pivot; oyun dümen açısıyla Y ekseninde döndürür. */
      beginDyn(
        multi ? (x < 0 ? "DYN_RUDDER_PORT" : "DYN_RUDDER_STBD") : "DYN_RUDDER",
        [x, -K * 0.39, -9.85 * f + 0.435],
      );
      box(
        sail ? wood : iron,
        x,
        -K * 0.39,
        -9.85 * f,
        0.19,
        K * 1.31,
        0.87,
        -0.14,
      );
      for (let y of [-0.78, -0.16])
        box(brass, x, y * K, -9.85 * f, 0.23, 0.095, 0.9);
      endDyn();
      if (!sail && i !== 7) {
        for (let k of signs) {
          let X = x + k * 0.77;
          rod(iron, [X, -K * 0.21, -7.6], [X, -K * 0.68, -9.68], 0.125);
          /* Pervane kanatları — göbek pivot; oyun hıza göre Z ekseninde döndürür. */
          beginDyn(k < 0 ? "DYN_PROP_PORT" : "DYN_PROP_STBD", [
            X,
            -K * 0.68,
            -9.62,
          ]);
          for (let j = 0; j < 4; j++) {
            let a = (j * pi) / 2,
              g = new T.SphereGeometry(1, 9, 6);
            g.scale(0.155, 0.36, 0.042);
            g.rotateY(0.52);
            g.rotateZ(a);
            put(g, gold, [
              X - 0.27 * Math.sin(a),
              -K * 0.68 + 0.27 * Math.cos(a),
              -9.62,
            ]);
          }
          endDyn();
        }
      }
    }
    if (!multi)
      for (let k of signs) {
        let x = k * beam(7.65) * W;
        let y = top(7.65);
        rod(black, [x, y, 7.65], [x, y - 1.36, 7.65], 0.072);
        ring(iron, x, y, 7.65, 0.163, 0.046, 1);
        for (let u of signs) {
          rod(iron, [x, y - 1.36, 7.65], [x, y - 1.1, 7.65 + u * 0.42], 0.084);
          rod(
            iron,
            [x, y - 1.1, 7.65 + u * 0.42],
            [x, y - 0.86, 7.65 + u * 0.5],
            0.149,
            0.01,
          );
          rod(iron, [x, y - 0.36, 7.65], [x, y - 0.36, 7.65 + u * 0.38], 0.052);
        }
      }
  }
  if (war) {
    const cloth = mat(pir ? "be1725" : "f6dfac", "sail"),
      crest = pir ? mat("ffffff", "skull") : cloth;
    for (let s of signs) {
      for (let j = 0; j < 10; j++) {
        let z = j * 1.51 - 6.9,
          x = s * beam(z) * W * 0.918,
          y = top(z) - 0.62;
        box(gold, x, y, z, 0.13, 0.73, 0.8);
        box(black, x + s * 0.08, y, z, 0.12, 0.62, 0.7);
        rod(iron, [x, y, z], [x + s * 0.69, y + 0.08, z], 0.22, 0.145);
        rod(
          black,
          [x + s * 0.62, y + 0.08, z],
          [x + s * 0.75, y + 0.09, z],
          0.176,
        );
      }
      for (let j = -8; j < 9; j += 0.5) {
        let y = top(j) - 1.24;
        rod(
          gold,
          [s * W * 0.84 * beam(j), y, j],
          [s * W * 0.84 * beam(j + 0.5), top(j + 0.5) - 1.24, j + 0.5],
          0.07,
        );
      }
      for (let z of [-8.8, -7.25, 7]) {
        let x = s * beam(z) * W;
        lantern(x, top(z) + 0.73, z);
      }
      for (let j = 0; j < 8; j++) {
        let z = -9.6 + j * 0.44;
        box(light, s * 1.91, D + 1.16, z, 0.15, 0.56, 0.32);
        box(gold, s * 2, D + 1.16, z, 0.07, 0.64, 0.04);
      }
    }
    box(hull, 0, D + 0.82, -8, 3.8, 1.78, 4);
    box(deck, 0, D + 1.77, -8, 4.45, 0.2, 4.2);
    for (let s of signs) {
      for (let y of [0.77, 1.54, 1.9, 2.5])
        box(gold, s * 2, D + y, -8, 0.14, 0.09, 4.22);
      for (let j = 0; j < 9; j++)
        box(wood, s * 2, D + 2.2, -6 - j * 0.5, 0.11, 0.62, 0.11);
    }
    for (let j = -3; j <= 3; j++)
      box(light, j * 0.51, D + 1.13, -10.04, 0.4, 0.62, 0.08);
    dynWheel(0, D + 2.75, -6.6, 0.53);
    rod(wood, [0, D, 7], [0, D + 3.92, 15], 0.27, 0.085);
    for (let s of signs) {
      rod(rope, [s * 1.7, D + 0.6, 6], [0, D + 3.9, 15]);
      rod(gold, [s * 1.3, D + 0.7, 8], [0, D + 2.7, 12], 0.12);
    }
    for (let [a, z, h, w, t] of [
      [0, -5.93, 11.4, 5, 2],
      [1, -0.7, 16.1, 8.35, 3],
      [2, 5.05, 13.3, 6.58, pir ? 2 : 3],
    ]) {
      let H = D + h;
      rod(wood, [0, D, z], [0, H, z], 0.26, 0.072);
      flag(H, z, pir ? black : trim, a === 1 ? 1.23 : 0.86);
      for (let j = 0; j < h; j++)
        rod(gold, [0, D + j, z], [0, D + j + 0.085, z], 0.27 - j * 0.011);
      let nest = H - 5;
      rod(hull, [0, nest - 0.5, z], [0, nest, z], 0.44, 0.96);
      ring(gold, 0, nest, z, 0.95, 0.074, 2);
      for (let s of signs) {
        const line = (k, u) => [
          s * (W * beam(z) * (1 - u) + 0.12 * u),
          top(z) + 0.3 + (nest - top(z) - 0.3) * u,
          z + k * (1 - u),
        ];
        for (let k = -1; k <= 1; k += 0.5)
          rod(rope, line(k, 0), line(k, 1), 0.029);
        for (let u = 0.04; u < 0.87; u += 0.046)
          rod(rope, line(-1, u), line(1, u), 0.021);
        rod(
          rope,
          [0, H - 1, z],
          [s * 1.7, D + 1, a === 0 ? -9.8 : z - 4],
          0.036,
        );
      }
      rod(
        rope,
        [0, H - 1, z],
        [0, a === 2 ? D + 3.9 : H - 3, a === 2 ? 15 : z + 5.6],
      );
      if (!pir && a === 0) {
        const P = (u, v) => [
          0.8 * Math.sin(pi * u) * Math.sin(pi * v),
          D + 3.66 + u * 0.44 + v * (3.45 + 3.4 * u),
          z + 1.5 - u * (6.55 + v * 0.7),
        ];
        beginDyn("DYN_SAIL_SPANKER", [0, D + 3.66, z + 1.5]);   // baştankara yelkeni
        skin(cloth, 20, 12, P);
        for (let v of [0, 1]) rod(wood, P(0, v), P(1, v), 0.09);
        endDyn();
        rod(rope, P(1, 1), [0, D + 1, -9.9]);
        continue;
      }
      let Y = H - 1.48;
      for (let j = 0; j < t; j++) {
        let width = w * (1 - 0.21 * (t - 1 - j)),
          height =
            (h - (a === 0 ? 4.2 : 3.05)) *
            (t === 3 ? [0.23, 0.32, 0.45][j] : [0.4, 0.6][j]);
        let pos = (u, v) => {
          let x =
              (u - 0.5) * width * (0.93 + 0.12 * v - 0.13 * Math.sin(pi * v)),
            billow = Math.sin(pi * v);
          return [
            x,
            Y - height * v + 0.46 * v * Math.sin(pi * u),
            z +
              0.2 -
              x * 0.52 +
              billow * (0.59 + 0.7 * Math.sin(pi * u)) +
              0.11 * Math.sin(u * 9 * pi) * billow,
          ];
        };
        const sailPivot = [0, Y, z];                       // seren (üst kenar) pivot
        beginDyn("DYN_SAIL_" + a + "_" + j, sailPivot);
        rod(wood, pos(-0.057, 0), pos(1.057, 0), 0.105);
        skin(a === 1 && j === t - 1 ? crest : cloth, 36, 14, pos);
        for (let u of [0, 1])
          for (let k = 0; k < 10; k++)
            rod(gold, pos(u, k / 10), pos(u, (k + 1) / 10), 0.023);
        endDyn();
        for (let u of [0, 1]) {
          rod(rope, pos(u, 0), [0, Y + 1.56, z], 0.028);
          rod(rope, pos(u, 1), [u ? 1.6 : -1.6, D + 0.44, z - 1.88], 0.031);
        }
        Y -= height + 0.19;
      }
    }
    beginDyn("DYN_SAIL_BOW", [0, D + 2.4, 6]);        // pruva (blister) yelkeni
    skin(cloth, 16, 16, (u, v) => [
      0.66 * Math.sin(pi * u) * Math.sin(pi * v),
      D + 2.4 + v * 9.45 * (1 - u) + u * 1.08,
      6 + 7.99 * u,
    ]);
    endDyn();
  } else if (sail) {
    let cloth = mat(
      i === 17 ? "394367" : i === 16 ? "ffe2b4" : "fffffc",
      "sail",
    );
    cabin(-2, D, W * 1.16, 1.22, i === 16 ? 8 : 5, i === 16 ? wood : white);
    dynWheel(0, D + 1, -5.7, 0.41);
    const mastZ = i === 16 ? [3, -4] : [i === 4 ? 1 : 2.35];
    for (let mi = 0; mi < mastZ.length; mi++) {
      const z = mastZ[mi];
      let h = i === 16 ? (z > 0 ? 14 : 11) : i === 17 ? 21 : i === 4 ? 16 : 18;
      rod(wood, [0, D, z], [0, D + h, z], 0.17, 0.064);
      flag(D + h, z, trim, 0.76);
      for (let s of signs) rod(iron, [s * W * 0.91, D, z], [0, D + h - 0.5, z]);
      for (let side of signs) {
        if (z < 0 && side > 0) continue;
        if (i === 4 && side < 0) {
          const fan = (u, v) => [
            1.8 * Math.sin(pi * u) * Math.sin(pi * v),
            D + 2.1 + v * 13.6 + 0.26 * u,
            z - u * (8.5 - 4.5 * v ** 3),
          ];
          beginDyn("DYN_SAIL_FAN", [0, D + 2.1, z]);   // yelpaze yelken
          for (let k = 0; k < 7; k++) {
            skin(k === 1 || k === 6 ? trim : cloth, 20, 4, (u, v) =>
              fan(u, (k + v) / 7),
            );
            rod(iron, fan(0, k / 7), fan(1, k / 7), 0.045);
          }
          endDyn();
          rod(wood, fan(0, 1), fan(1, 1), 0.07);
          continue;
        }
        if (i === 17 && side > 0) {
          const wing = (u, v) => [
            3.54 * Math.sin(pi * u) * (1 - v),
            D + 1.47 + v * 17.36 + u * 1.5 * (1 - v),
            z + 0.34 + u * 8.54 * (1 - v) + 2.21 * Math.sin(pi * v),
          ];
          beginDyn("DYN_SAIL_WING", [0, D + 1.47, z]); // trimaran kanat yelkeni
          for (let k = 0; k < 5; k++)
            skin(k === 1 || k === 4 ? white : trim, 14, 7, (u, v) =>
              wing((u + k) / 5, v),
            );
          endDyn();
          rod(black, [0, D, 7], [0, D + 2.97, 11.2], 0.114);
          continue;
        }
        let l = side > 0 ? 9.6 - z : i === 16 ? 5.7 : i === 4 ? 7.4 : 10;
        let fn = (u, v) => [
          1.22 * Math.sin(u * pi) * (1 - v),
          D + 2.1 + v * (h - 2.58) + u * 0.6 * (1 - v),
          z + side * (0.18 + l * u * (1 - v * 0.989)),
        ];
        beginDyn("DYN_SAIL_" + mi + (side > 0 ? "S" : "P"), [0, D + 2.1, z]);
        rod(iron, fn(0, 0), fn(1, 0), 0.082);
        for (let k = 0; k < 9; k++)
          skin(k === (i % 4) + 1 || k === 7 ? trim : cloth, 15, 4, (u, v) =>
            fn(u, (k + v) / 9),
          );
        endDyn();
        rod(rope, fn(1, 0), fn(0, 1));
      }
    }
  } else if (fast) {
    let m = i === 20 || i === 21 ? iron : white;
    for (let s of signs) {
      let x = s * W * 0.65;
      rod(trim, [x, D, -9], [x * 0.27, D + 0.44, 7], 0.32, 0.036);
      rod(black, [x, D - 0.23, -8.8], [x, D - 0.29, -10.63], 0.44, 0.32);
      ring(iron, x, D - 0.29, -10.64, 0.3, 0.054);
      if (i === 21 || i === 20)
        box(trim, x, D + 0.64, -7, 0.12, 1.42, 2, -0.24);
    }
    for (let x of i === 21 ? [-1.46, 1.46] : [0]) {
      let z = i === 8 ? -3 : i === 20 ? 0.2 : -1;
      box(m, x, D + 0.21, z, 1.84, 0.52, 6);
      let g = new T.SphereGeometry(1, 20, 12);
      g.scale(0.88, i === 11 ? 1.22 : 0.84, i === 20 ? 2.9 : 2.12);
      put(g, glass, [x, D + 0.47, z]);
      for (let j = 0; j < 6; j++)
        box(iron, x, D + 0.57, z - 2.3 - j * 0.25, 1.5, 0.11, 0.13);
    }
    if (i !== 8) {
      box(trim, 0, D + 1.32, -7, 1.8 * W, 0.14, 1.24);
      for (let s of signs)
        box(iron, s * W * 0.46, D + 0.65, -7, 0.14, 1.32, 0.73, -0.31);
    }
    if (i === 8) {
      for (let s of signs) {
        rod(
          white,
          [s * 0.93, D + 0.33, -6],
          [s * 0.18, D + 0.71, 8],
          0.16,
          0.014,
        );
        fender(s);
      }
      function fender(s) {
        for (let j = 0; j < 4; j++)
          rod(
            iron,
            [s * 0.82, D + 0.21, -6 - j * 0.5],
            [s * 1.23, D + 0.81, -6.6 - j * 0.5],
            0.16,
          );
      }
    }
    if (i === 11) {
      for (let s of signs) {
        let x = s * W * 0.77;
        rod(white, [x, D, -8], [x, D + 0.17, 6], 0.63, 0.13);
        rod(iron, [x, D, -7.99], [x, D, -9.64], 0.61, 0.37);
      }
    }
  } else {
    function funnel(x, z, y, h, r, m) {
      rod(m, [x, y, z], [x, y + h, z - 0.42], r, r * 0.84, 14);
      rod(
        black,
        [x, y + h - 0.3, z - 0.38],
        [x, y + h + 0.1, z - 0.45],
        r * 0.94,
        r * 0.94,
        14,
      );
      ring(gold, x, y + h - 0.31, z - 0.38, r * 0.94, 0.055, 2);
    }
    function cargo(x, y, z, w, h, l, m) {
      box(m, x, y + h / 2, z, w, h, l);
      for (let a of signs)
        for (let j = 0; j < 12; j++)
          box(
            m,
            x + (a * w) / 2,
            y + h / 2,
            z + l * (j / 12 - 0.46),
            0.08,
            h,
            0.09,
          );
    }
    function gun(z, y, r) {
      rod(iron, [0, y, z], [0, y + 0.83 * r, z], r, 0.69 * r);
      for (let s of signs)
        rod(
          black,
          [s * 0.3, y + 0.6 * r, z],
          [s * 0.3, y + 1.17 * r, z + 2.4 * r],
          0.12,
          0.08,
        );
    }
    switch (i) {
      case 2:
      case 12:
      case 13: {
        let y = cabin(-6.8, D, 3.65, 1.69, 4);
        y = cabin(-6.8, y, 4.12, 1.28, 3.22);
        mast(-6, y, 2.65);
        funnel(0, -8.5, D, 4, 0.66, trim);
        if (i === 13) {
          for (let k = -2; k <= 2; k++) {
            let x = k * 0.64;
            rod(
              k % 2 ? white : trim,
              [x, D + 0.48, -4.8],
              [x, D + 0.48, 7],
              0.16,
            );
            for (let z of [-3, 0, 3, 6]) ring(iron, x, D + 0.48, z, 0.2, 0.07);
          }
          for (let z of [-3, 1, 5]) {
            rod(white, [0, D, z], [0, D + 2.1, z], 0.18);
            box(trim, 0, D + 2, z, 4, 0.19, 0.18);
          }
        } else {
          let colors = [
            trim,
            mat("b84424"),
            mat("238b8d"),
            white,
            mat("365685"),
          ];
          for (let j = 0; j < 3; j++)
            for (let k = -1; k <= 1; k++)
              for (let b = 0; b < (i === 2 ? 1 : 2 + (k === 0 && j === 0)); b++)
                cargo(
                  k * 1.38,
                  D + b * 1.14,
                  -2.71 + j * 3.65,
                  1.31,
                  1.12,
                  3.52,
                  colors[(j * 3 + k + b + 1) % 5],
                );
          if (i === 2)
            for (let z of [-4.7, 2.77]) {
              rod(trim, [0, D, z], [0, D + 4, z], 0.16);
              rod(trim, [0, D + 2, z], [1.88, D + 3.88, z + 2], 0.13);
              rod(iron, [0, D + 4, z], [1.88, D + 3.88, z + 2]);
              rod(black, [1.88, D + 3.88, z + 2], [1.88, D + 1.8, z + 2]);
            }
        }
        break;
      }
      case 3: {
        let y = cabin(2, D, 4.3, 2.1, 6, trim);
        mast(2, cabin(2, y, 3.77, 1.69, 3.84), 3);
        for (let s of signs) {
          funnel(s * 1.11, -2.25, D, 4.29, 0.57, trim);
          for (let j = -7; j < 8; j += 2)
            ring(black, s * W * beam(j), D - 0.17, j, 0.66, 0.23, 1);
        }
        rod(iron, [0, D, -5], [0, D + 1.8, -5], 0.49);
        ring(gold, 0, D + 1.76, -5, 0.63, 0.15, 2);
        break;
      }
      case 6:
      case 15: {
        let z = i === 6 ? -2 : 3;
        let y = cabin(z, D, 3.67, 2.21, 5);
        mast(z, y, 4.1);
        funnel(-1.15, z - 2, D, 3.77, 0.39, trim);
        for (let s of signs) {
          let a = i === 6 ? 5 : -7;
          rod(trim, [s * 2, D, a], [s * 1.66, D + 4, a], 0.13);
          rod(trim, [s * 1.66, D + 4, a], [0, D + 4, a], 0.13);
          rod(rope, [s * 1.66, D + 4, a], [s * 1.6, D, z]);
          if (i === 15) {
            rod(iron, [s * 1.66, D + 4, a], [s * 4, D + 3.42, -4], 0.09);
            for (let k = 0; k <= 8; k++)
              rod(
                rope,
                [s * 4, D + 3.42, -4],
                [s * 1.9, D + 0.26, -8 + k * 0.59],
              );
          }
          for (let j = 0; j < 3; j++) {
            let b = (i === 6 ? 2 : -2) + j * Math.sign(a) * 1.24;
            rod(trim, [s * 1.1, D, b], [s * 1.1, D + 1.27, b], 0.53);
            for (let t of [0.25, 1])
              ring(iron, s * 1.1, D + t, b, 0.53, 0.04, 2);
          }
        }
        break;
      }
      case 7:
      case 14: {
        let y = cabin(0, D, 4.61, 1.38, 15);
        y = cabin(0, y, 4.21, 1.3, i === 7 ? 12 : 14);
        mast(4, cabin(3, y, 3.4, 1.12, 4), 2.4);
        if (i === 7) {
          for (let z of [-4, -1]) funnel(0, z, y, 3.86, 0.63, trim);
          for (let s of signs) {
            let x = s * W;
            /* Yan çark (paddle wheel) — X ekseninde döner (DYN_PADDLE_*). */
            beginDyn(s < 0 ? "DYN_PADDLE_PORT" : "DYN_PADDLE_STBD", [x, D, 0]);
            ring(trim, x, D, 0, 2, 0.16, 1);
            for (let j = 0; j < 18; j++) {
              let a = (j * pi) / 9;
              rod(
                trim,
                [x, D, 0],
                [x, D + 2 * Math.sin(a), 2 * Math.cos(a)],
                0.064,
              );
              box(
                wood,
                x,
                D + 2 * Math.sin(a),
                2 * Math.cos(a),
                1,
                0.44,
                0.12,
                a,
              );
            }
            endDyn();
          }
        } else
          for (let s of signs) {
            funnel(s * 1.4, -5, y, 2.19, 0.51, trim);
            for (let z of [-4, -1, 2, 5])
              box(trim, s * 2.32, D + 1.61, z, 0.53, 0.59, 1.93);
          }
        break;
      }
      case 10:
      case 18: {
        let y = cabin(0, D, W * 1.32, 1.73, 6, hull, 0.68);
        if (i === 18) {
          y = cabin(0.84, y, 3, 1.42, 3.65, hull);
          for (let x of [-0.8, 0.8])
            for (let z of [-6, -4.5])
              box(iron, x, D + 0.7, z, 1.46, 1.18, 1.3, -0.4);
          funnel(0, -2.67, y - 1, 2, 0.68, hull);
        }
        mast(0, y, i === 18 ? 4.84 : 2.66);
        gun(5.4, D, i === 18 ? 1.12 : 0.8);
        if (i === 10) gun(-6, D, 0.74);
        break;
      }
      default: {
        let n = i === 5 ? 2 : i === 19 ? 3 : 4;
        let y = D;
        for (let j = 0; j < n; j++) {
          let z =
              i === 19
                ? 0.16 + j * 0.32
                : i === 5
                  ? -1.56 + j * 0.9
                  : -1.56 + j * 0.42,
            l = i === 19 ? 10.65 - 2.27 * j : 13 - j * (i === 5 ? 4.89 : 2.76);
          y = cabin(
            z,
            y,
            W * (1.65 - 0.17 * j),
            i === 22 ? 1.19 : 1.36,
            l,
            white,
            0.95,
          );
          box(brass, 0, y - 0.095, z, W * (1.65 - 0.17 * j), 0.08, l - 0.32);
          for (let s of signs)
            rod(
              iron,
              [s * 1.32, y - 1.4, z - l / 2],
              [s * 1.32, y, z - l / 2 + 0.85],
              0.086,
            );
        }
        mast(-1, y, 2.13);
        if (i !== 5)
          for (let s of signs)
            put(new T.SphereGeometry(0.48, 12, 8), white, [
              s * 0.77,
              y + 0.42,
              -1,
            ]);
        if (i === 5) {
          for (let s of signs) {
            rod(
              white,
              [s * 1.65, D + 1.39, -2.6],
              [s * 1.65, y + 0.64, -4.77],
              0.18,
            );
            rod(white, [0, y + 0.64, -4.77], [s * 1.65, y + 0.64, -4.77], 0.16);
            box(trim, s * 1.23, D + 0.44, 6, 0.94, 0.37, 2.86);
          }
          box(white, 0, D - 0.41, -10.18, 3.87, 0.21, 1.42);
        }
        if (i === 19) {
          rod(white, [0, D, -7.42], [0, D + 1.32, -7.42], 0.52);
          rod(iron, [0, D + 1.32, -7.42], [0, D + 1.53, -7.42], 2.53, 2.53, 32);
          ring(white, 0, D + 1.54, -7.42, 1.95, 0.064, 2);
          for (let k of signs)
            box(white, k * 0.61, D + 1.55, -7.42, 0.23, 0.06, 2.07);
          box(white, 0, D + 1.55, -7.42, 1.35, 0.06, 0.24);
          for (let k = 0; k < 14; k++)
            lantern(
              2.48 * Math.sin((k * pi) / 7),
              D + 1.59,
              -7.42 + 2.48 * Math.cos((k * pi) / 7),
            );
        }
        if (i === 22) {
          for (let z of [-5, -2]) {
            funnel(0, z, D + 3.51, 3.08, 0.68, gold);
            for (let s of signs)
              rod(gold, [s * 1.84, D + 1.34, z - 1], [s * 1.1, y, z], 0.104);
          }
          for (let s of signs)
            for (let j = 0; j < 9; j++) {
              let z = j * 1.72 - 7;
              lantern(s * W * beam(z), top(z) + 0.71, z);
            }
          ring(gold, 0, D + 0.39, 6, 1.19, 0.16, 2);
          rod(glass, [0, D, 6], [0, D + 0.37, 6], 1.18);
          flag(y + 2, -1, gold);
        }
      }
    }
    for (let s of signs)
      for (let j = -7; j < 7; j += 1.32) {
        let x = s * W * beam(j) * 0.942;
        rod(
          glass,
          [x * 0.95, top(j) - 0.56, j],
          [x * 1.025, top(j) - 0.56, j],
          0.164,
        );
        ring(brass, x * 1.025, top(j) - 0.56, j, 0.17, 0.036, 1);
      }
  }
  const S = L / 20;
  for (let [m, parts] of batches) {
    let g = mergeGeometries(parts);
    g.scale(S, S, S);
    let mesh = new T.Mesh(g, m);
    mesh.name = m.map.name + "_" + m.color.getHexString();
    group.add(mesh);
  }
  /* Dinamik düğümler: statik batch ile AYNI dünya koordinatı korunur.
     dünya = pivot × S + S × (parça − pivot) = S × parça */
  for (const grp of dynGroups) {
    grp.position.multiplyScalar(S);
    grp.scale.setScalar(S);
  }
  return group;
}
