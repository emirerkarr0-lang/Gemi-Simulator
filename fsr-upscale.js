/* ============================================================
   AMD FIDELITYFX SUPER RESOLUTION 1 (FSR 1) — WebGL / Three.js r160
   ------------------------------------------------------------
   Bu modül AMD'nin açık kaynak FSR 1 algoritmasının (MIT lisanslı
   GPUOpen-Effects/FidelityFX-FSR, `ffx_fsr1.h` v1.20210629) WebGL'e
   uyarlanmış gerçek uygulamasıdır. İki aşama tek bir son pass içinde
   çalışır:

     1) EASU (Edge-Adaptive Spatial Upsampling)
        - Düşük çözünürlüklü (render scale) girdiyi 12-tap adaptif
          eliptik çekirdekle hedef (ekran) çözünürlüğüne yükseltir.
        - Girdi PERCEPTUAL (ton eşleme + sRGB sonrası) uzaydadır:
          bu nedenle pass, EffectComposer zincirinde OutputPass'ten
          SONRA gelir (AMD FSR 1 akışıyla aynı sıra).
        - Resmi GLSL yolu `textureGather` (WebGL2 / GLSL ES 3.00)
          kullanır; burada WebGL1 uyumluluğu için gather'ın okuduğu
          12 texel doğrudan `texture2D` ile, tam texel merkezlerinden
          örneklenir (aynı sonuç, 12 örnek). 32-bit float (non-packed)
          varyantı birebir izlenir; AMD'nin yaklaşık rcp/rsqrt
          fonksiyonları yerine tam hassasiyetli karşılıkları kullanılır.

     2) RCAS (Robust Contrast Adaptive Sharpening)
        - EASU çıktısı üzerinde 5-tap keskinleştirme (FSR_RCAS_DENOISE
          kapalı — AMD varsayılanı). Ara hedef RGBA8'dir (bellek dostu).
        - Keskinlik 0 iken RCAS pass'i tamamen atlanır → ara hedef
          oluşturulmaz, ek maliyet yok.

   Tasarım notları:
   - Pass yalnız upscaling AÇIKKEN enabled olur; kapalıyken EffectComposer
     onu hiç render etmez → sıfır GPU maliyeti.
   - Ara (RGBA8) hedef yalnız gerektiğinde (RCAS açıkken) oluşturulur,
     boyut değişince yeniden kullanılır, upscaling kapanınca bırakılır.
   - Girdi hedefi (composer readBuffer) düşük çözünürlüktedir; pass
     doğrudan ekrana (renderer.getDrawingBufferSize = tam çıktı
     çözünürlüğü) yazar. HUD/menüler DOM katmanı olduğu için her zaman
     native çözünürlükte kalır.
============================================================ */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* ---- Hazır FSR modları (render scale = iç çözünürlük / çıktı çözünürlüğü) ----
   AMD FSR 1'in standart oranları 1.5x / 1.7x / 2.0x / 3.0x'tir. Bu projede
   render scale %50'nin altına inmemesi istendiği için modlar 50–100% aralığına
   eşlenmiştir: Quality en yüksek iç çözünürlük, Ultra Performance en düşük. */
export const FSR_MODES = {
  quality:          { scale: 0.77 },   // ≈ 1.30x  (en yüksek iç çözünürlük)
  balanced:         { scale: 0.67 },   // ≈ 1.50x
  performance:      { scale: 0.59 },   // ≈ 1.70x
  ultraperformance: { scale: 0.50 },   //   2.00x  (en düşük iç çözünürlük)
  custom:           { scale: null }    // kullanıcı slider ile belirler (%50–%100)
};
export const FSR_DEFAULT_SCALE = 0.77;

/** Modun render scale değeri (custom → verilen ölçek, %50–%100'e kırpılır). */
export function fsrScaleFor(mode, customScale) {
  if (mode === 'custom') {
    const s = Number(customScale);
    return Math.min(1, Math.max(0.5, Number.isFinite(s) ? s : FSR_DEFAULT_SCALE));
  }
  return (FSR_MODES[mode] || FSR_MODES.quality).scale;
}

const FSR_VERTEX = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/* ---- EASU — AMD FSR 1 (ffx_fsr1.h: FsrEasuCon / FsrEasuSetF / FsrEasuTapF / FsrEasuF)
   Girdi: ton eşlenmiş + sRGB kodlanmış düşük çözünürlüklü görüntü.
   Çıktı: hedef çözünürlükte EASU yükseltilmiş görüntü. */
export const FsrEasuShader = {
  name: 'FsrEasuShader',
  uniforms: {
    tDiffuse: { value: null },
    // con0 = (inW/outW, inH/outH, 0.5*inW/outW - 0.5, 0.5*inH/outH - 0.5)
    uCon0:    { value: new THREE.Vector4(1, 1, 0, 0) },
    // girdi texel boyutunun tersi (1/inW, 1/inH)
    uInvSrc:  { value: new THREE.Vector2(1, 1) }
  },
  vertexShader: FSR_VERTEX,
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec4 uCon0;
    uniform vec2 uInvSrc;

    // 12-tap çekirdeğin tek bir texeli (tam texel merkezinden örneklenir).
    vec3 fsrTap(vec2 fp, vec2 off) {
      return texture2D(tDiffuse, (fp + off + 0.5) * uInvSrc).rgb;
    }
    // Luma x2 (AMD: b*0.5 + (r*0.5 + g))
    float fsrLuma(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }

    // FsrEasuTapF — bir tap için ağırlıklı katkı (negatif loblu Lanczos2 yaklaşımı).
    void easuTapF(inout vec3 aC, inout float aW, vec2 off, vec2 dir, vec2 len2, float lob, float clp, vec3 c) {
      vec2 v;
      v.x = off.x * dir.x + off.y * dir.y;
      v.y = off.x * (-dir.y) + off.y * dir.x;
      v *= len2;
      float d2 = min(dot(v, v), clp);
      float wB = 0.4 * d2 - 1.0;
      float wA = lob * d2 - 1.0;
      wB *= wB;
      wA *= wA;
      wB = 1.5625 * wB - 0.5625;
      float w = wB * wA;
      aC += c * w;
      aW += w;
    }

    // FsrEasuSetF — gradyan yönü ve kenar uzunluğu (bilinear ağırlıklı).
    void easuSetF(inout vec2 dir, inout float len, vec2 pp, float w,
                  float lA, float lB, float lC, float lD, float lE) {
      float dc = lD - lC;
      float cb = lC - lB;
      float lenX = 1.0 / max(max(abs(dc), abs(cb)), 0.000001);
      float dirX = lD - lB;
      dir.x += dirX * w;
      lenX = clamp(abs(dirX) * lenX, 0.0, 1.0);
      lenX *= lenX;
      len += lenX * w;
      float ec = lE - lC;
      float ca = lC - lA;
      float lenY = 1.0 / max(max(abs(ec), abs(ca)), 0.000001);
      float dirY = lE - lA;
      dir.y += dirY * w;
      lenY = clamp(abs(dirY) * lenY, 0.0, 1.0);
      lenY *= lenY;
      len += lenY * w;
    }

    void main() {
      // Çıktı pikselinin tamsayı konumu (EASU 'ip').
      vec2 ip = floor(gl_FragCoord.xy);
      // 'f' texelinin girdi uzayındaki konumu.
      vec2 pp = ip * uCon0.xy + uCon0.zw;
      vec2 fp = floor(pp);
      pp -= fp;

      // 12-tap çekirdek:
      //    b c
      //  e f g h
      //  i j k l
      //    n o
      vec3 b = fsrTap(fp, vec2( 0.0, -1.0));
      vec3 c = fsrTap(fp, vec2( 1.0, -1.0));
      vec3 e = fsrTap(fp, vec2(-1.0,  0.0));
      vec3 f = fsrTap(fp, vec2( 0.0,  0.0));
      vec3 g = fsrTap(fp, vec2( 1.0,  0.0));
      vec3 h = fsrTap(fp, vec2( 2.0,  0.0));
      vec3 i = fsrTap(fp, vec2(-1.0,  1.0));
      vec3 j = fsrTap(fp, vec2( 0.0,  1.0));
      vec3 k = fsrTap(fp, vec2( 1.0,  1.0));
      vec3 l = fsrTap(fp, vec2( 2.0,  1.0));
      vec3 n = fsrTap(fp, vec2( 0.0,  2.0));
      vec3 o = fsrTap(fp, vec2( 1.0,  2.0));

      float bL = fsrLuma(b), cL = fsrLuma(c), eL = fsrLuma(e), fL = fsrLuma(f);
      float gL = fsrLuma(g), hL = fsrLuma(h), iL = fsrLuma(i), jL = fsrLuma(j);
      float kL = fsrLuma(k), lL = fsrLuma(l), nL = fsrLuma(n), oL = fsrLuma(o);

      // Yön ve uzunluk birikimi (4 bilinear bölge).
      vec2 dir = vec2(0.0);
      float len = 0.0;
      easuSetF(dir, len, pp, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
      easuSetF(dir, len, pp, pp.x * (1.0 - pp.y),           cL, fL, gL, hL, kL);
      easuSetF(dir, len, pp, (1.0 - pp.x) * pp.y,           fL, iL, jL, kL, nL);
      easuSetF(dir, len, pp, pp.x * pp.y,                   gL, jL, kL, lL, oL);

      // Normalize (sıfıra yakınken güvenli).
      vec2 dir2 = dir * dir;
      float dirR = dir2.x + dir2.y;
      if (dirR < 1.0 / 32768.0) {
        dir = vec2(1.0, 0.0);
      } else {
        dir *= inversesqrt(dirR);
      }
      len *= 0.5;
      len *= len;
      // Köşegende sqrt(2)'ye uzayan çekirdek.
      float stretch = dot(dir, dir) / max(max(abs(dir.x), abs(dir.y)), 0.000001);
      vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
      // Kenar miktarına göre pencere kayması.
      float lob = 0.5 + ((0.25 - 0.04) - 0.5) * len;
      float clp = 1.0 / max(lob, 0.0001);

      // 4 en yakın texel sınırı (dering).
      vec3 min4 = min(min(f, g), min(j, k));
      vec3 max4 = max(max(f, g), max(j, k));

      // 12 tap ağırlıklı toplam.
      vec3 aC = vec3(0.0);
      float aW = 0.0;
      easuTapF(aC, aW, vec2( 0.0, -1.0) - pp, dir, len2, lob, clp, b);
      easuTapF(aC, aW, vec2( 1.0, -1.0) - pp, dir, len2, lob, clp, c);
      easuTapF(aC, aW, vec2(-1.0,  1.0) - pp, dir, len2, lob, clp, i);
      easuTapF(aC, aW, vec2( 0.0,  1.0) - pp, dir, len2, lob, clp, j);
      easuTapF(aC, aW, vec2( 0.0,  0.0) - pp, dir, len2, lob, clp, f);
      easuTapF(aC, aW, vec2(-1.0,  0.0) - pp, dir, len2, lob, clp, e);
      easuTapF(aC, aW, vec2( 1.0,  1.0) - pp, dir, len2, lob, clp, k);
      easuTapF(aC, aW, vec2( 2.0,  1.0) - pp, dir, len2, lob, clp, l);
      easuTapF(aC, aW, vec2( 2.0,  0.0) - pp, dir, len2, lob, clp, h);
      easuTapF(aC, aW, vec2( 1.0,  0.0) - pp, dir, len2, lob, clp, g);
      easuTapF(aC, aW, vec2( 1.0,  2.0) - pp, dir, len2, lob, clp, o);
      easuTapF(aC, aW, vec2( 0.0,  2.0) - pp, dir, len2, lob, clp, n);

      // Normalize + dering (4 komşu min/max aralığına kırp).
      vec3 pix = clamp(aC / max(aW, 0.00001), min4, max4);
      gl_FragColor = vec4(pix, 1.0);
    }
  `
};

/* ---- RCAS — AMD FSR 1 (ffx_fsr1.h: FsrRcasF)
   EASU çıktısı (perceptual) üzerinde 5-tap kontrast-uyarlamalı keskinleştirme.
   Con: con.x = exp2(-stops). Buradaki uSharp 0..1 doğrudan ölçektir:
   0 = kapalı, 1 = AMD'nin izin verdiği en yüksek keskinlik (0 stop). */
export const FsrRcasShader = {
  name: 'FsrRcasShader',
  uniforms: {
    tDiffuse: { value: null },
    uInvDst:  { value: new THREE.Vector2(1, 1) },
    uSharp:   { value: 0.5 }
  },
  vertexShader: FSR_VERTEX,
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec2 uInvDst;
    uniform float uSharp;

    // Yüksek hassasiyetli rcp (0'a yakın değerde NaN üretmemek için güvenli).
    float safeRcp(float x) {
      if (abs(x) < 0.000001) x = (x < 0.0) ? -0.000001 : 0.000001;
      return 1.0 / x;
    }

    void main() {
      vec2 ip = floor(gl_FragCoord.xy);
      // Minimum 3x3 komşuluk:
      //    b
      //  d e f
      //    h
      vec3 b = texture2D(tDiffuse, (ip + vec2( 0.0, -1.0) + 0.5) * uInvDst).rgb;
      vec3 d = texture2D(tDiffuse, (ip + vec2(-1.0,  0.0) + 0.5) * uInvDst).rgb;
      vec3 e = texture2D(tDiffuse, (ip + vec2( 0.0,  0.0) + 0.5) * uInvDst).rgb;
      vec3 f = texture2D(tDiffuse, (ip + vec2( 1.0,  0.0) + 0.5) * uInvDst).rgb;
      vec3 h = texture2D(tDiffuse, (ip + vec2( 0.0,  1.0) + 0.5) * uInvDst).rgb;

      // Luma x2.
      float bL = b.b * 0.5 + (b.r * 0.5 + b.g);
      float dL = d.b * 0.5 + (d.r * 0.5 + d.g);
      float eL = e.b * 0.5 + (e.r * 0.5 + e.g);
      float fL = f.b * 0.5 + (f.r * 0.5 + f.g);
      float hL = h.b * 0.5 + (h.r * 0.5 + h.g);
      // (AMD burada isteğe bağlı gürültü azaltma için kullanır; FSR_RCAS_DENOISE kapalıyken
      //  yalnız luma değerleri hesaplanır — derleyici ölü kodu eler.)

      // Çemberin min/max'ı.
      float mn4R = min(min(min(b.r, d.r), f.r), h.r);
      float mn4G = min(min(min(b.g, d.g), f.g), h.g);
      float mn4B = min(min(min(b.b, d.b), f.b), h.b);
      float mx4R = max(max(max(b.r, d.r), f.r), h.r);
      float mx4G = max(max(max(b.g, d.g), f.g), h.g);
      float mx4B = max(max(max(b.b, d.b), f.b), h.b);

      // Tepe aralığı sabitleri (peakC = (1.0, -4.0)).
      float peakX = 1.0;
      float peakY = -4.0;

      // Sınırlayıcılar (yüksek hassasiyetli rcp).
      float hitMinR = min(mn4R, e.r) * safeRcp(4.0 * mx4R);
      float hitMinG = min(mn4G, e.g) * safeRcp(4.0 * mx4G);
      float hitMinB = min(mn4B, e.b) * safeRcp(4.0 * mx4B);
      float hitMaxR = (peakX - max(mx4R, e.r)) * safeRcp(4.0 * mn4R + peakY);
      float hitMaxG = (peakX - max(mx4G, e.g)) * safeRcp(4.0 * mn4G + peakY);
      float hitMaxB = (peakX - max(mx4B, e.b)) * safeRcp(4.0 * mn4B + peakY);

      float lobeR = max(-hitMinR, hitMaxR);
      float lobeG = max(-hitMinG, hitMaxG);
      float lobeB = max(-hitMinB, hitMaxB);

      // FSR_RCAS_LIMIT = 0.25 - 1/16 = 0.1875
      float lobe = max(-0.1875, min(max(lobeR, max(lobeG, lobeB)), 0.0)) * uSharp;

      // Çözümleme (4*|lobe| + 1 ile normalize).
      float rcpL = 1.0 / (4.0 * lobe + 1.0);
      vec3 pix = (lobe * (b + d + h + f) + e) * rcpL;
      gl_FragColor = vec4(clamp(pix, 0.0, 1.0), 1.0);
    }
  `
};

/* ---- FSR PASS: EASU (+ gerekiyorsa RCAS) ----
   EffectComposer zincirinin SON pass'i olarak çalışır. Girdi readBuffer
   (düşük çözünürlüklü, tone mapping + sRGB uygulanmış), çıktı tam ekran
   çözünürlüğü (renderToScreen) veya writeBuffer. */
export class FsrEasuRcasPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;      // çıktıyı writeBuffer'a yazmıyoruz (son pass)
    this.sharpness = 0.5;        // 0..1 (RCAS)
    this.materialEasu = new THREE.ShaderMaterial({
      name: FsrEasuShader.name,
      uniforms: THREE.UniformsUtils.clone(FsrEasuShader.uniforms),
      vertexShader: FsrEasuShader.vertexShader,
      fragmentShader: FsrEasuShader.fragmentShader,
      depthTest: false,
      depthWrite: false
    });
    this.materialRcas = new THREE.ShaderMaterial({
      name: FsrRcasShader.name,
      uniforms: THREE.UniformsUtils.clone(FsrRcasShader.uniforms),
      vertexShader: FsrRcasShader.vertexShader,
      fragmentShader: FsrRcasShader.fragmentShader,
      depthTest: false,
      depthWrite: false
    });
    this.fsQuadEasu = new FullScreenQuad(this.materialEasu);
    this.fsQuadRcas = new FullScreenQuad(this.materialRcas);
    this._mid = null;                       // RCAS ara hedefi (yalnız RCAS açıkken)
    this._dst = new THREE.Vector2();
  }

  setSharpness(s) {
    const v = Number(s);
    this.sharpness = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
  }

  // EffectComposer boyut değişiminde çağırır; gerçek boyutlar her karede
  // readBuffer / drawingBuffer'dan okunur (ekstra durum tutulmaz).
  setSize(/* width, height */) {}

  _ensureIntermediate(w, h) {
    if (this._mid && this._mid.width === w && this._mid.height === h) return this._mid;
    this.releaseIntermediate();
    this._mid = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false
    });
    this._mid.texture.name = 'FSR.intermediate';
    return this._mid;
  }

  /** RCAS ara hedefini serbest bırak (upscaling kapalıyken bellek tutulmaz). */
  releaseIntermediate() {
    if (!this._mid) return;
    try { this._mid.dispose(); } catch (_) {}
    this._mid = null;
  }

  render(renderer, writeBuffer, readBuffer /*, deltaTime, maskActive */) {
    if (!readBuffer) return;
    const srcW = Math.max(1, Math.floor(readBuffer.width));
    const srcH = Math.max(1, Math.floor(readBuffer.height));
    let dstW, dstH;
    if (this.renderToScreen) {
      renderer.getDrawingBufferSize(this._dst);
      dstW = Math.max(1, this._dst.x);
      dstH = Math.max(1, this._dst.y);
    } else {
      dstW = Math.max(1, Math.floor(writeBuffer.width));
      dstH = Math.max(1, Math.floor(writeBuffer.height));
    }

    // EASU sabitleri — FsrEasuCon (CPU'da float hassasiyetle).
    const eu = this.materialEasu.uniforms;
    eu.tDiffuse.value = readBuffer.texture;
    eu.uCon0.value.set(
      srcW / dstW, srcH / dstH,
      0.5 * srcW / dstW - 0.5, 0.5 * srcH / dstH - 0.5
    );
    eu.uInvSrc.value.set(1 / srcW, 1 / srcH);

    const sharp = this.sharpness;
    const dstTarget = this.renderToScreen ? null : writeBuffer;

    if (sharp > 0.001) {
      // 1) EASU → tam çözünürlüklü ara hedef (RGBA8)
      const mid = this._ensureIntermediate(dstW, dstH);
      renderer.setRenderTarget(mid);
      this.fsQuadEasu.render(renderer);
      // 2) RCAS → ekran / hedef
      const ru = this.materialRcas.uniforms;
      ru.tDiffuse.value = mid.texture;
      ru.uInvDst.value.set(1 / dstW, 1 / dstH);
      ru.uSharp.value = sharp;
      renderer.setRenderTarget(dstTarget);
      this.fsQuadRcas.render(renderer);
    } else {
      // Keskinlik 0 → RCAS atlanır (ara hedef YOK, tek pass).
      renderer.setRenderTarget(dstTarget);
      this.fsQuadEasu.render(renderer);
    }
  }

  dispose() {
    this.releaseIntermediate();
    try { this.materialEasu.dispose(); } catch (_) {}
    try { this.materialRcas.dispose(); } catch (_) {}
    try { this.fsQuadEasu.dispose(); } catch (_) {}
    try { this.fsQuadRcas.dispose(); } catch (_) {}
  }
}
