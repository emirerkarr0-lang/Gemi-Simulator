import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { surfaceTexture, improveShip, palmFrondGeometry, gullWingGeometry, detailedChest, detailedRod, detailTexture, withTexture, configureTextures, applyPBR, refreshPBR } from './model-details.js?v=32';
import { SHIP_BUILDERS } from './fleet-models.js?v=3';
import { MP } from './multiplayer.js?v=10';
import { Prestige } from './prestige.js?v=1';
import { GamePass } from './gamepass.js?v=2';
import { AssetManager } from './asset-manager.js?v=1';
// ---- Atmosferik ışıklandırma / HDR post-processing (güneş & ay) ----
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

/* ============================================================
   SÜRÜM (VERSION) — X.XX.XX
   ------------------------------------------------------------
   1. hane  (X)  : oyunu kökten/tamamen değiştiren sürümler
   2–3. hane (XX) : yeni özellikler (gemi, eşya, görev, liman…)
   4–5. hane (XX) : küçük yamalar, bug fix ve iyileştirmeler
   Yeni bir şey eklerken YALNIZCA bu satırı artır ve README'deki
   "Sürüm (Version)" başlığındaki günlüğü güncelle.
============================================================ */
const GAME_VERSION = '1.52.00';

/* ============================================================
   YARDIMCILAR
============================================================ */
const $ = id => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
// Ortam yansıması (PMREM/IBL) durumu — rebuildAtmosphere() başlangıçta erişebilsin diye ERKEN tanımlanır.
let _envRT = null, _pmrem = null, _envScene = null, _envSun = null, _envSunY = 99, _envCloud = -1, _envUltra = null;
let _lastPBRKey = '';   // PBR durumu değişim takibi (applySettings başlangıçta çağrılabildiği için erken tanımlı)
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}}
const srandBase = 20240607;
let srand = mulberry32(srandBase);          // ada bitkileri (dünya tohumundan yeniden kurulur)
// Dünya üretimi için tohumlanabilir rastgelelik (her dünya farklı ada/hazine düzeni).
let wRng = mulberry32(1);
const wr = (a = 0, b = 1) => a + wRng() * (b - a);
function seedWorldRng(seed) {
  const s = (seed >>> 0) || 1;
  wRng  = mulberry32((s ^ 0x27d4eb2d) >>> 0);
  srand = mulberry32((Math.imul(s, 2654435761) ^ 0x165667b1) >>> 0);
}
function hash2(x,y,s){const h=Math.sin(x*127.1+y*311.7+s*74.7)*43758.5453;return h-Math.floor(h);}
function vnoise(x,y,s){const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
  return lerp(lerp(hash2(xi,yi,s),hash2(xi+1,yi,s),u),lerp(hash2(xi,yi+1,s),hash2(xi+1,yi+1,s),u),v);}
function fbm(x,y,s){let a=0.5,f=1,sum=0;for(let i=0;i<4;i++){sum+=a*vnoise(x*f,y*f,s+i*3.1);f*=2;a*=0.5;}return sum;}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

/* ============================================================
   RENDERER / SAHNE
============================================================ */
// Renderer, grafik ayarlarına göre yeniden kurulabilir (antialias yalnızca kurulumda verilebilir).
function makeRenderer(aa) {
  const r = new THREE.WebGLRenderer({ antialias: !!aa, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  r.setSize(innerWidth, innerHeight);
  // info.autoReset=false → sayaç kare başına BİR kez sıfırlanır (EffectComposer'ın tüm
  // pass'leri tek karede toplanır) → performans paneli gerçek draw call sayısını okur.
  r.info.autoReset = false;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.domElement.className = 'main';
  document.body.prepend(r.domElement);
  return r;
}
let renderer = makeRenderer(false);
// Kalite ön ayarlarının türettiği çalışma zamanı limitleri (döngüde sıkça okunur).
const GFX = { low: false, rain: 1200, wakeRate: 1, seaDet: 1,
  waterGeo: '114x168' };
// Ada sistemi kalite seviyesi (0 düşük … 3 ultra). applySettings günceller.
let ISLAND_QUALITY = 2;
// Atmosferik ışıklandırma / post-processing zinciri (aşağıda kurulur; grafik ayarlarından denetlenir).
let atmo = null;
let atmoGodSamples = 36;   // god rays örnek sayısı (kalite ayarından; applyAtmosphereSettings günceller)
// GLB asset entegrasyonu — dosyanın sonunda (animate() öncesi) kurulur. `var` → hoisted,
// dünya üretimi bu blok çalışmadan önce çağrılsa bile güvenli (null kontrolü).
var GLB = null;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xaaccee, 0.0012);
// Bu mesafeden uzaktaki adalar renderlanmaz; sis onları zaten gizlediği için fark edilmez.
let RENDER_DIST = 1700;
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 9000);

// Ortak uniformlar
const U = {
  uTime:{value:0}, uAmp:{value:0.6}, uLight:{value:1}, uCloud:{value:0}, uStorm:{value:0},
  uZenith:{value:new THREE.Color(0.12,0.32,0.8)}, uHorizon:{value:new THREE.Color(0.55,0.72,0.9)},
  uSunDir:{value:new THREE.Vector3(0,1,0)}, uSunColor:{value:new THREE.Color(1,0.92,0.78)},
  uFogColor:{value:new THREE.Color(0.55,0.72,0.9)}, uFogDensity:{value:0.0012},
  uAtmo:{value:1}, uOceanRefl:{value:1}   // atmosferik saçılım / deniz yansıması anahtarları
};
const ptScale = { value: 1 };

/* ============================================================
   GÖRÜNÜRLÜK YÖNETİMİ (CULL)
   Kameranın önünde olmayan hiçbir dünya nesnesi çizilmez; ada,
   hazine, yunus, martı, balık sürüsü… hepsi AYNI kayıt defterinden
   geçer. Her nesne için üç eleme birlikte uygulanır:
     1) kamera arkası → nesne tamamen arkada kalıyorsa (void),
     2) görüş konisi  → frustum, nesnenin kapsül küresiyle kesişmiyorsa,
     3) mesafe        → RENDER_DIST sınırının dışındaysa.
   Görünmeyen nesnenin alt ağacı three.js tarafından hiç ziyaret
   edilmez → draw call + matris güncellemesi sıfırlanır.
============================================================ */
const CULL = (() => {
  const items = [];
  const _sph = new THREE.Sphere(), _ctr = new THREE.Vector3(), _dir = new THREE.Vector3();
  const _frustum = new THREE.Frustum(), _mat = new THREE.Matrix4();
  let visibleN = 0;

  /* Yeni bir dünya nesnesini görünürlük sistemine kaydeder.
       cy    : nesne konumuna göre dikey merkez kayması (m)
       r     : kapsül yarıçapı (m) — nesnenin en geniş ölçüsünü kapsamalı
       range : max mesafe (sayı) veya dinamik değer için () => max mesafe (m)
       tag   : hata ayıklama etiketi                                          */
  function add(obj, opt) {
    if (!obj) return null;
    const o = opt || {};
    const it = { obj, cy: o.cy || 0, r: o.r || 8, range: o.range || null,
                 enabled: true, off: false, visible: false, tag: o.tag || '' };
    obj.userData.cull = it;
    items.push(it);
    return it;
  }
  function itemOf(obj) { return (obj && obj.userData && obj.userData.cull) || null; }
  // Sahneden kalkan nesneyi kayıttan düşürür (dünya yeniden kurulurken…).
  function drop(obj) {
    const it = itemOf(obj); if (!it) return null;
    const i = items.indexOf(it); if (i >= 0) items.splice(i, 1);
    delete obj.userData.cull;
    return it;
  }
  // Kalıcı gizle / tekrar aday yap (ör. toplanmış hazine sandığı).
  function hide(obj) { const it = itemOf(obj); if (it) { it.off = true; obj.visible = false; } }
  function show(obj) { const it = itemOf(obj); if (it) it.off = false; }
  // Oyun içi koşul (hava durumu, kalite limiti…) — false ise hiç çizilmez.
  function enable(obj, v) { const it = itemOf(obj); if (it) it.enabled = !!v; }

  // Kamera matrislerinden frustum + ileri vektörünü yeniler.
  function refresh() {
    _mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_mat);
    camera.getWorldDirection(_dir);
  }
  /* Tek bir kürenin görüş konisinde olup olmadığı (balık sürüleri, kümeler…).
     DİKKAT: son refresh()/update() çağrısındaki frustum'u kullanır → ana
     döngüde CULL.update() çağrıldıktan SONRA kullanılmalıdır. */
  function sphereVisible(cx, cy, cz, r) {
    const dx = cx - camera.position.x, dy = cy - camera.position.y, dz = cz - camera.position.z;
    if (dx * _dir.x + dy * _dir.y + dz * _dir.z < -r) return false;    // tamamen arkamızda
    _sph.center.set(cx, cy, cz); _sph.radius = r;
    return _frustum.intersectsSphere(_sph);
  }
  // Kayıtlı tüm nesneleri tek geçişte günceller — kare başına 1 kez.
  function update() {
    refresh();
    const cp = camera.position, fx = _dir.x, fy = _dir.y, fz = _dir.z;
    let n = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i], o = it.obj;
      let vis = !it.off && it.enabled;
      if (vis) {
        _ctr.set(o.position.x, o.position.y + it.cy, o.position.z);
        const dx = _ctr.x - cp.x, dy = _ctr.y - cp.y, dz = _ctr.z - cp.z;
        const rg = it.range;
        const md = rg ? (typeof rg === 'function' ? rg() : rg) : 0;
        if (md > 0 && dx * dx + dz * dz > md * md) vis = false;                     // uzaklık
        else if (dx * fx + dy * fy + dz * fz < -it.r) vis = false;                  // arkamızda → void
        else { _sph.center.copy(_ctr); _sph.radius = it.r; vis = _frustum.intersectsSphere(_sph); }
      }
      o.visible = vis; it.visible = vis; if (vis) n++;
    }
    visibleN = n;
    return n;
  }
  return { add, drop, hide, show, enable, update, sphereVisible, items,
           get visibleCount() { return visibleN; },
           get count() { return items.length; } };
})();

/* ============================================================
   DALGALAR  (JS ve GLSL aynı fonksiyonu kullanır)
============================================================ */
const GRAV = 9.81;
/* GERÇEKÇİ OKYANUS DALGA SPEKTRUMU (Gerstner dalga toplamı)
   [yön(açı), dalga boyu(m), genlik(m)] — uzundan kısaya sıralı.
   Dalga boyları birbirinin tam katı DEĞİLDİR → kolay fark edilen tekrar eden
   yapay desen oluşmaz; farklı yönler birleşerek doğal okyanus hareketi verir. */
const OCEAN_WAVE_DEFS = [
  [ 0.20, 142.0, 0.560],
  [ 1.66,  89.0, 0.380],
  [-0.61,  61.0, 0.268],
  [ 2.79,  43.0, 0.188],
  [ 1.02,  29.0, 0.130],
  [-2.10,  19.5, 0.092],
  [ 0.14,  13.0, 0.066],
  [ 2.45,   8.6, 0.047],
  [-1.22,   5.6, 0.032],
  [ 0.52,   3.6, 0.022]
];
const WAVES = OCEAN_WAVE_DEFS.map(([a, L, A], i) => {
  const k = 2 * Math.PI / L;
  // derin su dispersiyonu: w = sqrt(g*k) → her dalga doğal hızında ilerler
  return { dx: Math.cos(a), dz: Math.sin(a), k, L, A, w: Math.sqrt(GRAV * k), ph: a * 2.7 + i * 1.618 };
});
const WAVE_N = WAVES.length;
const MAX_WAVE = 10;
// Kaliteye göre aktif dalga katmanı (uzun dalgalar her zaman açık; kısa katmanlar kaliteyle eklenir).
function waveCountForQuality(q) { return q === 'low' ? 5 : q === 'mid' ? 7 : q === 'ultra' ? MAX_WAVE : 9; }
let waveAmp = 0.6;
let waveCount = WAVE_N;   // su shader'ındaki uWaveN ile AYNI olmalı (gemi fiziği bu yüksekliği kullanır)
function waveH(x, z, t) {
  let h = 0;
  for (let i = 0; i < waveCount; i++) {
    const w = WAVES[i];
    h += w.A * Math.sin(w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph);
  }
  return h * waveAmp;
}
// Su shader uniform dizileri (sabit uzunluk MAX_WAVE = GLSL döngü sınırı).
function waveUniforms() {
  const a = [], b = [];
  for (let i = 0; i < MAX_WAVE; i++) {
    const w = WAVES[i] || { dx: 1, dz: 0, k: 0.1, A: 0, w: 0.1, ph: 0 };
    a.push(new THREE.Vector4(w.dx, w.dz, w.k, w.A));
    b.push(new THREE.Vector2(w.w, w.ph));
  }
  return { a, b };
}

/* ============================================================
   GÖKYÜZÜ
============================================================ */
const GL_NOISE = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);
 return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm(vec2 p){float a=0.5,s=0.0;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec2(1.7,9.2);a*=0.5;}return s;}
`;
const GL_SKY = `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uCloud; uniform float uAtmo;
vec3 skyBase(vec3 d){
  float y=max(d.y,0.0);
  vec3 c=mix(uHorizon,uZenith,pow(y,0.5));
  float sd=max(dot(d,uSunDir),0.0);
  // GÜNEŞ / AY ışıması — yıldız biçimi YOK: yuvarlağımsı, yumuşak ve güçlü dairesel hale
  float halo=pow(sd,4.0)*0.12+pow(sd,40.0)*0.34+pow(sd,180.0)*0.62;
  c+=uSunColor*halo*(1.0-uCloud*0.8)*smoothstep(-0.22,0.1,uSunDir.y)*(0.22+0.78*uAtmo);
  // iç saçılma: güneşe bakan geniş yarım kürede yumuşak (yuvarlak) ışık yayılımı
  c+=uSunColor*pow(sd,2.2)*0.05*(1.0-uCloud*0.7)*smoothstep(-0.18,0.2,uSunDir.y)*(0.22+0.78*uAtmo);
  return c;
}
`;
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  uniforms: { ...U, uMoonDir:{value:new THREE.Vector3(0,-1,0)}, uStars:{value:0}, uFlash:{value:0},
    uCloudLight:{value:new THREE.Color(1,1,1)}, uCloudDark:{value:new THREE.Color(.5,.5,.55)}, uCloudOff:{value:new THREE.Vector2()}, uMoonPhase:{value:1} },
  vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
  varying vec3 vDir;
  uniform vec3 uMoonDir; uniform float uStars; uniform float uFlash; uniform vec3 uCloudLight; uniform vec3 uCloudDark; uniform vec2 uCloudOff; uniform float uMoonPhase;
  ${GL_NOISE}${GL_SKY}
  void main(){
    vec3 d=normalize(vDir);
    vec3 col=skyBase(d);
    float sd=dot(d,uSunDir);
    // güneş çekirdeği (yumuşak disk) + yuvarlağımsı hale (yıldız biçimi YOK)
    col+=uSunColor*smoothstep(0.9986,0.9999,sd)*5.0*(1.0-uCloud*0.9)*smoothstep(-0.05,0.06,uSunDir.y)*(0.55+0.45*uAtmo);
    col+=uSunColor*pow(max(sd,0.0),700.0)*2.2*(1.0-uCloud*0.9)*smoothstep(-0.05,0.06,uSunDir.y)*(0.25+0.75*uAtmo);
    float md=dot(d,uMoonDir);
    // AY: temiz disk, geniş "ışıma" (glow) YOK — yalnız çok ince kenar parlaklığı
    float mp = 0.20 + 0.80*uMoonPhase;               // dolunay: tam, yeni ay: sönük disk
    col+=vec3(1.0,1.0,1.0)*smoothstep(0.9989,0.99995,md)*uStars*0.82*mp;
    col+=vec3(0.97,0.985,1.0)*pow(max(md,0.0),520.0)*0.30*uStars*(1.0-uCloud*0.6)*(0.3+0.7*uAtmo)*(0.15+0.85*uMoonPhase);
    if(d.y>0.0 && uStars>0.01){
      vec2 sp=d.xz/(d.y+0.35)*70.0; vec2 id=floor(sp); float h=hash(id);
      if(h>0.982){ vec2 f=fract(sp)-0.5-(vec2(hash(id+1.3),hash(id+7.9))-0.5)*0.6;
        float b=smoothstep(0.13,0.0,length(f))*(0.5+0.5*sin(h*400.0));
        col+=vec3(1.0,0.95,0.9)*b*uStars*smoothstep(0.0,0.25,d.y); }
    }
    if(d.y>0.0){
      vec2 uv=d.xz/(d.y+0.14)*1.1+uCloudOff;
      float c=fbm(uv*0.7);
      float cov=smoothstep(1.0-uCloud*0.82-0.04,1.08-uCloud*0.5,c);
      float sh=fbm(uv*0.7+uSunDir.xz*0.25);
      float lit=clamp(0.55+(c-sh)*2.4,0.0,1.0);
      vec3 cc=mix(uCloudDark,uCloudLight,lit);
      float dens=cov*smoothstep(0.0,0.14,d.y);
      col=mix(col,cc,dens*0.96);
    }
    col+=vec3(0.75,0.82,1.0)*uFlash;
    gl_FragColor=vec4(col,1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 40, 20), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

/* ============================================================
   SU
============================================================ */
function polarGeo(rings, segs, r0, r1) {
  const verts = (rings + 1) * (segs + 1);
  const pos = new Float32Array(verts * 3);
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const r = i === 0 ? 0 : r0 * Math.pow(r1 / r0, (i - 1) / (rings - 1));
    for (let j = 0; j <= segs; j++) {
      const a = j / segs * Math.PI * 2, k = (i * (segs + 1) + j) * 3;
      pos[k] = Math.cos(a) * r; pos[k + 1] = 0; pos[k + 2] = Math.sin(a) * r;
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
    const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// Su shader'ı en fazla 16 adayı destekler → slot sayısı sabit.
const ISLAND_SLOTS = 14;
// ---- BÖLGELER ----
// Harita dört bölgeye ayrılır. Her bölge farklı balık nadirliği, hazine kalitesi
// ve düşman profili sunar → keşif motivasyonu.
const REGIONS = [
  { id:'north', name:'Kuzey Suları',        col:'#6fd3ff', tier:[1.20,1.25,0.90,0.65], qBias:-0.02,
    desc:'Berrak sular · uskumru ve levrek bolluğu' },
  { id:'east',  name:'Doğu Resifleri',      col:'#ffd24a', tier:[0.85,1.00,1.30,1.05], qBias:0.04,
    desc:'Resifler · nadir balıklar ve zengin hazineler' },
  { id:'south', name:'Güney Fırtına Hattı', col:'#ff6b6b', tier:[1.10,0.90,1.15,1.40], qBias:0.07,
    desc:'Tehlikeli sular · efsanevi avlar' },
  { id:'west',  name:'Batı Sisli Koyları',  col:'#b46bff', tier:[0.90,1.30,1.15,1.20], qBias:0.10,
    desc:'Sisli koylar · mistik hazineler' }
];
function regionIndexAt(x, z) {
  const a = Math.atan2(z, x);
  if (a >= -Math.PI/4 && a < Math.PI/4) return 1;        // doğu
  if (a >= Math.PI/4 && a < Math.PI*3/4) return 2;       // güney
  if (a < -Math.PI/4 && a >= -Math.PI*3/4) return 0;     // kuzey
  return 3;                                              // batı
}
function regionAt(x, z) { return REGIONS[regionIndexAt(x, z)]; }
const harborIslands = [];
const harborLamps = [];
/* ---- LİMAN ARAMA İNDEKSİ (Phase 2) ----
   harborId → ada eşlemesi. Önceden kodun birçok yerinde `harborIslands.find(h => h.harborId===X)`
   çağrılıyordu; bu, işçi AI'si gibi sıcak yollarda her karede O(liman) tarama demekti.
   Dünya kurulduğunda (generateWorld) indeks bir kez hazırlanır; dünya değişince yenilenir. */
const harborById = new Map();
function rebuildHarborIndex() {
  harborById.clear();
  for (let i = 0; i < harborIslands.length; i++) {
    const I = harborIslands[i];
    if (I && I.harborId) harborById.set(I.harborId, I);
  }
}
/* ---- BİYOMLAR ----
   Her adanın bir biyomu vardır: arazi renkleri, yükseklik profili, bitki örtüsü
   ve haritadaki rengi biyoma göre değişir → dünyalar görsel olarak çeşitlenir.
   Renkler [r,g,b] (0..1) vertex rengidir; arazi dokusu bununla çarpılır.
   veg: bitki örtüsü oranları (palm=palmiye, pine=çam, crystal=kristal,
   ice=buz kütlesi, dead=kuru ağaç). */
/* Her biyom artık bir ADA TİPİDİR: arazi paleti + yükseklik profili +
   KIYI GEOMETRİSİ (şekil profili) + bitki örtüsü karışımını birlikte tanımlar.
   `shape` alanı procedural ada motoruna hangi kıyı/arazi karakterinin
   üretileceğini söyler → aynı motordan TAMAMEN FARKLI adalar çıkar. */
const BIOMES = [
  { id:'tropic',   name:'Tropikal',    col:'#3f8a3a', hMul:1.00, pow:1.10, tex:'grain',
    sand:[0.84,0.70,0.44], grass:[0.06,0.26,0.05], forest:[0.02,0.12,0.03], rock:[0.30,0.27,0.22], reef:[0.06,0.46,0.40],
    wet:[0.50,0.40,0.25], cliff:[0.34,0.30,0.25], snow:[0.90,0.94,0.98],
    veg:{ palm:0.95, broad:0.30, pine:0.00, shrub:0.45, grass:1.00, fern:0.20, dead:0.00, crystal:0.00, ice:0.00, rock:0.55 }, density:1.00,
    shape:{ type:'beach', heightMul:1.00, pow:1.45, beachW:0.10, beachH:1.05, rough:0.55, cliff:0.10,
            bays:2, pens:1, peaks:1, peakMul:0.35, harm:1.00, terrace:0, snow:0, reefW:1.15 } },
  { id:'forest',   name:'Ormanlı',     col:'#2f6b34', hMul:1.12, pow:1.15, tex:'grain',
    sand:[0.64,0.55,0.35], grass:[0.04,0.20,0.05], forest:[0.02,0.10,0.04], rock:[0.24,0.23,0.20], reef:[0.05,0.30,0.28],
    wet:[0.40,0.34,0.22], cliff:[0.28,0.27,0.23], snow:[0.90,0.94,0.98],
    veg:{ palm:0.14, broad:0.85, pine:0.60, shrub:0.60, grass:1.00, fern:0.80, dead:0.05, crystal:0.00, ice:0.00, rock:0.35 }, density:1.15,
    shape:{ type:'hills', heightMul:1.05, pow:1.20, beachW:0.035, beachH:0.70, rough:0.75, cliff:0.20,
            bays:1, pens:1, peaks:2, peakMul:0.40, harm:0.95, terrace:0, snow:0, reefW:1.00 } },
  { id:'volcanic', name:'Volkanik',    col:'#4a3a3a', hMul:1.35, pow:1.70, tex:'rock',
    sand:[0.10,0.09,0.10], grass:[0.10,0.08,0.09], forest:[0.06,0.05,0.06], rock:[0.17,0.15,0.15], reef:[0.04,0.20,0.22],
    wet:[0.16,0.15,0.16], cliff:[0.14,0.13,0.14], snow:[0.55,0.56,0.58],
    veg:{ palm:0.00, broad:0.00, pine:0.00, shrub:0.15, grass:0.22, fern:0.00, dead:0.70, crystal:0.08, ice:0.00, rock:0.60 }, density:0.55,
    shape:{ type:'cone', heightMul:1.55, pow:1.70, beachW:0.020, beachH:0.45, rough:0.50, cliff:0.70,
            bays:1, pens:0, peaks:1, peakMul:1.10, harm:0.90, terrace:0.26, snow:0, crater:true, reefW:0.85 } },
  { id:'arctic',   name:'Buzul',       col:'#bfe6f5', hMul:0.78, pow:0.90, tex:'plaster',
    sand:[0.88,0.93,0.97], grass:[0.80,0.88,0.94], forest:[0.55,0.70,0.82], rock:[0.42,0.50,0.58], reef:[0.20,0.45,0.60],
    wet:[0.66,0.74,0.82], cliff:[0.52,0.60,0.68], snow:[0.96,0.99,1.00],
    veg:{ palm:0.00, broad:0.00, pine:0.50, shrub:0.20, grass:0.30, fern:0.00, dead:0.00, crystal:0.08, ice:0.65, rock:0.45 }, density:0.60,
    shape:{ type:'hills', heightMul:0.85, pow:1.00, beachW:0.050, beachH:0.55, rough:0.50, cliff:0.18,
            bays:1, pens:0, peaks:2, peakMul:0.35, harm:0.85, terrace:0, snow:0.72, reefW:1.05 } },
  { id:'coral',    name:'Mercan',      col:'#ff9ecb', hMul:0.62, pow:0.85, tex:'grain',
    sand:[0.97,0.88,0.82], grass:[0.16,0.55,0.44], forest:[0.10,0.36,0.32], rock:[0.46,0.41,0.45], reef:[0.10,0.68,0.72],
    wet:[0.70,0.62,0.58], cliff:[0.50,0.46,0.48], snow:[0.96,0.99,1.00],
    veg:{ palm:0.92, broad:0.10, pine:0.00, shrub:0.50, grass:0.85, fern:0.10, dead:0.00, crystal:0.06, ice:0.00, rock:0.30 }, density:0.85,
    shape:{ type:'atoll', heightMul:0.55, pow:1.80, beachW:0.16, beachH:0.65, rough:0.40, cliff:0.05,
            bays:1, pens:2, peaks:0, peakMul:0.00, harm:1.10, terrace:0, snow:0, atoll:true, reefW:1.70 } },
  { id:'redrock',  name:'Kızıl Kaya',  col:'#c1522a', hMul:1.10, pow:1.25, tex:'rock',
    sand:[0.72,0.40,0.22], grass:[0.55,0.30,0.15], forest:[0.34,0.18,0.10], rock:[0.46,0.24,0.15], reef:[0.14,0.28,0.30],
    wet:[0.48,0.27,0.15], cliff:[0.52,0.28,0.18], snow:[0.92,0.92,0.90],
    veg:{ palm:0.18, broad:0.10, pine:0.00, shrub:0.30, grass:0.32, fern:0.05, dead:0.50, crystal:0.05, ice:0.00, rock:0.55 }, density:0.55,
    shape:{ type:'mesa', heightMul:1.20, pow:1.30, beachW:0.020, beachH:0.50, rough:0.50, cliff:0.75,
            bays:1, pens:1, peaks:2, peakMul:0.45, harm:1.00, terrace:0.34, snow:0, reefW:0.90 } },
  { id:'mystic',   name:'Mistik',      col:'#8a5cff', hMul:1.05, pow:1.20, tex:'stone',
    sand:[0.48,0.44,0.60], grass:[0.22,0.18,0.44], forest:[0.13,0.10,0.30], rock:[0.25,0.21,0.36], reef:[0.14,0.20,0.52],
    wet:[0.36,0.33,0.48], cliff:[0.30,0.27,0.42], snow:[0.86,0.88,0.96],
    veg:{ palm:0.20, broad:0.55, pine:0.50, shrub:0.50, grass:0.40, fern:0.85, dead:0.15, crystal:0.70, ice:0.00, rock:0.45 }, density:1.05,
    shape:{ type:'spires', heightMul:1.18, pow:1.00, beachW:0.020, beachH:0.50, rough:0.60, cliff:0.70,
            bays:2, pens:1, peaks:3, peakMul:0.75, harm:1.05, terrace:0, snow:0, reefW:1.10 } },
  { id:'rocky',    name:'Kayalık',     col:'#6d6a60', hMul:1.05, pow:1.00, tex:'rock',
    sand:[0.62,0.61,0.58], grass:[0.14,0.28,0.12], forest:[0.08,0.16,0.08], rock:[0.40,0.38,0.35], reef:[0.06,0.30,0.34],
    wet:[0.40,0.39,0.37], cliff:[0.36,0.34,0.31], snow:[0.90,0.92,0.94],
    veg:{ palm:0.14, broad:0.20, pine:0.05, shrub:0.30, grass:0.28, fern:0.10, dead:0.22, crystal:0.05, ice:0.00, rock:1.00 }, density:0.45,
    shape:{ type:'cliffs', heightMul:1.05, pow:0.70, beachW:0.006, beachH:0.40, rough:0.85, cliff:1.00,
            bays:2, pens:0, peaks:2, peakMul:0.55, harm:1.30, terrace:0.18, snow:0, stacks:true, reefW:0.95 } },
  { id:'mountain', name:'Dağlık',      col:'#5a6a4a', hMul:1.45, pow:1.30, tex:'rock',
    sand:[0.58,0.54,0.44], grass:[0.10,0.22,0.10], forest:[0.05,0.13,0.06], rock:[0.34,0.33,0.31], reef:[0.05,0.28,0.30],
    wet:[0.38,0.36,0.30], cliff:[0.30,0.29,0.27], snow:[0.93,0.96,1.00],
    veg:{ palm:0.05, broad:0.30, pine:0.55, shrub:0.35, grass:0.60, fern:0.30, dead:0.15, crystal:0.05, ice:0.00, rock:0.70 }, density:0.90,
    shape:{ type:'multi', heightMul:1.65, pow:1.25, beachW:0.015, beachH:0.55, rough:0.60, cliff:0.55,
            bays:2, pens:1, peaks:4, peakMul:0.65, harm:0.95, terrace:0.10, snow:0.42, stacks:true, reefW:1.00 } }
];
// Bölge başına biyom havuzu (Kuzey / Doğu / Güney / Batı).
const BIOME_BY_REGION = [
  ['arctic', 'forest', 'mountain', 'tropic'],
  ['coral', 'tropic', 'redrock', 'rocky'],
  ['volcanic', 'redrock', 'mountain', 'forest'],
  ['mystic', 'forest', 'rocky', 'arctic']
];
const biomeById = id => BIOMES.find(b => b.id === id) || BIOMES[0];
// Biyoma özel prop renkleri: kaya tonu, (karlı) çam tonu ve genel yaprak tonu.
const BIOME_PROP = {
  tropic:   { rock:[0.52,0.50,0.44], pine:[1.00,1.00,1.00], tree:0x2f6b34, leaf:[0.20,0.55,0.16] },
  forest:   { rock:[0.42,0.42,0.40], pine:[1.00,1.00,1.00], tree:0x1c4d22, leaf:[0.14,0.42,0.14] },
  volcanic: { rock:[0.22,0.21,0.22], pine:[1.00,1.00,1.00], tree:0x3a2f26, leaf:[0.20,0.22,0.16] },
  arctic:   { rock:[0.72,0.78,0.84], pine:[1.75,1.80,1.85], tree:0xe6f4ff, leaf:[0.55,0.72,0.66] },
  coral:    { rock:[0.78,0.66,0.68], pine:[1.00,1.00,1.00], tree:0x2f7f6a, leaf:[0.22,0.62,0.46] },
  redrock:  { rock:[0.60,0.34,0.24], pine:[1.00,1.00,1.00], tree:0x6b3a20, leaf:[0.42,0.46,0.20] },
  mystic:   { rock:[0.42,0.36,0.54], pine:[1.10,1.00,1.30], tree:0x6b4fa8, leaf:[0.28,0.36,0.52] },
  rocky:    { rock:[0.50,0.48,0.44], pine:[1.00,1.00,1.00], tree:0x3a5532, leaf:[0.24,0.40,0.20] },
  mountain: { rock:[0.40,0.39,0.36], pine:[1.00,1.00,1.00], tree:0x24462a, leaf:[0.16,0.36,0.18] }
};
const biomeProp = b => BIOME_PROP[(b && b.id) || 'tropic'] || BIOME_PROP.tropic;
// Tohumun adasına bölgesine göre biyom seçer (ilk ada tropikal → güvenli başlangıç).
function pickBiome(x, z, R, i) {
  if (i === 0) return BIOMES[0];
  const pool = BIOME_BY_REGION[regionIndexAt(x, z)];
  return biomeById(pool[Math.min(pool.length - 1, Math.floor(R() * pool.length))]);
}
let ISLANDS = [];

/* ============================================================
   PROCEDURAL ADA ŞEKİL MOTORU
   ------------------------------------------------------------
   Her ada tohumundan BAĞIMSIZ bir şekil tanımı alır:
   elips oranı + dönüş, kıyı harmonikleri (koylar/burunlar),
   Gauss koylar & yarımadalar, dağ zirveleri, krater, göletler,
   teraslar ve ada tipine özel yükseklik profili.
   Bu yüzden hiçbir ada diğerinin kopyası DEĞİLDİR; aynı seed aynı
   adayı birebir üretir. Kıyı yarıçapı 256 örnekli bir LUT'a pişirilir;
   hem gemi çarpışması hem okyanus shader'ı AYNI eğriyi kullanır.
   ============================================================ */
const SHORE_LUT = 256;
const angWrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function makeIslandShape(I, rng) {
  const bio = I.biome || BIOMES[0], sp = bio.shape || {};
  const R = I.R;
  const sh = {
    type: sp.type || 'beach',
    pow: sp.pow != null ? sp.pow : 1.25,
    beachW: sp.beachW != null ? sp.beachW : 0.04,
    beachH: sp.beachH != null ? sp.beachH : 0.8,
    rough: sp.rough != null ? sp.rough : 0.6,
    cliff: sp.cliff != null ? sp.cliff : 0.2,
    terrace: (sp.terrace || 0) * (0.6 + rng() * 0.8),
    snow: sp.snow || 0,
    reefW: sp.reefW || 1,
    atoll: !!sp.atoll,
    seed: I.seed * 1.37 + 0.5,
    nF: (0.9 / Math.max(30, R)) * (0.7 + rng() * 0.7),   // detay frekansı (ada boyuna göre)
    nS: rng() * 100,
    baseR: R,
    ax: 0.80 + rng() * 0.40,        // elips yarıçapları → uzun/kısa eksen
    az: 0.80 + rng() * 0.40,
    rot: rng() * Math.PI * 2,       // elips yönü
    harm: [], bays: [], pens: [], peaks: [], ponds: [],
    crater: null, ridgeAmp: 0,
    jit1: rng() * 6.28, jit2: rng() * 6.28
  };
  // --- Kıyı harmonikleri: girinti/çıkıntı, doğal düzensiz kıyı çizgisi ---
  const hAmp = 0.06 * (sp.harm || 1) * (0.7 + rng() * 0.8);
  sh.harm.push({ n: 2, a: hAmp * (0.55 + rng() * 0.9), ph: rng() * 6.28 });
  sh.harm.push({ n: 3, a: hAmp * (0.40 + rng() * 0.8), ph: rng() * 6.28 });
  sh.harm.push({ n: 4, a: hAmp * (0.18 + rng() * 0.6), ph: rng() * 6.28 });
  if (rng() < 0.7) sh.harm.push({ n: 5, a: hAmp * (0.08 + rng() * 0.45), ph: rng() * 6.28 });
  if (rng() < 0.5) sh.harm.push({ n: 7, a: hAmp * (0.04 + rng() * 0.28), ph: rng() * 6.28 });
  // --- Koylar (denizin içe girdiği girintiler) ---
  for (let i = 0, n = sp.bays | 0; i < n; i++)
    sh.bays.push({ a: rng() * 6.28, w: 0.16 + rng() * 0.28, d: (0.09 + rng() * 0.16) * (sp.harm || 1) });
  // --- Yarımadalar (dışa uzanan küçük burunlar) ---
  for (let i = 0, n = sp.pens | 0; i < n; i++)
    sh.pens.push({ a: rng() * 6.28, w: 0.11 + rng() * 0.17, o: (0.13 + rng() * 0.22) * (sp.harm || 1) });
  // --- Zirveler (tek volkan konisi / çok zirveli dağ silsilesi) ---
  const nPeaks = sp.peaks | 0, pm = sp.peakMul != null ? sp.peakMul : 0.4;
  for (let i = 0; i < nPeaks; i++) {
    const single = (i === 0 && nPeaks === 1);
    const a = single ? rng() * 0.4 : (i / Math.max(1, nPeaks)) * 6.28 + (rng() - 0.5) * 0.8;
    // Zirveler halkaya yayılır (üst üste binip iğne oluşturmaz)
    const rr = single ? R * (0.03 + rng() * 0.08) : R * (0.18 + (i % 2) * 0.16 + rng() * 0.08);
    sh.peaks.push({
      x: Math.cos(a) * rr, z: Math.sin(a) * rr,
      a: I.H * pm * (0.35 + rng() * 0.45) / (1 + nPeaks * 0.22),
      r: R * (0.20 + rng() * 0.22) * (0.8 + pm * 0.5)
    });
  }
  if (sh.type === 'multi' || sh.type === 'spires') sh.ridgeAmp = 0.10 + rng() * 0.22;
  else if (sh.type === 'cone') sh.ridgeAmp = 0.06 + rng() * 0.12;
  // --- Krater (volkanik adaların tepesinde gerçek çukur) ---
  if (sp.crater && sh.peaks.length) {
    const pk = sh.peaks[0];
    sh.crater = { x: pk.x, z: pk.z, r: R * (0.05 + rng() * 0.04), depth: I.H * (0.10 + rng() * 0.10), rim: I.H * 0.10 };
  }
  // --- Göletler (orman/mistik adalarda küçük doğal havuzlar) ---
  if ((bio.id === 'forest' || bio.id === 'mystic') && rng() < 0.7) {
    const a = rng() * 6.28, rr = R * (0.22 + rng() * 0.22);
    sh.ponds.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, r: R * (0.05 + rng() * 0.05),
                    depth: (sp.beachH || 0.8) + 1.1 });
  }
  return sh;
}

// Belirli bir yönde kıyı yarıçapı (analitik şekil fonksiyonu).
function shoreRAt(sh, ang) {
  if (!sh) return 1;
  const a = ang - sh.rot, ca = Math.cos(a), sa = Math.sin(a);
  const e = 1 / Math.max(0.2, Math.sqrt((ca / sh.ax) * (ca / sh.ax) + (sa / sh.az) * (sa / sh.az)));
  let m = 1;
  for (let i = 0; i < sh.harm.length; i++) { const h = sh.harm[i]; m += h.a * Math.sin(h.n * ang + h.ph); }
  for (let i = 0; i < sh.bays.length; i++) { const b = sh.bays[i], da = angWrap(ang - b.a); m -= b.d * Math.exp(-(da / b.w) * (da / b.w)); }
  for (let i = 0; i < sh.pens.length; i++) { const p = sh.pens[i], da = angWrap(ang - p.a); m += p.o * Math.exp(-(da / p.w) * (da / p.w)); }
  m += 0.012 * Math.sin(ang * 17 + sh.jit1) + 0.008 * Math.sin(ang * 29 + sh.jit2);
  return sh.baseR * e * clamp(m, 0.56, 1.44);
}
// Kıyı yarıçapı örneklerini pişirir (çarpışma + okyanus shader'ı ortak kullanır).
function bakeShoreLUT(I) {
  const sh = I.shape, N = SHORE_LUT, arr = new Float32Array(N);
  if (!sh) { arr.fill(I.R); I.shore = arr; I.shoreMax = I.R; return; }
  let mx = 0;
  for (let i = 0; i < N; i++) {
    const r = shoreRAt(sh, i / N * Math.PI * 2);
    arr[i] = r; if (r > mx) mx = r;
  }
  I.shore = arr; I.shoreMax = mx;
}
// Kıyı yarıçapını LUT'tan hızlı okur (çarpışma/yerleşim).
function shoreR(I, ang) {
  const arr = I.shore;
  if (!arr) return I.shape ? shoreRAt(I.shape, ang) : I.R * 0.92;
  const N = arr.length;
  let f = (ang / (Math.PI * 2)) * N; f = ((f % N) + N) % N;
  const i0 = f | 0, i1 = (i0 + 1) % N, t = f - i0;
  return arr[i0] + (arr[i1] - arr[i0]) * t;
}
// Limanlara verilecek benzersiz adlar (her dünyada limanlar farklı isim alır).
const HARBOR_NAMES = [
  'Altın Koy', 'Mavi Liman', 'Fener Burnu', 'Korsan Koyu', 'Sedef Limanı', 'Yeşil Koy',
  'Kuzey İskelesi', 'İnci Koyu', 'Gümüş Liman', 'Poyraz Koyu', 'Sardunya Koyu', 'Yelken Burnu',
  'Mercan Limanı', 'Zümrüt Koyu', 'Beyaz Kumsal', 'Rüzgar Burnu'
];
// Tohumdan tamamen farklı ada yerleşimi üretir (her dünya için farklı adalar + tipler).
// Her adaya kendi şekil tanımı + kıyı LUT'u verilir → kopya ada yoktur.
function genIslands(seed) {
  const R = mulberry32(((seed >>> 0) || 1) ^ 0x5bd1e995);
  const arr = [];
  const usedHarborNames = new Set();
  const HARBOR_BIOMES = ['tropic', 'forest', 'tropic'];
  // Dünyada TÜM ada tipleri garanti altına alınır: 9 imza tip karıştırılıp
  // liman olmayan ilk 9 adaya dağıtılır. Böylece "her yönde farklı ada" sağlanır.
  const FEATURED = ['tropic', 'volcanic', 'rocky', 'forest', 'mountain', 'coral', 'mystic', 'redrock', 'arctic'];
  for (let k = FEATURED.length - 1; k > 0; k--) { const j = (R() * (k + 1)) | 0; const tk = FEATURED[k]; FEATURED[k] = FEATURED[j]; FEATURED[j] = tk; }
  let nhCount = 0;
  for (let i = 0; i < ISLAND_SLOTS; i++) {
    // LİMANLAR ve iki özel ada GENİŞ-ALÇAK üretilir; limanlar küçük ada olmaz.
    const harbor = (i === 0 || i === 3 || i === 6);
    const big = (i === 4 || i === 9 || harbor);
    const lowReward = (i === 4 || i === 9);      // yalnız bu ikisinde hazine kalitesi düşük
    let x = 0, z = 0, rad = 0, tries = 0;
    do {
      const a = R() * Math.PI * 2;
      // İlk ada (ticaret limanı) başlangıç noktasına yakın olsun; diğerleri geniş haritaya yayılır.
      // Limanlar kademeli uzaklıkta: 1. yakın, 2. orta, 3. uzak → keşif/rota ilerlemesi.
      const d = i === 0 ? 150 + R() * 90
              : harbor ? (i === 3 ? 780 + R() * 320 : 1500 + R() * 600)
              : 520 + R() * 2200;
      x = Math.cos(a) * d; z = Math.sin(a) * d;
      // Boyut çeşitliliği: küçük mercan/mistik adalarından devasa dağlık adalara.
      const sizeK = 0.72 + R() * 0.62;
      rad = (big ? 135 + R() * 75 : 56 + R() * 70) * sizeK;
    } while (tries++ < 140 && arr.some(I => I.shoreMax && Math.hypot(I.x - x, I.z - z) < I.shoreMax + rad * 1.5 + 110));
    // Liman adaları: yerleşilebilir, yumuşak kıyılı tipler seçilir (dik volkan tepesine liman kurulmaz).
    let biome;
    if (i === 0) biome = BIOMES[0];
    else if (harbor) biome = biomeById(HARBOR_BIOMES[Math.min(HARBOR_BIOMES.length - 1, Math.floor(R() * HARBOR_BIOMES.length))]);
    else {
      if (nhCount < FEATURED.length) biome = biomeById(FEATURED[nhCount]);
      else biome = pickBiome(x, z, R, i);        // kalanlar bölge havasını taşır
      nhCount++;
    }
    let islandName;
    if (harbor) {
      let pick, t2 = 0;
      do { pick = HARBOR_NAMES[Math.floor(R() * HARBOR_NAMES.length)]; } while (usedHarborNames.has(pick) && t2++ < 40);
      usedHarborNames.add(pick); islandName = pick;
    } else islandName = biome.name + ' Adası';
    const sp = biome.shape || {};
    // Taban yükseklik: tipe ve boya göre; ada yarıçapına göre üst sınır →
    // aşırı dik "iğne" zirveler oluşmaz (organik dağ silueti korunur).
    const rawH = (big ? 9 + R() * 13 : 12 + R() * 30) * (biome.hMul || 1) * (sp.heightMul || 1);
    const H = Math.min(rawH, rad * 0.62 + 10);
    const I = {
      x: +x.toFixed(1), z: +z.toFixed(1), R: +rad.toFixed(1), big, lowReward,
      H: +H.toFixed(2), seed: ((seed >>> 0) % 100000) * 7 + i * 131 + 17, biome,
      lighthouse: i === 2 || R() < 0.22,
      harbor,
      name: islandName
    };
    // Şekli tohumla üret (bölge RNG'sinden bağımsız → dünya dağılımı bozulmaz).
    const irng = mulberry32(((I.seed * 2654435761) ^ (i * 0x9e3779b1) ^ ((seed >>> 0) * 37)) >>> 0);
    I.shape = makeIslandShape(I, irng);
    bakeShoreLUT(I);
    // Geniş faz yarıçapı: en uzak burun/yapı dâhil (gemi çarpışması güvenli atlar).
    I.broadR = I.shoreMax + Math.max(12, I.H * 0.25);
    arr.push(I);
  }
  return arr;
}
// Modül yüklenirken menü arka planı için ilk dünya (tohum) oluşturulur.
ISLANDS = genIslands(20240607);
// Su shader uniformlarını güncel adalara bağlar.
// Ayrıca her adanın 256 örnekli KIYI YARIÇAPI LUT'unu tek bir dokuya yazar;
// okyanus shader'ı sığ su + kıyı köpüğünü bu gerçek eğriye göre hesaplar.
function updateIslandUniform() {
  const u = waterMat.uniforms, slots = u.uIsl.value;
  const tex = u.uShoreTex && u.uShoreTex.value;
  const img = tex && tex.image;
  const N = SHORE_LUT;
  for (let i = 0; i < slots.length; i++) {
    const I = ISLANDS[i % ISLANDS.length];
    slots[i].set(I.x, I.z, I.R, 0);
    if (img && img.data && i < img.height) {
      const row = i * N * 4, arr = I.shore, inv = 1 / Math.max(1, I.R);
      for (let k = 0; k < N; k++) {
        const ratio = (arr ? arr[k] * inv : 1) * 0.5;   // decode: *2 → 0.55..1.45
        const v = (clamp(ratio, 0, 1) * 255) | 0;
        const o = row + k * 4;
        img.data[o] = v; img.data[o + 1] = v; img.data[o + 2] = v; img.data[o + 3] = 255;
      }
    }
  }
  if (tex) tex.needsUpdate = true;
  u.uIslN.value = ISLANDS.length;
}

/* ============================================================
   NEXT-GEN OKYANUS MATERYALİ
   - Gerstner dalga tepe noktaları (vertex) + analitik normal
   - Fresnel (F0≈0.02) · PBR micro-facet güneş parlaması · ay yolu
   - Çok ölçekli rüzgâr yönlü normal detayı (mikro dalgalar) + yağmur halkaları
   - Derinliğe bağlı renk (shallow turkuaz → mid mavi → deep lacivert)
   - Subsurface scatter (tepe ışığı) · kıyı caustic · dinamik köpük
   - Gemi Kelvin iz (V şeklinde wake) + gövde/bow köpüğü
   - Opsiyonel dinamik ortam küpü yansıması (fallback: analitik gökyüzü)
============================================================ */
// Ortam küpü yoksa kullanılan güvenli nötr küp (samplerCube null olmasın).
const WAKE_MAX = 36, WAKE_LIFE = 6.5;
let _wakeHead = 0, _wakeDistAcc = 0, _wakeLastT = -999;
/* GEMİ İZİ DAMGALARI: kıçta bırakılır, DÜNYA uzayında sabit kalır; yaşlanıp söner.
   Emisyon YALNIZ gemi hareket ederken olur → durunca iz zamanla kaybolur.
   Hız ↑ → damgalar daha aralıklı → iz daha uzağa gider (hızla ölçekli). */
function updateWakeTrail(dt) {
  const wu = waterMat.uniforms;
  if (SETTINGS.seaWake === false) { wu.uWakeAct.value = 0; return; }
  const spd = Math.abs(ship.v);
  if (spd > 0.8) {
    _wakeDistAcc += spd * dt;
    const spacing = 1.5 + spd * 0.28;
    const c = Math.cos(ship.th), s = Math.sin(ship.th);
    const m = ship.model;
    const L = (m && m.L) ? m.L : 12, B = (m && m.B) ? m.B : 5;
    const arr = wu.uWakePt.value;
    const str = Math.min(1.6, spd / 7.5);
    while (_wakeDistAcc >= spacing) {
      _wakeDistAcc -= spacing;
      for (let sd = -1; sd <= 1; sd += 2) {
        const lx = sd * B * 0.34, lz = -L * 0.46;      // kıç köşeleri
        arr[_wakeHead].set(ship.x + lx * c + lz * s, ship.z - lx * s + lz * c, T, str);
        _wakeHead = (_wakeHead + 1) % WAKE_MAX;
      }
      _wakeLastT = T;
    }
  } else {
    _wakeDistAcc = 0;
  }
  wu.uWakeAct.value = (T - _wakeLastT < WAKE_LIFE) ? 1 : 0;
}
const _blankCube = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const x = c.getContext('2d'); x.fillStyle = 'rgb(120,155,195)'; x.fillRect(0, 0, 1, 1);
  const t = new THREE.CubeTexture([c, c, c, c, c, c]); t.needsUpdate = true;
  return t;
})();
const _wv = waveUniforms();
/* ---- KIYI ŞEKLİ DOKUSU: 256 açı × 16 ada. R = o ada yönündeki kıyı
   yarıçapı / ada R'si (×0.5'e normalize). Okyanus shader'ı bu dokudan
   okuyarak sığ suyu ve köpüğü GERÇEK (düzensiz) kıyı çizgisine oturtur. */
const shoreTex = (() => {
  const data = new Uint8Array(SHORE_LUT * 16 * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = 128; data[i + 1] = 128; data[i + 2] = 128; data[i + 3] = 255; }
  const t = new THREE.DataTexture(data, SHORE_LUT, 16, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const waterMat = new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide,
  uniforms: {
    ...U,
    uWa: { value: _wv.a }, uWb: { value: _wv.b }, uWaveN: { value: WAVE_N }, uGerstner: { value: 1 },
    uDeep: { value: new THREE.Color(0.006, 0.045, 0.105) },
    uMid: { value: new THREE.Color(0.020, 0.160, 0.300) },
    uShallow: { value: new THREE.Color(0.070, 0.440, 0.420) },
    uSSS: { value: new THREE.Color(0.055, 0.320, 0.300) },
    uIsl: { value: Array.from({ length: 16 }, (_, i) => { const I = ISLANDS[i % ISLANDS.length]; return new THREE.Vector4(I.x, I.z, I.R, 0); }) },
    uIslN: { value: ISLANDS.length },
    uShoreTex: { value: shoreTex }, uIslShape: { value: 1 },
    uDetail: { value: 1 },      // ana detay anahtarı (düşük grafikte 0)
    uRain: { value: 0 }, uFoam: { value: 1 }, uShore: { value: 1 }, uCaustic: { value: 1 }, uWaveQ: { value: 1 },
    uFoamAmt: { value: 1 }, uScatter: { value: 1 }, uWake: { value: 1 },
    uFar: { value: 2200 }, uWind: { value: new THREE.Vector2(0.95, 0.3) }, uWindStr: { value: 0.2 },
    uShip: { value: new THREE.Vector4(0, 0, 0, 0) }, uShipDim: { value: new THREE.Vector2(6, 2.5) },
    uWakePt: { value: Array.from({ length: WAKE_MAX }, () => new THREE.Vector4(0, 0, -1e6, 0)) },
    uWakeInvLife: { value: 1 / WAKE_LIFE }, uWakeAct: { value: 0 },
    uEnvMap: { value: _blankCube }, uEnvOn: { value: 0 }, uEnvMix: { value: 0.42 }
  },
  vertexShader: `
  uniform float uTime; uniform float uAmp; uniform float uGerstner; uniform int uWaveN;
  uniform vec4 uWa[10]; uniform vec2 uWb[10];
  varying vec3 vWorld; varying float vH; varying vec3 vNrm; varying float vSteep; varying float vDist;
  void main(){
    vec4 wp=modelMatrix*vec4(position,1.0);
    vec2 base=wp.xz;
    float cd=distance(base,cameraPosition.xz);
    float h=0.0; vec2 disp=vec2(0.0);
    vec3 tangent=vec3(1.0,0.0,0.0);
    vec3 binormal=vec3(0.0,0.0,1.0);
    float steep=0.0;
    for(int i=0;i<10;i++){
      if(i>=uWaveN) break;
      float k=uWa[i].z;
      float L=6.28318530718/k;
      float A=uWa[i].w*uAmp;
      // LOD: kısa dalgalar (büyük k) uzakta söner → uzak deniz sakin görünür, alias yok
      float fade=1.0-smoothstep(L*5.0,L*34.0,cd);
      float ph=k*(uWa[i].x*base.x+uWa[i].y*base.y)-uWb[i].x*uTime+uWb[i].y;
      float S=sin(ph); float C=cos(ph);
      float Aa=A*fade;
      h+=Aa*S;
      // Gerstner yatay yer değiştirme (tepe keskinleştirme) — mesafeyle söner (kenar boşluğu yok)
      float Q=uGerstner*1.9*fade;
      disp+=vec2(uWa[i].x,uWa[i].y)*(Q*Aa*C);
      // analitik normal (dP/dx, dP/dz türevleri)
      float WA=k*Aa;
      tangent  +=vec3(-uWa[i].x*uWa[i].x*Q*WA*S,  uWa[i].x*WA*C, -uWa[i].x*uWa[i].y*Q*WA*S);
      binormal +=vec3(-uWa[i].x*uWa[i].y*Q*WA*S,  uWa[i].y*WA*C, -uWa[i].y*uWa[i].y*Q*WA*S);
      steep+=Aa*k*max(S,0.0);
    }
    vec3 world=vec3(base.x+disp.x,h,base.y+disp.y);
    vWorld=world; vH=h; vNrm=normalize(cross(binormal,tangent)); vSteep=steep; vDist=cd;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.0);
  }`,
fragmentShader: `
  uniform float uTime; uniform float uAmp; uniform float uFogDensity; uniform float uLight;
  uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uShallow; uniform vec3 uSSS; uniform vec3 uFogColor;
  uniform vec4 uIsl[16]; uniform int uIslN; uniform float uDetail; uniform float uOceanRefl;
  uniform sampler2D uShoreTex; uniform float uIslShape;
  uniform float uRain; uniform float uFoam; uniform float uShore; uniform float uCaustic; uniform float uWaveQ;
  uniform float uFoamAmt; uniform float uScatter; uniform float uWake; uniform float uFar;
  uniform vec2 uWind; uniform float uWindStr;
  uniform vec4 uShip; uniform vec2 uShipDim;
  uniform vec4 uWakePt[36]; uniform float uWakeInvLife; uniform float uWakeAct;
  uniform samplerCube uEnvMap; uniform float uEnvOn; uniform float uEnvMix;
  varying vec3 vWorld; varying float vH; varying vec3 vNrm; varying float vSteep; varying float vDist;
  ${GL_NOISE}${GL_SKY}
  float ripple(vec2 p,float t){
    return noise(p*0.85+vec2(t*0.22,t*0.16))
         + 0.5 *noise(p*2.10-vec2(t*0.30,-t*0.20))
         + 0.25*noise(p*5.30+vec2(t*0.45,t*0.34));
  }
  float sparkle(vec2 p,float t){
    vec2 gp=p*6.0+vec2(t*0.55,-t*0.42);
    vec2 id=floor(gp);
    float hv=hash(id);
    vec2 f=fract(gp)-0.5-(vec2(hash(id+3.1),hash(id+8.7))-0.5)*0.6;
    return smoothstep(0.17,0.0,length(f))*hv;
  }
  void main(){
    if(vDist>uFar) discard;
    vec3 V=normalize(cameraPosition-vWorld);
    vec2 p=vWorld.xz; float t=uTime;

    /* ---- NORMAL: dalga analitik normali + rüzgâr yönlü mikro dalgacıklar ---- */
    vec3 N=normalize(vNrm);
    float detFade=1.0-smoothstep(45.0,480.0,vDist);
    float detScale=uDetail*uWaveQ*detFade*(0.30+0.70*clamp(uAmp,0.0,1.8))*(0.55+0.45*clamp(uWindStr,0.0,1.0));
    if(detScale>0.002){
      vec2 wd=normalize(uWind+vec2(1e-4));
      vec2 wpt=vec2(-wd.y,wd.x);
      // rüzgâr yönünde uzayan anizotropik kırışıklıklar
      vec2 pq=vec2(dot(p,wd)*0.55,dot(p,wpt)*1.55);
      float e=0.14;
      float n0=ripple(pq,t);
      vec2 gr=vec2(ripple(pq+vec2(e,0.0),t)-n0, ripple(pq+vec2(0.0,e),t)-n0)/e;
      vec2 grW=wd*gr.x+wpt*gr.y;
      N=normalize(N+vec3(-grW.x,0.0,-grW.y)*detScale*0.16);
    }
    /* ---- YAĞMUR HALKALARI (yüzeye düşen damlalar) ---- */
    if(uRain>0.001){
      vec2 gp=p*3.2+vec2(0.0,t*0.15);
      vec2 gc=floor(gp); vec2 gf=fract(gp)-0.5;
      float gh=hash(gc);
      float ph=fract(t*1.35+gh*7.0);
      float rl=length(gf);
      float ring=smoothstep(0.07,0.0,abs(rl-ph*0.46))*(1.0-ph)*ph;
      N=normalize(N+vec3(-gf.x/(rl+0.02),0.0,-gf.y/(rl+0.02))*ring*uRain*0.55);
    }

    float NdV=max(dot(N,V),0.0);
    float F=0.02+0.98*pow(1.0-NdV,5.0);            // Schlick fresnel (su F0≈0.02)

    /* ---- YANSIMA: gökyüzü (analitik, gök ile birebir) + güneş/ay + ortam küpü ---- */
    vec3 R=reflect(-V,N);
    R.y=abs(R.y)*0.985+0.015;
    vec3 refl=skyBase(R);
    if(uEnvOn>0.5){
      // Ortam küpü YALNIZ yakın suda ve yukarı bakan ışınlarda kullanılır:
      // uzak suda paralaks hatası (adaların yanlış yerde yansıması) engellenir.
      float envW=uEnvMix*(1.0-smoothstep(45.0,260.0,vDist))*smoothstep(0.02,0.28,R.y);
      if(envW>0.01){
        vec3 env=textureCube(uEnvMap,R).rgb;
        refl=mix(refl,env,clamp(envW,0.0,1.0));
      }
    }

    /* ---- DERİNLİK: GERÇEK kıyı hattından uzaklık → sığ/orta/derin renk ----
       Ada yarıçapı artık daire değil: 256 örnekli kıyı LUT'u dokudan okunur
       → koyların içinde turkuaz su, burunların ucunda köpük doğru yerde. */
    float shore=0.0, foamL=0.0, depthNear=1.0;
    for(int i=0;i<16;i++){
      if(i>=uIslN) break;
      vec4 I=uIsl[i];
      vec2 rel=p-I.xy;
      float rl=length(rel);
      float Sr=I.z;
      if(uIslShape>0.5 && rl < I.z*4.0){
        float ua=atan(rel.y,rel.x)*0.15915494+0.5;
        float ratio=texture2D(uShoreTex,vec2(ua,(float(i)+0.5)/16.0)).r*2.0;
        Sr=I.z*ratio;
      }
      float d=rl/max(Sr,0.001)+(noise(p*0.06)-0.5)*0.06;
      shore=max(shore,1.0-smoothstep(0.92,1.85,d));
      foamL=max(foamL,smoothstep(0.88,0.99,d)*(1.0-smoothstep(0.99,1.16,d)));
      depthNear=min(depthNear,smoothstep(0.92,2.6,d));
    }
    float hn=vH/(1.8*max(uAmp,0.3));
    vec3 body=mix(uShallow,uMid,smoothstep(0.0,0.55,depthNear));
    body=mix(body,uDeep,smoothstep(0.45,1.0,depthNear));
    body=mix(body,uShallow*1.12,shore*0.55);        // kıyıda açık turkuaz
    /* SU ALTI IŞIK KIRILMALARI (caustics) — yalnız sığ kıyı */
    if(uCaustic>0.5 && shore>0.01){
      float cn=ripple(p*2.1+vec2(t*0.07,-t*0.05),t);
      body+=vec3(0.06,0.30,0.30)*smoothstep(0.55,1.05,cn)*shore*0.4;
    }
    /* SUBSURFACE SCATTER: arkadan aydınlanan dalga tepeleri hafif yeşilimsi parlar */
    body+=uSSS*pow(clamp(hn,0.0,1.0),1.5)*0.35*uScatter*(0.6+0.4*NdV)*(1.0-uCloud*0.55);
    body*=(0.13+0.87*uLight);
float Ff=clamp(F,0.0,1.0)*mix(0.13,1.0,uOceanRefl);
    vec3 col=mix(body,refl,Ff);

    /* ---- GÜNEŞ: micro-facet (GGX) parlaması + geniş parlama + kıvılcımlar ---- */
    float sunUp=smoothstep(-0.02,0.10,uSunDir.y);
    float specMask=sunUp*(1.0-uCloud*0.85)*uOceanRefl;
    vec3 H=normalize(V+uSunDir);
    float NdH=max(dot(N,H),0.0);
    float rough=mix(0.055,0.11,clamp(uAmp*0.35,0.0,1.0));
    float a2=max(rough*rough,0.0016);
    float den=NdH*NdH*(a2-1.0)+1.0;
    float D=a2/(3.14159265*den*den+1e-4);
    col+=uSunColor*min(D,90.0)*F*specMask*1.7;
    float broad=pow(max(dot(R,uSunDir),0.0),30.0);
    col+=uSunColor*broad*0.20*specMask;
    float glit=sparkle(p*0.6+vec2(N.x,N.z)*2.0,t);
    float path=pow(max(dot(R,uSunDir),0.0),8.0);
    col+=uSunColor*glit*path*specMask*(1.25+1.5*uAmp)*detFade;
    /* ---- AY YOLU (gece) ---- */
    vec3 moonD=-uSunDir;
    float nightW=clamp(1.0-uLight*1.45,0.0,1.0);
    float mdp=max(dot(R,moonD),0.0);
    col+=vec3(0.90,0.94,1.0)*(pow(mdp,380.0)*2.6+pow(mdp,26.0)*0.10)
        *nightW*smoothstep(0.0,0.14,moonD.y)*(1.0-uCloud*0.75)*uOceanRefl;

    /* ---- GEMİ İZİ: gövde köpüğü (gemiye bağlı) + DÜNYADA KALAN yaşlanan iz ----
       İz damgaları gemi hareket ettikçe kıçta bırakılır; dünyada sabit kalır,
       büyür, dışa yayılan dalga halkaları üretir ve zamanla söner. Gemi durunca
       yeni damga doğmaz → iz yavaşça kaybolur. Gemiye yapışık uzun desen YOKTUR. */
    float wakeFoam=0.0;
    if(uWake>0.5){
      /* (a) Gövde su hattı + baş dalgası köpüğü — gemiye bağlı olması doğru olan kısım */
      if(uShip.w>0.4){
        vec2 rel=p-uShip.xy;
        float sf=sin(uShip.z), cf=cos(uShip.z);
        float along=rel.x*sf+rel.y*cf;    // + öne
        float lat  =rel.x*cf-rel.y*sf;    // yan
        float spd=uShip.w;
        float hull=(1.0-smoothstep(0.70,1.45,length(vec2(lat/uShipDim.y,along/uShipDim.x))))
                  *smoothstep(0.30,0.80,noise(p*0.6+vec2(t*0.7,-t*0.5)));
        wakeFoam=max(wakeFoam,hull*0.50*clamp(spd/4.5,0.0,1.0));
        float bow=(1.0-smoothstep(0.0,uShipDim.y*1.15,abs(abs(lat)-uShipDim.y*0.9)))
                 *(1.0-smoothstep(0.0,uShipDim.x*0.5,abs(along-uShipDim.x*0.82)))
                 *clamp(spd/6.0,0.0,1.0);
        wakeFoam=max(wakeFoam,bow*0.55);
        float rl2=length(rel)+0.001;
        N=normalize(N+vec3(rel.x/rl2,0.0,rel.y/rl2)*wakeFoam*0.30);
      }
      /* (b) Arkada kalan iz damgaları (dünya uzayı) */
      if(uWakeAct>0.5){
        for(int i=0;i<36;i++){
          vec4 W=uWakePt[i];
          float ageT=t-W.z;
          if(ageT<0.0) continue;
          float age=ageT*uWakeInvLife;
          if(age>=1.0||W.w<=0.0) continue;
          float str=W.w*(1.0-age)*(1.0-age);      // zamanla yumuşak sönüm
          float d=length(p-W.xy);
          float rad=2.0+ageT*1.15;               // genişleyen türbülans çekirdeği
          float blob=1.0-smoothstep(rad*0.45,rad,d);
          float rr=ageT*3.0;                     // dışa yayılan dalga halkası
          float ring=1.0-smoothstep(0.0,1.5,abs(d-rr));
          wakeFoam=max(wakeFoam,(blob*0.85+ring*0.50)*str);
        }
        // Hareketli köpük dokusu: iz adeta geriye akar (donuk desen oluşmaz)
        float wn=0.55*noise(p*0.55+vec2(t*0.55,-t*0.35))
                +0.45*noise(p*1.15-vec2(t*0.85,t*0.55));
        wakeFoam*=(0.30+1.00*wn);
        float wn2=noise(p*0.8+vec2(t*0.12,-t*0.09))-0.5;
        N=normalize(N+vec3(wn2,0.0,wn2*0.6)*wakeFoam*0.5);
      }
      wakeFoam=clamp(wakeFoam,0.0,1.0);
    }

    /* ---- KÖPÜK: tepe + kıyı + gemi izi (dalga hareketine bağlı) ---- */
    float fo=noise(p*1.35+vec2(t*0.22,-t*0.16))*0.6+noise(p*3.7-vec2(t*0.3,t*0.21))*0.4;
    float steepN=clamp(vSteep/(0.55+uAmp*0.9),0.0,1.0);
    float crest=smoothstep(0.30,0.85,hn)*smoothstep(0.22,0.78,fo*0.55+steepN*0.75)*clamp(uAmp,0.0,2.2)*0.95;
    // Kıyı köpüğü: dalga genliğiyle genişler, kıyıya doğru akan bir nabızla canlanır.
    float wash=0.5+0.5*sin(t*1.26+p.x*0.10+p.y*0.085+noise(p*0.35)*2.0);
    float shoreFoam=foamL*smoothstep(0.18,0.72,fo*0.7+wash*0.6)*(0.72+0.42*clamp(uAmp,0.0,2.0))*uShore;
    float foam=crest+shoreFoam+wakeFoam*uWake;
    foam*=uFoam*uFoamAmt;                          // "Deniz Köpükleri" anahtarı + kalite yoğunluğu
    foam=clamp(foam,0.0,1.0);
    vec3 foamCol=vec3(0.90,0.95,1.0)*(0.22+0.78*clamp(uLight,0.0,1.25));
    foamCol=mix(foamCol,uSunColor*0.9,0.10);
    col=mix(col,foamCol,foam*0.9);

    /* ---- ALFA + ATMOSFERİK SİS (ufukta gök ile kesintisiz birleşim) ---- */
    float alpha=mix(0.90,1.0,Ff);
    alpha=mix(alpha,0.62,clamp(shore,0.0,1.0)*(1.0-Ff)*0.8);
    alpha=max(alpha,foam*0.95);
    alpha=clamp(alpha,0.0,1.0);
    float fogF=1.0-exp(-pow(vDist*uFogDensity,2.0));
    col=mix(col,uFogColor,fogF); alpha=mix(alpha,1.0,fogF);
    gl_FragColor=vec4(col,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
});
const water = new THREE.Mesh(polarGeo(114, 168, 2, 5500), waterMat);
water.frustumCulled = false; water.renderOrder = 1;
scene.add(water);
// Başlangıç dünyasının kıyı şekli dokusunu doldur (menü arka planı doğru görünsün).
updateIslandUniform();
/* (SABAH PUSU — su üstü sis katmanı KALDIRILDI: denizin üzerinde beliren sis istenmiyordu.) */
/* Deniz örgüsü yoğunluğu kalite ayarına göre değiştirilebilir. Tepe noktası (vertex)
   shader'ı her kare 10'a kadar dalga katmanı çalıştırır → düşük kalitede daha az
   vertex = doğrudan GPU kazancı (görsel fark denizde neredeyse yok). */
function setWaterGeo(rings, segs) {
  const key = rings + 'x' + segs;
  if (key === GFX.waterGeo) return;
  GFX.waterGeo = key;
  const g = polarGeo(rings, segs, 2, 5500);
  water.geometry.dispose();
  water.geometry = g;
}

/* ---- DİNAMİK ORTAM YANSIMASI (küp harita) ----
   Okyanus çevredeki adaları/gemileri/gökyüzünü gerçekten yansıtır. Düşük frekansta
   (≈1.5 sn) ve düşük çözünürlükte güncellenir; renderer değişince kendini yeniler.
   Herhangi bir hata → analitik gökyüzü yansımasına güvenle döner (uEnvOn=0). */
let oceanEnv = null;
function ensureOceanEnv(size) {
  if (oceanEnv && oceanEnv.renderer === renderer && oceanEnv.size === size) return oceanEnv;
  if (oceanEnv) { try { oceanEnv.rt.dispose(); } catch (_) {} oceanEnv = null; }
  try {
    // WebGL2'de yarım-float render destekleniyorsa HDR (parlak güneş korunur),
    // desteklenmiyorsa RGBA8'e düşülür → her cihazda güvenle çalışır.
    let cubeType = THREE.UnsignedByteType;
    try {
      const gl = renderer.getContext();
      if (gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float')) cubeType = THREE.HalfFloatType;
    } catch (_) {}
    const rt = new THREE.WebGLCubeRenderTarget(size, {
      type: cubeType, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    });
    const cam = new THREE.CubeCamera(0.5, 9000, rt);
    oceanEnv = { rt, cam, t: 0, size, renderer };
    waterMat.uniforms.uEnvMap.value = rt.texture;
  } catch (e) {
    oceanEnv = null;
    waterMat.uniforms.uEnvMap.value = _blankCube;   // güvenli yedek
  }
  return oceanEnv;
}
function updateOceanEnv(dt) {
  const wu = waterMat.uniforms;
  const want = (SETTINGS.seaRefl !== false) && (SETTINGS.seaEnv !== false)
            && (SETTINGS.seaQ === 'high' || SETTINGS.seaQ === 'ultra');
  if (!want) { wu.uEnvOn.value = 0; return; }
  const env = ensureOceanEnv(SETTINGS.seaQ === 'ultra' ? 192 : 128);
  if (!env) { wu.uEnvOn.value = 0; return; }
  wu.uEnvOn.value = 1;
  env.t -= dt;
  if (env.t > 0) return;
  env.t = 1.5;
  const wasVisible = water.visible;
  water.visible = false;                            // kendi kendini yansıtmasın
  try {
    env.cam.position.set(
      camera.position.x,
      Math.max(waveH(camera.position.x, camera.position.z, T) + 3.0, 3.0),
      camera.position.z
    );
    env.cam.update(renderer, scene);
  } catch (e) { wu.uEnvOn.value = 0; }
  water.visible = wasVisible;
}

/* ============================================================
   IŞIKLAR
============================================================ */
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x203038, 1.2);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff0d0, 3);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left:-85, right:85, top:85, bottom:-85, near:1, far:520 });
sunLight.shadow.bias = -0.0006; sunLight.shadow.normalBias = 0.06;
scene.add(sunLight, sunLight.target);
const moonLight = new THREE.DirectionalLight(0xffffff, 1.6);   // ay ışığı: BEYAZ, güneşin ~%50'si
scene.add(moonLight, moonLight.target);
/* ANA MENÜ DOLGU IŞIĞI — yalnız menü atmosferi aktifken (menuMood) yanar.
   Gemi siluet olarak kalmaz: gövde, yelken ve detaylar sıcak bir dolgu ışığı
   alır. Gölge üretmez → menüde ek maliyet yok. */
const menuFill = new THREE.DirectionalLight(0xffd9ac, 0);
menuFill.castShadow = false; menuFill.visible = false;
scene.add(menuFill, menuFill.target);

/* ============================================================
   PARÇACIK SİSTEMİ
============================================================ */
const dotTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const g = x.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(0.45,'rgba(255,255,255,0.55)'); g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(c);
})();

class PS {
  constructor(max, color, o = {}) {
    this.max = max; this.i = 0; this.o = o;
    this.alive = 0;   // canlı parçacık sayısı → 0 ise update döngüsü tamamen atlanır
    // Seyrek canlı indeks listesi: update döngüsü max yerine yalnız CANLI parçacıklar
    // üzerinde döner (boş slotlar her karede taranmaz → CPU kazancı).
    this.live = new Int32Array(max); this.liveN = 0;
    this.pos = new Float32Array(max*3); this.vel = new Float32Array(max*3);
    this.life = new Float32Array(max); this.ml = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i*3+1] = -9999;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size,1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha,1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap:{value:dotTex}, uColor:{value:new THREE.Color(...color)}, uScale:ptScale, uLight:U.uLight },
      vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
        void main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(aSize*uScale/max(-mv.z,0.1),300.0); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uLight; varying float vA;
        void main(){ vec4 t=texture2D(uMap,gl_PointCoord); gl_FragColor=vec4(uColor*(0.15+0.85*min(uLight,1.2)),t.a*vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false; this.pts.renderOrder = 3;
    scene.add(this.pts);
  }
  spawn(x,y,z,vx,vy,vz,life,s0,s1,a) {
    const i = this.i; this.i = (i+1) % this.max; const k = i*3;
    if (this.life[i] <= 0) { this.alive++; if (this.liveN < this.max) this.live[this.liveN++] = i; }
    this.pos[k]=x; this.pos[k+1]=y; this.pos[k+2]=z;
    this.vel[k]=vx; this.vel[k+1]=vy; this.vel[k+2]=vz;
    this.life[i]=life; this.ml[i]=life; this.s0[i]=s0; this.s1[i]=s1; this.a0[i]=a;
  }
  update(dt, t) {
    if (this.liveN <= 0) return;   // canlı parçacık yok → döngü ve buffer yüklemesi yapılmaz
    const o = this.o, d = Math.exp(-(o.drag||0)*dt), grav = o.grav||0;
    // Yalnız CANLI parçacıklar gezilir (O(max) yerine O(canlı)); ölen kayıt listeden çıkarılır.
    for (let n = 0; n < this.liveN; ) {
      const i = this.live[n], k = i*3;
      if (this.life[i] <= 0) { this.live[n] = this.live[--this.liveN]; continue; }
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alpha[i] = 0; this.pos[k+1] = -9999;
        this.live[n] = this.live[--this.liveN];
        continue;
      }
      const f = 1 - this.life[i]/this.ml[i];
      this.vel[k+1] += grav*dt; this.vel[k] *= d; this.vel[k+2] *= d;
      if (o.surface) this.vel[k+1] = 0; 
      this.pos[k] += this.vel[k]*dt; this.pos[k+1] += this.vel[k+1]*dt; this.pos[k+2] += this.vel[k+2]*dt;
      if (o.surface) this.pos[k+1] = waveH(this.pos[k], this.pos[k+2], t) + 0.14;
      this.size[i] = lerp(this.s0[i], this.s1[i], f);
      this.alpha[i] = this.a0[i] * (1-f) * Math.min(1, f*8 + 0.15);
      n++;
    }
    this.alive = this.liveN;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}
const wakePS  = new PS(700, [0.95,0.98,1.0], { surface:true, drag:0.9 });
const sprayPS = new PS(500, [0.95,0.98,1.0], { grav:-9.8, drag:0.3 });
const smokePS = new PS(300, [0.22,0.22,0.24], { grav:0.5, drag:0.35 });
const goldPS  = new PS(200, [1.0,0.8,0.25], { grav:-4, drag:0.5, additive:true });

function splash(x, y, z, s = 1) {
  for (let i = 0; i < 28*s; i++) {
    const a = Math.random()*6.283, sp = 1 + Math.random()*3*s;
    sprayPS.spawn(x,y+0.2,z,Math.cos(a)*sp,2+Math.random()*5*s,Math.sin(a)*sp,0.9+Math.random()*0.7,0.45,0.9,0.85);
  }
  for (let i = 0; i < 12*s; i++) {
    const a = Math.random()*6.283, sp = 0.5 + Math.random()*2.5;
    wakePS.spawn(x+rnd(-1,1),y,z+rnd(-1,1),Math.cos(a)*sp,0,Math.sin(a)*sp,3.5,1.5,5.5*s,0.7);
  }
}

/* ============================================================
   MALZEME YARDIMCILARI
============================================================ */
const M = (c, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color:c, roughness:r, metalness:m });
const glowMat = new THREE.MeshStandardMaterial({ color:0x2a2010, emissive:0xffcc66, emissiveIntensity:0.3, roughness:0.4 });
const navRed = new THREE.MeshStandardMaterial({ color:0x550000, emissive:0xff2020, emissiveIntensity:2 });
const navGreen = new THREE.MeshStandardMaterial({ color:0x005500, emissive:0x20ff40, emissiveIntensity:2 });
const mbox = (w,h,d,mat,x=0,y=0,z=0) => {
  const radius = Math.min(w,h,d) * 0.09;
  const geo = Math.min(w,h,d) > 0.12 ? new RoundedBoxGeometry(w,h,d,1,radius) : new THREE.BoxGeometry(w,h,d);
  // Konteyner gibi ölçüye göre tanınan parçalar için özgün boyutları sakla.
  Object.assign(geo.parameters, { width:w, height:h, depth:d });
  const m = new THREE.Mesh(geo,mat); m.position.set(x,y,z); return m;
};
const mcyl = (rt,rb,h,mat,x=0,y=0,z=0,seg=10) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg),mat); m.position.set(x,y,z); return m; };
const msph = (r,mat,x=0,y=0,z=0) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r,10,8),mat); m.position.set(x,y,z); return m; };
const line = (pts, color=0x1a1410) => new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p=>new THREE.Vector3(...p))), new THREE.LineBasicMaterial({color}));

/* ============================================================
   PROJECT FLEET REBORN — filo model motoru
   ------------------------------------------------------------
   Gemilerin TAMAMI artık fleet-models.js içinde BAĞIMSIZ olarak
   modellenir: her gemi kendine özgü gövde profili, pruva/kıç biçimi,
   üst yapı, köprü, pencere, korkuluk, güverte ekipmanı ve malzemeye sahiptir.
   (Eski buildHull / builder'lar / variantShip KALDIRILDI.)
   ============================================================ */
// Türk/ticari bayrak dokusu — gemiler ve liman iskelesi ortak kullanır.
function makeFlag(w, h, draw) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 72;
  const x = c.getContext('2d'); draw(x, 128, 72);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 10, 4); geo.translate(w / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
  mesh.material.userData = { part:'flag', base:new THREE.Color(0xffffff) };
  mesh.userData = { base: geo.attributes.position.array.slice(), w };
  return mesh;
}
const builders = SHIP_BUILDERS;
const models = [];
function getModel(i) {
  if (!models[i]) {
    const m = improveShip(builders[i](), i);
    m.group.traverse(o => { if (o.isMesh && o.material !== glowMat && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });
    // Süs detayları (korkuluk, halat, el yapımı parçalar) düşük grafikte gizlenir → model maliyeti ↓
    m.gfxDetail = m.group.getObjectByName('Denizcilik detayları') || null;
    if (m.gfxDetail) m.gfxDetail.visible = (typeof SETTINGS === 'undefined' || SETTINGS.modelDetail !== false);   // yalnız 'Gemi Detayları' ayarına bağlı (profil zorlamaz)
    // Gemi görselleri: aktif grafik ayarına göre prosedürel model veya yeni GLB filo modeli.
    models[i] = m;
    try { ShipModels.sync(m, i); } catch (_) {}
  }
  return models[i];
}
/* Geliştirici tanılaması: model + detay grubu istatistikleri (konsoldan çağrılabilir).
   Örn: __fleetDebug(13) → { detMeshes, detTris, ... } */
window.__fleetDebug = (i) => {
  const m = getModel(i), b = new THREE.Box3().setFromObject(m.group);
  const det = m.group.getObjectByName('Denizcilik detayları');
  let dm = 0, dt = 0;
  if (det) det.traverse(o => { if (o.isMesh && o.geometry) { dm++; const g = o.geometry; dt += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  let tm = 0, tt = 0;
  m.group.traverse(o => { if (o.isMesh && o.geometry) { tm++; const g = o.geometry; tt += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return { name: m.name, L: m.L, B: m.B, dY: +m.dY.toFixed(2), minY: +b.min.y.toFixed(2), maxY: +b.max.y.toFixed(2),
    detMeshes: dm, detTris: Math.round(dt), meshes: tm, tris: Math.round(tt) };
};

/* ============================================================
   GEMİ MODEL SEÇİMİ — ESKİ PROSEDÜREL ↔ YENİ GLB FİLO
   ------------------------------------------------------------
   Ayar: Ayarlar → Grafik → 🧊 3D Modeller → "Eski Gemi Modellerini Kullan"
     • KAPALI (varsayılan) → her gemi yeni GLB modelini kullanır
       (manifest rolü: ship.model.<id> → assets/models/ships/fleet-XX-*.glb)
     • AÇIK                → fleet-models.js prosedürel Three.js modeli

   İki sistem BAĞIMSIZDIR: GLB katmanı prosedürel modelin statik
   meshlerini yalnızca GİZLER (silmez) → yükseltme parçaları, ışıklar,
   gövde animasyonları ve prosedürel fallback her an çalışır.
   Merkezi seçim noktası: getShipModel(id) / cloneShipModel(id).
   ============================================================ */
const ShipModels = {
  _loading: new Map(),
  _preloadP: null,
  isLegacy() { return SETTINGS.legacyShipModels === true; },
  useNew() { return !this.isLegacy(); },
  count() { return builders.length; },
  /* Bu gemi için GLB varlık anahtarı (manifest: ship.model.<id>). */
  assetKey(i) { try { return GLB ? GLB._shipKey(i | 0) : null; } catch (_) { return null; } },
  assetReady(i) {
    const k = this.assetKey(i | 0);
    return !!(k && GLB && GLB.am && GLB.am.template(k));
  },
  /* GLB gemi modelini (bir kez) yükler; hazır olunca cb çağrılır. */
  load(i, cb) {
    i = i | 0;
    if (!this.useNew() || this.assetReady(i) || !GLB || !GLB.am) {
      if (cb) { try { cb(); } catch (_) {} }
      return Promise.resolve(this.assetReady(i));
    }
    let p = this._loading.get(i);
    if (!p) {
      p = new Promise((res) => { try { GLB.loadShip(i, () => res(true)); } catch (_) { res(false); } })
        .then((ok) => { this._loading.delete(i); try { this._assetDone(i); } catch (_) {} return ok; });
      this._loading.set(i, p);
    }
    if (cb) p.then(() => { try { cb(); } catch (_) {} }, () => {});
    return p;
  },
  /* Modeli aktif moda getirir: yeni mod → GLB gövde uygula, eski mod → GLB'yi kaldır.
     GLB henüz yüklenmediyse prosedürel model görünür kalır (güvenli fallback). */
  sync(m, idx) {
    if (!m || !m.group) return;
    idx = idx | 0;
    if (!GLB || !GLB.am || !GLB.am.manifest) return;      // GLB sistemi henüz hazır değil
    if (this.useNew()) {
      if (this.assetReady(idx)) { try { GLB.applyHull(m, idx); } catch (_) {} }
      else {
        try { GLB.removeHull(m); } catch (_) {}
        this.load(idx, () => { try { GLB.applyHull(m, idx); } catch (_) {} });
      }
    } else {
      try { GLB.removeHull(m); } catch (_) {}
    }
  },
  /* Bu geminin görsel klonu (önizleme / fotoğraf / MP / cutscene). Geometri paylaşılır. */
  clone(i) {
    const idx = i | 0;
    const m = getModel(idx);
    this.sync(m, idx);
    return cloneNoLights(m.group);
  },
  /* GLB gemi modeli hazır olduğunda canlı yüzeyleri tazele. */
  _assetDone(i) {
    const idx = i | 0;
    try { if (ship && ship.model && (ship.idx | 0) === idx) GLB.applyHull(ship.model, idx); } catch (_) {}
    try { for (const w of workers) if (w.model && (w.shipIdx | 0) === idx) GLB.applyHull(w.model, idx); } catch (_) {}
    try { if (typeof MP !== 'undefined' && MP.refreshPeerShips) MP.refreshPeerShips(idx); } catch (_) {}
    delete photoCache['ship' + idx];                     // kart görseli yeni modelden üretilsin
    this.refreshCard(idx);
    this.refreshPreview(idx);
  },
  /* Tek kartın görselini yeniler (yalnız ekranda varsa). */
  refreshCard(i) {
    let img = null;
    try { img = document.querySelector('.ship-card[data-i="' + (i | 0) + '"] img'); } catch (_) {}
    if (!img) return;
    delete img.dataset.done;
    try { lazyPhoto(img, 'ship' + (i | 0), () => cloneNoLights(getModel(i | 0).group)); } catch (_) {}
  },
  /* Açık 3D önizleme / satın alma cutscene'i bu gemiyi gösteriyorsa yenile. */
  refreshPreview(i) {
    const idx = i | 0;
    try {
      if (previewGroup && previewGroup.visible && previewObj && menuSel
        && menuSel.kind === 'ship' && (menuSel.i | 0) === idx) {
        showPreview(cloneNoLights(getModel(idx).group));
      }
    } catch (_) {}
    try {
      if (shipBuyCS && (shipBuyCS.idx | 0) === idx) {
        mountMiniViewer($('scStage'), cloneNoLights(getModel(idx).group), { tour: true });
      }
    } catch (_) {}
  },
  /* Ekrandaki tüm gemi kartlarını aktif moda göre tazele. */
  refreshCards() {
    let cards = [];
    try { cards = Array.from(document.querySelectorAll('.ship-card')); } catch (_) {}
    for (const c of cards) {
      const i = +(c.dataset.i | 0);
      if (this.useNew() && !this.assetReady(i)) { this.load(i); continue; }   // hazır olunca _assetDone → refreshCard
      delete photoCache['ship' + i];
      this.refreshCard(i);
    }
  },
  /* Canlı sahnedeki tüm gemileri (oyuncu, işçi kaptanlar, MP, önizleme) senkronla. */
  syncLive() {
    try { for (let i = 0; i < models.length; i++) if (models[i]) this.sync(models[i], i); } catch (_) {}
    try { if (ship && ship.model) this.sync(ship.model, ship.idx); } catch (_) {}
    try { for (const w of workers) if (w.model) this.sync(w.model, w.shipIdx | 0); } catch (_) {}
    try { if (typeof MP !== 'undefined' && MP.refreshPeerShips) MP.refreshPeerShips(); } catch (_) {}
    try {
      if (previewGroup && previewGroup.visible && previewObj && menuSel && menuSel.kind === 'ship') {
        showPreview(cloneNoLights(getModel(menuSel.i | 0).group));
      }
    } catch (_) {}
    try {
      if (shipBuyCS && typeof mountMiniViewer === 'function') {
        mountMiniViewer($('scStage'), cloneNoLights(getModel(shipBuyCS.idx | 0).group), { tour: true });
      }
    } catch (_) {}
  },
  /* Tüm filo GLB'lerini arka planda (sınırlı eşzamanlılıkla) hazırlar. */
  preloadAll(opts = {}) {
    if (!this.useNew() || !GLB || !GLB.am) return Promise.resolve(0);
    if (this._preloadP) return this._preloadP;
    const queue = [];
    for (let i = 0; i < this.count(); i++) if (!this.assetReady(i)) queue.push(i);
    if (!queue.length) return Promise.resolve(0);
    const conc = Math.max(1, opts.concurrency || 3);
    let at = 0, done = 0;
    const worker = async () => {
      while (at < queue.length) {
        const i = queue[at++];
        await this.load(i);
        done++;
      }
    };
    this._preloadP = Promise.all(Array.from({ length: Math.min(conc, queue.length) }, worker))
      .then(() => { this._preloadP = null; return done; }, () => { this._preloadP = null; return done; });
    return this._preloadP;
  },
  /* Grafik ayarı değişti: tüm oyun yüzeyini (sahne + kart + önizleme) günceller. */
  setMode() {
    const legacy = this.isLegacy();
    try { if (GLB) GLB.cats.ships = !legacy; } catch (_) {}
    this.syncLive();
    // Gemi PNG önbelleği geçersiz: yeni mod → GLB'den anlık render, eski mod → hazır PNG
    try {
      for (const k of Object.keys(photoCache)) if (/^ship\d/.test(k) || /^treasure_ship_/.test(k)) delete photoCache[k];
    } catch (_) {}
    this.refreshCards();
    if (legacy) {                                        // eski mod: GLB gemi şablonlarını bellekten bırak
      this._loading.clear();
      try { if (GLB && GLB.freeShipAssets) GLB.freeShipAssets(); } catch (_) {}
    } else {
      try { this.preloadAll(); } catch (_) {}            // yeni mod: filo arka planda hazırlanır
    }
  }
};

/* ---- MERKEZİ GEMİ MODELİ SEÇİCİSİ ----
   Aktif grafik ayarına göre geminin görsel modelini döndürür:
     eski mod açık → prosedürel Three.js modeli (fleet-models.js)
     kapalı        → yeni GLB filo modeli (prosedürel gövdenin üzerine uygulanır)
   Dönen nesne getModel() ile aynı sözleşmeye sahiptir (.group, .name, .L, .B…). */
function getShipModel(id) {
  const i = id | 0;
  const m = getModel(i);
  try { ShipModels.sync(m, i); } catch (_) {}
  return m;
}
/* Aynı seçimin görsel klonu (paylaşılan geometri → ucuz kopya). */
function cloneShipModel(id) { return ShipModels.clone(id | 0); }
try { window.getShipModel = getShipModel; } catch (_) {}
try { window.__shipModels = ShipModels; } catch (_) {}
/* Tanılama: aktif mod + filo GLB eşleşme durumu (konsol / test). */
window.__shipModelsDiag = () => {
  const rows = [];
  for (let i = 0; i < builders.length; i++) {
    const key = ShipModels.assetKey(i);
    const mdl = key && GLB && GLB.am ? GLB.am.getModel(key) : null;
    rows.push({ id: i, mode: ShipModels.useNew() ? 'glb' : 'legacy', role: 'ship.model.' + i,
      key, file: mdl ? mdl.file : null, ready: ShipModels.assetReady(i),
      applied: !!(models[i] && models[i].group && models[i].group.getObjectByName('GLB_HULL')) });
  }
  return { legacy: ShipModels.isLegacy(), useNew: ShipModels.useNew(), ships: builders.length,
    glbReady: rows.filter((r) => r.ready).length, applied: rows.filter((r) => r.applied).length, rows };
};
/* Test / araç kancası: gemi model modunu programatik değiştirir (ayar + tüm yüzeyler). */
window.__setShipModelMode = (legacy, save = false) => {
  SETTINGS.legacyShipModels = !!legacy;
  if (save) { try { saveSettings(); } catch (_) {} }
  try { ShipModels.setMode(); } catch (e) { return 'ERR:' + e.message; }
  return ShipModels.useNew() ? 'glb' : 'legacy';
};

/* ============================================================
   ADALAR
============================================================ */
/* ============================================================
   ADA YÜKSEKLİK ALANI
   Ada şekli (I.shape) → yükseklik. Kıyı hattı LUT'u (I.shore) ile
   BİREBİR tutarlıdır: h=0 tam olarak shoreR(I,ang) çizgisinde oluşur,
   böylece görsel kıyı ile çarpışma/okyanus sığ suyu aynı yerdir.
   ============================================================ */
function islandH(I, lx, lz) {
  const sh = I.shape;
  if (!sh) return islandHLegacy(I, lx, lz);
  const d2 = lx * lx + lz * lz, d = Math.sqrt(d2);
  const ang = Math.atan2(lz, lx);
  const Sr = shoreR(I, ang);
  const t = (Sr - d) / Math.max(Sr, 1e-3);          // 1 merkez → 0 kıyı
  if (t <= 0) {
    // Kıyı ötesi: yumuşak deniz tabanı eğimi (sığ turkuaz → derin lacivert)
    const over = d - Sr;
    return -Math.pow(over / Math.max(Sr, 1), 1.12) * (I.H * 0.32 + 5.5) * (sh.reefW || 1);
  }
  const p = clamp(t, 0, 1);
  const bw = Math.max(0.002, sh.beachW);
  // 1) Temel profil: kıyı bandı (plaj/uçurum) + iç yükselim
  let h;
  if (p < bw) h = sh.beachH * (p / bw);
  else {
    const u = (p - bw) / (1 - bw);
    h = sh.beachH + (I.H - sh.beachH) * Math.pow(u, sh.pow);
  }
  // 2) İç bölge detay maskesi: kıyı hattı temiz kalsın (sahil bozulmasın)
  const inland = smooth(bw * 0.9, Math.min(0.95, bw + 0.16), p);
  // 3) Çok ölçekli pürüz → tepeler, vadiler, doğal engebe
  const n1 = fbm(lx * sh.nF + sh.nS, lz * sh.nF, sh.seed) - 0.5;
  const n2 = fbm(lx * sh.nF * 2.35 + sh.nS * 1.7, lz * sh.nF * 2.35, sh.seed + 13) - 0.5;
  // Genlik yüksekliğe bağlı: negatif gürültü yüksekliği asla sıfırın altına çekmez
  // (kıyıda yapay su çukuru/lagün oluşmaz; atol lagünü ayrı ele alınır).
  const detAmp = Math.min(I.H * inland, Math.max(0.6, h) * 0.85);
  h += (n1 * sh.rough + n2 * sh.rough * 0.5) * detAmp * 1.4;
  // 4) Sırt (ridged) gürültüsü → dağ silsileleri / dik mahmuzlar
  if (sh.ridgeAmp > 0) {
    const rv = vnoise(lx * sh.nF * 0.85 + sh.nS, lz * sh.nF * 0.85, sh.seed + 31);
    const ridge = 1 - Math.abs(rv * 2 - 1);
    h += ridge * ridge * sh.ridgeAmp * I.H * inland * (0.35 + 0.65 * p);
  }
  // 5) Yerleştirilmiş zirveler (her ada farklı sayı/konum)
  for (let i = 0; i < sh.peaks.length; i++) {
    const pk = sh.peaks[i], dx = lx - pk.x, dz = lz - pk.z;
    h += pk.a * Math.exp(-(dx * dx + dz * dz) / (pk.r * pk.r)) * (0.55 + 0.45 * p);
  }
  // 6) Krater çukuru + ağız kenarı (volkanik)
  if (sh.crater) {
    const cr = sh.crater, dx = lx - cr.x, dz = lz - cr.z, rr = Math.hypot(dx, dz);
    h -= cr.depth * Math.exp(-(rr / cr.r) * (rr / cr.r));
    h += cr.rim * Math.exp(-Math.pow((rr - cr.r * 1.35) / (cr.r * 0.8), 2));
  }
  // 7) Gölet havuzları (görsel su diski sonradan havuzun içine yerleşir)
  for (let i = 0; i < sh.ponds.length; i++) {
    const pd = sh.ponds[i], dx = lx - pd.x, dz = lz - pd.z;
    h -= pd.depth * Math.exp(-(dx * dx + dz * dz) / (pd.r * pd.r)) * inland;
  }
  // 8) Teraslar: kızıl kaya / volkanik katmanlı yüzeyler
  if (sh.terrace > 0.01 && h > 0.4) {
    const step = Math.max(0.9, I.H * sh.terrace * 0.16);
    const q = Math.floor(h / step) * step;
    h = lerp(q, h, 0.45) + step * 0.10;
  }
  // 9) Atol: halka biçimli kara + ortada gerçek lagün (deniz altına iner)
  if (sh.atoll) {
    const ring = Math.exp(-Math.pow((p - 0.58) / 0.26, 2));
    h *= 0.12 + 1.00 * ring;
    h -= I.H * 0.35 * Math.exp(-Math.pow((p - 0.95) / 0.30, 2));
  }
  return h;
}
// Şekilsiz (eski/kayıtlı) adalar için güvenli yedek profil.
function islandHLegacy(I, lx, lz) {
  const bio = I.biome || BIOMES[0];
  let r = Math.hypot(lx, lz) / I.R;
  r += (fbm(lx * 0.02 + I.seed * 10, lz * 0.02, I.seed) - 0.5) * 0.12;
  const base = 1 - r;
  if (base <= 0) return base * 7;
  const n = 0.65 + 0.7 * fbm(lx * 0.035 + I.seed * 7, lz * 0.035 + 3, I.seed + 5);
  let h = I.H * Math.pow(base, bio.pow || 1.1) * n;
  h += I.H * 0.9 * Math.pow(Math.max(0, 1 - r * 1.7), 2) * fbm(lx * 0.05, lz * 0.05, I.seed + 9) * 1.6;
  return h;
}
// Yerel eğim (yükselme/koşu) — bitki/kaya yerleşiminde "havada durma"yı önler.
function islandSlope(I, lx, lz, e) {
  e = e || Math.max(1.4, I.R * 0.018);
  const hx = (islandH(I, lx + e, lz) - islandH(I, lx - e, lz)) / (2 * e);
  const hz = (islandH(I, lx, lz + e) - islandH(I, lx, lz - e)) / (2 * e);
  return Math.hypot(hx, hz);
}
/* ---- GERÇEK KIYI HATTI ----
   Kıyı yarıçapı artık genIslands() içinde analitik şekilden pişirilir
   (I.shore). Bu fonksiyon eksikse LUT'u yeniden üretir. */
const SHORE_N = SHORE_LUT;
function bakeIslandShore(I) { if (!I.shore || I.shore.length !== SHORE_LUT) bakeShoreLUT(I); }
function shoreAt(I, ang) {
  const arr = I.shore;
  if (!arr) return I.R * 0.92;
  const N = arr.length;
  let f = (ang / (Math.PI * 2)) * N; f = ((f % N) + N) % N;
  const i0 = Math.floor(f), i1 = (i0 + 1) % N, t = f - i0;
  return arr[i0] + (arr[i1] - arr[i0]) * t;
}

// Her ada ayrı bir Group'ta tutulur → uzaktaki adalar tümüyle gizlenebilir (performans).
const islandObjs = [];
// Adadaki tüm statik meshleri (arazi, liman, depo, deniz feneri gövdesi…) tek geometride birleştirir.
// Düz renkli malzemeler vertex rengine çevrilir → hepsi TEK mesh / TEK draw call olur.
// Dokulu / emissive / şeffaf parçalar (tabela, lamba, ışın) kendi malzemesiyle ayrı birleşir.
// Malzemeler FrontSide kalır → ada yüzeylerinin görünmeyen arka yüzü çizilmez.
function mergeIslandStatics(G, skipRoot, skipMesh) {
  G.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(G.matrixWorld).invert();
  const vc = { geos: [], src: [] }, byMat = new Map();
  G.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (skipMesh && o === skipMesh) return;             // zemin mesh'i birleştirmeden ayrı tutulur (raycast zemini)
    for (let p = o.parent; p && p !== G; p = p.parent) if (p === skipRoot) return;
    const m = o.material;
    if (Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent) return;
    const g = o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
    if (!g.attributes.uv) return;
    const plain = !m.map && m.emissive.getHex() === 0 && m.side === THREE.FrontSide;
    if (plain) {
      if (!g.attributes.color) {
        const n = g.attributes.position.count, a = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { a[i*3] = m.color.r; a[i*3+1] = m.color.g; a[i*3+2] = m.color.b; }
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      }
      vc.geos.push(g); vc.src.push(o);
    } else {
      // vertexColors kullanan malzemelerde (ör. grain dokulu ada arazi) renk attribute'u KORUNUR:
      // silinirse three.js vColor'u (0,0,0) okur ve yüzey tümüyle SİYAH görünür.
      if (m.vertexColors) {
        if (!g.attributes.color) {
          const n = g.attributes.position.count, a = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) { a[i*3] = m.color.r; a[i*3+1] = m.color.g; a[i*3+2] = m.color.b; }
          g.setAttribute('color', new THREE.BufferAttribute(a, 3));
        }
      } else if (g.attributes.color) g.deleteAttribute('color');
      let b = byMat.get(m); if (!b) { b = { geos: [], src: [] }; byMat.set(m, b); }
      b.geos.push(g); b.src.push(o);
    }
  });
  const flush = (b, mat) => {
    if (!b.geos.length) return;
    const normalized = b.geos.map(g => g.index ? g.toNonIndexed() : g);
    const mg = mergeGeometries(normalized, false);
    new Set([...b.geos, ...normalized]).forEach(g => g.dispose());
    if (!mg) return;
    b.src.forEach(o => { if (o.parent) o.parent.remove(o); o.geometry.dispose(); });
    mg.computeBoundingSphere();
    const mesh = new THREE.Mesh(mg, mat);
    // Kaynak mesh'lerden gölge bayraklarını koru (arazi receiveShadow, kaya/ağaç castShadow)
    let _rc = false, _cs = false;
    for (let i = 0; i < b.src.length; i++) { const s = b.src[i]; if (s.receiveShadow) _rc = true; if (s.castShadow) _cs = true; }
    mesh.castShadow = _cs; mesh.receiveShadow = _rc;
    G.add(mesh);
  };
  flush(vc, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.FrontSide }));
  byMat.forEach((b, m) => flush(b, m));
}
// Ada kalite seviyesi (0 düşük … 3 ultra). Ayarlardan güncellenir (ISLAND_QUALITY).
function islandQualityLevel() { return typeof ISLAND_QUALITY === 'number' ? ISLAND_QUALITY : 2; }

function buildIsland(I) {
  bakeIslandShore(I);
  const G = new THREE.Group(); G.position.set(I.x, 0, I.z);
  const bio = I.biome || BIOMES[0];
  const q = islandQualityLevel();
  // Her ada KENDİ deterministik RNG'siyle inşa edilir → aynı seed aynı adayı verir.
  const irng = mulberry32(((I.seed * 2246822519) ^ 0x9e3779b9) >>> 0);
  // 1) Arazi: yükseklik + çoklu renk paleti + PBR doku
  // Zemin mesh'i ayrı tutulur → GLB dekorasyon yerleşimi gerçek yüzeye raycast yapabilir.
  const terrainMesh = buildIslandTerrain(I, bio, q);
  terrainMesh.userData.isTerrain = true; terrainMesh.name = 'island-terrain';
  G.add(terrainMesh);
  I.terrainMesh = terrainMesh;
  // 2) Bitki örtüsü: tip karışımı arazi eğimine göre yerleşir (havada durmaz)
  const sets = scatterVegetation(I, irng, bio, q);
  const detail = buildIslandProps(G, sets, I, irng, bio, q);
  // 3) Özel coğrafi oluşumlar (deniz kaya sütunları, kemer, doğal göletler)
  buildIslandFeatures(I, G, irng, bio, q);
  // 4) Liman / deniz feneri / volkan bacası & şelale
  if (I.harbor) buildHarbor(I, G);
  if (I.lighthouse) buildLighthouse(I, G);
  I.fx = buildIslandFx(I, G);
  // 5) Çevredeki yaşam (uçan kuşlar + sahilde yengeçler) — instanced, LOD'lu
  const life = buildIslandLife(I, G, irng, q);
  mergeIslandStatics(G, lighthouseBeam, terrainMesh);
  const lights = []; G.traverse(o => { if (o.isLight) lights.push(o); });
  scene.add(G);
  I.islandGroup = G;                       // GLB dekorasyon: dünya dönüşümü / raycast için
  // Ada tek bir görünürlük kaydı olarak yönetilir (frustum + mesafe + kamera arkası).
  const item = CULL.add(G, { cy: I.H * 0.55 + 4, r: (I.shoreMax || I.R) + I.H * 1.05 + 24,
    range: () => RENDER_DIST + I.R + 200, tag: 'island' });
  islandObjs.push({ g:G, x:I.x, z:I.z, R:I.R, H:I.H, lights, item, fx: I.fx || null, detail, life, I });
}
/* ---- ARAZİ MESH'İ ----
   Yükseklik alanı → BufferGeometry + köşe renkleri. Renkler yüksekliğe,
   eğime (uçurum kayası), ıslak kuma, kara ve biyoma göre harmanlanır.
   Kalite seviyesi örgü yoğunluğunu belirler (LOW…ULTRA). */
function buildIslandTerrain(I, bio, q) {
  const seg = [34, 46, 64, 86][clamp(q, 0, 3)];
  // Düzlem, en uzak burun/yapıyı da kapsayacak kadar geniş (kıyıda görünür kenar olmaz)
  const size = Math.max(I.R * 4.6, (I.shoreMax || I.R) * 2.6);
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, islandH(I, p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color(), tmp = new THREE.Color();
  const sand = new THREE.Color().fromArray(bio.sand);
  const wet = new THREE.Color().fromArray(bio.wet || bio.sand);
  const forest = new THREE.Color().fromArray(bio.forest);
  const rock = new THREE.Color().fromArray(bio.rock);
  const cliff = new THREE.Color().fromArray(bio.cliff || bio.rock);
  const sea = new THREE.Color().fromArray(bio.reef);
  const snowC = new THREE.Color().fromArray(bio.snow || [0.95, 0.98, 1]);
  const gA = bio.grass, sh = I.shape;
  const sandTop = (sh.beachH || 0.8) * 1.9 + 0.6;
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i), lz = p.getZ(i), h = p.getY(i), ny = nrm.getY(i);
    const n = fbm(lx * 0.09, lz * 0.09, I.seed);
    // Kum: plaj içinde farklı tonlar (beyaz/altın/gri/siyah — biyoma göre)
    c.copy(sand).offsetHSL((n - 0.5) * 0.03, (n - 0.5) * 0.06, (n - 0.5) * 0.09);
    // Islak kum: su çizgisine yakın koyu, parlak bant
    if (h < 1.15) c.lerp(wet, (1 - smooth(-0.3, 1.05, h)) * 0.8);
    const steep = clamp((0.90 - ny) / 0.5, 0, 1);       // 0 düz → 1 uçurum
    // Çimen → orman → kaya yükseklik/eğimle
    tmp.setRGB(gA[0] + 0.09 * n, gA[1] + 0.13 * n, gA[2] + 0.07 * n);
    c.lerp(tmp, smooth(sandTop * 0.6, sandTop * 1.8, h) * (1 - steep * 0.55));
    c.lerp(forest, smooth(I.H * 0.30, I.H * 0.55, h) * 0.85 * (1 - steep * 0.3));
    c.lerp(rock, smooth(I.H * 0.66, I.H * 0.90, h) * 0.9);
    c.lerp(cliff, steep * 0.92);
    // Karlı zirveler (dağlık / buzul)
    if (sh.snow > 0.01) c.lerp(snowC, smooth(I.H * 0.80, I.H * 0.99, h) * sh.snow * (ny > 0.35 ? 1 : 0.45));
    // Katmanlı tortul kayalar (kızıl kaya / volkanik)
    if (sh.terrace > 0.02 && h > 0.5) c.multiplyScalar(0.92 + 0.16 * (0.5 + 0.5 * Math.sin(h * 1.1 + I.seed)));
    // Deniz altı: resif tonu → koyulaşan derin taban
    if (h < 0) c.lerp(sea, smooth(0, -3.2, h) * 0.9).multiplyScalar(1 - clamp(-h / (7 + I.H * 0.35), 0, 0.7));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const gMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 });
  const tex = (bio.id === 'redrock' || bio.id === 'volcanic' || bio.id === 'mystic' || bio.id === 'rocky' || bio.id === 'mountain')
    ? 'sand' : (bio.tex || 'grain');
  applyPBR(gMat, tex);
  const mesh = new THREE.Mesh(geo, gMat);
  mesh.receiveShadow = q >= 2; mesh.castShadow = false;
  return mesh;
}
/* Rüzgâr salınımı: yaprak/iç otlar tepe noktalarında hafifçe salınır.
   InstancedMesh örnek konumundan faz farkı → aynı anda hareket etmezler. */
function attachWindSway(mat, amp) {
  if (!mat || GFX.low || mat.userData.__sway) return mat;
  mat.userData.__sway = true;
  const a = amp, a2 = amp * 0.6;
  mat.customProgramCacheKey = () => 'sway' + a.toFixed(3);   // farklı genlik → farklı program
  mat.onBeforeCompile = sh => {
    sh.uniforms.uSwayT = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float iwx = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.09;
          float iyh = transformed.y * length(instanceMatrix[1].xyz);
          float hf = clamp(iyh * 0.22, 0.0, 1.0);
          transformed.x += sin(uSwayT * 1.4 + iwx) * hf * ${a.toFixed(3)};
          transformed.z += cos(uSwayT * 1.1 + iwx * 1.3) * hf * ${a2.toFixed(3)};
        #endif`);
  };
  mat.needsUpdate = true;
  return mat;
}
/* ============================================================
   ADA PROP GEOMETRİLERİ — çoklu tür (kopya model yok)
   Her tür kendi gövdesi/yaprak biçimi/boyutuyla instanced çizilir.
   ============================================================ */
// 4 yapraklı çim kümesi (alçak, rüzgârda salınır)
function grassTuftGeo() {
  const pos = [], idx = []; let vi = 0;
  for (let b = 0; b < 4; b++) {
    const a = b / 4 * Math.PI * 2 + (b % 2) * 0.5, ca = Math.cos(a), sa = Math.sin(a);
    const w = 0.05, h = 0.38 + ((b * 7) % 3) * 0.10;
    pos.push(-sa * w, 0, ca * w, sa * w, 0, -ca * w, ca * 0.05, h, sa * 0.05);
    idx.push(vi, vi + 1, vi + 2); vi += 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Eğrelti otu: birden çok küçük palmiye yaprağı
function fernGeo() {
  const base = palmFrondGeometry(), parts = [];
  for (let i = 0; i < 6; i++) {
    const g = base.clone(); g.scale(0.15, 0.15, 0.15);
    g.rotateX(-0.35 - (i % 2) * 0.15); g.rotateY(i / 6 * Math.PI * 2);
    parts.push(g);
  }
  const m = mergeGeometries(parts); base.dispose(); parts.forEach(g => g.dispose());
  return m || base;
}
// Çalı: 3 yumru yaprak kümesi
function shrubGeo(seed) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.IcosahedronGeometry(0.30 + i * 0.05, 0);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const f = 0.75 + hash2(p.getX(k) * 4 + seed, p.getY(k) * 3 + p.getZ(k) * 4, seed & 255) * 0.5;
      p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.85, p.getZ(k) * f);
    }
    g.computeVertexNormals();
    g.translate((i - 1) * 0.24, 0.30 + (i % 2) * 0.10, (i % 2 ? 0.18 : -0.14));
    parts.push(g);
  }
  const m = mergeGeometries(parts); parts.forEach(g => g.dispose()); return m;
}
function broadTrunkGeo() { const g = new THREE.CylinderGeometry(0.13, 0.24, 2.8, 6); g.translate(0, 1.4, 0); return g; }
function broadFoliageGeo(seed) {
  const parts = [], rnd = mulberry32((seed || 3) >>> 0), blobs = 4;
  for (let i = 0; i < blobs; i++) {
    const g = new THREE.IcosahedronGeometry(0.95 + rnd() * 0.55, 1);
    g.scale(1, 0.82, 1);
    const a = i / blobs * Math.PI * 2, rr = 0.55 + rnd() * 0.35;
    g.translate(Math.cos(a) * rr, 3.2 + i * 0.55 + rnd() * 0.4, Math.sin(a) * rr);
    parts.push(g);
  }
  const m = mergeGeometries(parts); parts.forEach(g => g.dispose()); return m;
}
function pineTrunkGeo() { const g = new THREE.CylinderGeometry(0.15, 0.27, 2.4, 6); g.translate(0, 1.2, 0); return g; }
function pineFoliageGeo() {
  const c1 = new THREE.ConeGeometry(1.9, 4.2, 8); c1.translate(0, 4.2, 0);
  const c2 = new THREE.ConeGeometry(1.35, 3.4, 8); c2.translate(0, 6.4, 0);
  const c3 = new THREE.ConeGeometry(0.9, 2.6, 8); c3.translate(0, 8.4, 0);
  const m = mergeGeometries([c1, c2, c3]); c1.dispose(); c2.dispose(); c3.dispose(); return m;
}
function deadTreeGeo() {
  const trunk = new THREE.CylinderGeometry(0.14, 0.28, 3.4, 5); trunk.translate(0, 1.7, 0);
  const b1 = new THREE.CylinderGeometry(0.05, 0.10, 1.6, 4); b1.rotateZ(0.95); b1.translate(0.45, 2.6, 0);
  const b2 = new THREE.CylinderGeometry(0.045, 0.085, 1.3, 4); b2.rotateZ(-0.85); b2.rotateY(1.2); b2.translate(-0.35, 3.0, 0.25);
  const m = mergeGeometries([trunk, b1, b2]); trunk.dispose(); b1.dispose(); b2.dispose(); return m;
}
// Farklı kaya stilleri: yuvarlak kıyı taşı / sivri volkanik / katmanlı tortul
function rockGeo(style, seed) {
  const g = new THREE.IcosahedronGeometry(1, style === 'layered' ? 2 : 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = hash2(x * 3.1 + seed, y * 2.7 + z * 3.3, (seed | 0) & 255);
    let k = 0.74 + n * 0.52, yy = y;
    if (style === 'layered') { k *= 1 + 0.16 * Math.sin(y * 6.2 + (seed % 9)); yy *= 0.8; }
    else if (style === 'sharp') { k *= 1 + 0.45 * (n - 0.5); yy *= 1.12; }
    else { yy *= 0.82; }
    p.setXYZ(i, x * k, yy * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// Deniz kaya sütunu (sea stack) — tabandan yukarı sivrilen, düzensiz
function seaStackGeo(seed) {
  const g = new THREE.CylinderGeometry(0.55, 1.0, 1, 9, 5, false);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = hash2(x * 3.3 + seed, y * 2.1 + z * 2.9, (seed | 0) & 255);
    const k = 0.82 + n * 0.45;
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// Kuş (martı silueti): gövde konisi + iki kanat üçgeni
function islandBirdGeo() {
  const body = new THREE.ConeGeometry(0.10, 0.64, 6).toNonIndexed();
  body.rotateX(Math.PI / 2); body.translate(0, 0, 0.12);
  const bp = body.attributes.position;
  body.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bp.count * 2), 2));
  const wing = new THREE.BufferGeometry();
  const wv = new Float32Array([
    0, 0, 0.22, 1.20, 0.16, -0.16, 0.05, 0, 0.32,
    0, 0, 0.22, -0.05, 0, 0.32, -1.20, 0.16, -0.16
  ]);
  wing.setAttribute('position', new THREE.BufferAttribute(wv, 3));
  wing.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((wv.length / 3) * 2), 2));
  wing.computeVertexNormals();
  const g = mergeGeometries([body, wing]);
  body.dispose(); wing.dispose();
  return g;
}
// Yengeç: basık gövde + 6 bacak + 2 kıskaç
function islandCrabGeo() {
  const parts = [];
  const body = new THREE.SphereGeometry(0.28, 8, 6); body.scale(1.25, 0.55, 1.0); body.translate(0, 0.16, 0); parts.push(body);
  for (let s = -1; s <= 1; s += 2) for (let l = 0; l < 3; l++) {
    const leg = new THREE.BoxGeometry(0.30, 0.05, 0.05);
    leg.rotateY(-s * (0.5 + l * 0.35)); leg.translate(s * 0.28, 0.10, -0.10 + l * 0.13); parts.push(leg);
  }
  for (let s = -1; s <= 1; s += 2) {
    const claw = new THREE.SphereGeometry(0.11, 6, 5); claw.scale(1.4, 0.7, 1);
    claw.translate(s * 0.34, 0.20, 0.28); parts.push(claw);
  }
  const g = mergeGeometries(parts); parts.forEach(x => x.dispose());
  return g;
}
/* ---- BİTKİ ÖRTÜSÜ DAĞITIMI ----
   Aday noktalar bir kez örneklenir (yükseklik + eğim). Sonra her tür,
   kendi yükseklik/eğim aralığına göre yerleşir → havada duran, uçuruma
   yapışmış veya zemine gömülü ağaç olmaz. Kullanılan nokta tekrar kullanılmaz. */
function scatterVegetation(I, rng, bio, q) {
  const veg = bio.veg || {};
  const sets = { palm: [], palm2: [], broad: [], pine: [], shrub: [], fern: [], grass: [], dead: [], crystal: [], ice: [], rock: [], coast: [] };
  const dens = (bio.density || 1) * [0.55, 0.85, 1.0, 1.25][clamp(q, 0, 3)];
  const base = Math.max(18, I.R * I.R * 0.0018) * dens;
  const cnt = (w, mul, max) => Math.min(max || 220, Math.round(base * (w || 0) * (mul || 1)));
  // Aday noktalar
  const cand = [];
  const N = Math.round(Math.min(360, 90 + I.R * [1.3, 1.8, 2.2, 2.6][clamp(q, 0, 3)]));
  for (let k = 0; k < N; k++) {
    const ang = rng() * 6.283;
    const pf = 0.16 + Math.sqrt(rng()) * 0.80;      // kıyıdan içe (alan-dağılımlı)
    const rr = shoreR(I, ang) * pf;
    const lx = Math.cos(ang) * rr, lz = Math.sin(ang) * rr;
    const h = islandH(I, lx, lz);
    if (h <= 0.25) continue;
    cand.push({ lx, lz, h, sl: islandSlope(I, lx, lz), pf, used: false });
  }
  const take = (arr, count, test) => {
    let got = 0;
    for (let i = 0; i < cand.length && got < count; i++) {
      const c = cand[i];
      if (c.used) continue;
      const pr = test(c);
      if (pr <= 0 || rng() > pr) continue;
      c.used = true;
      arr.push([c.lx, c.h, c.lz, 1]);
      got++;
    }
  };
  const hf = c => c.h / Math.max(1, I.H);
  // Palmiye: iki farklı tür (uzun hindistan cevizi + kısa yelpaze) → kıyıya yakın
  const nP = cnt(veg.palm, 1.0);
  if (nP) {
    take(sets.palm, Math.ceil(nP * 0.55), c => (c.pf > 0.70 && hf(c) < 0.34 && c.sl < 0.75) ? 0.85 : 0);
    take(sets.palm2, Math.floor(nP * 0.45), c => (c.pf > 0.50 && hf(c) < 0.42 && c.sl < 0.95) ? 0.80 : 0);
  }
  take(sets.broad, cnt(veg.broad, 0.9), c => (hf(c) > 0.05 && hf(c) < 0.62 && c.sl < 1.05) ? 0.9 : 0);
  take(sets.pine, cnt(veg.pine, 0.9), c => (hf(c) > 0.16 && hf(c) < 0.92 && c.sl < 1.5) ? 0.9 : 0);
  take(sets.shrub, cnt(veg.shrub, 1.5), c => (hf(c) < 0.62 && c.sl < 0.95) ? 0.9 : 0);
  take(sets.fern, cnt(veg.fern, 1.3), c => (hf(c) > 0.05 && hf(c) < 0.58 && c.sl < 1.15) ? 0.9 : 0);
  take(sets.dead, cnt(veg.dead, 0.7), c => (c.sl < 1.8 ? 0.85 : 0));
  take(sets.crystal, cnt(veg.crystal, 0.35, 70), c => (hf(c) > 0.18 && c.sl < 1.8) ? 0.6 : 0);
  take(sets.ice, cnt(veg.ice, 0.7, 100), c => (hf(c) < 0.62 && c.sl < 1.0) ? 0.8 : 0);
  take(sets.rock, cnt(veg.rock, 0.9, 140), c => 0.8);
  if (q >= 1) take(sets.grass, cnt(veg.grass, 3.2, 460), c => (hf(c) < 0.5 && c.sl < 0.85) ? 0.9 : 0);
  // Kıyı taşları/çakıllar: kıyı çizgisinin hemen içi ve dışı
  const nCoast = Math.min(120, Math.round(I.R * 0.55 * dens));
  for (let k = 0; k < nCoast; k++) {
    const ang = rng() * 6.283;
    const rr = shoreR(I, ang) * (0.96 + rng() * 0.12);
    const lx = Math.cos(ang) * rr, lz = Math.sin(ang) * rr;
    const h = islandH(I, lx, lz);
    if (h < -2.2 || h > 1.4) continue;
    sets.coast.push([lx, h, lz, 0.5 + rng() * 1.6]);
  }
  return sets;
}
/* ---- ÖZEL COĞRAFİ OLUŞUMLAR ----
   Her adaya HEPSİ konmaz: ada tipine göre deniz kaya sütunları, doğal
   kaya kemeri, kara içi göletler ve kayalık kıyı havuzları üretilir. */
const _islandPondMat = new THREE.MeshStandardMaterial({ color: 0x2f7f86, roughness: 0.10, metalness: 0.05,
  transparent: true, opacity: 0.9, emissive: 0x0c3038, emissiveIntensity: 0.22, side: THREE.DoubleSide });
function buildSeaArch(I, G, rng, rockMat, q) {
  const ang = rng() * 6.283, rr = shoreR(I, ang) * (1.16 + rng() * 0.16);
  const grp = new THREE.Group(); grp.position.set(Math.cos(ang) * rr, 0, Math.sin(ang) * rr); grp.rotation.y = -ang;
  const span = Math.max(4, I.R * 0.10), ph = 9 + rng() * 8, pw = Math.max(1.3, I.R * 0.018);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(seaStackGeo((I.seed + s * 31) | 0), rockMat);
    leg.scale.set(pw, ph, pw); leg.position.set(s * span * 0.5, -6, 0);
    grp.add(leg);
  }
  const top = new THREE.Mesh(rockGeo('layered', (I.seed + 7) | 0), rockMat);
  top.scale.set(span * 0.85, pw * 1.1, pw * 0.95);
  top.position.set(0, ph - 6, 0);
  grp.traverse(o => { if (o.isMesh) { o.castShadow = q >= 2; } });
  G.add(grp);
}
function buildIslandFeatures(I, G, rng, bio, q) {
  const sh = I.shape, sp = bio.shape || {}, prop = biomeProp(bio);
  const rc = prop.rock;
  const rockMat = withTexture(new THREE.MeshStandardMaterial({
    color: new THREE.Color(rc[0], rc[1], rc[2]), roughness: 0.96, metalness: 0.0, flatShading: true
  }), 'rock', 2, 2);
  // Deniz kaya sütunları (sea stacks)
  const stacks = sp.stacks ? 1 + Math.floor(rng() * 3) : 0;
  for (let i = 0; i < stacks; i++) {
    const ang = rng() * 6.283, rr = shoreR(I, ang) * (1.08 + rng() * 0.22);
    const h = 3 + rng() * (I.H * 0.35 + 7);
    const rad = Math.max(1.2, I.R * 0.026 * (0.7 + rng() * 0.9));
    const m = new THREE.Mesh(seaStackGeo((I.seed + i * 97) | 0), rockMat);
    m.position.set(Math.cos(ang) * rr, -6, Math.sin(ang) * rr);
    m.scale.set(rad, h + 6, rad); m.rotation.y = rng() * 6.28;
    m.castShadow = q >= 2;
    G.add(m);
  }
  // Doğal deniz kemeri
  if ((sp.stacks || bio.id === 'mystic') && rng() < 0.42) buildSeaArch(I, G, rng, rockMat, q);
  // Kara içi göletler (havuz çukuru islandH'de açılmıştı)
  for (const pd of sh.ponds) {
    const bx = pd.x, bz = pd.z, bottom = islandH(I, bx, bz);
    let rim = bottom;
    for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; rim = Math.max(rim, islandH(I, bx + Math.cos(a) * pd.r, bz + Math.sin(a) * pd.r)); }
    if (rim - bottom < 0.22) continue;
    const wy = bottom + Math.min(1.5, (rim - bottom) * 0.62);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(pd.r * 0.92, 22), _islandPondMat);
    disc.rotation.x = -Math.PI / 2; disc.position.set(bx, wy, bz);
    G.add(disc);
    const nr = 5 + Math.floor(rng() * 4);
    for (let k = 0; k < nr; k++) {
      const a = rng() * 6.283, rr2 = pd.r * (1.0 + rng() * 0.16);
      const sx = bx + Math.cos(a) * rr2, sz = bz + Math.sin(a) * rr2;
      const rk = new THREE.Mesh(rockGeo('round', (I.seed + k * 17) | 0), rockMat);
      const sc = 0.25 + rng() * 0.55;
      rk.position.set(sx, islandH(I, sx, sz) - 0.1, sz); rk.scale.set(sc, sc * 0.7, sc);
      G.add(rk);
    }
  }
  // (Gelgit havuzları kaldırıldı: eğimli zeminde düz su diski "havada durma"
  //  riski taşıyordu. Doğal su özelliği göletlerle sağlanır.)
}
/* ---- ADA ÇEVRESİNDEKİ YAŞAM ----
   Uçan kuşlar (kanat çırpan, daire çizen) + sahilde gezinen yengeçler.
   Hepsi InstancedMesh → ada başına 1-2 draw call; uzak adalarda kapanır. */
function buildIslandLife(I, G, rng, q) {
  const life = { birds: null, crabs: null };
  if (q < 1) return life;
  // Kuşlar
  const nb = 3 + Math.floor(rng() * 4);
  const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
  bm.onBeforeCompile = sh => {
    sh.uniforms.uFlapT = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFlapT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float wingW = clamp(abs(position.x) / 1.2, 0.0, 1.0);
        float fph = instanceMatrix[3].x * 0.30 + instanceMatrix[3].z * 0.25;
        transformed.y += sin(uFlapT * 8.0 + fph) * wingW * 0.34 - wingW * 0.10;`);
  };
  const birds = new THREE.InstancedMesh(islandBirdGeo(), bm, nb);
  birds.frustumCulled = false; birds.castShadow = false;
  const bdata = [], col = new THREE.Color();
  for (let i = 0; i < nb; i++) {
    bdata.push({ ang0: rng() * 6.283, rad: I.R * (0.45 + rng() * 0.75), spd: 0.10 + rng() * 0.16,
      h: I.H * 0.45 + 9 + rng() * (I.H * 0.5 + 6), ph: rng() * 6.283, dir: rng() < 0.5 ? 1 : -1, sc: 0.55 + rng() * 0.6 });
    col.setRGB(0.86 + rng() * 0.14, 0.87 + rng() * 0.12, 0.90 + rng() * 0.10);
    birds.setColorAt(i, col);
  }
  if (birds.instanceColor) birds.instanceColor.needsUpdate = true;
  G.add(birds); life.birds = { mesh: birds, data: bdata };
  // Yengeçler (yalnız kumsalı olan tiplerde anlamlı)
  if ((I.shape.beachW > 0.02) && I.biome.id !== 'volcanic' && I.biome.id !== 'arctic') {
    const nc = 2 + Math.floor(rng() * 4);
    const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const crabs = new THREE.InstancedMesh(islandCrabGeo(), cm, nc);
    crabs.frustumCulled = false; crabs.castShadow = false;
    const cdata = [];
    for (let i = 0; i < nc; i++) {
      cdata.push({ ang0: rng() * 6.283, frac: 0.93 + rng() * 0.055, spd: 0.5 + rng() * 0.8,
        wob: 0.10 + rng() * 0.18, ph: rng() * 6.283, sc: 0.7 + rng() * 0.7 });
      col.setRGB(0.72 + rng() * 0.28, 0.24 + rng() * 0.32, 0.16 + rng() * 0.22);
      crabs.setColorAt(i, col);
    }
    if (crabs.instanceColor) crabs.instanceColor.needsUpdate = true;
    G.add(crabs); life.crabs = { mesh: crabs, data: cdata };
  }
  return life;
}
// Ada yaşamı + mesafeye bağlı detay (LOD) güncellemesi.
const _lifeDummy = new THREE.Object3D();
function updateIslandLife(dt) {
  const q = islandQualityLevel();
  for (let oi = 0; oi < islandObjs.length; oi++) {
    const o = islandObjs[oi];
    if (!o.g.visible) continue;
    const dx = o.x - ship.x, dz = o.z - ship.z, dist = Math.hypot(dx, dz);
    // LOD: çim/çalı/küçük kaya/gölet gibi küçük detayları mesafeye göre kapat
    if (o.detail) for (let i = 0; i < o.detail.length; i++) {
      const d = o.detail[i];
      if (d.mesh) d.mesh.visible = (q >= d.minQ) && (dist < d.far);
    }
    const L = o.life; if (!L) continue;
    if (L.birds) {
      const m = L.birds.mesh;
      if (dist < 950) {
        m.visible = true;
        const arr = L.birds.data;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          const a = b.ang0 + T * b.spd * b.dir;
          const rr = b.rad * (1 + 0.06 * Math.sin(T * 0.6 + b.ph));
          _lifeDummy.position.set(Math.cos(a) * rr, b.h + Math.sin(T * 1.2 + b.ph) * 2.2, Math.sin(a) * rr);
          _lifeDummy.rotation.set(Math.sin(T * 1.6 + b.ph) * 0.12, -a + (b.dir < 0 ? Math.PI : 0), Math.sin(T * 2 + b.ph) * 0.18);
          _lifeDummy.scale.setScalar(b.sc);
          _lifeDummy.updateMatrix(); m.setMatrixAt(i, _lifeDummy.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      } else m.visible = false;
    }
    if (L.crabs) {
      const m = L.crabs.mesh;
      if (dist < 260) {
        m.visible = true;
        const arr = L.crabs.data, I = o.I;
        for (let i = 0; i < arr.length; i++) {
          const cr = arr[i];
          const a = cr.ang0 + Math.sin(T * cr.spd + cr.ph) * cr.wob;
          const rr = shoreR(I, a) * cr.frac;
          const lx = Math.cos(a) * rr, lz = Math.sin(a) * rr;
          const h = islandH(I, lx, lz);
          _lifeDummy.position.set(lx, Math.max(h, -0.05), lz);
          _lifeDummy.rotation.set(0, -a, 0);
          _lifeDummy.scale.setScalar(cr.sc);
          _lifeDummy.updateMatrix(); m.setMatrixAt(i, _lifeDummy.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      } else m.visible = false;
    }
  }
}
/* ---- ADA EFEKTLERİ: volkan bacası + şelale ----
   Yalnızca görsel parçalar üretir (G'ye eklenir → adanın CULL kaydıyla
   birlikte gizlenir). Duman/köpük parçacıkları updateIslandFx içinde
   yalnızca kamera yakınındaki adalar için doğar. */
function buildIslandFx(I, G) {
  const bio = I.biome || BIOMES[0], fx = {};
  // En yüksek nokta: hem krater hem şelale kaynağı için kullanılır
  let peak = null;
  for (let a = 0; a < 6.283; a += 0.35) {
    for (let rr = 0; rr <= 0.62; rr += 0.12) {
      const lx = Math.cos(a) * I.R * rr, lz = Math.sin(a) * I.R * rr;
      const h = islandH(I, lx, lz);
      if (!peak || h > peak.h) peak = { lx, lz, h };
    }
  }
  if (!peak) return fx;
  // Volkanik biyom: krater ağzı + sürekli duman kaynağı
  if (bio.id === 'volcanic' && peak.h > I.H * 0.55) {
    const crater = mcyl(I.R * 0.09, I.R * 0.13, 1.4, withTexture(M(0x33241f, 0.95), 'rock', 3, 3),
      peak.lx, peak.h - 0.5, peak.lz, 14);
    G.add(crater);
    fx.volcano = { x: I.x + peak.lx, y: peak.h + 0.5, z: I.z + peak.lz };
  }
  // Şelale: yüksek ve dik bir kıyı noktası bul (kışla biyomunda buzlanma olur → atla)
  if (peak.h > 9 && bio.id !== 'arctic') {
    let best = null;
    for (let a = 0; a < 6.283; a += 0.22) {
      for (let rr = 0.50; rr <= 1.15; rr += 0.07) {
        const lx = Math.cos(a) * I.R * rr, lz = Math.sin(a) * I.R * rr;
        const h = islandH(I, lx, lz);
        const hOut = islandH(I, Math.cos(a) * I.R * (rr + 0.14), Math.sin(a) * I.R * (rr + 0.14));
        const drop = h - hOut;
        if (h > 5 && (!best || drop > best.drop)) best = { lx, lz, h, drop, a };
      }
    }
    if (best && best.drop > 2.2) {
      const hh = Math.min(best.h, 16);
      const outX = Math.cos(best.a), outZ = Math.sin(best.a);
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(I.R * 0.05 + 1.1, hh + 1.2),
        new THREE.MeshBasicMaterial({ color:0xd8ecff, transparent:true, opacity:0.5, depthWrite:false, side:THREE.DoubleSide }));
      fall.position.set(best.lx + outX * 0.55, best.h - hh * 0.5 + 0.4, best.lz + outZ * 0.55);
      fall.rotation.y = Math.atan2(outX, outZ);
      G.add(fall);
      const foam = msph(1.4, new THREE.MeshBasicMaterial({ color:0xe8f6ff, transparent:true, opacity:0.42, depthWrite:false }));
      foam.scale.set(1.5, 0.22, 1.5);
      foam.position.set(best.lx + outX * 1.5, 0.4, best.lz + outZ * 1.5);
      G.add(foam);
      fx.fall = { x: I.x + best.lx + outX * 1.5, y: 0.5, z: I.z + best.lz + outZ * 1.5 };
    }
  }
  return fx;
}
const lampMat = new THREE.MeshStandardMaterial({ color:0x332200, emissive:0xffdd88, emissiveIntensity:0.5 });
let lighthouseBeam = null, lighthouseLight = null, beamMat = null, lighthouseAtmo = null, atmoMat = null;
function buildLighthouse(I, parent) {
  let best = null;
  for (let a = 0; a < 6.28; a += 0.4) {
    for (let rr = 0.05; rr <= 0.62; rr += 0.15) {
      const lx = Math.cos(a) * I.R * rr, lz = Math.sin(a) * I.R * rr, h = islandH(I, lx, lz);
      if (!best || h > best[2]) best = [lx, lz, h];
    }
  }
  const g = new THREE.Group(); g.position.set(best[0], best[2]-0.8, best[1]);
  const segs = [[3.4,3.0,0xf4f4f4],[3.0,2.65,0xc62828],[2.65,2.3,0xf4f4f4],[2.3,2.0,0xc62828]];
  let y = 0; segs.forEach(([rb,rt,col]) => { g.add(mcyl(rt,rb,5,withTexture(M(col,0.6), col === 0xf4f4f4 ? 'plaster' : 'roof', 3, 2),0,y+2.5,0,20)); y += 5; });
  g.add(mcyl(2.8,2.8,0.4,M(0x222222,0.6),0,y+0.2,0,20), mcyl(1.5,1.5,2.4,lampMat,0,y+1.6,0,16));
  g.add(new THREE.Mesh(new THREE.ConeGeometry(2.0,1.8,16),M(0xc62828,0.5)));
  g.children[g.children.length-1].position.y = y+3.7;
  lighthouseLight = new THREE.PointLight(0xffdd99,0,150,2); lighthouseLight.position.set(0,y+1.6,0); g.add(lighthouseLight);
  beamMat = new THREE.MeshBasicMaterial({ color:0xfff0b0, transparent:true, opacity:0.1, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide, fog:false });
  lighthouseBeam = new THREE.Group(); lighthouseBeam.position.y = y+1.6;
  [1,-1].forEach(sd => { const bg = new THREE.CylinderGeometry(0.6,12,200,14,1,true); bg.rotateZ(-Math.PI/2*sd); bg.translate(100*sd,0,0); lighthouseBeam.add(new THREE.Mesh(bg,beamMat)); });
  g.add(lighthouseBeam);
  /* Atmosfer parıltısı: ışın yalnız modelleri değil, çevresindeki HAVAYI/SİSİ de aydınlatır.
     (Additive + fog:false → gece/sisli havada fenerin etrafı gerçekten parlar.) */
  atmoMat = new THREE.MeshBasicMaterial({ color:0xfff2c8, transparent:true, opacity:0,
    blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.BackSide, fog:false });
  lighthouseAtmo = new THREE.Mesh(new THREE.SphereGeometry(26, 18, 12), atmoMat);
  lighthouseAtmo.position.y = y + 1.6;
  g.add(lighthouseAtmo);
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  if (parent) parent.add(g); else scene.add(g);
}
ISLANDS.forEach(buildIsland);
rebuildHarborIndex();   // Phase 2: ilk dünya kurulumunda liman arama indeksini hazırla

/* ============================================================
   LİMAN (rıhtım + depo + pazar yeri)
=========================================================== */
function findHarborShore(I) {
  let best = null;
  const step = Math.PI / 24;
  for (let a = 0; a < Math.PI * 2; a += step) {
    let rIn = null, rOut = null;
    for (let r = I.R * 0.45; r <= I.R * 1.55; r += 2) {
      const h = islandH(I, Math.cos(a) * r, Math.sin(a) * r);
      if (h > 1.0) rIn = r;
      if (rIn !== null && h < 0.25) { rOut = r; break; }
    }
    if (rIn !== null && rOut !== null) {
      const score = rOut - rIn;
      if (!best || score > best.score) best = { a, rIn, rOut, score };
    }
  }
  return best || { a: 0, rIn: I.R * 0.72, rOut: I.R * 0.95, score: 0 };
}

function harborSignTexture(title) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#6b4324'; c.fillRect(0, 0, 512, 128);
  c.fillStyle = '#f7ecd2'; c.fillRect(10, 10, 492, 108);
  c.strokeStyle = '#a9834e'; c.lineWidth = 6; c.strokeRect(16, 16, 480, 96);
  c.fillStyle = '#432e12'; c.font = 'bold 48px Segoe UI, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(title, 256, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHarborNpc(color = 0x2f6f9f) {
  const g = new THREE.Group();
  const skin = M(0xd8a477, 0.8), cloth = M(color, 0.75), dark = M(0x22303c, 0.8);
  g.add(mcyl(0.20, 0.28, 0.9, cloth, 0, 0.65, 0, 10));          // gövde
  g.add(mcyl(0.09, 0.11, 0.45, dark, -0.13, 0.16, 0, 8));       // bacaklar
  g.add(mcyl(0.09, 0.11, 0.45, dark,  0.13, 0.16, 0, 8));
  g.add(msph(0.18, skin, 0, 1.28, 0));                          // kafa
  g.add(mcyl(0.24, 0.24, 0.06, dark, 0, 1.47, 0, 12));          // şapka
  g.add(mcyl(0.13, 0.15, 0.16, dark, 0, 1.58, 0, 12));
  g.add(mbox(0.06, 0.5, 0.06, cloth, -0.24, 0.78, 0));          // kollar
  g.add(mbox(0.06, 0.5, 0.06, cloth,  0.24, 0.78, 0));
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return g;
}

function buildHarbor(I, parent) {
  const shore = findHarborShore(I);
  const a = shore.a, ux = Math.cos(a), uz = Math.sin(a);
  const r0 = Math.max(shore.rOut, I.R * 0.82);
  const dockR = Math.max(r0 + 30, I.R * 0.93 + 36);
  const pierEndZ = dockR - r0 + 3;
  const deckY = 1.9;
  const wood = withTexture(M(0x8a5a32, 0.85), 'plank', 1, 4), wood2 = withTexture(M(0x6b4324, 0.9), 'plank', 1, 3), wood3 = withTexture(M(0x9a6a3a, 0.8), 'plank', 1, 4);
  const crate = withTexture(M(0xb08040, 0.82), 'plank', 1, 1), metal = withTexture(M(0x7a8590, 0.45, 0.6), 'metal', 2, 2);
  const wall = withTexture(M(0xd8c9a8, 0.85), 'plaster', 3, 2), roof = withTexture(M(0x8a2e2e, 0.8), 'roof', 4, 2), glass = new THREE.MeshStandardMaterial({ color:0xffe2a0, emissive:0xffb347, emissiveIntensity:0.7, roughness:0.25 });

  // Rıhtım grubu: +Z yönü denize bakar
  const G = new THREE.Group();
  G.position.set(ux * r0, 0, uz * r0);
  G.rotation.y = Math.atan2(ux, uz);
  I.harborGroup = G;                        // GLB dekorasyon gerçek liman grubunu kullanır

  // iskele güvertesi
  for (let z = -4; z <= pierEndZ; z += 5) {
    G.add(mbox(9, 0.5, 5.3, wood, 0, deckY, z));
  }
  G.add(mbox(13, 0.6, 13, wood3, 0, deckY, pierEndZ + 3));       // iskele ucu platformu
  // kazıklar
  for (let z = -2; z <= pierEndZ + 7; z += 6) {
    for (const x of [-3.8, 3.8]) G.add(mcyl(0.34, 0.42, 8, wood2, x, deckY - 3.8, z, 8));
  }
  for (const x of [-5.4, 5.4]) for (const z of [pierEndZ - 2, pierEndZ + 3, pierEndZ + 8]) G.add(mcyl(0.34, 0.42, 8, wood2, x, deckY - 3.8, z, 8));
  // korkuluk
  for (let z = 0; z <= pierEndZ; z += 4.5) {
    G.add(mbox(0.16, 1.25, 0.16, wood2, -4.35, deckY + 0.75, z));
    G.add(mbox(0.16, 1.25, 0.16, wood2,  4.35, deckY + 0.75, z));
  }
  G.add(mbox(0.16, 0.14, pierEndZ, wood2, -4.35, deckY + 1.36, pierEndZ / 2));
  G.add(mbox(0.16, 0.14, pierEndZ, wood2,  4.35, deckY + 1.36, pierEndZ / 2));

  // giriş takı + tabela
  G.add(mbox(0.42, 4.6, 0.42, wood2, -4.7, deckY + 2.3, 7));
  G.add(mbox(0.42, 4.6, 0.42, wood2,  4.7, deckY + 2.3, 7));
  G.add(mbox(10.2, 0.42, 0.42, wood2, 0, deckY + 4.5, 7));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.15),
    new THREE.MeshStandardMaterial({ map: harborSignTexture(I.name || 'TİCARET LİMANI'), roughness: 0.8, side: THREE.DoubleSide }));
  sign.position.set(0, deckY + 3.5, 7); G.add(sign);

  // pazar tezgâhı
  const stall = new THREE.Group(); stall.position.set(-2.4, deckY, 16);
  [-1.55, 1.55].forEach(x => { [-1.1, 1.1].forEach(z => stall.add(mbox(0.14, 2.8, 0.14, wood2, x, 1.4, z))); });
  stall.add(mbox(3.5, 0.18, 2.5, wood3, 0, 1.05, 0));
  stall.add(mbox(3.7, 0.14, 0.6, wood2, 0, 1.2, 1.05));
  const awningA = M(0xe85a4a, 0.8), awningB = M(0xf6e7c4, 0.8);
  for (let i = 0; i < 5; i++) stall.add(mbox(0.72, 0.1, 2.9, i % 2 ? awningB : awningA, -1.44 + i * 0.72, 2.75, 0));
  [['🍅', -0.9], ['🐟', 0.2], ['🫙', 1.0]].forEach(([icon, x]) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d'); c.font = '44px Segoe UI Emoji'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(icon, 32, 34);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    b.position.set(x, 1.45, 0.1); b.rotation.x = -Math.PI / 2; stall.add(b);
  });
  G.add(stall);
  const npc = makeHarborNpc(0x2f6f9f); npc.position.set(-2.4, deckY, 18.1); npc.rotation.y = Math.PI; G.add(npc);
  const npc2 = makeHarborNpc(0x7d4a8a); npc2.position.set(2.1, deckY, 22); npc2.rotation.y = -2.1; G.add(npc2);

  // varil ve kasalar
  for (let i = 0; i < 7; i++) {
    const x = (i % 2 ? 1 : -1) * (2.9 + (i % 3) * 0.3), z = 10 + i * 2.6;
    if (i % 2) G.add(mcyl(0.42, 0.48, 0.95, crate, x, deckY + 0.75, z, 12));
    else {
      G.add(mbox(0.9, 0.8, 0.9, crate, x, deckY + 0.65, z));
      for (const s of [-1,1]) {
        G.add(mbox(0.94,0.065,0.07,wood2,x,deckY+0.39,z+s*0.46),mbox(0.94,0.065,0.07,wood2,x,deckY+0.93,z+s*0.46));
        const brace = mbox(0.07,0.94,0.055,wood2,x,deckY+0.65,z+s*0.46); brace.rotation.z = 0.78; G.add(brace);
      }
    }
    if (i % 2) for (const y of [0.4,1.05]) G.add(mcyl(0.49,0.49,0.055,metal,x,deckY+y,z,12));
  }
  // fenerler
  [[-4.6, 11], [4.6, 27]].forEach(([x, z]) => {
    G.add(mcyl(0.1, 0.14, 3.2, metal, x, deckY + 1.6, z, 8));
    G.add(msph(0.28, glass, x, deckY + 3.35, z));
    const pl = new THREE.PointLight(0xffd699, 0, 26, 2); pl.position.set(x, deckY + 3.35, z); G.add(pl); harborLamps.push(pl);
  });
  // iskele ucunda bayrak direği + şamandıra
  G.add(mcyl(0.1, 0.14, 7, metal, 0, deckY + 3.5, pierEndZ + 7, 8));
  const flag = makeFlag(2.2, 1.35, (x, w, h) => { x.fillStyle = '#0e2c44'; x.fillRect(0, 0, w, h); x.fillStyle = '#3ce6b0'; x.fillRect(0, h * 0.36, w, h * 0.28); });
  flag.position.set(1.1, deckY + 6.2, pierEndZ + 7); G.add(flag);
  const buoy = new THREE.Group(); buoy.position.set(7.5, 0.6, pierEndZ + 4);
  buoy.add(mcyl(0.55, 0.75, 1.1, M(0xb83a2a, 0.6), 0, 0, 0, 12));
  buoy.add(mcyl(0.08, 0.12, 0.8, metal, 0, 0.9, 0, 8));
  buoy.add(msph(0.16, navRed, 0, 1.35, 0));
  G.add(buoy);

  // Depo binası (karada)
  let inR = Math.max(I.R * 0.34, r0 - 28);
  let whH = islandH(I, ux * inR, uz * inR);
  if (whH < 1.2) { inR = Math.max(I.R * 0.25, r0 - 40); whH = islandH(I, ux * inR, uz * inR); }
  const WH = new THREE.Group();
  WH.position.set(ux * inR, Math.max(whH - 0.35, 0.2), uz * inR);
  WH.rotation.y = Math.atan2(ux, uz);
  WH.add(mbox(15, 6, 10, wall, 0, 3, 0));
  WH.add(mbox(15.8, 0.7, 10.8, roof, 0, 6.35, 0));
  WH.add(mbox(13, 0.5, 9.6, roof, 0, 6.9, 0));
  WH.add(mbox(3.2, 4.2, 0.3, wood2, 0, 2.1, 5.05));                 // kapı
  WH.add(mbox(3.7, 0.28, 0.4, wood3, 0, 4.35, 5.09));
  [-4.6, 4.6].forEach(x => {
    WH.add(mbox(2.1, 1.5, 0.2, glass, x, 3.6, 5.02));
    WH.add(mbox(0.16, 1.8, 0.18, wood2, x, 3.6, 5.08));
  });
  WH.add(mbox(8.4, 1.8, 0.25, wood3, 0, 5.25, 5.05));
  const bsign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.45),
    new THREE.MeshStandardMaterial({ map: harborSignTexture(I.name || 'TİCARET LİMANI'), roughness: 0.85 }));
  bsign.position.set(0, 5.25, 5.2); WH.add(bsign);
  for (let i = 0; i < 5; i++) WH.add(mbox(1.15, 1.0, 1.15, crate, -5 + i * 2.5, 0.5, 6.3));
  WH.traverse(o => { if (o.isMesh) o.castShadow = false; });
  parent.add(WH);

  // GLB dekorasyon için liman geometrisi (iskele ayak izi + depo konumu)
  I.harborFrame = { r0, dockR, pierEndZ, deckY, ux, uz, a, inR, whH, whX: ux * inR, whZ: uz * inR };
  parent.add(G);

  I.harbor = true;
  I.harborName = I.name || 'Ticaret Limanı';
  I.harborId = 'h' + I.seed;
  I.dock = { x: I.x + ux * dockR + uz * 12, z: I.z + uz * dockR - ux * 12, r: 28 };
  // İskele gövdesi: denizde katı bir hat (gemi içinden geçemez). Yanaşma noktası
  // iskelenin 12 birim yanında olduğu için çarpışma alanının dışında kalır.
  I.pier = { ax: I.x + ux * r0, az: I.z + uz * r0,
             bx: I.x + ux * (dockR + 9), bz: I.z + uz * (dockR + 9), w: 6.2 };
  // GENİŞ-FAZ yarıçapı: ada merkezinden EN UZAK iskele ucuna olan mesafe (kıyı payı dahil).
  // updateShip çarpışma döngüsü, gemi bu yarıçapın tümüyle dışındaysa kıyı+iskele testini
  // atlar → iskele ucu hiçbir zaman atlanmaz (görünmez duvar/geçiş hatası oluşmaz).
  I.broadR = Math.max(I.broadR || 0, I.R * 1.22, I.shoreMax ? I.shoreMax + 4 : 0,
    Math.hypot(I.pier.bx - I.x, I.pier.bz - I.z),
    Math.hypot(I.pier.ax - I.x, I.pier.az - I.z));
  if (!harborIslands.includes(I)) harborIslands.push(I);
}


// ---- YENİ ADA PROP KURUCUSU (parçalı yardımcılar) ----
// Ada başına paylaşılan bağlam: deterministik RNG, geçici Object3D/Color, ölçek.
function _propCtx(P, I, rng, q, bio) {
  const prop = biomeProp(bio);
  const ctx = { P, I, rng, q, prop,
    rockT: prop.rock || [0.5, 0.48, 0.45], pineT: prop.pine || [1, 1, 1], leafT: prop.leaf || [0.2, 0.45, 0.15],
    detail: [], d: new THREE.Object3D(), col: new THREE.Color(), top: new THREE.Vector3() };
  ctx.inst = (geo, mat, n, shadow) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = !!(shadow && q >= 2); return m; };
  ctx.leafCol = mul => ctx.col.setRGB(
    clamp(ctx.leafT[0] * (0.7 + rng() * 0.6) * mul, 0, 1),
    clamp(ctx.leafT[1] * (0.7 + rng() * 0.6) * mul, 0, 1),
    clamp(ctx.leafT[2] * (0.7 + rng() * 0.5) * mul, 0, 1));
  return ctx;
}
// İki palmiye türü: uzun (7 yaprak) ve kısa/yelpaze (9 yaprak)
function _palmProps(ctx, arr, variant) {
  const n = arr.length; if (!n) return;
  const { P, rng, d, col, top, q } = ctx;
  const tg = new THREE.CylinderGeometry(0.10, 0.22, 1, 6); tg.translate(0, 0.5, 0);
  const tr = ctx.inst(tg, withTexture(M(0xffffff, 0.9), 'bark', 1, 3), n, true);
  const fm = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), 0.10);
  const fc = variant ? 9 : 7, fg = palmFrondGeometry();
  const fr = ctx.inst(fg, fm, n * fc, false);
  let fi = 0;
  for (let i = 0; i < n; i++) {
    const x = arr[i][0], h = arr[i][1], z = arr[i][2];
    const ht = variant ? 4.2 + rng() * 2.6 : 6 + rng() * 4.2, tilt = 0.06 + rng() * 0.22, ta = rng() * 6.283;
    d.position.set(x, h - 0.35, z); d.rotation.set(Math.sin(ta) * tilt, rng() * 6.283, Math.cos(ta) * tilt, 'XYZ');
    d.scale.set(1, ht, 1); d.updateMatrix(); tr.setMatrixAt(i, d.matrix);
    const v = 0.82 + rng() * 0.30; col.setRGB(v, v * 0.94, v * 0.86); tr.setColorAt(i, col);
    top.set(0, ht, 0).applyEuler(d.rotation).add(d.position);
    for (let f = 0; f < fc; f++) {
      d.position.copy(top); d.rotation.set(0.22 + rng() * 0.6, f / fc * 6.283 + rng() * 0.35, 0, 'YXZ');
      const s = (variant ? 1.05 : 0.82) + rng() * 0.5; d.scale.set(s, s * (variant ? 0.8 : 1), s); d.updateMatrix();
      fr.setMatrixAt(fi, d.matrix); fr.setColorAt(fi, ctx.leafCol(1.05)); fi++;
    }
  }
  tr.computeBoundingSphere(); fr.computeBoundingSphere();
  P.add(tr, fr); ctx.detail.push({ mesh: fr, far: 6000, minQ: 0 });
}
// Geniş yapraklı / çam / kuru ağaç (gövde + yaprak ayrı instanced)
function _treeProps(ctx, arr, kind) {
  const n = arr.length; if (!n) return;
  const { P, rng, d, col, q } = ctx;
  let trunkGeo, folGeo, folMat, far = 6000, barkCol = 0x5a4028;
  if (kind === 'broad') { trunkGeo = broadTrunkGeo(); folGeo = broadFoliageGeo(ctx.I.seed); barkCol = 0x5a4028;
    folMat = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), 0.07); }
  else if (kind === 'pine') { trunkGeo = pineTrunkGeo(); folGeo = pineFoliageGeo(); barkCol = 0x4a3420;
    folMat = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), 0.05); }
  else { // dead
    trunkGeo = null; folGeo = deadTreeGeo(); far = 6000;
    folMat = withTexture(M(0xffffff, 0.95), 'bark', 1, 2);
  }
  const hasTrunk = !!trunkGeo;
  const tr = hasTrunk ? ctx.inst(trunkGeo, withTexture(M(0xffffff, 0.9), 'bark', 1, 3), n, true) : null;
  const fo = ctx.inst(folGeo, folMat, n, true);
  for (let i = 0; i < n; i++) {
    const s = (kind === 'dead' ? 0.7 : 0.72) + rng() * (kind === 'dead' ? 0.9 : 1.0);
    d.position.set(arr[i][0], arr[i][1] - (kind === 'dead' ? 0.2 : 0.35), arr[i][2]);
    d.rotation.set(kind === 'dead' ? (rng() - 0.5) * 0.25 : 0, rng() * 6.283, kind === 'dead' ? (rng() - 0.5) * 0.25 : 0);
    d.scale.set(s, s * (0.85 + rng() * 0.5), s); d.updateMatrix();
    fo.setMatrixAt(i, d.matrix); if (tr) tr.setMatrixAt(i, d.matrix);
    if (kind === 'pine') col.setRGB(clamp(ctx.pineT[0] * (0.55 + rng() * 0.4), 0, 1.6), clamp(ctx.pineT[1] * (0.7 + rng() * 0.35), 0, 1.6), clamp(ctx.pineT[2] * (0.55 + rng() * 0.35), 0, 1.6));
    else if (kind === 'broad') ctx.leafCol(0.95);
    else col.setRGB(0.90 + rng() * 0.14, 0.84 + rng() * 0.12, 0.76 + rng() * 0.12);
    fo.setColorAt(i, col);
    if (tr) { const vv = 0.82 + rng() * 0.30; col.setRGB(vv, vv * 0.94, vv * 0.86); tr.setColorAt(i, col); }
  }
  fo.computeBoundingSphere(); if (tr) tr.computeBoundingSphere();
  if (tr) P.add(tr); P.add(fo);
  ctx.detail.push({ mesh: fo, far, minQ: 0 });
}
// Çalı / eğrelti / çimen (alçak örtü; rüzgârda salınır, LOD'ludur)
function _groundProps(ctx, arr, kind) {
  const n = arr.length; if (!n) return;
  const { P, rng, d, q } = ctx;
  let geo, mat, minS, varS, far, minQ, mul, sink, ySpread;
  if (kind === 'shrub') {
    geo = shrubGeo(ctx.I.seed); mat = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 0.06);
    minS = 0.55; varS = 0.95; far = 750; minQ = 1; mul = 1.15; sink = 0.12; ySpread = 0.42;
  } else if (kind === 'fern') {
    geo = fernGeo(); mat = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), 0.08);
    minS = 0.8; varS = 0.9; far = 520; minQ = 1; mul = 0.85; sink = 0.05; ySpread = 0.0;
  } else {
    geo = grassTuftGeo(); mat = attachWindSway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, side: THREE.DoubleSide }), 0.10);
    minS = 0.9; varS = 2.2; far = 320; minQ = 1; mul = 1.25; sink = 0.03; ySpread = 0.7;
  }
  const ms = ctx.inst(geo, mat, n, false);
  for (let i = 0; i < n; i++) {
    const s = minS + rng() * varS;
    d.position.set(arr[i][0], arr[i][1] - sink, arr[i][2]);
    d.rotation.set(0, rng() * 6.283, 0);
    d.scale.set(s, s * (0.8 + rng() * ySpread), s); d.updateMatrix();
    ms.setMatrixAt(i, d.matrix); ms.setColorAt(i, ctx.leafCol(mul));
  }
  ms.computeBoundingSphere();
  P.add(ms); ctx.detail.push({ mesh: ms, far, minQ });
}
// Kristal kümeleri / buz kütleleri (biyoma özel)
function _specialProps(ctx, arr, kind) {
  const n = arr.length; if (!n) return;
  const { P, rng, d, q } = ctx;
  let geo, mat;
  if (kind === 'crystal') {
    geo = new THREE.ConeGeometry(0.34, 1.7, 5); geo.translate(0, 0.85, 0);
    mat = new THREE.MeshStandardMaterial({ color: 0xb98cff, emissive: 0x7a3cff, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.35, flatShading: true });
  } else {
    geo = new THREE.IcosahedronGeometry(1, 0);
    const ip = geo.attributes.position;
    for (let i = 0; i < ip.count; i++) { const k = 0.7 + hash2(ip.getX(i) * 3, ip.getY(i) * 4 + ip.getZ(i) * 2, 7) * 0.6; ip.setXYZ(i, ip.getX(i) * k, ip.getY(i) * k * 1.5, ip.getZ(i) * k); }
    geo.computeVertexNormals();
    mat = new THREE.MeshStandardMaterial({ color: 0xdcf2ff, roughness: 0.22, metalness: 0.05, flatShading: true, emissive: 0x18435c, emissiveIntensity: 0.22 });
  }
  const ms = ctx.inst(geo, mat, n, kind === 'ice');
  for (let i = 0; i < n; i++) {
    const s = (kind === 'crystal' ? 0.7 : 0.9) + rng() * (kind === 'crystal' ? 1.4 : 2.3);
    d.position.set(arr[i][0], arr[i][1] - (kind === 'crystal' ? 0.1 : 0.25), arr[i][2]);
    d.rotation.set((rng() - 0.5) * 0.45, rng() * 6.283, (rng() - 0.5) * 0.45);
    d.scale.set(s, s * (kind === 'crystal' ? (1 + rng() * 0.8) : 0.9), s); d.updateMatrix();
    ms.setMatrixAt(i, d.matrix);
  }
  ms.computeBoundingSphere();
  P.add(ms);
  if (kind === 'crystal') ctx.detail.push({ mesh: ms, far: 1100, minQ: 0 });
}
// Kayalar: yuvarlak kıyı taşı / sivri volkanik / katmanlı tortul
function _rockProps(ctx, arr, style, minS, varS, sink, far) {
  const nn = arr.length; if (!nn) return;
  const { P, rng, d, col } = ctx;
  const geo = rockGeo(style, (ctx.I.seed + style.length * 13) | 0);
  const mat = withTexture(new THREE.MeshStandardMaterial({ color: new THREE.Color(ctx.rockT[0], ctx.rockT[1], ctx.rockT[2]), roughness: 0.95, metalness: 0.0, flatShading: true }), 'rock', 2, 2);
  const ms = ctx.inst(geo, mat, nn, true);
  for (let i = 0; i < nn; i++) {
    const s = minS + rng() * varS;
    d.position.set(arr[i][0], arr[i][1] - sink, arr[i][2]);
    d.rotation.set(rng() * 3, rng() * 6.283, rng() * 3);
    d.scale.set(s * (0.85 + rng() * 0.6), s * (0.6 + rng() * 0.5), s * (0.85 + rng() * 0.6)); d.updateMatrix();
    ms.setMatrixAt(i, d.matrix);
    const shd = 0.82 + rng() * 0.30;
    col.setRGB(shd, shd, shd);
    ms.setColorAt(i, col);
  }
  ms.computeBoundingSphere();
  P.add(ms); ctx.detail.push({ mesh: ms, far, minQ: 0 });
}
// Ana ada prop kurucusu — tüm türleri çağırır, LOD listesini döndürür.
function buildIslandProps(P, sets, I, rng, bio, q) {
  const ctx = _propCtx(P, I, rng, q, bio);
  _palmProps(ctx, sets.palm, false);
  _palmProps(ctx, sets.palm2, true);
  _treeProps(ctx, sets.broad, 'broad');
  _treeProps(ctx, sets.pine, 'pine');
  _treeProps(ctx, sets.dead, 'dead');
  if (q >= 1) {
    _groundProps(ctx, sets.shrub, 'shrub');
    _groundProps(ctx, sets.fern, 'fern');
    _groundProps(ctx, sets.grass, 'grass');
  }
  _specialProps(ctx, sets.crystal, 'crystal');
  _specialProps(ctx, sets.ice, 'ice');
  const ra = sets.rock, g1 = [], g2 = [], g3 = [];
  for (let i = 0; i < ra.length; i++) (i % 3 === 0 ? g1 : i % 3 === 1 ? g2 : g3).push(ra[i]);
  _rockProps(ctx, g1, 'sharp', 0.8, 2.4, 0.25, 1600);
  _rockProps(ctx, g2, 'round', 0.7, 2.0, 0.25, 1600);
  _rockProps(ctx, g3, 'layered', 0.9, 2.2, 0.30, 1600);
  _rockProps(ctx, sets.coast, 'round', 0.4, 1.4, 0.15, 1300);
  return ctx.detail;
}
function buildIslandPropsLegacy(P, sets, prop) {
  const d = new THREE.Object3D();
  const palmArr = sets.palm || [], pineArr = sets.pine || [], rockArr = sets.rock || [],
        crystalArr = sets.crystal || [], iceArr = sets.ice || [], deadArr = sets.dead || [];
  const rockTint = (prop && prop.rock) || [0.49,0.48,0.46], pineTint = (prop && prop.pine) || [1,1,1];
  // palmiyeler
  const nP = palmArr.length;
  if (nP) {
    const trunkGeo = new THREE.CylinderGeometry(0.12,0.24,1,6); trunkGeo.translate(0,0.5,0);
    const trunks = new THREE.InstancedMesh(trunkGeo, withTexture(M(0x7a5a38,0.9), 'bark', 1, 3), nP);
    const frondGeo = palmFrondGeometry();
    const frondMat = new THREE.MeshStandardMaterial({ color:0xffffff, roughness:0.85, side:THREE.DoubleSide });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, nP*7);
    let fi = 0; const col = new THREE.Color();
    palmArr.forEach(([x,h,z],i) => {
      const ht = 5 + srand()*3.5, tilt = 0.08 + srand()*0.2, ta = srand()*6.283;
      d.position.set(x,h-0.3,z); d.rotation.set(Math.sin(ta)*tilt,0,Math.cos(ta)*tilt,'XYZ'); d.scale.set(1,ht,1); d.updateMatrix(); trunks.setMatrixAt(i,d.matrix);
      const top = new THREE.Vector3(0,ht,0).applyEuler(d.rotation).add(d.position);
      for (let f = 0; f < 7; f++) {
        d.position.copy(top); d.rotation.set(0.25+srand()*0.55, f/7*6.283+srand()*0.3, 0,'YXZ');
        const s = 0.85+srand()*0.4; d.scale.set(s,s,s); d.updateMatrix(); fronds.setMatrixAt(fi,d.matrix);
        col.setRGB(0.05+srand()*0.07,0.3+srand()*0.15,0.04); fronds.setColorAt(fi,col); fi++;
      }
    });
    trunks.castShadow = fronds.castShadow = false;
    P.add(trunks, fronds);
  }
  // çamlar
  const nC = pineArr.length;
  if (nC) {
    const tg = new THREE.CylinderGeometry(0.18,0.3,2.4,6); tg.translate(0,1.2,0);
    const c1 = new THREE.ConeGeometry(1.9,4.2,8); c1.translate(0,4.2,0);
    const c2 = new THREE.ConeGeometry(1.3,3.4,8); c2.translate(0,6.4,0);
    const foliage = new THREE.InstancedMesh(mergeGeometries([c1,c2]), M(0x1c4d22,0.9), nC);
    const trunks = new THREE.InstancedMesh(tg, withTexture(M(0x4a3420,0.9), 'bark', 1, 3), nC);
    const col = new THREE.Color();
    pineArr.forEach(([x,h,z],i) => {
      const s = 0.8 + srand()*0.9;
      d.position.set(x,h-0.4,z); d.rotation.set(0,srand()*6,0); d.scale.set(s,s*(0.9+srand()*0.4),s); d.updateMatrix();
      foliage.setMatrixAt(i,d.matrix); trunks.setMatrixAt(i,d.matrix);
      col.setRGB((0.6+srand()*0.5)*pineTint[0], (0.8+srand()*0.4)*pineTint[1], (0.6+srand()*0.3)*pineTint[2]);
      foliage.setColorAt(i,col);
    });
    P.add(foliage, trunks);
  }
  // kayalar
  const nR = rockArr.length;
  if (nR) {
    const rg = new THREE.IcosahedronGeometry(1,1);
    const pr = rg.attributes.position; for (let i = 0; i < pr.count; i++) { const k = 0.8+hash2(pr.getX(i)*5,pr.getY(i)*5+pr.getZ(i)*3,2)*0.4; pr.setXYZ(i,pr.getX(i)*k,pr.getY(i)*k,pr.getZ(i)*k); }
    rg.computeVertexNormals();
    const rocks = new THREE.InstancedMesh(rg, withTexture(new THREE.MeshStandardMaterial({ color:new THREE.Color(rockTint[0],rockTint[1],rockTint[2]), roughness:0.95, flatShading:true }), 'rock', 1, 1), nR);
    rockArr.forEach(([x,h,z],i) => { const s = 0.8+srand()*2.6; d.position.set(x,h-0.2,z); d.rotation.set(srand()*3,srand()*3,srand()*3); d.scale.set(s*1.3,s*0.8,s); d.updateMatrix(); rocks.setMatrixAt(i,d.matrix); });
    P.add(rocks);
  }
  // buz kütleleri (buzul adaları): hafif ışıklı, keskin buzullar
  const nI = iceArr.length;
  if (nI) {
    const ig = new THREE.IcosahedronGeometry(1, 0);
    const ip = ig.attributes.position;
    for (let i = 0; i < ip.count; i++) { const k = 0.7 + hash2(ip.getX(i)*3, ip.getY(i)*4+ip.getZ(i)*2, 7)*0.6; ip.setXYZ(i, ip.getX(i)*k, ip.getY(i)*k*1.5, ip.getZ(i)*k); }
    ig.computeVertexNormals();
    const iceMat = new THREE.MeshStandardMaterial({ color:0xdcf2ff, roughness:0.22, metalness:0.05, flatShading:true,
      emissive:0x18435c, emissiveIntensity:0.22 });
    const ice = new THREE.InstancedMesh(ig, iceMat, nI);
    iceArr.forEach(([x,h,z],i) => { const s = 0.9+srand()*2.3; d.position.set(x,h-0.25,z); d.rotation.set((srand()-0.5)*0.5, srand()*6, (srand()-0.5)*0.5); d.scale.set(s*1.1,s*0.9,s); d.updateMatrix(); ice.setMatrixAt(i,d.matrix); });
    P.add(ice);
  }
  // kristal kümeler (mistik/volkanik adalar): kendi kendine parlayan sivri kristaller
  const nK = crystalArr.length;
  if (nK) {
    const kg = new THREE.ConeGeometry(0.36, 1.7, 5); kg.translate(0, 0.85, 0);
    const crystalMat = new THREE.MeshStandardMaterial({ color:0xb98cff, emissive:0x7a3cff, emissiveIntensity:0.9,
      roughness:0.15, metalness:0.35, flatShading:true });
    const cry = new THREE.InstancedMesh(kg, crystalMat, nK);
    crystalArr.forEach(([x,h,z],i) => {
      const s = 0.7+srand()*1.4;
      d.position.set(x,h-0.1,z); d.rotation.set((srand()-0.5)*0.4, srand()*6, (srand()-0.5)*0.4);
      d.scale.set(s, s*(1+srand()*0.8), s); d.updateMatrix(); cry.setMatrixAt(i,d.matrix);
    });
    P.add(cry);
  }
  // kuru ağaçlar (volkanik / kızıl kaya adaları): dalsız, çorak gövdeler
  const nD = deadArr.length;
  if (nD) {
    const trunk = new THREE.CylinderGeometry(0.15,0.28,3.4,5); trunk.translate(0,1.7,0);
    const b1 = new THREE.CylinderGeometry(0.06,0.11,1.6,4); b1.rotateZ(0.95); b1.translate(0.45,2.6,0);
    const b2 = new THREE.CylinderGeometry(0.05,0.09,1.3,4); b2.rotateZ(-0.85); b2.rotateY(1.2); b2.translate(-0.35,3.0,0.25);
    const deadGeo = mergeGeometries([trunk, b1, b2]);
    const deadMat = withTexture(M(0x4a3b2a, 0.95), 'bark', 1, 2);
    const deadMesh = new THREE.InstancedMesh(deadGeo, deadMat, nD);
    deadArr.forEach(([x,h,z],i) => { const s = 0.8+srand()*0.9; d.position.set(x,h-0.2,z); d.rotation.set((srand()-0.5)*0.25, srand()*6, (srand()-0.5)*0.25); d.scale.set(s,s,s); d.updateMatrix(); deadMesh.setMatrixAt(i,d.matrix); });
    P.add(deadMesh);
  }
}

/* ============================================================
   BALIKLAR
============================================================ */
const FISH_SCHOOLS = 10, PER = 4, FISH_N = FISH_SCHOOLS*PER;
const fishGeo = (() => {
  const b = new THREE.SphereGeometry(0.5,12,10); b.scale(0.32,0.46,1.15);
  const t = new THREE.ConeGeometry(0.34,0.6,4); t.rotateX(Math.PI/2); t.scale(0.14,1,1); t.translate(0,0,-0.9);
  const d = new THREE.ConeGeometry(0.17,0.34,3); d.scale(1,1,0.16); d.translate(0,0.44,0.02);            // sırt yüzgeci
  const pf = new THREE.ConeGeometry(0.13,0.3,3); pf.scale(1,1,0.18); pf.rotateZ(Math.PI/2); pf.translate(0.3,-0.1,0.16);
  const pg = new THREE.ConeGeometry(0.13,0.3,3); pg.scale(1,1,0.18); pg.rotateZ(-Math.PI/2); pg.translate(-0.3,-0.1,0.16);
  return mergeGeometries([b,t,d,pf,pg]);
})();
const fishPh = new Float32Array(FISH_N); for (let i = 0; i < FISH_N; i++) fishPh[i] = Math.random()*6.28;
fishGeo.setAttribute('aPh', new THREE.InstancedBufferAttribute(fishPh,1));
const fishMat = new THREE.MeshStandardMaterial({ color:0xffffff, roughness:0.35, metalness:0.35 });
fishMat.onBeforeCompile = sh => {
  sh.uniforms.uT = U.uTime;
  sh.vertexShader = sh.vertexShader.replace('#include <common>','#include <common>\nattribute float aPh; uniform float uT;')
    .replace('#include <begin_vertex>','vec3 transformed=vec3(position); float tw=smoothstep(0.1,-1.1,position.z); transformed.x+=sin(uT*10.0+aPh+position.z*5.0)*0.2*tw;');
};
const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, FISH_N);
fishMesh.frustumCulled = false; scene.add(fishMesh);
const fishCols = [0xff8c1a,0xc9d6e3,0x4aa3ff,0xffd23f,0xff5a5a,0x7ee0c3];
const schools = [];
for (let s = 0; s < FISH_SCHOOLS; s++) {
  const sc = { ax:0,az:0, rad:rnd(14,34), sp:rnd(0.12,0.25), ph:rnd(0,6.28), depth:rnd(2.2,5.5), size:rnd(0.5,0.9), fish:[] };
  const col = new THREE.Color(fishCols[s % fishCols.length]);
  for (let i = 0; i < PER; i++) {
    sc.fish.push({ a:rnd(0,6.28), r:rnd(0.5,6), sp:rnd(0.3,0.7), y:rnd(-1.2,1.2), ph:rnd(0,6.28) });
    fishMesh.setColorAt(s*PER+i, col.clone().offsetHSL(rnd(-0.03,0.03),0,rnd(-0.08,0.08)));
  }
  schools.push(sc);
}
// Balık sürülerini dünya tohumuna göre yerleştirir ve örnek matrislerini BİR KEZ yazar.
// Sürüler artık her karede hesaplanmaz (sürü hesabı kaldırıldı) → CPU tasarrufu; balıklar sabit durur.
const dummy = new THREE.Object3D();
function layoutSchools() {
  for (let s = 0; s < FISH_SCHOOLS; s++) {
    const sc = schools[s];
    const ang = wr(0, 6.283), dd = s < 4 ? wr(40, 200) : wr(180, 900);
    sc.ax = Math.cos(ang)*dd; sc.az = Math.sin(ang)*dd;
    sc.rad = wr(14, 34);
    for (let i = 0; i < PER; i++) {
      const f = sc.fish[i];
      const a = f.a;
      dummy.position.set(sc.ax + Math.cos(a)*f.r, -sc.depth + f.y, sc.az + Math.sin(a)*f.r);
      dummy.rotation.set(0, a + Math.PI, 0, 'YXZ');
      const sz = sc.size; dummy.scale.set(sz, sz, sz*1.2);
      dummy.updateMatrix(); fishMesh.setMatrixAt(s*PER + i, dummy.matrix);
    }
  }
  fishMesh.instanceMatrix.needsUpdate = true;
}
function placeSchools() { layoutSchools(); }
placeSchools();

/* ============================================================
   DENİZ CANLISI MODELLERİ (yalnız oltayla yakalanan türler için —
   envanter / önizleme görseli; denizin içinde canlı olarak gezmezler)
============================================================ */
function makeDolphin() {
  const g = new THREE.Group(), m = M(0x5f7a91,0.3,0.05), belly = M(0xe8eef2,0.4);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34,1.5,6,12), m); body.rotation.x = Math.PI/2; body.scale.set(1,1,0.85); g.add(body);
  const bl = new THREE.Mesh(new THREE.CapsuleGeometry(0.28,1.3,6,10), belly); bl.rotation.x = Math.PI/2; bl.position.y = -0.1; bl.scale.set(1,1,0.7); g.add(bl);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.13,0.55,8), m); beak.rotation.x = Math.PI/2; beak.position.set(0,-0.03,1.35); g.add(beak);
  const dors = new THREE.Mesh(new THREE.ConeGeometry(0.2,0.55,4), m); dors.scale.set(0.3,1,1); dors.position.set(0,0.4,-0.1); dors.rotation.x = -0.6; g.add(dors);
  [-1,1].forEach(s => { const f = new THREE.Mesh(new THREE.ConeGeometry(0.14,0.6,4), m); f.scale.set(0.3,1,1); f.position.set(s*0.34,-0.12,0.35); f.rotation.z = s*1.1; g.add(f); });
  const tail = new THREE.Group(); tail.position.set(0,0,-1.0);
  const stock = new THREE.Mesh(new THREE.ConeGeometry(0.28,1.0,8), m); stock.rotation.x = -Math.PI/2; stock.position.z = -0.45; tail.add(stock);
  const flukeShape = new THREE.Shape(); flukeShape.moveTo(0,0.16);
  flukeShape.bezierCurveTo(0.2,0.17,0.35,0.32,0.65,0.28);
  flukeShape.quadraticCurveTo(0.42,-0.06,0,-0.17);
  flukeShape.quadraticCurveTo(-0.42,-0.06,-0.65,0.28);
  flukeShape.bezierCurveTo(-0.35,0.32,-0.2,0.17,0,0.16);
  const fl = new THREE.Mesh(new THREE.ExtrudeGeometry(flukeShape,{depth:0.035,bevelEnabled:false,curveSegments:10}),m);
  fl.rotation.x = Math.PI/2; fl.position.z = -0.9; tail.add(fl);
  [-1,1].forEach(s => g.add(msph(0.035,M(0x0b1821,0.2),s*0.24,0.1,0.8)));
  g.add(tail); g.userData.tail = tail; g.scale.setScalar(1.5);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
/* ============================================================
   DENİZ CANLISI MODELLERİ: KAPLUMBAĞA / VATOZ
============================================================ */
function makeTurtle() {
  const g = new THREE.Group();
  const shellM = M(0x3f6b45, 0.8), skin = M(0x577a4e, 0.85), dark = M(0x24361f, 0.8);
  const sh = msph(0.62, shellM); sh.scale.set(1, 0.52, 1.25); g.add(sh);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.055, 6, 14), dark);
  rim.rotation.x = Math.PI/2; rim.scale.set(1, 1.25, 1); g.add(rim);
  g.add(msph(0.2, skin, 0, 0.04, 0.7));
  const fl = [];
  [-1, 1].forEach(s => {
    const f = mbox(0.72, 0.08, 0.3, skin, s*0.62, 0.02, 0.26); f.rotation.y = s*0.5; g.add(f); fl.push(f);
    const b = mbox(0.42, 0.07, 0.22, skin, s*0.5, 0.02, -0.5); b.rotation.y = -s*0.4; g.add(b);
  });
  g.userData.fl = fl;
  g.scale.setScalar(1.35);
  return g;
}
function makeRay() {
  const g = new THREE.Group();
  const m = M(0x333f4c, 0.85), m2 = M(0x50606e, 0.8);
  const wg = new THREE.CircleGeometry(1, 4);
  wg.rotateX(-Math.PI/2); wg.rotateY(Math.PI/4); wg.scale(1.5, 1, 1);
  g.add(new THREE.Mesh(wg, m));
  const body = msph(0.26, m2); body.scale.set(0.75, 0.35, 1.35); g.add(body);
  const tail = mcyl(0.02, 0.09, 1.7, m, 0, 0, -1.45, 5); tail.rotation.x = Math.PI/2; g.add(tail);
  [-1, 1].forEach(s => g.add(msph(0.055, M(0x0d1419, 0.4), s*0.15, 0.12, 0.2)));
  g.userData.tail = tail;
  g.scale.setScalar(1.4);
  return g;
}
/* ============================================================
   RASTGELE OLAYLAR: yüzen varil
============================================================ */
const barrels = [];
function makeBarrel() {
  const g = new THREE.Group();
  g.add(mcyl(0.42, 0.42, 1.05, withTexture(M(0x8a5a2e, 0.85), 'plank', 1, 1), 0, 0.55, 0, 12));
  const hoop = M(0x4a4f55, 0.5, 0.5);
  g.add(mcyl(0.44, 0.44, 0.08, hoop, 0, 0.30, 0, 12), mcyl(0.44, 0.44, 0.08, hoop, 0, 0.82, 0, 12));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color:0xffd24a }));
  glow.position.y = 1.16; g.add(glow);
  g.userData.glow = glow;
  return g;
}
let barrelTimer = 45;
let barrelSeq = 0;
function mpSpawnBarrelAt(x, z, bid) {
  const g = makeBarrel(); scene.add(g);
  barrels.push({ g, x, z, bid: String(bid), ph: rnd(0, 6.28),
    item: CULL.add(g, { cy: 0.6, r: 3, range: () => 220, tag: 'barrel' }) });
}
function spawnBarrel() {
  const a = rnd(0, 6.283), d = rnd(70, 150);
  mpSpawnBarrelAt(ship.x + Math.cos(a) * d, ship.z + Math.sin(a) * d, 'h' + (++barrelSeq));
}
function mpRemoveBarrel(bid) {
  bid = String(bid);
  for (let i = barrels.length - 1; i >= 0; i--) {
    if (String(barrels[i].bid) === bid) { CULL.drop(barrels[i].g); scene.remove(barrels[i].g); barrels.splice(i, 1); }
  }
}
function mpReconcileBarrels(list) {
  const want = new Map((list || []).map(o => [String(o.bid), o]));
  for (let i = barrels.length - 1; i >= 0; i--) {
    if (!want.has(String(barrels[i].bid))) { CULL.drop(barrels[i].g); scene.remove(barrels[i].g); barrels.splice(i, 1); }
  }
  for (const o of (list || [])) {
    if (!barrels.some(b => String(b.bid) === String(o.bid))) mpSpawnBarrelAt(+o.x || 0, +o.z || 0, String(o.bid));
  }
}
function updateEvents(dt, t) {
  // --- yüzen variller: belirli aralıkla doğar, gemiyle üzerinden geçince toplanır ---
  barrelTimer -= dt;
  if (barrelTimer <= 0) {
    barrelTimer = rnd(70, 150);
    if (!mpMirror && barrels.length < 2 && started && !menuOpen) spawnBarrel();
  }
  for (let i = barrels.length - 1; i >= 0; i--) {
    const b = barrels[i];
    const wh = waveH(b.x, b.z, t);
    b.g.position.set(b.x, wh + 0.12, b.z);
    b.g.rotation.set(Math.sin(t * 1.1 + b.ph) * 0.10, t * 0.3 + b.ph, Math.cos(t * 0.9 + b.ph) * 0.10, 'YXZ');
    if (b.g.userData.glow) b.g.userData.glow.visible = Math.sin(t * 3 + b.ph) > -0.2;
    if (started && !menuOpen && Math.hypot(b.x - ship.x, b.z - ship.z) < 7.5) {
      inv.push({ t:'barrel', name:'Yüzen Varil', value:0 });
      for (let k = 0; k < 14; k++) { const a = rnd(0, 6.28), sp = rnd(1, 4); goldPS.spawn(b.x, wh + 0.8, b.z, Math.cos(a) * sp, rnd(2, 5), Math.sin(a) * sp, rnd(0.6, 1.1), 0.3, 0.8, 0.9); }
      beep(); saveGame();
      toast('🛢️ Yüzen varil alındı — envanterden aç');
      CULL.drop(b.g); scene.remove(b.g); barrels.splice(i, 1);
      if (b.bid) { try { MP.barrelTaken(b.bid); } catch (_) {} }
    }
  }
}

/* ============================================================
   HAZİNELER
============================================================ */
const TOTAL_TREASURE = 64;   // genel: bazıları adalara yakın, bazıları uzak — tohumla dağılır
const treasures = [];
// Hazine kaliteleri (kazma zorluğu + ödül kalitesi bu belirler)
const TREASURE_R = ['Sıradan','Nadir','Efsanevi','Mistik'];
// Nadirliğe göre sandık süsü (aşağıdaki treasureDecor kullanır) ve ışın rengi.
// DİKKAT: placeTreasures() modül yüklenirken çalıştığı için bu tablolar burada tanımlı olmalıdır.
const TREASURE_SKIN = [
  null,
  { metal:0xc9d4de, glow:0x3fa2ff, ring:0x8fd8ff, band:2, runes:3, op:0.34 },
  { metal:0xd8a8ff, glow:0xc04aff, ring:0xe0a8ff, band:3, runes:5, op:0.42 },
  { metal:0xffd24a, glow:0xffcc33, ring:0xffe9a0, band:3, runes:7, op:0.50 }
];
const TREASURE_BEAM = ['#8a97a3','#3fa2ff','#c04aff','#ffcc33'];   // ışın rengi (nadirlik)
const beamGeo = new THREE.CylinderGeometry(0.3,0.3,60,8,1,true);
const tBeamMat = new THREE.MeshBasicMaterial({ color:0xffd24a, transparent:true, opacity:0.22, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide });
function nearIsland(x, z, m) {
  for (const I of ISLANDS) {
    const dx = x - I.x, dz = z - I.z, d = Math.hypot(dx, dz);
    const shore = I.shore ? shoreAt(I, Math.atan2(dz, dx)) : I.R * 1.1;
    if (d < (shore + 5) * (m || 1)) return true;
  }
  return false;
}
// Hazine kalitesi seç: Sıradan bol, Mistik nadir.
// Bölge qBias değeri yüksek kaliteli hazineleri biraz daha sık hale getirir.
function pickTreasureQ(x, z, R) {
  // Geniş adalarda hazine kalitesi düşürülür (D4: büyük ada = düşük ödül)
  const bigIsl = (typeof x === 'number') && ISLANDS.some(I => I.lowReward && Math.hypot(x - I.x, z - I.z) < I.R * 1.25);
  const b = (typeof x === 'number') ? regionAt(x, z).qBias * 2.4 - (bigIsl ? 0.30 : 0) : 0;
  const rng = (typeof R === 'function') ? R : () => wr(0, 1);
  const r = clamp(rng() - b, 0, 0.9999);
  return r < 0.50 ? 0 : r < 0.78 ? 1 : r < 0.94 ? 2 : 3;
}
let digG = null;                              // aktif kazma mini oyunu
function makeTreasure(x,z,q,isMap,R) {
  const qq = q == null ? pickTreasureQ(x, z, R) : clamp(q|0, 0, 3);
  const rr = (typeof R === 'function') ? (a = 0, b = 1) => a + R() * (b - a) : (a = 0, b = 1) => wr(a, b);
  const g = new THREE.Group();
  g.add(buildTreasureModel(qq));                     // nadirliğe göre sandık modeli
  const bm = tBeamMat.clone();                       // ışın rengi nadirliğe göre
  bm.color.set(TREASURE_BEAM[qq]); bm.opacity = 0.15 + qq * 0.075;
  const b = new THREE.Mesh(beamGeo, bm); b.position.y = 30; g.add(b);
  g.position.set(x,0,z); scene.add(g);
  // Sandık + ışın sütunu (y=0…60) tek kayıt: mesafe (harita sandığı 170 m) +
  // frustum + kamera arkası testi buradan yönetilir.
  CULL.add(g, { cy: 9, r: 13, range: () => (isMap ? 170 : RENDER_DIST * 0.7), tag: 'treasure' });
  return { g, x, z, got:false, ph:rr(0,6.28), q:qq, cool:0, map:!!isMap };
}
/* ---- HAZİNE TURLARI: DETERMİNİSTİK + ÇOK OYUNCULU SENKRON ----
   Hazine yerleşimi ARTIK paylaşılan wRng'ye bağlı DEĞİL: (dünya tohumu, tur no)
   çiftinden türetilen KENDİ RNG'si kullanılır. Böylece her istemci aynı tohum
   ve aynı tur numarasında BİREBİR aynı hazineleri üretir (MP'de aynı sandıklar).
   Tur no (treasureGen) dünya durumuyla yayılır; sıfırlama yapan yeni bir tur
   numarası seçer ve herkes aynı düzene geçer. */
let treasureWorldSeed = 20240607;
let treasureGen = 0;
function nextTreasureGen() {
  return (Math.max((treasureGen + 1) >>> 0, (Date.now() & 0x7fffffff) >>> 0) >>> 0);
}
function placeTreasures(gen) {
  if (typeof gen === 'number' && isFinite(gen)) treasureGen = gen >>> 0;
  const R = mulberry32((((treasureWorldSeed >>> 0) * 2654435761) ^ ((treasureGen >>> 0) * 0x9e3779b1) ^ 0x85ebca6b) >>> 0 || 1);
  const rr = (a = 0, b = 1) => a + R() * (b - a);
  treasures.forEach(t => { CULL.drop(t.g); scene.remove(t.g); }); treasures.length = 0;
  const nearCount = Math.min(28, ISLANDS.length * 2);
  for (let i = 0; i < TOTAL_TREASURE; i++) {
    let x, z, tries = 0;
    do {
      if (i < nearCount && ISLANDS.length) {
        // Adanın GERÇEK kıyı hattının hemen dışı (denize düşer, karaya değil)
        const I = ISLANDS[i % ISLANDS.length], a = rr(0, 6.28);
        const sr = I.shore ? shoreAt(I, a) : I.R * 1.05;
        const r = sr + rr(18, 110);
        x = I.x + Math.cos(a) * r; z = I.z + Math.sin(a) * r;
      }
      else { const a = rr(0,6.28), r = rr(120,2900); x = Math.cos(a)*r; z = Math.sin(a)*r; }
    } while (nearIsland(x,z,1.15) && ++tries < 60);
    treasures.push(makeTreasure(x, z, null, false, R));
  }
}
placeTreasures(0);
let score = 0;
/* Kayıtlı hazine durumunu (hangi sandıklar toplandı) yeni üretilen hazinelere uygular.
   Böylece bir dünyaya geri dönüldüğünde toplanmış hazineler yeniden ortaya çıkmaz.
   Kayıttaki tur no (gen) mevcut turdan farklıysa bayraklar uygulanmaz (düzen değişti). */
function applyTreasureState(flags, gen) {
  if (typeof gen === 'number' && isFinite(gen) && (gen >>> 0) !== treasureGen) return;
  if (!Array.isArray(flags) || !treasures.length) return;
  let got = 0;
  for (let i = 0; i < treasures.length; i++) {
    if (!flags[i]) continue;
    treasures[i].got = true; treasures[i].g.visible = false; CULL.hide(treasures[i].g); got++;
  }
  if (got >= TOTAL_TREASURE && treasures.length <= TOTAL_TREASURE) {
    // Bu dünyada tüm hazineler toplanmıştı → temiz bir hazine turu başlasın
    placeTreasures(nextTreasureGen()); score = 0;
  } else score = got;
  const el = $('scoreTxt'); if (el) el.textContent = score + ' / ' + TOTAL_TREASURE;
}
/* TÜM hazineleri sıfırlar: yeni tur numarasıyla deterministik düzen yeniden kurulur.
   Harita X işaretleri (oyuncuya özel) korunur. MP'de tüm istemciler aynı gen'i uygular. */
function resetAllTreasures(gen) {
  const g = (typeof gen === 'number' && isFinite(gen) && gen > 0) ? (gen >>> 0) : nextTreasureGen();
  treasureGen = g;
  const keep = mapMarks.slice();
  placeTreasures(treasureGen);
  restoreMapMarks(keep);
  score = 0;
  const sc = $('scoreTxt'); if (sc) sc.textContent = '0 / ' + TOTAL_TREASURE;
  return treasureGen;
}
/* GamePass "Hazine Sıfırlama" düğmesi: her basışta 2000 ₺ ödeyip tüm hazineleri sıfırlar.
   MP'de tur numarası odaya yayılır → tüm kaptanlarda SAME hazineler yeniden doğar. */
const TREASURE_RESET_COST = 2000;
function treasureResetByGamePass() {
  if (!GamePass.has('treasurereset')) { toast('🔄 Hazine Sıfırlama GamePass\'i gerekli (Mağaza → GamePass)', 'warn', 'sistem'); return; }
  if (!started || menuOpen || harborOpen) { toast('🔄 Hazine sıfırlama yalnız denizdeyken kullanılabilir', 'info', 'sistem'); return; }
  if (!sandbox && money < TREASURE_RESET_COST) {
    toast('💰 Yeterli paran yok! (' + fmt(TREASURE_RESET_COST) + ' ₺ gerekli)', 'warn', 'para');
    try { moneyWarn(); } catch (_) {}
    return;
  }
  if (!sandbox) money -= TREASURE_RESET_COST;
  const gen = nextTreasureGen();
  resetAllTreasures(gen);
  if (mpIsJoined()) { try { MP.sendTreasureReset(gen); } catch (_) {} }
  try { updateMoney(); } catch (_) {}
  try { saveGame(); } catch (_) {}
  toast('🔄 Tüm hazineler sıfırlandı (−' + fmt(TREASURE_RESET_COST) + ' ₺)', 'success', 'para');
}

/* ---- HAZİNE HARİTASI (X işareti) ----
   Satın alınan harita, haritada bir X işareti bırakır. Oyuncu o noktaya
   gittiğinde Mistik kalitede bir sandık ortaya çıkar. */
function findMapSpot() {
  for (let i = 0; i < 120; i++) {
    const a = wr(0, Math.PI * 2), r = wr(220, 2900);
    const x = ship.x + Math.cos(a) * r, z = ship.z + Math.sin(a) * r;
    if (!nearIsland(x, z, 1.7) && Math.hypot(x - ship.x, z - ship.z) > 190) return { x, z };
  }
  // Geniş tarama başarısız: geminin çevresinde adasız (deniz) bir nokta ara
  for (let i = 0; i < 260; i++) {
    const a = wr(0, Math.PI * 2), r = wr(240, 1100);
    const x = ship.x + Math.cos(a) * r, z = ship.z + Math.sin(a) * r;
    if (!nearIsland(x, z, 1.55)) return { x, z };
  }
  // Son çare: noktayı en yakın adanın dışına it
  const a = wr(0, Math.PI * 2);
  return clearOfIslands(ship.x + Math.cos(a) * 400, ship.z + Math.sin(a) * 400);
}
/* Nokta bir adanın İÇİNDE (veya çok yakınında) ise, ada merkezinden dışa doğru
   iterek açık denize taşır. Eski kayıtlardan gelen X işaretleri de böylece düzelir. */
function clearOfIslands(x, z) {
  for (const I of ISLANDS) {
    const dx = x - I.x, dz = z - I.z;
    const d = Math.hypot(dx, dz), need = I.R * 1.55;
    if (d < need) {
      const a = d > 1e-3 ? Math.atan2(dz, dx) : wr(0, Math.PI * 2);
      x = I.x + Math.cos(a) * need; z = I.z + Math.sin(a) * need;
    }
  }
  return { x, z };
}
function addMapMark(x, z) {
  const c = clearOfIslands(x, z);                      // X sandığı asla ada içine doğmasın
  const tr = makeTreasure(c.x, c.z, 3, true);
  treasures.push(tr);
  const mark = { x: c.x, z: c.z };
  mapMarks.push(mark);
  return mark;
}
// Yeni bir hazine haritası satın alındığında çağrılır (para düşümü çağıranda)
function buyTreasureMap() {
  if (mapMarks.length >= 4) { toast('🗺️ Aynı anda en fazla 4 harita taşıyabilirsin'); return false; }
  const p = findMapSpot();
  addMapMark(p.x, p.z);
  toast('🗺️ Hazine haritası alındı! X işareti haritada işaretlendi');
  saveGame();
  return true;
}
// Kayıttan gelen X işaretlerini yeniden kurar (hazineler yeni üretildiği için)
function restoreMapMarks(list) {
  mapMarks = [];
  if (!Array.isArray(list)) return;
  for (const m of list) {
    if (!m || typeof m.x !== 'number' || typeof m.z !== 'number') continue;
    addMapMark(m.x, m.z);
  }
}
function nearestMapMark() {
  let best = null, bd = 1e9;
  for (const m of mapMarks) {
    const d = Math.hypot(m.x - ship.x, m.z - ship.z);
    if (d < bd) { bd = d; best = m; }
  }
  return best ? { mark: best, d: bd } : null;
}

/* ============================================================
   YAĞMUR & ŞİMŞEK
============================================================ */
const RAIN_N = 4000;
const rainPos = new Float32Array(RAIN_N*6), rainBase = new Float32Array(RAIN_N*3);
for (let i = 0; i < RAIN_N; i++) { rainBase[i*3] = rnd(-60,60); rainBase[i*3+1] = rnd(-25,35); rainBase[i*3+2] = rnd(-60,60); }
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos,3).setUsage(THREE.DynamicDrawUsage));
const rainMat = new THREE.LineBasicMaterial({ color:0xb8c8dc, transparent:true, opacity:0.4, depthWrite:false, fog:false });
const rain = new THREE.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; rain.visible = false; scene.add(rain);
let rainT = 0, rainSplashAcc = 0;
function updateRain(dt) {
  // 3D YAĞMUR — fırtınada ÇOK daha şiddetli (daha çok çizgi, daha hızlı, daha belirgin)
  const inten = Math.max(cur.rain || 0, (cur.storm || 0) * 0.95);
  const n = Math.min(GFX.rain, Math.floor(inten * RAIN_N * 0.85));
  rain.visible = n > 0; if (!n) { rainT = 0; return; }
  rainT += dt; if (rainT < 1/30) return;
  dt = rainT; rainT = 0;
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  const wx = Math.cos(windAng)*cur.wind*0.08, wz = Math.sin(windAng)*cur.wind*0.08;
  const fall = 70 + inten * 70;                          // daha hızlı düşüş
  for (let i = 0; i < n; i++) {
    const k = i*3;
    rainBase[k+1] -= fall*dt; rainBase[k] += wx*dt*22; rainBase[k+2] += wz*dt*22;
    if (rainBase[k+1] < -25) rainBase[k+1] += 60;
    if (rainBase[k] < -60) rainBase[k] += 120; else if (rainBase[k] > 60) rainBase[k] -= 120;
    if (rainBase[k+2] < -60) rainBase[k+2] += 120; else if (rainBase[k+2] > 60) rainBase[k+2] -= 120;
    const j = i*6;
    rainPos[j] = cx+rainBase[k]; rainPos[j+1] = cy+rainBase[k+1]; rainPos[j+2] = cz+rainBase[k+2];
    rainPos[j+3] = rainPos[j]-wx*1.6; rainPos[j+4] = rainPos[j+1]+2.4; rainPos[j+5] = rainPos[j+2]-wz*1.6;   // daha uzun/yağlı çizgi
  }
  rainGeo.setDrawRange(0, n*2); rainGeo.attributes.position.needsUpdate = true;
  rainMat.opacity = 0.12 + inten * 0.42;                 // daha yoğun/belirgin
  // Su sıçramaları (fırtınada yoğun)
  if (inten > 0.2) {
    rainSplashAcc += dt * inten * 44 * GFX.wakeRate;
    while (rainSplashAcc >= 1) {
      rainSplashAcc--;
      const a = Math.random()*6.283, d = Math.sqrt(Math.random())*30;
      const sx = ship.x + Math.cos(a)*d, sz = ship.z + Math.sin(a)*d;
      sprayPS.spawn(sx, waveH(sx,sz,T)+0.04, sz, rnd(-0.6,0.6), rnd(1.6,3.2), rnd(-0.6,0.6),
        rnd(0.3,0.6), 0.18, 0.46, 0.55);
    }
  } else rainSplashAcc = 0;
}
const boltArr = new Float32Array(30*3);
const boltGeo = new THREE.BufferGeometry(); boltGeo.setAttribute('position', new THREE.BufferAttribute(boltArr,3));
const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color:0xf0f0ff, transparent:true, fog:false }));
bolt.visible = false; bolt.frustumCulled = false; scene.add(bolt);
let flash = 0, boltT = 0, nextStrike = 5;
function strike() {
  const ang = rnd(0,6.28), dist = rnd(250,900);
  let x = ship.x+Math.cos(ang)*dist, z = ship.z+Math.sin(ang)*dist;
  for (let i = 0; i < 30; i++) { x += rnd(-12,12); z += rnd(-12,12); boltArr[i*3] = x; boltArr[i*3+1] = 420*(1-i/29); boltArr[i*3+2] = z; }
  boltGeo.attributes.position.needsUpdate = true;
  flash = 1; boltT = 0.28; bolt.visible = true;
  setTimeout(() => { flash = 0.9; }, 110);
  setTimeout(() => thunder(dist), dist/340*1000);
}

/* ============================================================
   SES
============================================================ */
let AC = null, audio = {}, muted = false;
// Sesi aç/kapat — M tuşu ve Ayarlar > Ses Ayarları düğmesi aynı fonksiyonu kullanır.
// Ana ses kanalı üzerinden uygulanır; kanal seviyeleri (deniz/hava, buton, uyarı) korunur.
function toggleMute() {
  muted = !muted;
  applySettings();
  toast(muted ? '🔇 Ses kapalı' : '🔊 Ses açık');
  return muted;
}
function initAudio() {
  if (AC) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate*3, white = AC.createBuffer(1,len,AC.sampleRate), brown = AC.createBuffer(1,len,AC.sampleRate);
    const wd = white.getChannelData(0), bd = brown.getChannelData(0); let b0 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random()*2-1; wd[i] = w; b0 = (b0 + 0.02*w)/1.02; bd[i] = b0*3.5; }
    audio.master = AC.createGain(); audio.master.gain.value = 0.8; audio.master.connect(AC.destination);
    // Ses kanalları (bus): her biri Ayarlar > Ses Ayarları ekranından ayrı kısılabilir.
    const bus = v => { const g = AC.createGain(); g.gain.value = v; g.connect(audio.master); return g; };
    audio.ambBus   = bus(SETTINGS.volAmbient != null ? SETTINGS.volAmbient : 0.8);   // deniz + hava durumu
    audio.uiBus    = bus(SETTINGS.volUi != null ? SETTINGS.volUi : 0.7);             // buton/arayüz sesleri
    audio.alertBus = bus(SETTINGS.volAlert != null ? SETTINGS.volAlert : 0.9);       // uyarı sesleri
    const mk = (buf,type,freq,q) => { const s = AC.createBufferSource(); s.buffer = buf; s.loop = true; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = AC.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(audio.ambBus); s.start(); return g; };
    audio.sea = mk(brown,'lowpass',500,0.5); audio.wind = mk(white,'bandpass',500,0.4); audio.rain = mk(white,'highpass',2800,0.3);
    // Liman ambiyansı (fikir #18): rıhtıma yaklaşınca yumuşak dalga/lap sesi
    audio.harbor = mk(brown, 'lowpass', 850, 0.7);
    audio.brown = brown;
  } catch (e) { AC = null; }
}
// Ana sesi yumuşakça kıs/aç — ESC ile duraklatınca ses aniden kesilmesin
function fadeMaster(to, dur = 0.6) {
  if (!AC || !audio.master) return;
  const t = AC.currentTime;
  try { audio.master.gain.cancelScheduledValues(t); audio.master.gain.setValueAtTime(audio.master.gain.value, t); } catch (_) {}
  audio.master.gain.linearRampToValueAtTime(to, t + dur);
}
function thunder() {
  if (!AC || muted) return;
  const s = AC.createBufferSource(); s.buffer = audio.brown; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001,AC.currentTime); g.gain.exponentialRampToValueAtTime(1.6,AC.currentTime+0.15); g.gain.exponentialRampToValueAtTime(0.001,AC.currentTime+3.5);
  s.connect(f).connect(g).connect(audio.alertBus || audio.master); s.start(0,Math.random()*1.5); s.stop(AC.currentTime+3.6);
}
/* Korna sesi (yalnız yerel çalar — çok oyunculuda eko olmasın diye ayrı tutulur). */
function hornSound() {
  if (!AC) return;
  const m = models[ship.idx], base = m.kind === 'engine' ? 82 : 196;
  [base, base*1.25].forEach(fr => {
    const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = AC.createGain(); g.gain.setValueAtTime(0,AC.currentTime); g.gain.linearRampToValueAtTime(0.18,AC.currentTime+0.08); g.gain.setValueAtTime(0.18,AC.currentTime+1.0); g.gain.linearRampToValueAtTime(0,AC.currentTime+1.4);
    o.connect(f).connect(g).connect(audio.alertBus || audio.master); o.start(); o.stop(AC.currentTime+1.5);
  });
}
/* Korna tuşu: yerel ses + diğer oyunculara ilet (relay). */
function horn() { try { MP.hornRelay(); } catch (_) {} hornSound(); }
function beep() {
  if (!AC) return;
  const o = AC.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660,AC.currentTime); o.frequency.exponentialRampToValueAtTime(1320,AC.currentTime+0.15);
  const g = AC.createGain(); g.gain.setValueAtTime(0.2,AC.currentTime); g.gain.exponentialRampToValueAtTime(0.001,AC.currentTime+0.4);
  o.connect(g).connect(audio.uiBus || audio.master); o.start(); o.stop(AC.currentTime+0.45);
}
// Arayüz tık sesi — tüm menü/HUD düğmeleri (Buton Sesleri seviyesine bağlı)
function uiClick() {
  if (!AC || muted) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(920, t); o.frequency.exponentialRampToValueAtTime(540, t + 0.07);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g).connect(audio.uiBus || audio.master || AC.destination); o.start(t); o.stop(t + 0.1);
  } catch (_) {}
}
// Martı çığlığı — liman ambiyansı (fikir #18), ek ses dosyası yok
function gullSfx() {
  if (!AC || muted) return;
  try {
    const t = AC.currentTime;
    [0, 0.16].forEach(d => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1250, t + d);
      o.frequency.exponentialRampToValueAtTime(720, t + d + 0.13);
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.035, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.connect(g).connect(audio.ambBus || audio.master || AC.destination);
      o.start(t + d); o.stop(t + d + 0.2);
    });
  } catch (_) {}
}
// Uyarı sesi — düşük gövde, çarpışma ve tehlike bildirimleri (Uyarı Sesleri seviyesine bağlı)
function warnSfx(low) {
  if (!AC || muted) return;
  try {
    const t = AC.currentTime;
    [0, 0.19].forEach((d) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'square'; o.frequency.value = low ? 300 : 700;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.11, t + d + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14);
      o.connect(g).connect(audio.alertBus || audio.master || AC.destination); o.start(t + d); o.stop(t + d + 0.16);
    });
  } catch (_) {}
}
// Ödül bandı için kısa "tık" sesi — heyecan/kaydırma efekti
function reelTick() {
  if (!AC || muted) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(1550, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    o.connect(g).connect(audio.uiBus || audio.master || AC.destination); o.start(t); o.stop(t + 0.07);
  } catch (_) {}
}

/* ============================================================
   HAVA DURUMU & ZAMAN
============================================================ */
const WEATHER = {
  clear:{cloud:0.08,rain:0,fogD:0.0012,amp:0.6,wind:5,storm:0,name:'Güneşli'},
  cloudy:{cloud:0.65,rain:0,fogD:0.0016,amp:0.95,wind:9,storm:0.1,name:'Bulutlu'},
  rain:{cloud:0.9,rain:0.8,fogD:0.0028,amp:1.6,wind:16,storm:0.4,name:'Yağmurlu'},
  storm:{cloud:1,rain:1,fogD:0.004,amp:2.6,wind:26,storm:1,name:'Fırtına'},
  fog:{cloud:0.5,rain:0,fogD:0.012,amp:0.45,wind:3,storm:0,name:'Sisli'}
};
const WX_ORDER = ['clear','cloudy','rain','storm','fog'];
let wxName = 'clear', tgt = { ...WEATHER.clear }, cur = { ...WEATHER.clear };
let mpMirror = false;   // MP konuğu: hava durumunu host'tan alır (rastgele değiştirmez)
let windAng = 0.3, tod = 10, T = 0, cloudOff = new THREE.Vector2();
let day = 1;
let wxTimer = rnd(300, 360);   // hava ~5–6 dk sabit kalır (çok sık değişmesin)
// Oyun içi zaman ölçeği: saat 4x hızlı akar (tam gün ≈ 6 gerçek dakika)
const TIME_SCALE = 4;
function setWeather(n) {
  wxName = n; tgt = WEATHER[n];
  // GamePass "Hava Durumu Süresi %50 Azaltma": yalnız fırtına/sis/yağmur süreleri yarıya iner
  wxTimer = GamePass.weatherDuration(rnd(300, 360), n);
  document.querySelectorAll('#wxBtns .btn').forEach(b => b.classList.toggle('active', b.dataset.w === n));
  logNote(({clear:'☀️ Hava açıldı',cloudy:'⛅ Gökyüzü kapanıyor',rain:'🌧️ Yağmur başladı',storm:'⛈️ Fırtına yaklaşıyor!',fog:'🌫️ Sis çöküyor'})[n]);
}
/* Yeni dünya / dünyaya giriş: hava GÜNEŞLİ başlar ve ilk 10 dk (600 sn) değişmez. */
const SUNNY_GRACE = 600;
function startSunnyGrace() {
  wxName = 'clear'; tgt = { ...WEATHER.clear }; cur = { ...WEATHER.clear };   // anında güneşli (yumuşak geçiş beklemeden)
  wxTimer = SUNNY_GRACE;                                                     // ilk 10 dk hava değişmez
  document.querySelectorAll('#wxBtns .btn').forEach(b => b.classList.toggle('active', b.dataset.w === 'clear'));
  if (typeof sbRefreshWeatherBtns === 'function') { try { sbRefreshWeatherBtns(); } catch (_) {} }
}
const C = (r,g,b) => new THREE.Color(r,g,b);
const dayZ = C(0.12,0.32,0.8), dayH = C(0.55,0.72,0.9), sunsetH = C(1.0,0.42,0.18), sunsetZ = C(0.2,0.24,0.5),
  nightZ = C(0.002,0.004,0.016), nightH = C(0.012,0.022,0.055), fogGray = C(0.55,0.58,0.6), tmpC = new THREE.Color(), gz = new THREE.Color(), gh = new THREE.Color(),
  // Kare başına renk TAHSİSİ olmaması için önceden ayrılmış sabitler (GC baskısı ↓)
  cSunset = C(1.0,0.4,0.12), cDeepStorm = C(0.02,0.045,0.055), cShallowStorm = C(0.04,0.12,0.13), cWhite = C(1,1,1),
  // ANA MENÜ atmosferi (gün doğumu/batımı) renkleri — yalnız menüde yumuşakça karışır
  mMenuZen = C(0.16,0.23,0.44), mMenuHor = C(1.0,0.56,0.30), mMenuSun = C(1.0,0.80,0.55), mMenuSea = C(1.0,0.55,0.32);
/* menuMood: ana menü atmosfer karışımı (0 → oyun, 1 → menü). Oyun durumuna
   (tod / hava / kayıt) DOKUNMAZ; yalnız ışık, gökyüzü ve su renklerini
   geçici olarak sinematik gün batımı tonuna çeker. */
let menuMood = 0, menuMoodW = 0;
const sunDir = new THREE.Vector3();
let nightF = 0, dayF = 1;
let moonIllum = 1;   // ay evresi aydınlanması (0=yeni ay, 1=dolunay) — 29.53 günlük döngü
let lastTodH = -1, lastTodM = -1, lastDayHud = -1;   // HUD saat/gün yazımı yalnız değişince yapılır

let envT = 0;
const rainLensEl = $('rainLens');                   // yağmur damlaları (CSS katman)
let rainLensOp = '';
function updateEnvironment(dt) {
  // Işık / sis / renk uniformları 30 Hz'de güncellenir: görsel fark yok, CPU ↓.
  envT += dt;
  if (envT < 1/30) return;
  dt = envT; envT = 0;              // aşağıdaki hesaplar biriken gerçek süreyi kullanır
  const k = 1 - Math.exp(-dt*0.5);
  for (const key of ['cloud','rain','fogD','amp','wind','storm']) cur[key] += (tgt[key]-cur[key])*k;
  waveAmp = cur.amp;
  windAng += Math.sin(T*0.05)*0.0006;
  if (!(sandbox && sbTimePaused)) tod += dt/60*TIME_SCALE*(sandbox ? sbTimeMul : 1);
  if (tod >= 24) { tod -= 24; day++; onNewDay(); }
  updateMarket();
  // rastgele hava değişimi — SEYREK: her hava ~5–6 dk sürer; sakin hava (açık/bulutlu) daha olası
  if (!mpMirror) {                       // MP konuğu hava durumunu host'tan alır
    wxTimer -= dt;
    if (wxTimer <= 0) {
      const others = WX_ORDER.filter(w => w !== wxName);
      const calm = others.filter(w => w === 'clear' || w === 'cloudy');
      const pool = (calm.length && Math.random() < 0.65) ? calm : others;
      setWeather(pool[(Math.random() * pool.length) | 0]);   // setWeather zamanlayıcıyı yeniden kurar
    }
  }
  // güneş
  const a = (tod-6)/24*Math.PI*2;
  sunDir.set(Math.cos(a)*0.9, Math.sin(a), 0.35).normalize();
  const elev = sunDir.y;
  dayF = smooth(-0.08,0.3,elev); nightF = 1 - smooth(-0.15,0.1,elev);
  /* ANA MENÜ ATMOSFERİ — gün batımı/doğumu tonu. Menüden çıkınca yumuşakça
     söner; oyunun saat/hava/kayıt verileri değişmez. Gece ise nötr kalır. */
  const _moodT = (menuOpen && !harborOpen && !started) ? 1 : 0;
  menuMood += (_moodT - menuMood) * (1 - Math.exp(-dt * (_moodT > menuMood ? 0.75 : 1.35)));
  if (menuMood < 0.0005) menuMood = 0;
  menuMoodW = menuMood * smooth(0.0, 0.28, elev);
  // AY EVRELERİ — 29.53 günlük döngü; dolunayda tam, yeni ayda sönük (mevcut zaman sistemiyle uyumlu)
  moonIllum = 0.5 - 0.5*Math.cos(((day % 29.53) / 29.53) * Math.PI * 2);
  skyMat.uniforms.uMoonPhase.value = moonIllum;
  const sunsetF = Math.exp(-Math.pow(elev*4.5,2))*(1-cur.cloud*0.5);
  const zen = U.uZenith.value, hor = U.uHorizon.value;
  zen.copy(nightZ).lerp(dayZ,dayF); hor.copy(nightH).lerp(dayH,dayF);
  hor.lerp(sunsetH,sunsetF*0.85); zen.lerp(sunsetZ,sunsetF*0.4);
  const gl = 0.04 + 0.96*dayF;
  gz.setRGB(0.32,0.35,0.4).multiplyScalar(gl*(1-cur.storm*0.55));
  gh.setRGB(0.5,0.53,0.57).multiplyScalar(gl*(1-cur.storm*0.5)); gh.r += sunsetF*0.18*gl; gh.g += sunsetF*0.06*gl;
  const cl = cur.cloud*0.9; zen.lerp(gz,cl); hor.lerp(gh,cl*0.85);
  const fogMix = smooth(0.003,0.014,cur.fogD);
  tmpC.copy(fogGray).multiplyScalar(0.1+0.9*dayF); hor.lerp(tmpC,fogMix*0.9); zen.lerp(tmpC,fogMix*0.55);
  /* ANA MENÜ: sıcak ufuk + derin mavi zenit + altın pus (yalnız menüde) */
  if (menuMoodW > 0.001) {
    zen.lerp(mMenuZen, menuMoodW * 0.58);
    hor.lerp(mMenuHor, menuMoodW * 0.74);
  }
  // GamePass "Sisli Havada %50 Fazla Görüş": yalnız sisli havada yoğunluk ↓ (görüş mesafesi +%50)
  let fogD = cur.fogD * GamePass.fogVisionMul(wxName);
  fogD *= 1 + menuMoodW * 0.5;               // menüde hafif atmosferik derinlik
  U.uFogColor.value.copy(hor); scene.fog.color.copy(hor); scene.fog.density = fogD; U.uFogDensity.value = fogD;
  U.uSunDir.value.copy(sunDir); skyMat.uniforms.uMoonDir.value.copy(sunDir).negate();
  U.uSunColor.value.setRGB(1.0,0.92,0.78).lerp(cSunset,1-smooth(0.0,0.35,elev));
  if (menuMoodW > 0.001) U.uSunColor.value.lerp(mMenuSun, menuMoodW * 0.55);
  U.uCloud.value = Math.max(cur.cloud, menuMoodW * 0.42);   // menüde hafif bulut dokusu
  U.uStorm.value = cur.storm; U.uAmp.value = waveAmp;
  skyMat.uniforms.uStars.value = nightF*(1-cur.cloud*0.9)*(1-fogMix);
  const lightLvl = (0.08 + 0.92*dayF)*(1 - cur.cloud*0.45);
  U.uLight.value = lightLvl + flash*0.6;
  skyMat.uniforms.uFlash.value = flash*0.55;
  skyMat.uniforms.uCloudLight.value.setRGB(1,1,1).multiplyScalar(0.12+0.88*dayF).lerp(sunsetH,sunsetF*0.5).multiplyScalar(1-cur.storm*0.45);
  skyMat.uniforms.uCloudDark.value.setRGB(0.55,0.58,0.65).multiplyScalar((0.05+0.95*dayF)*lerp(0.7,0.22,cur.cloud));
  if (menuMoodW > 0.001) {                    // menü bulutları altın/pembe ışık alır
    skyMat.uniforms.uCloudLight.value.lerp(mMenuSun, menuMoodW * 0.34);
    skyMat.uniforms.uCloudDark.value.lerp(mMenuZen, menuMoodW * 0.22);
  }
  cloudOff.x += Math.cos(windAng)*(0.002+cur.wind*0.0004)*dt*10; cloudOff.y += Math.sin(windAng)*(0.002+cur.wind*0.0004)*dt*10;
  skyMat.uniforms.uCloudOff.value.copy(cloudOff);
// ---- OKYANUS RENGİ: derinlik + hava durumu + gün batımı tonu ----
  {
    const wu = waterMat.uniforms;
    const stormMix = clamp(cur.storm*0.8 + cur.cloud*0.15, 0, 1);
    wu.uDeep.value.setRGB(0.006,0.045,0.105).lerp(cDeepStorm, stormMix);
    wu.uMid.value.setRGB(0.020,0.160,0.300).lerp(cDeepStorm, stormMix*0.7);
    wu.uShallow.value.setRGB(0.070,0.440,0.420).lerp(cShallowStorm, cur.storm*0.7+cur.cloud*0.2);
    // gün batımı: yüzey renklerini turuncu/altın tonuna hafifçe çek
    const sunsetW = sunsetF*0.16;
    if (sunsetW > 0.001) { wu.uShallow.value.lerp(cSunset, sunsetW); wu.uMid.value.lerp(cSunset, sunsetW*0.55); }
    if (menuMoodW > 0.001) {                  // ana menü: sıcak, sinematik su tonu
      wu.uShallow.value.lerp(mMenuSea, menuMoodW * 0.18);
      wu.uMid.value.lerp(mMenuSea, menuMoodW * 0.10);
      wu.uDeep.value.lerp(mMenuZen, menuMoodW * 0.16);
    }
    // rüzgâr: mikro dalga yönü / şiddeti (su shader'ı)
    wu.uWind.value.set(Math.cos(windAng), Math.sin(windAng));
    wu.uWindStr.value = clamp(cur.wind/26, 0, 1);
  }
  // Yağmur halkaları + ortam yansıması + dinamik ıslaklık (hava durumu → malzemeler)
  if (waterMat.uniforms.uRain) waterMat.uniforms.uRain.value = clamp(cur.rain*0.9, 0, 1);
  updateEnvReflection();
  updateWetness(dt);
  // ışıklar
  sunLight.color.copy(U.uSunColor.value);
  sunLight.intensity = smooth(0.0,0.2,elev)*2.85*(1-cur.cloud*0.7)*(1 - menuMoodW*0.16);   // öğle tepesinde fazla parlamayı azalt
  moonLight.intensity = (1-smooth(-0.1,0.1,elev))*1.6*(1-cur.cloud*0.5)*(1-fogMix*0.5)*(0.4 + 0.6*moonIllum);   // güneşin ~%50'si (güneş tepe ≈3.2)
  hemi.color.copy(hor).lerp(zen,0.4).lerp(cWhite,0.15);
  hemi.groundColor.setRGB(0.08,0.14,0.16).multiplyScalar(0.3+0.7*dayF);
  hemi.intensity = (0.12 + 1.24*dayF)*(1-cur.cloud*0.25) + flash*2.5 + 0.06;   // gece belirgin karanlık (sabah gibi değil)
  /* ANA MENÜ DOLGU IŞIĞI: gövde/yelken detayları karanlıkta kaybolmaz.
     Gölge üretmez; yalnız menü atmosferi açıkken yanar. */
  if (menuFill) {
    const on = menuMood > 0.004;
    if (menuFill.visible !== on) menuFill.visible = on;
    menuFill.color.setHex(nightF > 0.5 ? 0xa9c6ff : 0xffd9ac);
    menuFill.intensity = menuMood * (nightF > 0.5 ? 0.62 : 1.22);
  }
  // (tonlama pozlaması → updateAtmosphere: göz adaptasyonu tarafından her karede yönetilir)
  // gece lambaları
  glowMat.emissiveIntensity = 0.25 + nightF*2.2;
  lampMat.emissiveIntensity = 0.4 + nightF*3;
  if (beamMat) beamMat.opacity = 0.035 + nightF*0.2 + clamp((cur.fogD || 0) * 34, 0, 1) * 0.07;
  if (atmoMat) atmoMat.opacity = nightF * (0.05 + clamp((cur.fogD || 0) * 34, 0, 1) * 0.12)
    + clamp(cur.storm || 0, 0, 1) * 0.015;
  if (lighthouseLight) lighthouseLight.intensity = nightF*110;
  if (lighthouseBeam) { lighthouseBeam.rotation.y = T*0.8; lighthouseBeam.visible = true; }
  for (const pl of harborLamps) pl.intensity = nightF*26;
  const mdl = models[ship.idx]; if (mdl) mdl.lights.forEach(l => l.intensity = nightF*mdl.lampI);
  if (ship.model && ship.model.spot) {
    const beamEnv = Math.max(nightF, smooth(0.004, 0.02, cur.fogD), Math.max(0, cur.storm - 0.4));
    ship.model.spot.intensity = beamEnv * 320;
  }
  // şimşek
  if (cur.storm > 0.45) { nextStrike -= dt; if (nextStrike <= 0) { strike(); nextStrike = rnd(1.5,5); } }
  flash *= Math.exp(-dt*7);
  if (boltT > 0) { boltT -= dt; bolt.material.opacity = clamp(boltT*5,0,1); if (boltT <= 0) bolt.visible = false; }
  // ses
  if (AC) {
    const m = muted ? 0 : 1, t = AC.currentTime;
    const duck = harborOpen ? 0.28 : 1;      // limana girince deniz/rüzgâr boğulsun & azalsın
    audio.sea.gain.setTargetAtTime(m*duck*(0.12+0.16*cur.amp)*(1+0.25*Math.sin(T*0.5)),t,0.25);
    audio.wind.gain.setTargetAtTime(m*duck*(0.01+cur.wind*0.0035),t,0.35);
    audio.rain.gain.setTargetAtTime(m*duck*cur.rain*0.07,t,0.35);
    // Liman ambiyansı: rıhtıma yakınken lap sesi + ara sıra martı (fikir #18)
    if (audio.harbor) {
      let nd = 1e9;
      for (const h of harborIslands) nd = Math.min(nd, Math.hypot(ship.x - h.x, ship.z - h.z) - h.R);
      const prox = clamp(1 - nd / 220, 0, 1);
      audio.harbor.gain.setTargetAtTime(m * prox * 0.09, t, 0.6);
      if (prox > 0.25 && Math.random() < dt * 0.10) gullSfx();
    }
  }
  /* ---- YAĞMUR LENSI (30 Hz) — su üstü sis katmanı kaldırıldı ---- */
  if (rainLensEl) { const ro = (Math.max(cur.rain, (cur.storm||0)*0.85)*0.75).toFixed(2); if (ro !== rainLensOp) { rainLensOp = ro; rainLensEl.style.opacity = ro; } }
  // HUD
  const hh = Math.floor(tod), mm = Math.floor((tod-hh)*60);
  if (hh !== lastTodH || mm !== lastTodM) {       // DOM yazımı yalnız dakika değişince (CPU tasarrufu)
    lastTodH = hh; lastTodM = mm;
    $('todText').textContent = String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');
  }
  if (day !== lastDayHud) { lastDayHud = day; const dEl = $('dayTxt'); if (dEl) dEl.textContent = String(day); }
}

/* ============================================================
   OYUNCU GEMİSİ & FİZİK
============================================================ */
const ship = { x:0, z:0, th:0.2, v:0, yaw:0, thr:0, rud:0, y:0, vy:0, pitch:0, vp:0, roll:0, vr:0, idx:0, model:null, shake:0,
               hull:100, hullMax:100, collT:0, stormAcc:0, hitStop:0,
               // Limana yanaşırken saklanan hız/gaz: ayrılınca gemi kaldığı yerden devam eder
               resumeV:0, resumeThr:0 };
/* ---- RADAR (YÜKSELTME) / SONAR ROTA ŞERİTLERİ ----
   Rotalar tek piksellik düz çizgi değil: suyun üzerinde duran ince, parlayan
   şeritler (parlak çekirdek + ışıma katmanı). Renkler hedef TÜRÜNE göre:
     · Haritada koyduğumuz rota (waypoint) → YEŞİL
     · Kargo hedefi + liman rotaları       → SARI
     · Sonar balık sürüsü rotası           → MAVİ
     · Hazine rotası                       → PEMBE/MOR (ek tür)
   Radar yükseltmesi (upg.radar 1..3) aynı anda en fazla o kadar hedefe rota çizer;
   sonar (radar gerekir, V ile aç/kapa) balık sürüsü rotasını ekler. */
const NAV_KIND_COLOR = { waypoint:0x2fffa8, cargo:0xffd24a, harbor:0xffd24a, treasure:0xff6bd6, fish:0x35b8ff };
const NAV_W = 0.5;                              // şerit genişliği (m)
const NAV_HALO_W = 1;                        // ışıma katmanı çarpanı
const NAV_CORE_OP = 0.7;                        // çekirdek opaklığı (belirginliği düşürür)
const NAV_HALO_OP = 0.05;                       // ışıma opaklığı
const navStrips = {};
function makeNavStrip(color) {
  const mk = (op, additive) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent:true, opacity:op,
      depthWrite:false, side:THREE.DoubleSide, fog:false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.visible = false; scene.add(mesh);
    return mesh;
  };
  return { core: mk(NAV_CORE_OP, false), halo: mk(NAV_HALO_OP, true) };
}
function navRail(kind) {
  const k = NAV_KIND_COLOR[kind] != null ? kind : 'harbor';
  return navStrips[k] || (navStrips[k] = makeNavStrip(NAV_KIND_COLOR[k]));
}
function hideNavRails() { for (const k in navStrips) { navStrips[k].core.visible = false; navStrips[k].halo.visible = false; } }
/* Oyun içi PLANA DAYALI rota çizgisi (big map'teki ada-dolanan yolun 3D hâli) */
const routeGeo = new THREE.BufferGeometry();
const routePos = new Float32Array(18 * 3);
routeGeo.setAttribute('position', new THREE.BufferAttribute(routePos, 3).setUsage(THREE.DynamicDrawUsage));
routeGeo.setDrawRange(0, 0);
const routeLine = new THREE.Line(routeGeo, new THREE.LineBasicMaterial({ color: 0x2fffa8, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
routeLine.frustumCulled = false; routeLine.visible = false; routeLine.renderOrder = 4; scene.add(routeLine);
function updateRouteLine() {
  const show = radarVisible && autoPath && autoPath.length > 1 && started && !menuOpen && !harborOpen &&
               ((upg.radar | 0) > 0 || autopilot);
  if (!show) { routeLine.visible = false; return; }
  const pts = [{ x: ship.x, z: ship.z }];
  const startI = Math.max(1, autoPathIdx | 0);
  for (let i = startI; i < autoPath.length; i++) pts.push(autoPath[i]);
  const N = Math.min(pts.length, 18);
  for (let j = 0; j < N; j++) {
    const idx = N <= 1 ? 0 : Math.round(j * (pts.length - 1) / (N - 1));
    const p = pts[idx];
    routePos[j * 3] = p.x;
    routePos[j * 3 + 1] = waveH(p.x, p.z, T) + 1.35;
    routePos[j * 3 + 2] = p.z;
  }
  routeGeo.setDrawRange(0, N);
  routeGeo.attributes.position.needsUpdate = true;
  routeLine.visible = true;
}
// Şeridi gemiden hedefe yerleştirir: 4 köşe (çekirdek + ışıma) her karede güncellenir
function drawNavRail(kind, tx, tz) {
  const r = navRail(kind);
  const ax = ship.x, az = ship.z, ay = ship.y + 1.25;
  const bx = tx, bz = tz, by = waveH(tx, tz, T) + 1.25;
  let dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (!(len > 2)) { r.core.visible = r.halo.visible = false; return; }
  dx /= len; dz /= len;
  const nx = -dz, nz = dx;                      // yatay normal
  const put = (mesh, halfW) => {
    const p = mesh.geometry.attributes.position;
    const wx = nx * halfW, wz = nz * halfW;
    p.setXYZ(0, ax - wx, ay, az - wz);
    p.setXYZ(1, ax + wx, ay, az + wz);
    p.setXYZ(2, bx + wx, by, bz + wz);
    p.setXYZ(3, bx - wx, by, bz - wz);
    p.needsUpdate = true;
    mesh.visible = true;
  };
  put(r.core, NAV_W / 2);
  put(r.halo, NAV_W * NAV_HALO_W);
}
let sonarOn = false;
function navCandidates() {
  const out = [];
  const push = (kind, x, z) => {
    if (!isFinite(x) || !isFinite(z)) return;
    if (out.some(o => Math.hypot(o.x - x, o.z - z) < 40)) return;
    out.push({ kind, x, z });
  };
  for (const wp of mapWaypoints) push('waypoint', wp.x, wp.z);               // kendi rotamız → YEŞİL
  if (cargo.length) { const c0 = cargo[0], h = harborById.get(c0.toId); if (h) push('cargo', h.dock ? h.dock.x : h.x, h.dock ? h.dock.z : h.z); }
  let nh = null, nd = 1e9;                      // en yakın liman → SARI
  for (const h of harborIslands) { const d = Math.hypot(h.x - ship.x, h.z - ship.z); if (d > 25 && d < nd) { nd = d; nh = h; } }
  if (nh) push('harbor', nh.dock ? nh.dock.x : nh.x, nh.dock ? nh.dock.z : nh.z);
  let nt = null, td = 1e9;                      // en yakın hazine → PEMBE
  for (const tr of treasures) { if (tr.got) continue; const d = Math.hypot(tr.x - ship.x, tr.z - ship.z); if (d < td) { td = d; nt = tr; } }
  if (nt) push('treasure', nt.x, nt.z);
  return out;
}
function updateNavLine() {
  hideNavRails();
  if (!radarVisible) { routeLine.visible = false; return; }
  if (!started || menuOpen || harborOpen) { routeLine.visible = false; return; }
  updateRouteLine();
  const lvl = clamp(upg.radar | 0, 0, 3);
  if (lvl > 0) {
    const cands = navCandidates();
    for (let i = 0; i < lvl && i < cands.length; i++) drawNavRail(cands[i].kind, cands[i].x, cands[i].z);
  }
  if (items.sonar && sonarOn) {                 // sonar: en yakın balık sürüsü → MAVİ
    let best = null, bd = 1e9;
    for (const sc of schools) { const d = Math.hypot(sc.ax - ship.x, sc.az - ship.z); if (d < bd) { bd = d; best = sc; } }
    if (best) drawNavRail('fish', best.ax, best.az);
  }
}
function toggleSonar() {
  if (!items.sonar) { toast('🔊 Sonar cihazın yok — mağazadan almalısın'); return; }
  if ((upg.radar | 0) < 1) { toast('📡 Sonar için önce Radar yükseltmesi gerekli'); return; }
  sonarOn = !sonarOn;
  toast(sonarOn ? '🔊 Sonar AÇIK — balık sürülerine rota çiziliyor' : '🔇 Sonar kapalı');
  updateNavLine();
}
/* ---- TURBO BOOST ----
   Yalnız turbo yükseltmesi alındıysa çalışır (Shift). Süre seviyeye bağlı:
   Lv1 5 sn · Lv2 10 sn · Lv3 20 sn. Her seviyede hız artışı %30. */
const BOOST_DUR = [0, 5, 10, 20];
const BOOST_CD = [0, 10, 9, 8];     // turbo bitince bekleme (sn)
const BOOST_MUL = 1.30;
let boostT = 0, boostCd = 0;
function boostTry() {
  if (!started || menuOpen || harborOpen || ship.hull <= 0) return;
  const lv = clamp(upg.turbo | 0, 0, 3);
  if (lv <= 0) { toast('⚡ Turbo yükseltmesi gerekli (Mağaza → Yükseltmeler)', 'warn', 'tehlike'); return; }
  if (boostT > 0) {                                                       // AKTİFKEN tekrar bas → turbo durur
    const frac = clamp(boostT / Math.max(1, BOOST_DUR[lv]), 0, 1);       // kalan oran (bar konumu)
    boostT = 0;
    boostCd = (BOOST_CD[lv] || 0) * (1 - frac);                          // bar DURDUĞUMUZ YERDEN dolmaya başlar
    return;
  }
  if (boostCd > 0) { warnSfx(true); return; }        // bar zaten cooldown'u gösteriyor
  boostT = BOOST_DUR[lv];
  beep();
}
let started = false;
let everStarted = false;
let menuOpen = true;
function selectShip(i) {
  if (!owned.has(i)) { toast('🔒 Bu gemi kilitli! Mağazadan satın almalısın'); return; }
  if (ship.model) { shipHull[ship.idx] = { hull: ship.hull }; scene.remove(ship.model.group); }   // eski geminin hasarı kaydedilir
  ship.idx = i; ship.model = getModel(i); scene.add(ship.model.group);
  // Yeni geminin gövdesi KENDİ kaydından gelir (yoksa tam sağlam).
  ship.hullMax = hullMaxOf(ship.model);
  ship.hull = clamp((shipHull[i] && typeof shipHull[i].hull === 'number') ? shipHull[i].hull : ship.hullMax, 0, ship.hullMax);
  shipHull[i] = { hull: ship.hull };
  if (ship.model.gfxDetail) ship.model.gfxDetail.visible = (SETTINGS.modelDetail !== false);   // grafik ayarı yeni gemide de uygulanır
  try { ShipModels.sync(ship.model, i); } catch (_) {}   // yeni GLB / eski prosedürel görsel (grafik ayarına göre)
  ship.thr = 0; ship.v *= 0.3;
  const nm = $('menuShipName'); if (nm) nm.textContent = ship.model.name;
  applyUpgrades();
  try { refreshMaterialFX(); } catch (_) {}   // yelken/gövde PBR çevre-yansıması hemen uygulansın (parlama tutarlı)
}
function cycleOwnedShip(dir) {
  const list = builders.map((_, i) => i).filter(i => owned.has(i));
  const pos = Math.max(0, list.indexOf(ship.idx));
  selectShip(list[(pos + dir + list.length) % list.length]);
}
const keys = {};
addEventListener('keydown', e => {
  // Form alanlarında (dünya adı vb.) klavye oyun kontrollerini engellemesin
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
    if (e.code === 'Escape') e.target.blur();
    return;
  }
  // Prestij bildirimi / animasyonu açıkken hiçbir oyun tuşu işlenmesin
  if (Prestige.isBusy()) { if (e.code === 'Escape') e.preventDefault(); return; }
  // Görev ödülü / dünya oluşturma modalları açıkken klavye oyuna gitmesin
  if ($('questDone') && $('questDone').classList.contains('open')) {
    if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') claimQuestReward();
    return;
  }
  if ($('worldCreate') && $('worldCreate').classList.contains('open')) {
    if (e.code === 'Escape') closeWorldCreate();
    return;
  }
  // ATÖLYE açıkken oyun tuşları devre dışı; ESC katmanı kapatır
  if ($('workshop') && $('workshop').classList.contains('open')) {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (WS.game) abortMinigame();
      else if (WS.pickOpen) closeOrePicker();
      else closeWorkshop();
    }
    return;
  }
  if (harborOpen) {
    if (e.code === 'Escape') { if (harborScreen !== 'home') setHarborScreen('home'); else closeHarbor(); }
    else if (e.code === 'KeyE') closeHarbor();
    return;
  }
  if (sharkG) return;                       // köpek balığı mücadelesi açıkken oyun tuşları devre dışı
  if (krakenActive) return;                 // Kraken boss açıkken oyun tuşları devre dışı (SPACE capture ile yakalanır)
  if (rescueJob) return;                    // kurtarma sırasında oyun tuşları devre dışı
  keys[e.code] = true;
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') {
    if (castG.active) { castG.active = false; $('castGame').classList.remove('open'); return; }
    if (cutscene) { if (cutscene.done) closeChestCutscene(); return; }
    if (miniG) { endMini(false); return; }
    if (digG) { endDig(false); return; }
    if (mapOpen) { toggleMap(); return; }
    if (menuOpen) {
      const mn = $('menu');
      if (mn.classList.contains('sub')) closeSub();
      else if (mn.classList.contains('shop')) { mn.classList.remove('shop'); menuSel = null; clearPreview(); updateActionBar(); }
      else if (everStarted) startGame();
    } else pauseGame();
    return;
  }
  if (!started || miniG || digG) return;
  if (e.code === 'KeyE') { tryDock(); return; }
  if (e.code === 'KeyC') { setCamMode(camMode ? 0 : 1); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (!e.repeat) boostTry(); return; }   // basılı tutunca tekrar tetiklenmesin (turbo aç/kapa)
  if (e.code === 'KeyF') toggleFishing();
  if (e.code === 'KeyK') toggleMap();
  if (e.code === 'KeyH') horn();
  if (e.code === 'KeyV') toggleSonar();
  if (e.code === 'KeyG') toggleAutopilot();
  if (e.code === 'KeyR') { radarVisible = !radarVisible; try { updateNavLine(); } catch (_) {} toast('📡 Radar görünümü ' + (radarVisible ? 'AÇIK' : 'KAPALI')); }
  if (e.code === 'KeyM') toggleMute();
});
addEventListener('keyup', e => { keys[e.code] = false; });

let harborOpen = false, harborIsland = null, harborScreen = 'home';
/* ---- GEMİ BAŞINA GÖVDE DURUMU ----
   Her geminin gövdesi kendine aittir: gemi değiştirince veya yeni gemi alınca
   önceki geminin hasarı yeni gemiye GEÇMEZ. */
const shipHull = {};
function hullMaxOf(m) { return ((m && m.hullBase) || 100) + (upg.hull || 0) * 30 + (sandbox ? sbHullBonus : 0) + (items.plating ? 20 : 0); }

/* (Göçme/yırtılma/kırık görselleri KALDIRILDI — gövde hasarı yalnız sayısal olarak tutulur.) */

function damageHull(amount, reason) {
  if (!(amount > 0)) return;
  
  const armor = 0.12 * (upg.hull || 0);                 // gövde yükseltmesi hasarı azaltır
  const before = ship.hull;
  ship.hull = clamp(ship.hull - amount * (1 - armor), 0, ship.hullMax);
  shipHull[ship.idx] = { hull: ship.hull };             // gemi başına gövde → hasar taşınmaz
  if (before > 0 && ship.hull <= 0) {
    ship.thr = ship.model ? ship.model.minThr : 0;
    ship.v = 0; ship.shake = Math.max(ship.shake, 0.8);
    toast('⛔ Gövde çöktü! Gemi durdu — limanda onar.');
    warnSfx(false);
    saveGame();
  } else if (reason === 'collision') {
    toast('💥 Gövde hasarı! -' + Math.round(amount * (1 - armor)));
    warnSfx(true);
  } else if (ship.hull < ship.hullMax * 0.25) {
    toastThrottle('hullheavy', 9000, '⚠️ Gövde ağır hasarlı! En yakın limanda onar.');
    warnSfx(false);
  }
  // Ekran kırmızı flaş (hasar hissi)
  document.body.classList.remove('hit-flash'); void document.body.offsetWidth; document.body.classList.add('hit-flash');
  try { if (navigator.vibrate) navigator.vibrate(28); } catch (_) {}
  clearTimeout(damageHull._t);
  damageHull._t = setTimeout(() => document.body.classList.remove('hit-flash'), 300);
}
let hullWarnT = 0;   // düşük gövde uyarı sesi sayacı (Uyarı Sesleri kanalı)
let sailT = 0, sailN = 0;   // yelken deformasyon (30 Hz) / normal (~10 Hz) sayaçları
const SHIP_PROBES = [0.42, 0, -0.42];   // gemi baş/orta/kıç çarpışma probları (paylaşımlı sabit → tahsis yok)
function updateShip(dt) {
  const m = ship.model, sail = m.kind === 'sail', L = m.L, B = m.B;
  /* ANA MENÜ / LİMAN: fizik TAMAMEN donar. Gemi ne hızlanır ne yer değiştirir;
     hız ve gaz değerleri korunur → menüden çıkınca kaldığı yerden devam eder.
     Dalga salınımı, yelken/bayrak animasyonu aşağıda sürmeye devam eder. */
  const hold = (menuOpen && !autopilot) || harborOpen || rescuing;   // oto seyirde menüde de gemi durmaz
  // HIT-STOP: çarpma anında gemi kısa süre "donar" → darbe hissi (dt ölçeklenir)
  if (ship.hitStop > 0) { ship.hitStop = Math.max(0, ship.hitStop - dt); dt *= 0.22; }
  ship.collT = Math.max(0, (ship.collT || 0) - dt);
  // Gövde %25'in altına inince 8 saniyede bir uyarı sesi verilir
  hullWarnT = Math.max(0, hullWarnT - dt);
  if (started && !menuOpen && ship.hull > 0 && ship.hull / Math.max(1, ship.hullMax) < 0.25 && hullWarnT <= 0) {
    hullWarnT = 8; warnSfx(true);
  }
  if (!hold && started && !miniG && !digG) {
    const motorized = (m.minThr || 0) < -0.01;
    const sHeld = !!(keys.KeyS || keys.ArrowDown);
    if (sHeld && !ship._sPrev) ship._revArmed = motorized ? (ship.thr <= 0.02) : false;   // S yeni basıldı: gaz 0 ise geri hazır
    if (keys.KeyW || keys.ArrowUp) { ship.thr = Math.min(1, ship.thr + dt*0.5); ship._revArmed = false; }
    if (sHeld) {
      if (motorized && !ship._revArmed) ship.thr = Math.max(0, ship.thr - dt*0.7);       // motorlu: ÖNCE gazı bitir (geri YOK)
      else ship.thr = Math.max(m.minThr, ship.thr - dt*0.6);                              // bırak + tekrar S → geri git
    }
    if (keys.Space) { ship.thr += (0-ship.thr)*Math.min(1,dt*2.5); ship._revArmed = false; }
    ship._sPrev = sHeld;
  }
  let rt = (started && !hold) ? ((keys.KeyA||keys.ArrowLeft?1:0) - (keys.KeyD||keys.ArrowRight?1:0)) : 0;
  // ---- OTOMATİK SEYİR AI: hedefe yönel + adalardan kaçın (G) ----
  if (autopilot && (upg.auto | 0) <= 0) { autopilot = false; document.body.classList.remove('auto-on'); }
  const wpTgt = waypointTarget();
  if (autopilot && (started || menuOpen) && !hold && wpTgt) {
    const finalD = Math.hypot(wpTgt.x - ship.x, wpTgt.z - ship.z);
    if (finalD < 16) {
      // Bu rota noktasına ulaştık → kuyruktan çıkar; varsa sıradakine geç, yoksa dur
      mapWaypoints.shift();
      autoPath = null; autoPathIdx = 0;
      if (mapWaypoints.length) {
        try { recomputeAutoPath(); } catch (_) {}
        try { updateNavLine(); } catch (_) {}
        toast('🧭 Noktaya ulaşıldı · sıradaki hedefe geçiliyor (' + mapWaypoints.length + ' kaldı)');
      } else {
        autopilot = false;
        document.body.classList.remove('auto-on');
        // GamePass "Akıllı Otopilot": hedefe ulaşınca gazı kes → gemi otomatik olarak durur
        if (GamePass.has('smartauto')) { ship.thr = 0; ship._revArmed = false; }
        try { updateNavLine(); } catch (_) {}
        toast('🧭 Seyir tamamlandı');
      }
    } else {
      // Rotayı periyodik tazele (gemi ilerledikçe yol merkezlenir) + yoksa hesapla
      ship._autoRepath = (ship._autoRepath || 0) - dt;
      if (!autoPath || ship._autoRepath <= 0) { try { recomputeAutoPath(); } catch (_) {} ship._autoRepath = 1.6; }
      // Planlanan noktaları sırayla geç — köşe KESME (yaklaşınca ilerle)
      if (autoPath && autoPathIdx < autoPath.length) {
        while (autoPathIdx < autoPath.length &&
               Math.hypot(autoPath[autoPathIdx].x - ship.x, autoPath[autoPathIdx].z - ship.z) < 26) autoPathIdx++;
      }
      // Pure-pursuit: hızla ölçeklenen bir İLERİ BAKIŞ noktası seç (keskin köşede yalpalama/overshoot azalır)
      let tgt = (autoPath && autoPathIdx < autoPath.length) ? autoPath[autoPathIdx] : wpTgt;
      if (autoPath && autoPath.length > 1) {
        const Ls = clamp(16 + Math.abs(ship.v) * 2.4, 20, 95);
        let acc = 0, px = ship.x, pz = ship.z;
        for (let i = Math.max(1, autoPathIdx); i < autoPath.length; i++) {
          const nx = autoPath[i].x, nz = autoPath[i].z;
          const seg = Math.hypot(nx - px, nz - pz);
          if (acc + seg >= Ls && seg > 1e-3) { const tt = (Ls - acc) / seg; tgt = { x: px + (nx - px) * tt, z: pz + (nz - pz) * tt }; break; }
          acc += seg; px = nx; pz = nz; tgt = autoPath[i];
        }
      }
      const dxw = tgt.x - ship.x, dzw = tgt.z - ship.z;
      const dw = Math.hypot(dxw, dzw) || 1;
      const dirx = dxw / dw, dirz = dzw / dw;
      // ---- ADA KAÇINMA: TEĞETSEL sürüş (adaya toslamaz, etrafından döner) ----
      let ax = 0, az = 0, threat = 0, minGap = 1e9;
      const fwdx = Math.sin(ship.th), fwdz = Math.cos(ship.th);
      const beam = B * 0.5 + 2.0;
      for (const I of ISLANDS) {
        const rx = ship.x - I.x, rz = ship.z - I.z;
        const d = Math.hypot(rx, rz) || 1e-3;
        const shore = shoreAt(I, Math.atan2(rz, rx)) + beam;   // gerçek kıyı hattı + gemi kirişi
        const infl = shore + 155;
        if (d > infl) continue;
        // Final hedef (genelde liman) bu adanın kıyısındaysa kaçınma YAPMA → limana yaklaşabilsin
        if (Math.hypot(wpTgt.x - I.x, wpTgt.z - I.z) < shore + 24) continue;
        const gap = d - shore;                                  // kıyıya kalan mesafe
        if (gap < minGap) minGap = gap;
        const toIx = -rx / d, toIz = -rz / d;
        const ahead = fwdx * toIx + fwdz * toIz;               // 1 → ada tam önde
        const clip = segPointDist(I.x, I.z, ship.x, ship.z, tgt.x, tgt.z);
        const onWay = clip < shore + 26;                       // gemi→hedef doğrusu adayı kesiyor mu
        // Tehlike ağırlığı: yakınlık + önde olma + yolun üstünde olma
        let w = clamp(1 - gap / 155, 0, 1) * 0.6;
        if (ahead > 0.02) w = Math.max(w, clamp(1 - gap / (infl - shore), 0, 1) * (0.45 + 0.55 * ahead));
        if (onWay) w = Math.max(w, 0.25 + 0.5 * clamp(ahead, 0, 1));
        if (w <= 0.001) continue;
        // İki teğetten HEDEFE daha çok bakanı seç → ada etrafından dolaş
        const ox = rx / d, oz = rz / d;
        const t1x = -oz, t1z = ox, t2x = oz, t2z = -ox;
        const useT1 = (t1x * dirx + t1z * dirz) >= (t2x * dirx + t2z * dirz);
        let bx = useT1 ? t1x : t2x, bz = useT1 ? t1z : t2z;
        // Çok yakınsa dışa doğru da it (toslamayı engelle)
        const push = gap < 14 ? (14 - gap) / 14 : 0;
        bx += ox * push * 1.5; bz += oz * push * 1.5;
        const bl = Math.hypot(bx, bz) || 1;
        ax += (bx / bl) * w; az += (bz / bl) * w;
        if (w > threat) threat = w;
      }
      // Hedef yönü + güçlü kaçınma → istenen yön
      let vx = dirx + ax * 1.5, vz = dirz + az * 1.5;
      const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
      // PD dümen (yüksek kazanç + sönümleme → hızlı ve salınımsız dönüş)
      const desired = Math.atan2(vx, vz);
      let dd = desired - ship.th;
      dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      const yawRate = ship.yaw || 0;
      let steerCmd = dd * 2.8 - yawRate * 1.6;
      if (Math.abs(dd) < 0.04 && Math.abs(yawRate) < 0.05) steerCmd = 0;
      rt = clamp(steerCmd, -1.0, 1.0);                         // tam dümen (yüksek hızla döner)
      // ---- GAZ: DÜZDE TAM GAZ; sert dönüşte yarıçapı küçültmek için kıs (viraj yarıçapı = v / yaw) ----
      const absErr = Math.abs(dd);
      let wantThr = 1.0;
      if (absErr > 0.45) wantThr = clamp(1.0 - (absErr - 0.45) * 1.05, 0.45, 1.0);   // keskin viraj → hız kes (ama dönüş yetkisi korunur)
      if (minGap < 30 && threat > 0.5) wantThr = Math.min(wantThr, 0.6);              // ada çok yakın → güvenli gaz
      if (ship.thr < wantThr) ship.thr = Math.min(wantThr, ship.thr + dt * 1.3);
      else if (ship.thr > wantThr + 0.03) ship.thr = Math.max(wantThr, ship.thr - dt * 2.2);
    }
  }
  ship.rud += (rt-ship.rud)*Math.min(1,dt*2.5);
  // rüzgâr yalnızca GÖRSEL amaçlı kullanılır (yelken/bayrak/yatma). Hıza etkisi YOK.
  const ws = Math.max(cur.wind,0.5), wx = Math.cos(windAng)*ws, wz = Math.sin(windAng)*ws;
  if (!hold) {
    const lvT = clamp(upg.turbo | 0, 0, 3);
    if (boostT > 0) {
      boostT = Math.max(0, boostT - dt);      // turbo süresi
      if (boostT === 0) boostCd = BOOST_CD[lvT] || 0;   // bitince cooldown başlar
    } else if (boostCd > 0) boostCd = Math.max(0, boostCd - dt);
    // Gövde sağlığı düştükçe hız düşer; 0 olduğunda gemi tamamen durur.
    const hpMul = Math.pow(clamp(ship.hull / Math.max(1, ship.hullMax), 0, 1), 0.62);
    // Her yöne eşit hız; dalga/fırtına gemi hızını düşürür (dalgaya karşı daha çok).
    // GamePass "Nitro Turbo": turbo aktifken hız çarpanı 1.5 katına çıkar (tek çarpan → üst üste binmez)
    const boostMul = boostT > 0 ? GamePass.nitroBoost(BOOST_MUL) : 1;
    const headSea = Math.max(0, Math.cos(ship.th - windAng));
    const seaPenalty = clamp(waveAmp * 0.05 + cur.storm * 0.16, 0, 0.34) * (0.55 + 0.45 * headSea);
    const target = (ship.hull > 0) ? ship.thr*m.maxSpeed*speedMul()*hpMul*(1-0.07*waveAmp)*(1-seaPenalty)*boostMul*(sandbox ? sbSpeedMul : 1) : 0;
    if (ship.hull <= 0) ship.thr = m.minThr;
    const decelK = 0.55 + 0.32 * (upg.brake || 0);   // Fren yükseltmesi: yavaşlama/durma hızı artar
    ship.v += (target-ship.v)*(1-Math.exp(-dt*(Math.abs(target)>Math.abs(ship.v)?0.35*(m.accel||1):decelK)));   // m.accel: gemiye özel ivme çarpanı
    const yawT = ship.rud*m.turn*clamp(Math.abs(ship.v)/4,0,1)*(ship.v>=0?1:-1);
    ship.yaw += (yawT-ship.yaw)*Math.min(1,dt*1.6);
    ship.th += ship.yaw*dt;
    ship.x += Math.sin(ship.th)*ship.v*dt; ship.z += Math.cos(ship.th)*ship.v*dt;
    
    // ---- ADA ÇARPIŞMASI: gerçek kıyı hattı + baş/orta/kıç probe ----
    const halfBeam = B * 0.5 + 0.6;
    for (const I of ISLANDS) {
      // GENİŞ FAZ: gemi adanın en geniş çarpışma yarıçapının tümüyle dışındaysa
      // kıyı hattı (shoreAt ×3) ve iskele testi YAPILMAZ → kare başına CPU tasarrufu.
      const cdx = ship.x - I.x, cdz = ship.z - I.z;
      const ibr = I.broadR || (I.shoreMax ? I.shoreMax + 6 : I.R * 1.35);
      const broadR = ibr + halfBeam + L * 0.55 + 4;
      if (cdx * cdx + cdz * cdz > broadR * broadR) continue;
      let bestP = 0, bnx = 0, bnz = 0, inward = 0;
      for (const f of SHIP_PROBES) {
        const px = ship.x + Math.sin(ship.th) * L * f;
        const pz = ship.z + Math.cos(ship.th) * L * f;
        const dx = px - I.x, dz = pz - I.z, d = Math.hypot(dx, dz);
        if (d < 1e-3) continue;
        const shore = shoreAt(I, Math.atan2(dz, dx)) + halfBeam;
        if (d >= shore) continue;
        const p = shore - d;
        if (p > bestP) {
          bestP = p; bnx = dx / d; bnz = dz / d;
          inward = -(Math.sin(ship.th) * bnx + Math.cos(ship.th) * bnz) * ship.v;
        }
      }
      if (bestP > 0) {
        ship.x += bnx * bestP; ship.z += bnz * bestP;
        if (inward > 0) ship.v *= 0.55;             // teğetsel kayma: tam durma yok
        if (inward > 5.5 && ship.collT <= 0) {
          ship.collT = 1.1;
          ship.shake = Math.min(1, inward / 12);
          ship.hitStop = clamp(inward / 30, 0.04, 0.14);
          splash(ship.x, waveH(ship.x, ship.z, T), ship.z, 1.2);
          damageHull(Math.max(1, (inward - 4.5) * 0.9), 'collision');  // hız ↑ → hasar sınırsız artar (üst limit yok)
        }
      }
      // ---- İSKELE: güverte yarısı + gemi kirişi (yanlış L kullanımı düzeltildi) ----
      const P = I.pier;
      if (P) {
        const ex = P.bx - P.ax, ez = P.bz - P.az;
        const t2 = clamp(((ship.x - P.ax) * ex + (ship.z - P.az) * ez) / ((ex * ex + ez * ez) || 1), 0, 1);
        const px2 = P.ax + ex * t2, pz2 = P.az + ez * t2;
        const ddx = ship.x - px2, ddz = ship.z - pz2, dd2 = Math.hypot(ddx, ddz);
        const lim2 = 4.5 + B * 0.5 + 0.6;
        const dockGrace = I.dock ? Math.hypot(ship.x - I.dock.x, ship.z - I.dock.z) < I.dock.r : false;
        if (!dockGrace && dd2 < lim2 && dd2 > 0.001) {
          const nx2 = ddx / dd2, nz2 = ddz / dd2;
          ship.x = px2 + nx2 * (lim2 + 0.2); ship.z = pz2 + nz2 * (lim2 + 0.2);
          const radial2 = (Math.sin(ship.th) * nx2 + Math.cos(ship.th) * nz2) * ship.v;
          if (radial2 < 0) {
            const imp2 = -radial2;
            ship.v *= 0.55;
            if (imp2 > 5.5 && ship.collT <= 0) {
              ship.collT = 1.1;
              ship.shake = Math.min(1, imp2 / 12);
              ship.hitStop = clamp(imp2 / 30, 0.04, 0.14);
              splash(ship.x, waveH(ship.x, ship.z, T), ship.z, 1.0);
              damageHull(Math.max(1, (imp2 - 4.5) * 0.9), 'collision'); // hız ↑ → hasar sınırsız artar
            }
          }
        }
      }
    }
    // İŞÇİ GEMİLERİYLE ÇARPIŞMA: içlerinden geçilmez, çarpınca gövde hasarı alınır
    for (const w of workers) {
      const wdx = ship.x - w.x, wdz = ship.z - w.z;
      const wd = Math.hypot(wdx, wdz);
      const minD = B * 0.5 + 6.5;
      if (wd > 0.001 && wd < minD) {
        const nx = wdx / wd, nz = wdz / wd;
        ship.x = w.x + nx * minD;
        ship.z = w.z + nz * minD;
        const impact = -(Math.sin(ship.th) * nx + Math.cos(ship.th) * nz) * ship.v;
        if (impact > 4 && ship.collT <= 0) {
          ship.collT = 1.1;
          ship.shake = Math.min(1, impact / 12);
          ship.hitStop = clamp(impact / 30, 0.04, 0.14);
          splash(ship.x, waveH(ship.x, ship.z, T), ship.z, 1.0);
          damageHull(Math.max(1, (impact - 3) * 0.9), 'collision');   // hız ↑ → hasar sınırsız artar
          toastThrottle('workerhit', 1800, '💥 İşçi gemisine çarptın!');
        }
        ship.v *= 0.45;
      }
    }
  }
  // Kötü havada gövde hasarı (limanda yanaşıkken hasar alınmaz) — yavaş ve kademeli.
  // 15 knot ve altında seyreden gemiler fırtınada hasar ALMAZ (HUD'da kalıcı uyarı).
  const knotsNow = Math.abs(ship.v) * 1.944;
  const sailShip = sail && m.sails.length > 0;         // YELKENSİZ (motorlu) gemiler fırtınada hasar ALMAZ
  const stormShield = sailShip && GamePass.has('stormshield');   // GamePass: yalnız fırtına kaynaklı hasarı engeller
  if (started && !menuOpen && !harborOpen && knotsNow > 15 && sailShip && !stormShield) {
    const stormRate = cur.storm > 0.6 ? (cur.storm - 0.55) * 0.55 : (cur.rain > 0.75 ? 0.02 : 0);
    if (stormRate > 0) {
      ship.stormAcc += dt * stormRate;
      if (ship.stormAcc >= 1) { const dmg = ship.stormAcc; ship.stormAcc = 0; damageHull(dmg, 'storm'); }
    }
  } else if (knotsNow <= 15 || !sailShip || stormShield) ship.stormAcc = 0;
  // şamandıra / kaldırma
  const c = Math.cos(ship.th), s = Math.sin(ship.th);
  const hs = (lx,lz) => waveH(ship.x+lx*c+lz*s, ship.z-lx*s+lz*c, T);
  const hb = hs(0,L*0.38), hst = hs(0,-L*0.38), hp = hs(B*0.4,0), hsb = hs(-B*0.4,0), hc = hs(0,0);
  // Gövde hasarı arttıkça gemi suya biraz gömülür (görsel geri bildirim)
  const dmgSink = (1 - clamp(ship.hull / Math.max(1, ship.hullMax), 0, 1)) * 0.38;
  const ty = (hb+hst+hp+hsb+2*hc)/6 - 0.12 - dmgSink;
  const tp = -Math.atan2(hb-hst,L*0.76)*0.92 - clamp(ship.v*0.0018,0,0.04);
  let tr = Math.atan2(hp-hsb,B*0.8)*0.92;
  // yan rüzgâr yatması + dönüş yatması
  const wlx = wx*c - wz*s, wlz = wx*s + wz*c;
  if (sail) tr += -(wlx/ws)*m.heel*0.5*clamp(ship.thr*1.4,0.15,1)*clamp(0.3+Math.abs(ship.v)/8,0,1)*smooth(0.5,1.5,1.2)*clamp(ws/10,0.3,1.5);
  tr += ship.yaw*ship.v*0.014;
  /* GEMİ YATMA (ROLL) SINIRI — yüksek hız + keskin dönüşte gemi 360° atmasın.
     Hedef yatış ve gerçek yatış en fazla ±70° ile sınırlanır. */
  const MAX_HEEL = 70 * Math.PI / 180;
  tr = clamp(tr, -MAX_HEEL, MAX_HEEL);
  ship.vy += ((ty-ship.y)*30 - ship.vy*5.5)*dt; ship.y += ship.vy*dt;
  ship.vp += ((tp-ship.pitch)*16 - ship.vp*3.2)*dt; ship.pitch += ship.vp*dt;
  ship.vr += ((tr-ship.roll)*11 - ship.vr*2.4)*dt; ship.roll += ship.vr*dt;
  if (ship.roll > MAX_HEEL) { ship.roll = MAX_HEEL; if (ship.vr > 0) ship.vr = 0; }
  else if (ship.roll < -MAX_HEEL) { ship.roll = -MAX_HEEL; if (ship.vr < 0) ship.vr = 0; }
  m.group.position.set(ship.x,ship.y,ship.z);
  m.group.rotation.set(ship.pitch,ship.th,ship.roll,'YXZ');
  ship.hb = hb;
  // Yeni GLB filo: yelken/bayrak/dümen/çark/pervane düğümleri (DYN_*) burada animasyonlanır
  try { GLB.animateParts(m, dt, { v: ship.v, rud: ship.rud }); } catch (_) {}
  // yelken / bayrak animasyonu
  const mag = 0.1*clamp(0.5+ws/12,0.4,1.6);
  const sqf = clamp(wlz/ws,-1,1), fas = Math.tanh(wlx/ws*3);
  const trim = Math.sqrt(clamp(ship.thr,0,1));
  // Yelken/bayrak deformasyonu: ULTRA'da her kare (~60 Hz), diğerlerinde 30 Hz.
  const ultraAnim = (SETTINGS.atmoQuality === 'ultra');
  sailT += dt;
  const doSail = sailT >= (ultraAnim ? (1/90) : (1/30));
  if (doSail) { sailT = 0; sailN++; }
  const doNorm = doSail && (ultraAnim || (sailN % 3 === 0));
  for (const sl of (m.__extVisual ? [] : m.sails)) {
    const { us, vs, size, kind } = sl.userData, p = sl.geometry.attributes.position;
    if (doSail) {
      const amt = kind === 'sq' ? (0.2+0.8*sqf)*mag : fas*mag;
      for (let i = 0; i < p.count; i++) {
        const u = us[i], v = vs[i];
        const bulge = Math.sin(Math.PI*u)*(0.35+0.65*Math.sin(Math.PI*clamp(v,0,1)));
        p.setZ(i, amt*size*bulge + Math.sin(T*(5+ws*0.15)+u*9+v*7)*0.04*(0.5+ws*0.05)*size*0.2);
      }
      p.needsUpdate = true;
      if (doNorm) sl.geometry.computeVertexNormals();
    }
    if (!sl.userData.fixedScale) sl.scale.y = 0.12 + 0.88*trim;
  }
  const wang = Math.atan2(-wlz, wlx);
  for (const fl of (m.__extVisual ? [] : m.flags)) {
    // Bayrak vertex deformasyonu yelkenle aynı 30 Hz'de (doSail): görsel fark yok,
    // ancak her karede tampon (buffer) yüklemesi yapılması önlenir → CPU ↓.
    if (doSail) {
      const { base, w } = fl.userData, p = fl.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = base[i*3]; p.setZ(i, Math.sin(x*4 - T*(7+ws*0.3) + base[i*3+1]*2)*0.14*(x/w)*(0.6+ws*0.04)); }
      p.needsUpdate = true;
    }
    fl.rotation.y = wang;
  }
  if (m.radar) m.radar.rotation.y += dt*3;
  if (m.props) for (const p of m.props) {
    const w = dt*(3 + Math.abs(ship.v)*2);
    if (p.userData && p.userData.axisX) p.rotation.x += w;
    else if (p.userData && p.userData.axisY) p.rotation.y += w;
    else p.rotation.z += w;
  }
  // ses / kamera sarsıntısı
  ship.shake *= Math.exp(-dt*4);
}

/* ============================================================
   İZ, KÖPÜK, DUMAN
============================================================ */
let wakeAcc = 0, sprayAcc = 0, smokeAcc = 0, foamAcc = 0;
// loc() önceden ayrılmış çifti döndürür → spawn başına yeni dizi/closure tahsisi yok (GC ↓)
let _wkC = 1, _wkS = 0;
const _wkP = [0, 0];
function wakeLoc(lx, lz) { _wkP[0] = ship.x + lx*_wkC + lz*_wkS; _wkP[1] = ship.z - lx*_wkS + lz*_wkC; return _wkP; }
function updateWake(dt) {
  updateWakeTrail(dt);                              // dünya uzayında kalıcı gemi izi (damgalar)
  const m = ship.model, L = m.L, B = m.B, v = Math.abs(ship.v), c = Math.cos(ship.th), s = Math.sin(ship.th);
  _wkC = c; _wkS = s;
  const loc = wakeLoc;
  const vx = Math.sin(ship.th)*ship.v, vz = Math.cos(ship.th)*ship.v;
  // Hıza göre köpük yoğunluğu/boyutu (fikir #20): yavaşta ince, hızlıda geniş V iz
  const wf = clamp(v / 12, 0, 1.8);
  // V ŞEKLİNDE İZ: iki kol gövde yanlarından dışa doğru açılır, ortada kısa türbülans kalır.
  // (Parçacıklar suda kalır; gemi uzaklaştıkça kollar geriye doğru V oluşturur.)
  wakeAcc += dt*(1.6 + v*3.2)*GFX.wakeRate;   // düşük kalitede daha az iz parçacığı
  while (wakeAcc > 1) {
    wakeAcc--;
    for (const sd of [-1, 1]) {
      const [x,z] = loc(sd*B*0.42, -L*0.45);
      const lat = sd*(1.5 + v*0.20);
      wakePS.spawn(x+rnd(-0.25,0.25), 0, z+rnd(-0.25,0.25),
        vx*0.12 + c*lat, 0, vz*0.12 - s*lat,
        rnd(3.8,6)*(0.75+0.35*wf), 1.2+v*0.05, 3.6+v*0.26, 0.42+0.10*wf);
    }
    const [mx,mz] = loc(0, -L*0.48);
    wakePS.spawn(mx+rnd(-0.3,0.3), 0, mz+rnd(-0.3,0.3), vx*0.15, 0, vz*0.15,
      rnd(3,5)*(0.8+0.3*wf), 1.6+v*0.06, 4+v*0.28, 0.5+0.12*wf);
  }
  // Kıç köpüğü: yüksek hızda gemi arkasında geniş, kısa ömürlü köpük şeridi
  if (v > 3) {
    foamAcc += dt*(v*1.5)*GFX.wakeRate;
    while (foamAcc > 1) {
      foamAcc--;
      const [fx, fz] = loc(rnd(-1, 1) * B * 0.34, -L * 0.50);
      wakePS.spawn(fx, 0.02, fz, vx*0.10, 0, vz*0.10,
        rnd(2.2, 3.6), 1.0 + v*0.05, 3.4 + v*0.22, 0.30 + 0.10*wf);
    }
  }
  if (v > 1.5) {
    const rate = v*2.5; if (Math.random() < rate*dt) {
      for (const sd of [-1,1]) {
        const [x,z] = loc(sd*B*0.22, L*0.3);
        wakePS.spawn(x,0,z, vx*0.55 + c*sd*2.2, 0, vz*0.55 - s*sd*2.2, rnd(2.5,4), 1.2, 3.4, 0.55);
      }
    }
  }
  const slam = clamp((ship.hb - ship.y - 1.0),0,3);
  // DENİZDEN FIŞKIRMA: geminin baş tarafından yükselen beyaz su fışkırması (spray fanı)
  sprayAcc += dt*(Math.max(0,v-2.5)*(1.15+waveAmp*1.35) + slam*34*Math.min(v,10)/10)*GFX.wakeRate;
  while (sprayAcc > 1) {
    sprayAcc--;
    const sd = Math.random()<0.5?-1:1, [x,z] = loc(sd*B*0.40, L*0.42);
    const up = rnd(3.2, 6.8) * (0.75 + 0.35*Math.min(v,14)/14);
    sprayPS.spawn(x, ship.y+0.55, z,
      vx*0.7 + c*sd*rnd(1.6,3.8), up, vz*0.7 - s*sd*rnd(1.6,3.8),
      rnd(0.9,1.7), 0.4, 1.05, 0.85);
  }
  if (m.smoke) {
    smokeAcc += dt*(10 + v*0.8)*GFX.wakeRate;
    while (smokeAcc > 1) {
      smokeAcc--;
      const [x,z] = loc(m.smoke.x, m.smoke.z), wxv = Math.cos(windAng)*cur.wind*0.5, wzv = Math.sin(windAng)*cur.wind*0.5;
      smokePS.spawn(x,ship.y+m.smoke.y,z, vx*0.4+wxv+rnd(-0.4,0.4), rnd(2.5,4), vz*0.4+wzv+rnd(-0.4,0.4), rnd(4,6.5), 1.0, 7.5, 0.5);
    }
  }
}

/* ---- GÖVDE HASARI GÖRSELİ ----
   %50 altında: bacadan/güverteden sürekli duman,
   %25 altında: ek olarak kıvılcım (goldPS, additive) — tehlike hissi.
   Hasar yoksa sayaç sıfırlanır; sağlam gemide kare başına ek maliyet yoktur. */
let dmgAcc = 0, sparkAcc = 0;
function updateDamage(dt) {
  if (!ship.model) return;
  const hp = ship.hull / Math.max(1, ship.hullMax);
  const sev = hp > 0.5 ? 0 : (hp > 0.25 ? 1 : 2.2);
  if (!sev) { dmgAcc = 0; sparkAcc = 0; return; }
  const m = ship.model;
  const src = m.smoke || { x: 0, y: (m.dY || 1.6) * 0.8, z: 0 };   // baca varsa oradan, yoksa güverteden
  const c = Math.cos(ship.th), s = Math.sin(ship.th);
  const wx = ship.x + src.x * c + src.z * s, wz = ship.z - src.x * s + src.z * c;
  const windX = Math.cos(windAng) * cur.wind * 0.35, windZ = Math.sin(windAng) * cur.wind * 0.35;
  dmgAcc += dt * 9 * sev;
  while (dmgAcc >= 1) {
    dmgAcc--;
    smokePS.spawn(wx + rnd(-0.45,0.45), ship.y + src.y, wz + rnd(-0.45,0.45),
      windX + rnd(-0.4,0.4), rnd(1.4,3.0), windZ + rnd(-0.4,0.4),
      rnd(2.4,4.2), 0.55, 4.6, 0.4);
  }
  if (sev > 1.5) {
    sparkAcc += dt * 9;
    while (sparkAcc >= 1) {
      sparkAcc--;
      goldPS.spawn(wx + rnd(-0.3,0.3), ship.y + src.y * 0.6, wz + rnd(-0.3,0.3),
        rnd(-1.6,1.6), rnd(1.5,4.5), rnd(-1.6,1.6), rnd(0.45,0.9), 0.18, 0.4, 0.9);
    }
  }
}

/* ============================================================
   GÖRSELLİK: deniz canlıları (yunus/kaplumbağa/vatoz/uçan balık) ve
   liman martıları kaldırıldı — modelleri yalnız oltayla yakalanan
   türlerin envanter/önizleme görseli için kullanılır.
============================================================ */
/* ---- martı güncellemesi kaldırıldı ---- */
/* ---- deniz canlıları (kaplumbağa/vatoz/uçan balık) güncellemesi kaldırıldı ---- */
/* ---- liman martıları güncellemesi kaldırıldı ---- */
/* ---- ADA EFEKTLERİ: volkan dumanı + şelale köpüğü ----
   5 Hz'de, yalnızca GÖRÜNÜR ve gemiye 460 m'den yakın adalar için. */
let fxAcc = 0;
function updateIslandFx(dt) {
  fxAcc += dt;
  if (fxAcc < 0.2) return;
  const step = fxAcc; fxAcc = 0;
  for (const o of islandObjs) {
    if (!o.fx || !o.g.visible) continue;
    if (Math.hypot(o.x - ship.x, o.z - ship.z) > 460) continue;
    const v = o.fx.volcano;
    if (v && Math.random() < step * 7) {
      for (let i = 0; i < 2; i++)
        smokePS.spawn(v.x + rnd(-1.5,1.5), v.y, v.z + rnd(-1.5,1.5),
          Math.cos(windAng) * cur.wind * 0.5 + rnd(-0.6,0.6), rnd(2.5,4.5),
          Math.sin(windAng) * cur.wind * 0.5 + rnd(-0.6,0.6), rnd(5,8), 1.6, 9, 0.5);
    }
    const f = o.fx.fall;
    if (f && Math.random() < step * 10) {
      sprayPS.spawn(f.x + rnd(-1,1), f.y, f.z + rnd(-1,1),
        rnd(-1,1), rnd(1.4,3.2), rnd(-1,1), rnd(0.55,1.0), 0.28, 0.8, 0.6);
    }
  }
}
// Kazma başarıyla bitince sandığı envantere ekler (eski otomatik toplama mantığı)
function collectTreasure(tr, h) {
  if (tr.got) return;
  tr.got = true; tr.g.visible = false; CULL.hide(tr.g);
  if (!tr.map) score++;
  beep();
  for (let i = 0; i < 40; i++) { const a = rnd(0,6.28), sp = rnd(2,7); goldPS.spawn(tr.x,h+1,tr.z,Math.cos(a)*sp,rnd(3,9),Math.sin(a)*sp,rnd(0.8,1.6),0.5,1.4,1); }
  inv.push({ t:'treasure', name:'Hazine Sandığı', value: 0, q: tr.q || 0 });
  stats.treasure = (stats.treasure || 0) + 1;
  addSideXp(8 + (tr.q || 0) * 7);                             // XP kazandır (görev dışı: azaltıldı)
  if (hunt.on) hunt.got++;
  if (tr.map) {
    // X işareti görevini tamamla
    const i = mapMarks.findIndex(m => Math.hypot(m.x - tr.x, m.z - tr.z) < 8);
    if (i >= 0) mapMarks.splice(i, 1);
  }
  checkAchievements();
  toast('✨ Hazine bulundu! Envanterden sandığı açıp madenleri limanda sat');
  $('scoreTxt') && ($('scoreTxt').textContent = score + ' / ' + TOTAL_TREASURE);
  try { const ti = treasures.indexOf(tr); if (ti >= 0) MP.treasureTaken(ti); } catch (_) {}
  saveGame();
}

function updateTreasures(dt, t) {
  let left = 0;
  for (const tr of treasures) {
    if (tr.got) continue; left++;
    if (tr.cool > 0) tr.cool -= dt;                 // başarısız kazmadan sonra kısa bekleme
    const dd = Math.hypot(tr.x-ship.x, tr.z-ship.z);
    // Kazma tetiği görünürlükten BAĞIMSIZ çalışır: sandık kameranın arkasında
    // kalsa bile yaklaşınca mini oyun açılır.
    if (started && !menuOpen && dd < 8 + ship.model.L*0.2 && tr.cool <= 0 && !miniG && !digG && !cutscene && !castG.active) {
      startDig(tr);                                  // otomatik toplama yerine kürek mini oyunu
    }
    // Görünürlük CULL tarafından yönetilir (mesafe + frustum + kamera arkası).
    // Animasyon yalnızca kameranın gerçekten gördüğü sandıklar için hesaplanır.
    if (!tr.g.visible) continue;
    const h = waveH(tr.x,tr.z,t);
    tr.g.position.y = h + 0.3 + Math.sin(t*1.5+tr.ph)*0.12; tr.g.rotation.y += dt*0.5; tr.g.rotation.z = Math.sin(t+tr.ph)*0.08;
  }
  if (!left && treasures.length && !mpIsGuest()) {
    toast('🏆 Tüm hazineler toplandı! Yeni hazineler geliyor…');
    const keep = mapMarks.slice();
    treasures.forEach(t => CULL.drop(t.g)); treasures.length = 0;
    setTimeout(() => {
      if (mpIsGuest()) return;                 // MP misafirinde düzeni host belirler
      const gen = nextTreasureGen();
      treasureGen = gen;
      placeTreasures(gen);
      restoreMapMarks(keep);
      score = 0;
      const sc = $('scoreTxt'); if (sc) sc.textContent = '0 / ' + TOTAL_TREASURE;
      saveGame();
      if (mpIsJoined()) { try { MP.sendTreasureReset(gen); } catch (_) {} }
    }, 6000);
  }
}

/* ============================================================
   KAMERA
============================================================ */
let camOff = 0, camPitch = 0.3, camDist = 36, lastDrag = -10, camHead = ship.th, dragging = false, camMode = 0, dragX = 0, dragY = 0;
/* ---- 1. ŞAHIS KAMERA (FPS) ----
   Her geminin DÜMEN/KÖPRÜ noktası: x/z = gemi yerel konumu (m),
   e = güverte üstü göz yüksekliği (m). Kamera tam bu noktada durur.
   Sıra `builders` ile aynıdır (buildGalleon → buildFrigate). */
const HELM_POINTS = [
  { x: 1.0, z:-5.40, e:3.70 },   // Korsan Kalyonu — kıç kasara üstü (ana direk yanı)
  { x: 0.8, z:-3.50, e:1.55 },   // Yelkenli Yat — kıç kokpit (bumba yanı)
  {     x: 0, z:-4.20, e:4.65 },   // Yük Gemisi — köprü önü
  {     x: 0, z:-0.10, e:3.70 },   // Römorkör — üst köprü
  {     x: 0, z:-1.20, e:1.70 },   // Katamaran — kıç dümen
  {     x: 0, z:-3.60, e:4.20 },   // Lüks Yat — üst dümen (flybridge)
  {     x: 0, z:-1.00, e:1.70 },   // Balıkçı Teknesi — kamara önü
  {     x: 0, z: 4.05, e:3.40 },   // Buharlı Vapur — köprü
  {     x: 0, z:-0.90, e:1.55 },   // Yarış Teknesi — dümen
  { x: 1.1, z:-8.00, e:3.95 },   // Yelkenli Firkateyn — kıç kasara üstü
  // ---- yeni gemiler (10-19) ----
  { x: 0, z: 0.40, e:1.75 },     // Hücumbot — köprü önü
  { x: 0, z: 0.30, e:1.75 },     // Sürat Katamaranı — kokpit
  { x: 0, z:-7.60, e:3.90 },     // Konteyner Gemisi — kıç köprü
  { x: 0, z:-7.80, e:3.80 },     // Petrol Tankeri — kıç köprü
  { x: 0, z: 3.60, e:4.60 },     // Yolcu Feribotu — üst köprü
  { x: 0, z: 2.60, e:2.50 },     // Trol Teknesi — yüksek köprü
  { x: 0, z:-4.60, e:1.80 },     // Ahşap Gulet — kıç güverte
  { x: 0, z: 0.20, e:1.75 },     // Trimaran — kokpit
  { x: 0, z:-1.40, e:4.00 },     // Savaş Firkateyni — üst köprü
  { x: 0, z:-1.00, e:4.40 }      // Mega Yat — en üst köprü
];
function helmPoint(idx, model) {
  return HELM_POINTS[idx] || { x: 0, z: -model.L * 0.30, e: 1.7 };
}
// FPS bakış açısı (gemi yönüne göre sapma) + imleç kilidi
let fpsYaw = 0, fpsPitch = -0.05, fpsLockedEver = false;
function setCamMode(mode) {
  camMode = mode ? 1 : 0;
  if (camMode === 1) {
    fpsYaw = 0; fpsPitch = -0.05; fpsLockedEver = false;
    document.body.classList.add('fps-mode');
    // İmleç ekranın ortasında kilitlenir (FPS nişanı) — tuval bir kullanıcı
    // hareketiyle (C tuşu) tıklandığı için tarayıcı kilidi kabul eder.
    try {
      const p = cv && cv.requestPointerLock && cv.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (_) {}
  } else {
    document.body.classList.remove('fps-mode');
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {}
  }
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === cv;
  if (locked) fpsLockedEver = true;
  // ESC ile kilit bırakıldıysa (Chrome ESC tuşunu sayfaya iletmez) 3. şahsa dön
  if (!locked && camMode === 1 && fpsLockedEver) { fpsLockedEver = false; setCamMode(0); }
});
let cv = renderer.domElement;
function endDrag() { dragging = false; }
// Renderer yeniden kurulduğunda (antialias/pixel-ratio) tuval olayları yeniden bağlanır.
function bindCanvas(canvas) {
  cv = canvas;
  cv.style.touchAction = 'none';   // mobilde sürükleme sırasında sayfa kaymasın/zoom olmasın
  // WebGL bağlam kaybı (GPU sürücü sıfırlaması / uzun sekme arka planı): varsayılan
  // davranışı engelle; bağlam geri gelince post-processing zincirini yeniden bağla.
  cv.addEventListener('webglcontextlost', e => { try { e.preventDefault(); } catch (_) {} }, false);
  cv.addEventListener('webglcontextrestored', () => { try { rebuildAtmosphere(); applySettings(); } catch (_) {} }, false);
  // Tarayıcının sağ tık menüsünü kapat (sağ tık da kamera döndürmek için kullanılıyor)
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    if (camMode === 1) {
      // FPS modunda tıklama imleci yeniden ortaya kilitler (kilidi kaybettiysek)
      if (document.pointerLockElement !== cv) {
        try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
      }
      e.preventDefault(); return;
    }
    if (e.pointerType !== 'touch' && e.button !== 0 && e.button !== 2) return;   // sol/sağ tuş veya dokunma
    dragging = true; lastDrag = T; dragX = e.clientX; dragY = e.clientY; e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  });
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('lostpointercapture', endDrag);
  cv.addEventListener('pointermove', e => {
    // FPS: imleç kilitliyken fare hareketi doğrudan bakışı döndürür
    if (camMode === 1 && document.pointerLockElement === cv) {
      const sens = SETTINGS.sens || 1;
      fpsYaw -= e.movementX * 0.0022 * sens;
      fpsPitch = clamp(fpsPitch - e.movementY * 0.0022 * sens * (SETTINGS.invY ? -1 : 1), -1.25, 1.25);
      return;
    }
    if (!dragging) return;
    if (e.pointerType !== 'touch' && (e.buttons & 3) === 0) { dragging = false; return; }   // tuş bırakıldıysa takılı kalmasın
    lastDrag = T;
    const sens = SETTINGS.sens || 1;
    // Dokunmatikte movementX/Y çoğu tarayıcıda 0 gelir → istemci farkı kullan
    const dx = (e.pointerType === 'touch') ? (e.clientX - dragX) : e.movementX;
    const dy = (e.pointerType === 'touch') ? (e.clientY - dragY) : e.movementY;
    dragX = e.clientX; dragY = e.clientY;
    camOff -= dx * 0.006 * sens;
    camPitch = clamp(camPitch + dy * 0.004 * sens * (SETTINGS.invY ? -1 : 1), -0.16, 1.4);
  });
  cv.addEventListener('wheel', e => {
    if (camMode === 1) return;                       // FPS'te zoom yok (görüş açısı sabit)
    camDist = clamp(camDist*(1+e.deltaY*0.001), 14, 110); e.preventDefault();
  }, { passive:false });
}
bindCanvas(cv);
addEventListener('blur', endDrag);
const camTarget = new THREE.Vector3();
function updateCamera(dt) {
  if (camMode === 1) {   // gemi DÜMENİNDE birinci şahıs kamera (FPS görüşü)
    const m = ship.model, dY = m.dY || 1;
    const hp = helmPoint(ship.idx, m);
    const s = Math.sin(ship.th), c = Math.cos(ship.th);
    // Gemiye göre güvenli göz yüksekliği: büyük gemide daha yüksek + hafif öne
    // (bazı gemilerde kamera kabin içine giriyordu → yükseltildi ve öne alındı)
    const eyeBoost = 0.42 + Math.max(0, m.L * 0.012);
    const fz2 = hp.z + Math.max(0, m.L * 0.04);
    const px = ship.x + hp.x * c + fz2 * s;
    const pz = ship.z - hp.x * s + fz2 * c;
    const foot = Math.max(ship.y + dY + hp.e + eyeBoost, waveH(px, pz, T) + 1.9);
    // dalga/çarpma sarsıntısı kameraya az miktarda yansır
    const sh = ship.shake * 0.35 + cur.storm * 0.02;
    const py = foot + rnd(-sh, sh) * 0.35;
    camera.position.set(px + rnd(-sh, sh) * 0.25, py, pz + rnd(-sh, sh) * 0.25);
    const yaw = ship.th + fpsYaw;
    const pitch = fpsPitch;
    camTarget.set(px + Math.sin(yaw) * Math.cos(pitch) * 30,
                  py + Math.sin(pitch) * 30,
                  pz + Math.cos(yaw) * Math.cos(pitch) * 30);
    camera.lookAt(camTarget);
    const fov = 78;                                  // FPS görüş açısı
    if (Math.abs(camera.fov-fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); onFov(); }
    return;
  }
  if (SETTINGS.autoCam !== false && T - lastDrag > 2.5 && !dragging) camOff *= Math.exp(-dt*0.8);
  let dh = ship.th - camHead; dh = Math.atan2(Math.sin(dh),Math.cos(dh)); camHead += dh*(1-Math.exp(-dt*2.5));
  const ang = camHead + Math.PI + camOff;
  const sc = ship.model.L/17, dist = camDist*(0.55+0.45*sc);
  camTarget.set(ship.x + Math.sin(ship.th)*6*sc, ship.y + 3.2*sc + 1, ship.z + Math.cos(ship.th)*6*sc);
  const cx = ship.x + Math.sin(ang)*Math.cos(camPitch)*dist, cz = ship.z + Math.cos(ang)*Math.cos(camPitch)*dist;
  let cy = ship.y + 2 + Math.sin(camPitch)*dist;
  cy = Math.max(cy, waveH(cx,cz,T) + 1.5);     // kamera su yüzeyinin altına inmez
  const sh = ship.shake*0.8 + (cur.storm*0.08);
  camera.position.set(cx + rnd(-sh,sh)*0.5, cy + rnd(-sh,sh)*0.5, cz + rnd(-sh,sh)*0.5);
  camera.lookAt(camTarget);
  // Dönel sarsıntı: çarpma/fırtına anında kamera hafifçe yatar (konum sarsıntısına ek)
  if (sh > 0.002) { camera.rotation.z += rnd(-sh, sh) * 0.055; camera.rotation.x += rnd(-sh, sh) * 0.03; }
  const fov = 58 + Math.min(Math.abs(ship.v),20)*0.35;
  if (Math.abs(camera.fov-fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); onFov(); }
}
/* menü kamerası — ESC sinematik sekansı + liman/mini oyunlarda yumuşak orbit */
const _fwd = new THREE.Vector3(), _rgt = new THREE.Vector3(), _tgt = new THREE.Vector3();

/* ---- Modal kamera geçiş köprüsü (oyun ↔ menü sinematiği) ----
   updateCamera/updateMenuCamera hedef pozu yazar; bu köprü geçiş süresince
   mevcut pozdan hedef poza yumuşak (smootherstep) harman uygular → ani sıçrama yok.
   ESC'ye hızlı basıp çekmek kamerayı kilitlemez: her geçiş anlık pozdan başlar. */
const CAMBLEND = { t: 0, dur: 0, active: false, fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), fromFov: 60 };
const _cbPos = new THREE.Vector3(), _cbQuat = new THREE.Quaternion();
function startCamBlend(dur) {
  try {
    CAMBLEND.fromPos.copy(camera.position);
    CAMBLEND.fromQuat.copy(camera.quaternion);
    CAMBLEND.fromFov = camera.fov;
    CAMBLEND.t = 0; CAMBLEND.dur = Math.max(0.001, dur); CAMBLEND.active = true;
  } catch (_) {}
}
function _applyCamBlend(dt) {
  CAMBLEND.t += dt;
  const r = clamp(CAMBLEND.t / CAMBLEND.dur, 0, 1);
  const k = r * r * (3 - 2 * r);                 // smootherstep (ease in/out)
  _cbPos.copy(camera.position); _cbQuat.copy(camera.quaternion); const tf = camera.fov;
  camera.position.lerpVectors(CAMBLEND.fromPos, _cbPos, k);
  camera.quaternion.copy(CAMBLEND.fromQuat).slerp(_cbQuat, k);
  camera.fov = lerp(CAMBLEND.fromFov, tf, k);
  camera.updateProjectionMatrix();
  if (CAMBLEND.t >= CAMBLEND.dur) CAMBLEND.active = false;
}

function updateMenuCamera(dt) {
  // ANA MENÜ (oyun başlamamış / duraklatılmış): sabit "hero" kadraj.
  // Gemi kadrajın SAĞINDA, tamamı görünür; letterbox yok → tam ekran manzara.
  const heroMenu = menuOpen && !harborOpen && !miniG && !digG && !sharkG &&
                   !cutscene && !krakenActive && !castG.active && !started;
  if (heroMenu) {
    updateHeroMenuCamera(dt);
  }
  // ESC menüsünde kamera gemi etrafında yumuşak 360° orbit yapar (sinematik yönetmen kaldırıldı).
  // Kraken sırasında da aynı sade orbit kullanılır (model önizlemede üstte gösterilir).
  else updateOrbitMenuCamera(dt);
  // önizleme kamerası — menüde ve limanda model otomatik döner (elle kontrol yok)
  if (previewSpin && previewFit) {
    if (harborOpen) {
      const step = Math.max(0.001, dt);
      // yumuşak giriş: model kayarak/büyüyerek gelir
      previewIn = Math.min(1, previewIn + step * 3.4);
      const ease = 1 - Math.pow(1 - previewIn, 3);
      // LİMAN VİTRİNİ: model her zaman kendi ekseninde OTOMATİK döner (elle müdahale yok)
      previewDrag.rotY += step * 0.5;
      previewDrag.rotX = clamp(previewDrag.rotX, -0.85, 0.85);
      previewSpin.rotation.y = previewDrag.rotY;
      previewSpin.rotation.x = previewDrag.rotX;
      previewSpin.scale.setScalar(0.8 + 0.2 * ease);
      const dd = (previewFit.d * previewFitK) / clamp(previewDrag.zoom, 0.55, 2.4);
      previewCam.position.set(dd * 0.44, dd * 0.30, dd * 0.86 - (1 - ease) * dd * 0.05);
      _tgt.set(0, 0, 0);
      // modeli 3D sahne alanının (üst bölge) tam ortasına yerleştir
      const area = $('harbor3d');
      if (area) {
        const r = area.getBoundingClientRect();
        const cy = (r.top + r.bottom) / 2;
        const frac = (innerHeight / 2 - cy) / Math.max(1, innerHeight);   // + ise model yukarı
        const halfH = Math.tan(previewCam.fov * Math.PI / 360) * dd;
        _tgt.y -= frac * 2 * halfH;
      }
      previewCam.lookAt(_tgt);
    } else {
      previewSpin.rotation.x = 0;
      previewSpin.rotation.y = T * 0.9;
      // yumuşak giriş: büyüyerek gel (easeOutBack → hafif taşma)
      previewIn = Math.min(1, previewIn + Math.max(0.001, dt) * 3.6);
      const _p = previewIn, _c1 = 1.70158, _c3 = _c1 + 1;
      const _eb = 1 + _c3 * Math.pow(_p - 1, 3) + _c1 * Math.pow(_p - 1, 2);
      previewSpin.scale.setScalar(0.72 + 0.28 * _eb);
      previewSpin.position.x = (1 - _eb) * (previewFit.d * 0.12);   // sağdan kayarak gel
      previewSpin.position.y = 0;
      const dd = previewFit.d;
      previewCam.position.set(dd*0.5, dd*0.3, dd*0.8);
      _tgt.set(0, 0, 0);
      if (menuOpen && !cutscene) {   // menüde: sol paneli kapatmamak için modeli sağa kaydır (sandık cutscene'i ORTADA kalsın)
        _fwd.copy(_tgt).sub(previewCam.position).normalize();
        _rgt.crossVectors(_fwd, previewCam.up).normalize();
        _tgt.addScaledVector(_rgt, -dd*0.3);
      }                 // minigame / cutscene: tam ortada
      if (krakenActive) _tgt.y = -dd * 0.13;   // Kraken: modeli ekranın ÜST kısmına taşı (minigame altta)
      previewCam.lookAt(_tgt);
    }
  }
  // ÖNİZLEME ÇIKIŞ animasyonu: küçülerek yukarı süzülür, sonra temizlenir
  if (previewExiting) {
    previewExitT += Math.max(0.001, dt);
    const _k = Math.min(1, previewExitT / 0.30);
    const _e = (_k < 0.5) ? 4 * _k * _k * _k : 1 - Math.pow(-2 * _k + 2, 3) / 2; // easeInOutCubic
    if (previewSpin) {
      previewSpin.scale.setScalar(Math.max(0.001, 1 - _e));   // zıplama yok: düzgün küçülme
      previewSpin.position.y = 0;
    }
    if (_k >= 1) { previewExiting = false; _clearPreviewNow(); }
  }
}
/* liman / mini oyunlarda sade, yumuşak orbit (önceki davranış birebir korunur) */
function updateOrbitMenuCamera(dt) {
  const m = ship.model;
  const d = m.L * 2.0, ang = T * 0.1 + 0.7;
  const cx = ship.x + Math.sin(ang) * d, cz = ship.z + Math.cos(ang) * d;
  const cy = Math.max(ship.y + m.L * 0.30, waveH(cx, cz, T) + 1.6);
  camera.position.set(cx, cy, cz);
  _tgt.set(ship.x, ship.y + 2.2, ship.z);
  _fwd.copy(_tgt).sub(camera.position).normalize();
  _rgt.crossVectors(_fwd, camera.up).normalize();
  _tgt.addScaledVector(_rgt, -m.L * 0.35); // görüş merkezini sola kaydır → gemi sağda görünür
  camera.lookAt(_tgt);
  const fov = 50;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); onFov(); }
}

/* ---- ANA MENÜ HERO KAMERASI ----
   Gemiye göre SABİT, sinematik bir 3/4 açı; yavaş sürüklenme, hafif el
   kamerası ve fare paralaksı ile canlı hisseder. Gemi kadrajın SAĞINDA
   kalır ve tamamı görünür. Yalnızca ana menüde çalışır; oyun kamerasına
   ve mevcut sinematik sisteme dokunmaz. */
const _heroF = new THREE.Vector3(), _heroR = new THREE.Vector3(), _heroT = new THREE.Vector3();
let mmParX = 0, mmParY = 0, mmParTX = 0, mmParTY = 0;
addEventListener('pointermove', e => {
  if (!menuOpen || started) return;
  mmParTX = clamp((e.clientX / Math.max(1, innerWidth)) * 2 - 1, -1, 1);
  mmParTY = clamp((e.clientY / Math.max(1, innerHeight)) * 2 - 1, -1, 1);
}, { passive: true });

function updateHeroMenuCamera(dt) {
  const m = ship.model;
  if (!m) { updateOrbitMenuCamera(dt); return; }
  const L = m.L || 20, dY = m.dY || 1;
  // fare paralaksı — çok yumuşak (atmosferi bozmaz, menü hissi verir)
  mmParX += (mmParTX - mmParX) * (1 - Math.exp(-dt * 1.8));
  mmParY += (mmParTY - mmParY) * (1 - Math.exp(-dt * 1.8));
  // yavaş açı sürüklenmesi + mesafe nefesi → statik görüntü hissi yok
  const ang = 0.88 + Math.sin(T * 0.031) * 0.085;
  const dist = Math.max(L * 1.74, 15) * (1 + Math.sin(T * 0.058) * 0.014);
  const ax = Math.cos(ang) * dist + mmParX * L * 0.02;     // sancak (+x)
  const az = Math.sin(ang) * dist;                          // pruva (+z)
  const sth = Math.sin(ship.th), cth = Math.cos(ship.th);
  const camX = ship.x + cth * ax + sth * az;
  const camZ = ship.z - sth * ax + cth * az;
  let camY = ship.y + dY + L * 0.40 - mmParY * L * 0.018 + Math.sin(T * 0.145) * L * 0.016;
  camY = Math.max(camY, waveH(camX, camZ, T) + 1.7);
  camera.position.set(camX, camY, camZ);
  // bakış: gövde ortası + direk yüksekliğinin bir kısmı → tüm gemi kadrajda
  const lx = ship.x, lz = ship.z;
  const ly = ship.y + dY * 0.62 + L * 0.12;
  // gemiyi ekranın SAĞINA yerleştir: bakış noktasını kamera sağına kaydır
  _heroF.set(lx - camX, ly - camY, lz - camZ).normalize();
  _heroR.crossVectors(_heroF, camera.up).normalize();
  const asp = innerWidth / Math.max(1, innerHeight);
  const shift = dist * (0.165 + clamp((asp - 1.6) * 0.035, 0, 0.05));
  _heroT.set(lx, ly, lz).addScaledVector(_heroR, -shift);
  camera.lookAt(_heroT);
  // hafif sinematik FOV — sabit, sarsıntısız
  const fov = 40;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); onFov(); }
  // menü dolgu ışığı kameranın omzundan gemiye (gövde/yelken okunur kalır)
  if (menuFill) {
    menuFill.position.set(camX + (camX - ship.x) * 0.12, camY + L * 0.55, camZ + (camZ - ship.z) * 0.12);
    menuFill.target.position.set(ship.x, ship.y + dY * 0.7, ship.z);
    menuFill.target.updateMatrixWorld();
  }
}

function onFov() { ptScale.value = renderer.domElement.height / (2*Math.tan(camera.fov*Math.PI/360)); }

/* ============================================================
   HUD ÇİZİMLERİ
============================================================ */
const mini = $('minimap').getContext('2d');
// Harita için ada kıyı poligonu (gerçek düzensiz kıyı çizgisi)
function islandMapPath(c, cx, cy, I, scale, mult, N) {
  N = N || 48;
  c.beginPath();
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2;
    const rr = (I.shore ? shoreAt(I, a) : I.R) * scale * mult;
    const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
    if (i) c.lineTo(px, py); else c.moveTo(px, py);
  }
  c.closePath();
}
function drawMini() {
  const c = mini, W = 150, k = W/6200; c.clearRect(0,0,W,W);
  c.save(); c.beginPath(); c.arc(W/2,W/2,W/2,0,7); c.clip(); c.fillStyle = '#0b2b47'; c.fillRect(0,0,W,W);
  // Sadeleştirilmiş minimap: YALNIZ adalar + balık sürüleri (+ oyuncu oku).
  // Liman/hazine/X işareti/işçi ve diğer işaretler burada GÖSTERİLMEZ → büyük harita gerekir.
  for (const I of ISLANDS) {
    const x = W/2+(I.x-ship.x)*k, y = W/2+(I.z-ship.z)*k, bio = I.biome || BIOMES[0];
    if (Math.hypot(x-W/2, y-W/2) > W/2 + (I.shoreMax||I.R)*k + 6) continue;
    // Gerçek kıyı poligonu: kum halkası + biyom içi
    islandMapPath(c, x, y, I, k, 1.06, 36); c.fillStyle = 'rgba(230,214,166,.9)'; c.fill();
    islandMapPath(c, x, y, I, k, 0.80, 36); c.fillStyle = bio.col; c.fill();
  }
  // balık sürüleri
  for (const sc of schools) {
    const x = W/2+(sc.ax-ship.x)*k, y = W/2+(sc.az-ship.z)*k, r = Math.max(3.5, sc.rad*k);
    if (Math.hypot(x-W/2, y-W/2) > W/2 + r + 4) continue;
    c.beginPath(); c.arc(x,y,r,0,7); c.fillStyle = 'rgba(60,230,255,.16)'; c.fill();
    c.beginPath(); c.arc(x,y,r,0,7); c.strokeStyle = 'rgba(60,230,255,.8)'; c.lineWidth = 1.2; c.stroke();
    c.beginPath(); c.arc(x,y,2.2,0,7); c.fillStyle = '#3ce6ff'; c.fill();
  }
  // MP: diğer kaptanlar (renkli nokta)
  try {
    const ps = MP.mapPeers ? MP.mapPeers() : [];
    for (const p of ps) {
      const x = W/2 + (p.x - ship.x) * k, y = W/2 + (p.z - ship.z) * k;
      if (Math.hypot(x - W/2, y - W/2) > W/2 - 3) continue;
      c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fillStyle = p.color; c.fill();
      c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke();
    }
  } catch (_) {}
  // hedef/rota noktaları (haritada seçilen waypoint'ler) — minimap'te
  for (let wi = 0; wi < mapWaypoints.length; wi++) {
    const wp = mapWaypoints[wi];
    const x = W/2 + (wp.x - ship.x) * k, y = W/2 + (wp.z - ship.z) * k;
    if (Math.hypot(x - W/2, y - W/2) >= W/2 - 6) continue;
    if (wi === 0) {                                  // sıradaki hedef: gemi→hedef çizgisi + baklava
      c.strokeStyle = 'rgba(255,180,80,.9)'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(W/2, W/2); c.lineTo(x, y); c.stroke();
      c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x + 4, y); c.lineTo(x, y + 4); c.lineTo(x - 4, y); c.closePath();
      c.fillStyle = '#ffb45c'; c.fill();
    } else {                                          // sonraki hedefler: küçük nokta
      c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fillStyle = 'rgba(255,180,92,.9)'; c.fill();
    }
  }
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(W/2,W/2,W/2-1,0,7); c.stroke();
  c.save(); c.translate(W/2,W/2); c.rotate(Math.atan2(Math.sin(ship.th),-Math.cos(ship.th))); c.beginPath(); c.moveTo(0,-8); c.lineTo(5,6); c.lineTo(0,3); c.lineTo(-5,6); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.restore();
  // pusula: N işareti + kadran çentikleri
  c.save();
  c.strokeStyle = 'rgba(255,255,255,.32)'; c.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, r0 = W / 2 - 4, r1 = W / 2 - 1;
    c.beginPath(); c.moveTo(W/2 + Math.sin(a) * r0, W/2 - Math.cos(a) * r0);
    c.lineTo(W/2 + Math.sin(a) * r1, W/2 - Math.cos(a) * r1); c.stroke();
  }
  c.fillStyle = 'rgba(255,255,255,.9)'; c.font = 'bold 11px Manrope, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', W/2, 11);
  c.restore();
}
let hudT = 0, hudSlowT = 0, hudTick = 0;
let lastFishCount = -1;
let lastRegionIdx = -1;
let lastInvLen = -1;
/* HUD eleman referansları + son yazılan değerler: $() her karede çağrılmaz,
   aynı değer DOM'a tekrar yazılmaz (layout/paint maliyeti ↓). */
const HUD_EL = {}, HUD_VAL = {};
const hudEl = id => (HUD_EL[id] || (HUD_EL[id] = $(id)));
function hudText(id, v) {
  if (HUD_VAL[id] === v) return;
  HUD_VAL[id] = v;
  const el = hudEl(id); if (el) el.textContent = v;
}
function hudCss(id, prop, v) {
  const k = id + '.' + prop;
  if (HUD_VAL[k] === v) return;
  HUD_VAL[k] = v;
  const el = hudEl(id); if (el) el.style[prop] = v;
}
/* Menü açılırken bayat «yanaş» istemi kalmasın (menüde HUD güncellenmez). */
function hudHideDockPrompt() {
  const dp = hudEl('dockPrompt');
  if (dp) { dp.classList.remove('show'); dp.innerHTML = ''; }
  HUD_VAL.dock = '';
}
/* ---- FPS SAYACI ---- */
const fpsSamples = [];
let fpsAcc = 0, fpsFrames = 0, fpsShownT = 0;
function updateFPS(dt) {
  fpsFrames++; fpsAcc += dt; fpsShownT += dt;
  if (fpsShownT < 0.25) return;              // saniyede 4 kez güncelle
  fpsShownT = 0;
  const avg = fpsAcc > 0 ? fpsFrames / fpsAcc : 0;
  fpsAcc = 0; fpsFrames = 0;
  fpsSamples.push(avg); if (fpsSamples.length > 8) fpsSamples.shift();
  let sum = 0; for (let i = 0; i < fpsSamples.length; i++) sum += fpsSamples[i];
  const fps = sum / fpsSamples.length;
  const t = $('fpsTxt'), ms = $('fpsMs');
  if (t) { t.textContent = fps.toFixed(0); t.style.color = fps >= 50 ? '#7ef0b0' : fps >= 30 ? '#ffd24a' : '#ff6b6b'; }
  if (ms) ms.textContent = (fps > 0 ? '(' + (1000 / fps).toFixed(1) + ' ms)' : '') +
    ' · çizilen ' + CULL.visibleCount + '/' + CULL.count;   // culling: görünür / kayıtlı nesne
}
const regionsSeen = new Set();
function updateStormWarn() {
  const el = $('stormWarn'), tx = $('stormTxt');
  if (!el) return;
  const kn = Math.abs(ship.v) * 1.944;
  // Uyarı YALNIZCA yelkenli gemilerde gösterilir: fırtına hasarı da (updateShip)
  // yalnız `kind === 'sail'` ve yelkeni olan gemilere uygulanır. Motorlu gemide
  // bu bilgi yanıltıcıydı → hiç çıkmıyor.
  const m = ship.model;
  const sailShip = !!(m && m.kind === 'sail' && m.sails && m.sails.length > 0);
  const stormy = started && !menuOpen && sailShip && cur.storm > 0.6;
  const show = stormy;
  if ((el.style.display === 'block') !== show) el.style.display = show ? 'block' : 'none';
  document.body.classList.toggle('storm-on', show);
  if (!show || !tx) return;
  const shielded = sailShip && GamePass.has('stormshield');   // GamePass "Fırtına Koruması"
  if (shielded) {
    el.classList.add('safe');
    tx.textContent = '🛡️ Fırtına Koruması: hasar almıyorsun';
  } else if (kn <= 15) {
    el.classList.add('safe');
    tx.textContent = '⛈️ Fırtına · 15 knot altı: hasar almıyorsun';
  } else {
    el.classList.remove('safe');
    tx.textContent = '⛈️ Fırtına · 15 knot üstü: gövde hasarı riski!';
  }
}
function updateHUD(dt) {
  // NOT: turnuva bot kaptanları artık ana döngüde (updateTourneyBots) ilerler —
  // böylece Liderlik sekmesi açıkken (menüde) de balık tutmaya devam ederler.
  // HUD SIKLIĞI: 20 Hz (düşükte 10 Hz). Önceden her karede (60 Hz) iki canvas yeniden
  // çiziliyor ve ~12 DOM yazımı yapılıyordu → CPU'nun en büyük kalemiydi.
  const hz = GFX.low ? 10 : 20;
  hudT += dt;
  if (hudT < 1/hz) return;
  hudT = 0; hudTick++;
  const _wpA = autopilot ? waypointTarget() : null;
  if (_wpA) {
    const _d = Math.hypot(_wpA.x - ship.x, _wpA.z - ship.z);
    hudText('ahDist', _d > 999 ? (_d / 1000).toFixed(1) + ' km' : Math.round(_d) + ' m');
  }
  hudText('speedTxt', Math.abs(ship.v*1.944).toFixed(1));
  const bearing = Math.atan2(Math.sin(ship.th),-Math.cos(ship.th));
  hudText('hdgTxt', String(Math.round(((bearing*180/Math.PI)%360+360)%360)).padStart(3,'0') + '°');
  const th = (ship.thr - ship.model.minThr)/(1 - ship.model.minThr);
  hudCss('thrFill', 'width', (th*100).toFixed(0) + '%');
  // GamePass "Hazine Sıfırlama": sahip olunca hız göstergesinin ÜZERİNDE düğme görünür
  {
    const trb = hudEl('treasureResetBtn');
    if (trb) {
      const showBtn = GamePass.has('treasurereset') && started && !menuOpen && !harborOpen;
      const want = showBtn ? '' : 'none';
      if (trb.style.display !== want) trb.style.display = want;
    }
  }
  // TURBO göstergesi: yükseltme yoksa satır gizli. Saniye yazısı YOK — bar ile:
  // altın = aktif, kırmızı = cooldown doluyor, yeşil = hazır.
  {
    const bRow = hudEl('boostRow');
    const lv = clamp(upg.turbo | 0, 0, 3);
    if (bRow) { const want = lv > 0 ? '' : 'none'; if (bRow.style.display !== want) bRow.style.display = want; }
    if (lv > 0 && bRow) {
      const dur = Math.max(1, BOOST_DUR[lv]), cdTot = Math.max(1, BOOST_CD[lv]);
      const nitroOwned = GamePass.has('nitro');
      let pct, state, cls;
      if (boostT > 0) { pct = boostT / dur; state = nitroOwned ? 'NİTRO' : 'AKTİF'; cls = nitroOwned ? 'active nitro' : 'active'; }
      else if (boostCd > 0) { pct = 1 - boostCd / cdTot; state = 'DOLUYOR'; cls = 'cd'; }
      else { pct = 1; state = nitroOwned ? 'HAZIR ⚡' : 'HAZIR'; cls = ''; }
      const wantCls = 'text-xs mt-2 opacity-80' + (cls ? ' ' + cls : '');
      if (bRow.className !== wantCls) bRow.className = wantCls;
      hudCss('boostFill', 'width', (clamp(pct, 0, 1) * 100).toFixed(1) + '%');
      hudText('boostState', state);
    }
  }
  { const bo = boostT > 0 && !menuOpen && !harborOpen;
    if (document.body.classList.contains('boost-on') !== bo) document.body.classList.toggle('boost-on', bo);
    const nOn = bo && GamePass.has('nitro');
    if (document.body.classList.contains('nitro-on') !== nOn) document.body.classList.toggle('nitro-on', nOn); }
  updateStormWarn();
  const windTo = Math.atan2(Math.cos(windAng), -Math.sin(windAng));
  hudText('windTxt', (cur.wind*1.944).toFixed(0) + ' knot · ' + WEATHER[wxName].name);
  hudText('waveTxt', (waveAmp*1.8*1.4).toFixed(1) + ' m');
  // Gövde sağlığı (renk yalnız eşik değişince yazılır)
  const hpPct = clamp(ship.hull / Math.max(1, ship.hullMax), 0, 1);
  // Düşük gövde: kırmızı ekran vinyeti (menü/limanda kapalı)
  {
    const lowH = !menuOpen && !harborOpen && ship.hull > 0 && hpPct < 0.3;
    if (document.body.classList.contains('low-hull') !== lowH) document.body.classList.toggle('low-hull', lowH);
  }
  if (hudEl('hullFill')) {
    hudCss('hullFill', 'width', (hpPct*100).toFixed(0) + '%');
    hudCss('hullFill', 'background', hpPct > 0.55 ? 'linear-gradient(90deg,#3ce6b0,#0f9e6e)'
      : hpPct > 0.25 ? 'linear-gradient(90deg,#ffd24a,#ff8c1a)'
      : 'linear-gradient(90deg,#ff5a5a,#c81e1e)');
  }
  hudText('hullTxt', Math.ceil(ship.hull) + ' / ' + ship.hullMax);
  // Kargo (D1): paket/kapasite + hedef liman (VIP ve kalan süre dahil)
  const ccap = cargoCap();
  if (cargo.length) {
    const c0 = cargo[0];
    const rem = c0.expires == null ? null : c0.expires - gameHours();
    hudText('cargoTxt', cargo.length + '/' + ccap + ' ' + (c0.vip ? '💎' : '') + '→ ' + c0.toName
      + (rem == null ? '' : ' · ⏱' + (rem > 0 ? rem.toFixed(1) + 's' : 'geç')));
  } else hudText('cargoTxt', '0/' + ccap);
  hudCss('cargoFill', 'width', (cargo.length / Math.max(1, ccap) * 100).toFixed(0) + '%');
  {                                                   // turnuva: kaçıncı sıradasın + kaç balık
    let ahead = 0, mpOn = false;
    try { mpOn = !!(MP.isJoined && MP.isJoined()); } catch (_) {}
    if (mpOn) {                                       // çok oyunculuda gerçek kaptanlara göre sırala
      try { for (const r of (MP.boardPlayers ? MP.boardPlayers() : [])) if (!r.me && (r.ft | 0) > (tourney.my | 0)) ahead++; } catch (_) {}
    } else {
      for (const b of tourneyBots) if ((b.count | 0) > (tourney.my | 0)) ahead++;
    }
    hudText('tourneyTxt', '🏆 ' + (ahead + 1) + '. · ' + (tourney.my | 0));
  }
  // Seviye + XP çubuğu
  const _need = xpNeeded(level);
  hudText('levelTxt', 'Lv ' + level);
  hudText('xpTxt', xp + ' / ' + _need);
  hudCss('xpFill', 'width', (clamp(xp / Math.max(1, _need), 0, 1) * 100).toFixed(0) + '%');
  // Bölge
  const ri = regionIndexAt(ship.x, ship.z);
  if (ri !== lastRegionIdx) {
    lastRegionIdx = ri;
    const reg = REGIONS[ri], rEl = hudEl('regionTxt');
    if (rEl) { rEl.textContent = reg.name; rEl.style.color = reg.col; }
    if (started && !regionsSeen.has(reg.id)) {
      regionsSeen.add(reg.id);
      logNote('🧭 ' + reg.name + ' bölgesi keşfedildi');
      saveGame();
    }
  }
  /* Yavaş işler (4 Hz): liman/hazine/harita/sürü taraması + «yanaş» istemi.
     Bu taramalar önceden her karede yapılıyordu. */
  hudSlowT += 1/hz;
  if (hudSlowT >= 0.25) {
    hudSlowT = 0;
    const dp = hudEl('dockPrompt');
    if (dp) {
      const nh = nearestHarbor();
      let txt = '';
      if (started && !menuOpen && !harborOpen && nh.I && nh.d < (nh.I.dock.r + 6)) {
        const slow = knotsOf(ship.v) < 3.2;
        txt = slow ? '⚓ <b>E</b> — ' + esc(nh.I.harborName) + ' limanına yanaş'
          : '⚠️ Limana yanaşmak için yavaşla (' + knotsOf(ship.v).toFixed(1) + ' knot)';
        dp.classList.add('show');
      } else dp.classList.remove('show');
      if (HUD_VAL.dock !== txt) { HUD_VAL.dock = txt; dp.innerHTML = txt; }   // HTML yalnız değişince
    }
    // Olta durumu + yakın hazine / X işareti / sürü ipucu
    let ftxt;
    if (fishing) ftxt = '🎣 Olta suda — ' + Math.max(0, Math.ceil(fishing.need - fishing.t)) + ' sn' + (bait > 0 ? ' 🪱' : '');
    else {
      ftxt = '🎣 [F] Olta at';
      let nearTr = null, ntd = 1e9;
      if (started && !menuOpen && !digG && !cutscene) for (const t of treasures) { if (t.got) continue; const d = Math.hypot(t.x-ship.x, t.z-ship.z); if (d < ntd) { ntd = d; nearTr = t; } }
      const nearMap = nearestMapMark();
      if (nearTr && ntd < 45) ftxt = '📦 ' + TREASURE_R[nearTr.q || 0] + ' hazine yakında — üstüne git, kürekle kaz!';
      else if (nearMap && nearMap.d < 70) ftxt = '🗺️ X işareti çok yakın! Sandığı bulmak için yaklaş.';
      else if (mapMarks.length) ftxt = '🗺️ Hazine haritası: en yakın X ' + Math.round(nearMap.d) + ' m — haritadan takip et';
      else if (knotsOf(ship.v) > MAX_FISH_KNOT) ftxt = '⚠️ Yavaşla (' + MAX_FISH_KNOT + ' knot altı) — balık tutabilirsin';
      else if (nearestSchool().d <= 45) ftxt = '🎣 [F] Olta at — sürü burada!';
      else ftxt = '🐟 Balık sürüsü / 📦 hazine ara (harita / minimap)';
    }
    hudText('fishTxt', ftxt);
    /* #fishPanel YALNIZ ilgili bir şey varken görünür: olta suda, X işaretine /
       hazineye yakın veya bir balık sürüsünün yanında. Aksi hâlde tamamen gizlenir. */
    {
      const fp = hudEl('fishPanel');
      if (fp) {
        const ns = nearestSchool(), nm = nearestMapMark();
        let nearTr = false;
        for (const t of treasures) {
          if (t.got) continue;
          if (Math.hypot(t.x - ship.x, t.z - ship.z) < 45) { nearTr = true; break; }
        }
        const show = started && !menuOpen && !harborOpen &&
          (!!fishing || nearTr || (ns && ns.d <= 55) || (nm && nm.d <= 70));
        const want = show ? '' : 'none';
        if (fp.style.display !== want) fp.style.display = want;
      }
    }
  }
  // Toplanan balık sayısı: envanter uzunluğu değişmedikçe reduce() yapılmaz
  if (inv.length !== lastInvLen) {
    lastInvLen = inv.length;
    const fc = inv.reduce((n, x) => n + (x.t === 'fish' ? 1 : 0), 0);
    if (fc !== lastFishCount) { lastFishCount = fc; hudText('fishCountTxt', fc); }
  }
  // Minimap 10 Hz'de yeniden çizilir
  if ((hudTick & 1) === 0) drawMini();
}
/* ============================================================
   BİLDİRİM (TOAST) KUYRUĞU
   Eskiden tek bir #toast elemanı vardı ve TOAST_KEEP regex'i listede
   olmayan mesajları sessizce yutuyordu. Artık en fazla TOAST_MAX bildirim
   üst üste gösterilir; tip (info / warn / success) renk, kenarlık ve kısa
   bir tık sesi belirler. Tip verilmezse mesajdan tahmin edilir → mevcut
   toast('…') çağrıları değişmeden çalışır.
============================================================ */
/* ---- BİLDİRİM KATEGORİLERİ (istediğini buradan kapat) ----
   false yapılan kategorideki bildirimler HİÇ gösterilmez.
   Kategori verilmezse mesaj içeriğinden otomatik tahmin edilir (toastCat). */
const TOAST_ON = {
  bilgi:    true,   // genel bilgilendirme
  para:     true,   // kazanç / satış / ödeme
  kargo:    true,   // kargo paketi / teslimat
  balik:    true,   // balıkçılık
  tehlike:  true,   // hasar / uyarı / kilit
  gorev:    true,   // görev + ödül
  sistem:   true,   // kayıt / dünya / ayar
  atmosfer: true    // hava durumu / fener / varil
};
function toastCat(msg, cat) {
  if (cat) return cat;
  if (/📦|kargo|paket|teslim/i.test(msg)) return 'kargo';
  if (/🎣|🐟|balık|olta|kaçtı/i.test(msg)) return 'balik';
  if (/⛔|⚠️|💔|💥|🔒|🚧|yok!|kırıldı|başarısız|Yeterli paran/i.test(msg)) return 'tehlike';
  if (/🎯|📋|görev|ödül/i.test(msg)) return 'gorev';
  if (/💰|₺|satıldı|alındı|aldın|yüklendi|kazan|ödeme/i.test(msg)) return 'para';
  if (/💾|🌍|⚙️|dünya|kaydedildi|ayar/i.test(msg)) return 'sistem';
  if (/☀️|⛅|🌧️|⛈️|🌫️|🏮|🛢️|keşfedildi|bölge/i.test(msg)) return 'atmosfer';
  return 'bilgi';
}
const TOAST_MAX = 3, TOAST_MS = 2800;
let toastLastMsg = '', toastLastAt = 0, toastSfxT = 0;
const toastEls = [];
function toastKind(msg, type) {
  if (type) return type;
  if (/⛔|⚠️|💔|🔒|💥|🚧|yok!|Yeterli paran|kaçtı|kırıldı|başarısız/.test(msg)) return 'warn';
  if (/✅|🎉|🏆|kaydedildi|alındı|satıldı|tamamlandı|keşfedildi/.test(msg)) return 'success';
  return 'info';
}
// Uyarı/başarı bildirimlerinde çok kısık tık sesi (UI kanalı, 240 ms kırpma ile)
function toastSfx(kind) {
  if (!AC || muted || kind === 'info') return;
  const now = performance.now();
  if (now - toastSfxT < 240) return;
  toastSfxT = now;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'warn' ? 420 : 900, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g).connect(audio.uiBus || audio.master);
    o.start(t); o.stop(t + 0.12);
  } catch (_) {}
}
function removeToastEl(el) {
  if (!el || !el.parentNode) return;
  const i = toastEls.indexOf(el);
  if (i >= 0) toastEls.splice(i, 1);
  el.classList.add('out');                        // çıkış animasyonu
  setTimeout(() => el.remove(), 340);
}
function toast(msg, type, cat) {
  if (!msg || TOAST_ON[toastCat(msg, cat)] === false) return;   // kategori kapalıysa hiç gösterilmez
  const now = performance.now();
  if (msg === toastLastMsg && now - toastLastAt < 1500) return;   // aynı mesaj spam olmasın
  toastLastMsg = msg; toastLastAt = now;
  const wrap = $('toastWrap');
  if (!wrap) return;
  const kind = toastKind(msg, type);
  const el = document.createElement('div');
  el.className = 'toast-item ' + kind;
  el.textContent = msg;
  wrap.appendChild(el);
  toastEls.push(el);
  while (toastEls.length > TOAST_MAX) removeToastEl(toastEls[0]);   // en eskiyi hemen kapat
  setTimeout(() => removeToastEl(el), TOAST_MS);
  toastSfx(kind);
}
/* Yalnız olay günlüğüne yazan sessiz bildirim — olay günlüğü kaldırıldığı için no-op. */
function logNote() {}
/* Aynı uyarının kısa sürede tekrarlanmasını engelleyen toast */
const _toastGate = new Map();
function toastThrottle(key, ms, msg, type, cat) {
  const now = performance.now();
  if ((_toastGate.get(key) || 0) > now) return;
  _toastGate.set(key, now + ms);
  toast(msg, type, cat);
}
/* Para yetersiz uyarısı: 12 ayrı çağrı yerine tek, throttle'lı mesaj */
function moneyWarn() { toastThrottle('cash', 1400, '💰 Yeterli paran yok!'); }
/* ---- PRESTİJ PARA ÇARPANI ----
   Bütün OLUMLU para kazançları (balıkçılık, ticaret/borsa, kargo, işçi,
   görev, sözleşme, turnuva, kariyer, hazine avı) tek noktadan geçer:
   çarpan burada BİR KEZ uygulanır ve "bu dönem kazanılan" sayacına yazılır.
   MP para transferleri ve iade/geri ödemeler buradan geçmez (para yaratmaz). */
function prestigeGain(base) {
  base = Math.max(0, Math.round(+base || 0));
  if (!base) return 0;
  if (sandbox) return base;                 // sandbox: ∞ para, sayaç/çarpan yok
  try {
    // GamePass "Para Çarpanı" (×1.3) önce, sonra Prestij çarpanı — her biri BİR kez uygulanır
    const gp = GamePass.moneyMul();
    const withGp = gp > 1 ? Math.max(1, Math.round(base * gp)) : base;
    return Prestige.gain(withGp);
  } catch (_) { return base; }
}
/* Prestij ekranı açıkken ilerleme çubukları anında güncellensin */
function prestigeTouchUi() { try { Prestige.refreshLive(); } catch (_) {} }
/* Ödül önizlemesi (görev ekranında gösterilen tutar) — çarpan burada YALNIZ gösterim içindir */
function prestigePreview(base) {
  base = Math.max(0, Math.round(+base || 0));
  if (!base || sandbox) return base;
  try {
    const gp = GamePass.moneyMul();
    const withGp = gp > 1 ? Math.max(1, Math.round(base * gp)) : base;
    return Math.max(1, Math.round(withGp * Prestige.moneyMul()));
  } catch (_) { return base; }
}

/* ---- (OLAY GÜNLÜĞÜ / BİLDİRİM MERKEZİ KALDIRILDI) ---- */

/* ============================================================
   EKONOMİ / KAYIT / BALIKÇILIK / MAĞAZALAR
============================================================ */
const SAVE_KEY = 'acikdeniz_save_v1';       // eski tek-kayıt (taşıma için)
const WORLDS_KEY = 'acikdeniz_worlds_v1';   // dünyalar + her dünyanın bağımsız kaydı
const SETTINGS_KEY = 'acikdeniz_settings_v1';
const LASTW_KEY = 'acikdeniz_lastworld_v1';
const LASTSAVE_KEY = 'acikdeniz_lastsave_v1';   // ana menü "son kayıt" bilgisi (yalnız zaman damgası)
/* Dünya sayısı artık SINIRSIZ. localStorage'ın dolmaması için toplam dünya kaydı
   bütçeyle sınırlanır: bütçe aşılınca en eski dünyaların kayıtları budanır
   (dünya kartı/meta bilgisi kalır; "kayıt temizlendi" olarak işaretlenir). */
const WORLD_SAVE_BUDGET = 2600000;   // ~2.6 MB toplam dünya kaydı bütçesi
const WORLD_SAVE_KEEP = 8;           // bütçe aşılsa bile en yeni 8 dünyanın kaydı korunur
let money = 500;
const fmt = n => n.toLocaleString('tr-TR');
/* ---- PARA GÖSTERGESİ ----
   moneyShown : ekranda o an çizilen (animasyonlu) değer
   moneyKnown : bir önceki gerçek kasa değeri → fark = rozet miktarı
   Para değişince updateMoney() sayacı başlatır; animate() içindeki
   updateMoneyAnim() değeri hedefe yumuşakça çeker ve kasa üzerinde
   "+250 ₺" / "−250 ₺" rozeti uçar (moneyPop). */
let moneyShown = 500, moneyKnown = null, moneyPainted = '', moneyWasNeg = false;
function paintMoney(v) {
  const t = sandbox ? '∞' : fmt(v);
  const neg = !sandbox && v < 0;
  const a = $('moneyTxt'), b = $('moneyHud');
  if (a) { if (a.textContent !== t) a.textContent = t; a.classList.toggle('neg', neg); }
  if (b) { const bt = t + ' ₺'; if (b.textContent !== bt) b.textContent = bt; b.classList.toggle('neg', neg); }
  moneyPainted = t;                              // aynı metin tekrar yazılmaz
}
function updateMoney(animate = true) {
  if (moneyKnown === null) { moneyKnown = money; moneyShown = money; }
  else if (money !== moneyKnown) {
    if (animate) { moneyPop(money - moneyKnown); moneyShown = moneyKnown; }
    else moneyShown = money;                      // dünya/mod yüklemesi → sayaç atlar
    moneyKnown = money;
  }
  // Prestij ekranı açıksa ilerleme/şart göstergeleri anında güncellenir
  prestigeTouchUi();
  // GamePass mağazası açıksa kart durumları (bakiye/prestij) anında güncellenir
  try { GamePass.refreshShop(); } catch (_) {}
  // Maaş borcu kapandı: eksi kasa artıya geçtiğinde tek seferlik bilgi
  if (!sandbox) {
    if (money < 0) moneyWasNeg = true;
    else if (moneyWasNeg) { moneyWasNeg = false; toast('✅ Maaş borcu kapandı — kasa artıya geçti'); }
  }
  paintMoney(Math.round(moneyShown));
}
/* Sayaç animasyonu — animate() içinde her karede çağrılır (menüde de akar) */
function updateMoneyAnim(dt) {
  if (moneyShown === money) return;
  moneyShown += (money - moneyShown) * Math.min(1, dt * 9);
  if (Math.abs(money - moneyShown) < 0.6) moneyShown = money;
  paintMoney(Math.round(moneyShown));
}
/* Uçan para rozeti — aynı anda en fazla 6 tanesi görünür */
const moneyPops = [];
function moneyPop(delta) {
  delta = Math.round(delta);
  if (!delta || sandbox) return;
  const host = $('moneyHud');
  if (!host) return;
  const r = host.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'money-pop ' + (delta > 0 ? 'plus' : 'minus');
  el.textContent = (delta > 0 ? '+' : '−') + fmt(Math.abs(delta)) + ' ₺';
  el.style.left = (r.left - 10) + 'px';
  el.style.top = (r.top + r.height / 2) + 'px';
  document.body.appendChild(el);
  moneyPops.push(el);
  while (moneyPops.length > 6) moneyPops.shift().remove();
  setTimeout(() => {
    const i = moneyPops.indexOf(el);
    if (i >= 0) moneyPops.splice(i, 1);
    el.remove();
  }, 1250);
}

const RODS = [
  { name:'Basit Olta',  price:0,    time:12,  dur:15,  luck:0 },
  { name:'Karbon Olta', price:750,  time:7.5, dur:35,  luck:1 },
  { name:'Pro Olta',    price:2200, time:5,   dur:70,  luck:2 },
  { name:'Efsane Olta', price:6000, time:3,   dur:160, luck:3 },
  { name:'Titanyum Olta', price:12000, time:2.2, dur:240, luck:3 }
];
// ---- KÜREKLER (hazine kazma) — fiyat ↑, barı doldurma gücü ↑ ----
const PADDLES = [
  { name:'Tahta Kürek',  price:0,     fill:0.030, col:0xb98a4a, desc:'Başlangıç küreği — en zayıf kazma gücü' },
  { name:'Demir Kürek',  price:1500,  fill:0.045, col:0x9aa4ad, desc:'Her tıklamada biraz daha fazla doldurur' },
  { name:'Altın Kürek',  price:4000,  fill:0.062, col:0xffc244, desc:'Değerli hazineleri kazmaya başlar' },
  { name:'Yakut Kürek',  price:9000,  fill:0.082, col:0xe0455a, desc:'Efsanevi hazineler için ideal' },
  { name:'Zümrüt Kürek', price:18000, fill:0.105, col:0x2ecc71, desc:'Mistik hazineleri kazabilir' },
  { name:'Elmas Kürek',  price:36000, fill:0.135, col:0x9fe8ff, desc:'En güçlü kürek — her şeyi kazar' }
];
const FISH = [
  { name:'Hamsi',        value:8,   r:0, col:0x9fb8c8, len:0.5 },
  { name:'Sardalye',     value:16,  r:0, col:0xc0ccd8, len:0.6 },
  { name:'Uskumru',      value:32,  r:1, col:0x4a7a9e, len:0.8 },
  { name:'Levrek',       value:48,  r:1, col:0xd8dde2, len:0.9 },
  { name:'Çipura',       value:65,  r:1, col:0xc8a86a, len:0.9 },
  { name:'Ton Balığı',   value:160, r:2, col:0x27476e, len:1.4 },
  { name:'Kılıç Balığı', value:240, r:2, col:0x5a6e8e, len:1.6 },
  { name:'Mavi Marlin',  value:550, r:3, col:0x1e5aa8, len:2.0 },
  { name:'Altın Ringa',  value:900, r:3, col:0xffc244, len:1.2 },
  // Deniz canlıları: geminin etrafında gezmezler; olta sudayken karşınıza çıkarlar.
  // sea alanı buildFishModel'in kendi 3D modelini (kaplumbağa/vatoz/yunus) kullanmasını sağlar.
  { name:'Deniz Kaplumbağası', value:320, r:2, col:0x577a4e, len:1.5, sea:'turtle' },
  { name:'Vatoz',              value:280, r:2, col:0x50606e, len:1.8, sea:'ray' },
  { name:'Yunus',              value:820, r:3, col:0x5f7a91, len:2.2, sea:'dolphin' },
  // --- yeni balık türleri ---
  { name:'Mezgit',         value:26,  r:0, col:0xc9c3a8, len:0.7 },
  { name:'Kefal',          value:44,  r:0, col:0x8fa0a6, len:0.85 },
  { name:'Orkinos',        value:220, r:2, col:0x2f4f7a, len:1.5 },
  { name:'Kırmızı Mercan', value:340, r:2, col:0xd8563a, len:1.1 },
  { name:'Ay Balığı',      value:480, r:3, col:0x7d8a95, len:1.8 },
  { name:'Palamut',        value:38,  r:1, col:0x6f8fa0, len:0.9 },
  { name:'Lüfer',          value:72,  r:1, col:0x8fa7c0, len:1.0 },
  { name:'Barlam',         value:190, r:2, col:0x4a6b86, len:1.3 },
  { name:'Kalkan',         value:260, r:2, col:0x6b7f6a, len:1.2 },
  { name:'Orfoz',          value:420, r:3, col:0x8a5a3c, len:1.7 },
  /* Köpek Balığı: normal olta rulosunda ÇIKMAZ (`special`) — yalnız köpek balığı
     mücadelesi (startSharkGame) kazanılınca envantere girer. FISH listesinde
     durmasının sebebi: envanter kartı görseli (invPhoto), balık defteri ve limanda
     satış bu tabloyu kullanır. Modeli ayrıdır (makeSharkModel). */
  { name:'Köpek Balığı',   value:2600, r:3, col:0x54636e, len:3.0, special:'shark' }
];
const RARITY = ['Sıradan','Nadir','Efsanevi','Mitik'];
const RARITY_COL = ['#b8c4cc','#3fa2ff','#c04aff','#ffcc33'];
const REEL_COL = ['#8a97a3','#3fa2ff','#c04aff','#ff4d4d'];   // ödül bandı nadirlik renkleri
// Şans tablosu (ucuzdan pahalıya olta): üst nadirlikler belirgin şekilde güçlendirildi
const LUCK_TBL = [[68,26,6,0],[42,33,20,5],[22,32,30,16],[10,24,40,26]];
const FISH_VALUE_MUL = 1.5;                                     // balıkçılık OP: satış değeri çarpanı
const UPGRADES = {
  engine:{ name:'Dış Motor', max:3, prices:[1200,2600,5200], desc:'Hızı her seviyede +%12 artırır (kıça takılır).' },
  prop:  { name:'Pervane',   max:3, prices:[900,2000,4200],  desc:'Hız +%8/seviye; pervane kanat sayısı artar ve döner.' },
  brake: { name:'Fren Sistemi', max:3, prices:[1500,3400,7000], desc:'Durdurma mesafesini kısaltır; her seviyede daha hızlı yavaşlar ve durur.' },
  turbo: { name:'Turbo',     max:3, prices:[3500,8000,16000], desc:'Shift ile +%30 hız: Lv1 5 sn · Lv2 10 sn · Lv3 20 sn (sonra bekleme).' },
  radar: { name:'Radar / Menzil', max:3, prices:[2000,4800,9500], desc:'Radar anteni ekler; +250 görüş menzili ve seviye kadar liman/hazine rotası çizer (R ile aç/kapa).' },
  lucky: { name:'Şans Tılsımı',  max:3, prices:[2500,6000,12000], desc:'Nadir balık yakalama şansını her seviyede 1 kademe artırır.' },
  hull:  { name:'Gövde Güçlendirme', max:3, prices:[1600,3600,7600], desc:'Maks. gövde +30 ve alınan gövde hasarı -%12 (seviye başına).' },
  auto:  { name:'Otopilot Kontrol Ünitesi', max:3, prices:[4000,9000,18000], desc:'Oto seyir menzili: Lv1 900 m · Lv2 1800 m · Lv3 tüm harita. Rota noktası: Lv1 1 · Lv2 3 · Lv3 sınırsız.' },
  crane:{ name:'Kargo Vinci', max:3, prices:[3000,7000,14000], desc:'Kargo kapasitesini her seviyede +2 artırır (Lv3 +6 koli).' },
  fishmaster:{ name:'Balıkçı Ustası', max:3, prices:[4000,9000,18000], desc:'Balık satış değerini her seviyede +%10 artırır.' },
  salvage:{ name:'Hazine Ustası', max:3, prices:[5000,11000,22000], desc:'Efsanevi hazinelerde külçe çıkma şansını her seviyede +%5 artırır.' }
};
const ITEMS = [
  { id:'lantern',  name:'Fener',         price:450, desc:'Gece ve siste çevreni aydınlatır, görüşünü artırır.' },
  { id:'map',      name:'Deniz Haritası',price:600, desc:'K tuşu ile büyük deniz haritasını açar.' },
  { id:'bait',     name:'Balık Yemi',    price:200, desc:'×10 yem. Olta bekleme süresini %40 kısaltır.', stack:true },
  { id:'fanus',    name:'Fanus',         price:2600, desc:'En az 2 balık + 1 yem ile her 5 dk yavru üretir (balık/2, kapasiteye kadar).' },
  { id:'tmap',     name:'Hazine Haritası', price:1800, desc:'Haritada X işareti gösterir; ulaşınca Mistik sandık verir.', consumable:true },
  // ---- YENİ / GÜNCEL EŞYALAR ----
  { id:'sonar',        name:'Sonar',            price:3200, desc:'Radar yükseltmesi gerekir; en yakın balık sürüsüne rota çizer (V aç/kapa).' },
  { id:'goldhook',     name:'Altın Kanca',      price:5200, desc:'Yakalanan balıkların satış değerini +%25 artırır.' },
  { id:'plating',      name:'Takviye Plakaları',price:4200, desc:'Maksimum gövde dayanıklılığını +20 artırır.' },
  { id:'merchantseal', name:'Tüccar Mührü',     price:3000, desc:'Limanlarda satış fiyatlarını +%15 artırır.' },
  { id:'repairkit',    name:'Tamir Takımı',     price:1800, desc:'Limanlarda tamir ücretini %30 düşürür.' }
];

let owned = new Set([0]);            // sahip olunan gemiler
const ownedR = [true, false, false, false, false];
let rodDur = RODS.map(r => r.dur);
const ownedP = [true, false, false, false, false, false];   // sahip olunan kürekler
const upg = { engine:0, prop:0, brake:0, turbo:0, radar:0, lucky:0, hull:0, auto:0, crane:0, fishmaster:0, salvage:0 };
const items = { lantern:false, map:false,
  sonar:false, goldhook:false,
  plating:false, merchantseal:false, repairkit:false };
// Mobil arayüz için sahiplik bilgisi (yalnız satın alınan tuşlar görünsün)
window.__mobileFlags = function () { return { map: !!items.map, turbo: (upg.turbo || 0) > 0, sonar: !!items.sonar }; };
let bait = 0;
const inv = [];
// Fanus: sahip olunan balıklar burada birikir ve yem varsa yavru üretir.
const FANUS_MAX = 10, FANUS_START = 3, FANUS_CYCLE = 300;   // saniye
const FANUS_UP = { 3:1200, 4:2000, 5:3000, 6:4200, 7:5600, 8:7200, 9:9000 };
const fanus = { owned:false, cap:FANUS_START, fish:[], t:0 };
let mapMarks = [], pendingMapMarks = [];
/* ---- KARGO / TESLİMAT (D1) ----
   cargo     : taşınan paketler  { toId, toName, tons, reward, fromName }
   cargoJobs : açık limanın ilanları (tohumlu üretim → aynı gün aynı ilan)
   caught    : balık defteri (tür adı → yakalanma sayısı) */
let cargo = [];
let cargoJobs = null;
const caught = {};
// Maden defteri: sandık/varilden çıkan madenlerin toplam sayısı (koleksiyon)
const oreSeen = {};
// Liman itibarı: limana teslim edilen paket sayısı → daha iyi işler/VIP şansı
const harborRep = {};
/* ---- GÜNLÜK BALIK TURNUVASI (v2) ----
   Artık "6 balık tut → bitti" YOK. Turnuva gün boyu sürer; bot kaptanlar
   (tek oyunculu) veya gerçek kaptanlar (çok oyunculu) ile yarışılır.
   Gün bitince en çok balık tutan ödülü alır ve kimin alacağı yazılır. */
let tourney = { day: 0, my: 0, startH: 0, done: false };
let tourneyBots = [];
let tourneyTickT = 0;
let tourneyFinal = null;          // { day, name, count, me, prize }

/* ---- EKONOMİ v5 DURUMU ---- */
let contracts = null;             // aktif günlük sözleşme
let contractDone = {};            // key -> gün (aynı gün tekrar alınmasın)
let harborEvent = null;           // limandaki acil iş
let career = { stage: 0 };        // kariyer aşaması
let collSets = {};                // tamamlanan koleksiyon setleri

/* ---------- A2) BALIK TAZELİĞİ ----------
   Balıklar düzeltilmiş zamanla değer kaybeder: taze → iyi → solgun → bayat.
   Böylece "hemen mi satayım, iyi limanı mı bekleyeyim?" kararı doğar. */
const FRESH_H = 14;
function freshMul(it) {
  if (!it || it.t !== 'fish') return 1;
  const born = isFinite(it.fresh) ? +it.fresh : gameHours();
  const age = gameHours() - born;
  if (age <= FRESH_H) return 1;
  if (age <= 24) return 0.9;
  if (age <= 48) return 0.75;
  return 0.55;
}
function freshLabel(it) {
  const m = freshMul(it);
  return m >= 1 ? 'taze' : m >= 0.9 ? 'iyi' : m >= 0.75 ? 'solgun' : 'bayat';
}

/* ---------- B3) KOLEKSİYON SETLERİ ----------
   Bir nadirlik kademesindeki tüm balıklar/madenler toplanınca kalıcı
   satış bonusu (+%3 / set) verilir. */
function collectionGroups() {
  const g = {};
  for (const f of FISH) { if (f.special) continue; const k = 'fish' + f.r; (g[k] = g[k] || []).push(f.name); }
  for (const o of ORES) { const k = 'ore' + o.r; (g[k] = g[k] || []).push(o.name); }
  return g;
}
function checkCollections() {
  if (sandbox) return;
  const groups = collectionGroups();
  const NAMES = ['Sıradan', 'Nadir', 'Efsanevi', 'Mitik'];
  for (const k in groups) {
    if (collSets[k]) continue;
    const isFish = k.charAt(0) === 'f';
    const r = clamp(+k.replace(/^\D+/, '') | 0, 0, 3);
    const ok = groups[k].every(n => isFish ? (caught[n] | 0) > 0 : (oreSeen[n] | 0) > 0);
    if (ok) {
      collSets[k] = true;
      toast('🏅 Koleksiyon tamamlandı: ' + (isFish ? 'Balık' : 'Maden') + ' · ' + NAMES[r] + ' seti (+%3 satış)', 'success', 'sistem');
      addSideXp(120);
    }
  }
}
function collBonus(kind) {
  let n = 0;
  for (const k in collSets) {
    if (!collSets[k]) continue;
    if (kind === 'fish' ? k.charAt(0) === 'f' : k.charAt(0) === 'o') n++;
  }
  return 1 + n * 0.03;
}
/* ---------- A3) GÜNLÜK SÖZLEŞMELER ----------
   Her limanda her gün 3 sözleşme olur; biri kabul edilir. Süre ve ceza var:
   süre dolarsa itibar kaybı. Böylece "bugün ne yapayım?" sorusu doğar. */
const CONTRACT_KINDS = [
  { kind: 'fish', label: 'Balık Tedariki', unit: 'balık' },
  { kind: 'ore', label: 'Cevher Talebi', unit: 'maden' },
  { kind: 'deliver', label: 'Kargo Sevkiyatı', unit: 'paket' },
  { kind: 'sell', label: 'Pazar Talebi', unit: 'eşya' },
  { kind: 'treasure', label: 'Define İhalesi', unit: 'hazine' },
  { kind: 'chest', label: 'Sandık Talebi', unit: 'sandık' }
];
function contractValue(kind) {
  if (kind === 'fish') return stats.fish | 0;
  if (kind === 'ore') return stats.ore | 0;
  if (kind === 'deliver') return cargoDelivered | 0;
  if (kind === 'sell') return stats.sold | 0;
  if (kind === 'treasure') return stats.treasure | 0;
  return stats.chest | 0;
}
function contractOffers(I) {
  if (!I || !I.harborId) return [];
  const R = mulberry32((((I.seed | 0) * 2246822519) ^ (day * 2654435761)) >>> 0);
  const pool = CONTRACT_KINDS.slice(), out = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const def = pool.splice(Math.floor(R() * pool.length), 1)[0];
    const need = def.kind === 'deliver' ? 2 + Math.floor(R() * 3)
      : def.kind === 'treasure' ? 2 + Math.floor(R() * 3)
      : def.kind === 'chest' ? 2 + Math.floor(R() * 4)
      : 6 + Math.floor(R() * 10);
    const rep = harborRepLevel(I.harborId);
    const reward = Math.round((420 + need * 95) * (1 + 0.08 * rep) * (1 + day * 0.01));
    const hours = 14 + Math.floor(R() * 8);
    out.push({
      key: I.harborId + '|' + day + '|' + def.kind,
      harborId: I.harborId, harborName: I.harborName || I.name || 'Liman',
      kind: def.kind, title: def.label,
      desc: hours + ' saat içinde ' + need + ' ' + def.unit + ' tamamla',
      need, reward, xp: Math.round(40 + need * 6), rep: 1 + (need >= 10 ? 1 : 0), hours
    });
  }
  return out;
}
function contractProg() {
  if (!contracts) return 0;
  return Math.max(0, contractValue(contracts.kind) - (contracts.base | 0));
}
function acceptContract(offer) {
  if (!offer) return;
  if (contracts) { toast('📜 Önce aktif sözleşmeyi bitir (Kaptanlık → bırak)', 'warn', 'sistem'); return; }
  if (contractDone[offer.key] === day) return;
  contractDone[offer.key] = day;
  contracts = { ...offer, base: contractValue(offer.kind), deadline: gameHours() + offer.hours };
  saveGame();
  toast('📜 Sözleşme alındı: ' + offer.title + ' · ' + offer.need + ' adet · ' + fmt(offer.reward) + ' ₺');
  if (harborOpen) renderHarbor();
}
function abandonContract() {
  if (!contracts) return;
  contracts = null; saveGame();
  toast('📜 Sözleşme bırakıldı');
  if (harborOpen) renderHarbor();
}
function updateContract() {
  const c = contracts; if (!c) return;
  if (contractProg() >= c.need) {
    contracts = null;
    const gain = prestigeGain(c.reward);
    money += gain; addHarborRep(c.harborId, c.rep);
    addSideXp(c.xp); updateMoney(); saveGame();
    toast('📜 Sözleşme tamamlandı: +' + fmt(gain) + ' ₺ · +' + c.rep + ' itibar', 'success', 'para');
    return;
  }
  if (gameHours() > c.deadline) {
    contracts = null;
    if (c.harborId) addHarborRep(c.harborId, -1);
    saveGame();
    toast('📜 Sözleşme süresi doldu — itibar kaybı', 'warn', 'sistem');
  }
}

/* ---------- B6) LİMAN ACİL İŞLERİ ----------
   Limana girişte ara sıra kısa süreli iş çıkar: erzak / sevkiyat / define. */
function maybeHarborEvent(I) {
  if (sandbox || !I) return;
  if (harborEvent && gameHours() > harborEvent.deadline) harborEvent = null;
  if (harborEvent) return;
  if (Math.random() > 0.38) return;
  const roll = Math.random();
  const kind = roll < 0.45 ? 'supply' : roll < 0.8 ? 'deliver' : 'hunt';
  const need = kind === 'supply' ? 5 + Math.floor(Math.random() * 6)
    : kind === 'deliver' ? 2 + Math.floor(Math.random() * 3)
    : 3 + Math.floor(Math.random() * 3);
  harborEvent = {
    harborId: I.harborId, kind, need, got: 0,
    base: kind === 'deliver' ? (cargoDelivered | 0) : kind === 'hunt' ? (stats.treasure | 0) : 0,
    title: kind === 'supply' ? 'Acil Erzak' : kind === 'deliver' ? 'Hızlı Sevkiyat' : 'Define İhalesi',
    desc: kind === 'supply' ? need + ' balık teslim et' : kind === 'deliver' ? need + ' kargo paketi teslim et' : need + ' hazine topla',
    reward: Math.round(1200 + need * 260), xp: 80 + need * 12,
    deadline: gameHours() + 14
  };
  toast('⚡ ' + (I.harborName || 'Liman') + ' · acil iş: ' + harborEvent.title + ' — ' + harborEvent.desc, 'info', 'sistem');
  saveGame();
}
function updateHarborEvent() {
  const e = harborEvent; if (!e) return;
  if (gameHours() > e.deadline) {
    harborEvent = null;
    toast('⚡ Acil iş kaçırıldı', 'warn', 'sistem');
    saveGame();
    return;
  }
  if (e.kind === 'supply') return;                  // elle teslim
  const cur = e.kind === 'deliver' ? (cargoDelivered | 0) : (stats.treasure | 0);
  if (cur - e.base >= e.need) {
    harborEvent = null;
    const gain = prestigeGain(e.reward); money += gain; addSideXp(e.xp); updateMoney(); saveGame();
    toast('⚡ Acil iş tamamlandı: +' + fmt(gain) + ' ₺', 'success', 'para');
  }
}
function claimHarborEvent(I) {
  const e = harborEvent;
  if (!e || !I || e.harborId !== I.harborId) return;
  if (e.kind !== 'supply') { toast('Bu iş kendiliğinden tamamlanır', 'info', 'sistem'); return; }
  const have = inv.filter(x => x.t === 'fish').length;
  if (have < e.need) { toast('⚡ Yeterli balık yok (' + have + '/' + e.need + ')', 'warn', 'sistem'); return; }
  for (let i = 0; i < e.need; i++) {
    const k = inv.findIndex(x => x.t === 'fish');
    if (k >= 0) inv.splice(k, 1);
  }
  harborEvent = null;
  const gain = prestigeGain(e.reward); money += gain; addSideXp(e.xp); updateMoney(); saveGame();
  toast('⚡ Acil erzak teslim edildi: +' + fmt(gain) + ' ₺', 'success', 'para');
  renderHarbor();
}

/* (Define galerisi / harita parçası / kayıp gemi sistemi kaldırıldı) */

/* ---------- C1) KARİYER AŞAMALARI ----------
   Para kasmak bir amaç değil, araç: her aşama yeni bir hedef verir. */
const CAREER = [
  { id: 'c1', name: 'Çırak Balıkçı', desc: '25 balık yakala', money: 2000, xp: 150,
    ok: () => (stats.fish | 0) >= 25 },
  { id: 'c2', name: 'Tüccar', desc: '10 kargo teslimatı + 25.000 ₺ kasa', money: 8000, xp: 400,
    ok: () => (cargoDelivered | 0) >= 10 && money >= 25000 },
  { id: 'c3', name: 'Kaptan', desc: '3 gemi + bir limanda İtibar Lv2', money: 25000, xp: 800,
    ok: () => owned.size >= 3 && Object.keys(harborRep).some(k => (harborRep[k] | 0) >= 25) },
  { id: 'c4', name: 'Filo Sahibi', desc: '3 işçi kaptan', money: 60000, xp: 1200,
    ok: () => workers.length >= 3 },
  { id: 'c5', name: 'Amiral', desc: '1.000.000 ₺ + 15 farklı balık türü', money: 200000, xp: 2000,
    ok: () => money >= 1000000 && Object.keys(caught).length >= 15 }
];
function updateCareer() {
  if (sandbox) return;
  const st = CAREER[career.stage];
  if (!st) return;
  let ok = false;
  try { ok = !!st.ok(); } catch (_) {}
  if (!ok) return;
  career.stage++;
  const gain = prestigeGain(st.money);
  money += gain;
  addSideXp(st.xp);
  updateMoney(); saveGame();
  toast('🎖️ Kariyer: ' + st.name + '! +' + fmt(gain) + ' ₺', 'success', 'sistem');
}

/* ---------- TURNUVA v2: BOT KAPTANLAR / LİDERLİK ---------- */
const TOURNEY_BOT_NAMES = ['Barbaros', 'Piri Reis', 'Seydi Ali', 'Kılıç Ali', 'Turgut Reis',
  'Seyfullah', 'Hızır', 'Uluç', 'Mevlüt', 'Kadir', 'Dursun', 'Cengiz'];
const TOURNEY_HOURS = 3;                          // her turnuva 3 OYUN SAATİ sürer
const TOURNEY_PRIZES = [7000, 5000, 3000];        // 1. / 2. / 3. sıra ödülleri (₺)
function resetTourney() {
  const R = mulberry32(((day * 2654435761) ^ 0x9e3779b9) >>> 0);
  const names = TOURNEY_BOT_NAMES.slice();
  const n = 4 + (day % 3);
  tourneyBots = [];
  for (let i = 0; i < n && names.length; i++) {
    const name = names.splice(Math.floor(R() * names.length), 1)[0];
    tourneyBots.push({ name, count: 0, skill: 0.45 + R() * 0.35 });
  }
  tourney = { day, my: 0, startH: gameHours(), done: false };   // 3 saatlik tur sayacı buradan başlar
  tourneyTickT = 0;
}
function tourneyCatch() {
  if (sandbox) return;
  if (tourney.day !== day) resetTourney();
  tourney.my++;
}
function tourneyBoard() {
  if (!tourneyBots.length || tourney.day !== day) resetTourney();
  const rows = [{ name: 'Sen', count: tourney.my | 0, me: true }].concat(tourneyBots);
  rows.sort((a, b) => b.count - a.count);
  return rows;
}
function updateTourneyBots(dt) {
  if (sandbox) return;
  if (mpWorldLocked()) return;                             // Çok oyunculuda bot yok — gerçek bağlı oyuncular yarışır
  if (!tourneyBots.length || tourney.day !== day) resetTourney();
  // OYUN OYNARKEN de, Liderlik sekmesi açıkken de ilerler.
  const boardOpen = (curSub === 'Kaptanlık' && captainTab === 'board');
  if (!started && !boardOpen) return;
  // 3 OYUN SAATİ doldu → turu bitir (ilk 3'e ödül), yeni tur aç.
  if (gameHours() - (tourney.startH || 0) >= TOURNEY_HOURS) { finalizeTourney(); return; }
  tourneyTickT += dt;
  if (tourneyTickT < 1.0) return;
  tourneyTickT = 0;
  // Her bot yeteneğine göre balık tutar (sayılar canlı ilerler).
  for (const b of tourneyBots) if (Math.random() < 0.05 + 0.07 * b.skill) b.count++;
}
function finalizeTourney() {
  if (sandbox) return;
  const rows = tourneyBoard();                       // botlar + sen, balığa göre sıralı (azalan)
  const rank = rows.findIndex(r => r.me) + 1;        // oyuncunun sırası (1 tabanlı)
  const top = rows[0] || { name: '—', count: 0, me: false };
  tourneyFinal = { day: tourney.day, name: top.name, count: top.count | 0, me: !!top.me, prize: TOURNEY_PRIZES[0] };
  if ((tourney.my | 0) > 0) {                        // oyuncu bu turda balık tuttuysa sonuç/ödül bildir
    if (rank >= 1 && rank <= 3) {
      const prize = prestigeGain(TOURNEY_PRIZES[rank - 1]);
      money += prize;
      if (rank === 1) stats.tourneyWins = (stats.tourneyWins || 0) + 1;
      updateMoney();
      addSideXp(rank === 1 ? 120 : rank === 2 ? 80 : 50);
      toast('🏆 Balık turnuvası bitti — ' + rank + '. oldun! Ödül: +' + fmt(prize) + ' ₺', 'success', 'para');
    } else {
      toast('🏆 Balık turnuvasını ' + top.name + ' kazandı (' + (top.count | 0) + ' balık)', 'info', 'sistem');
    }
  }
  resetTourney();                                    // yeni tur: sayılar sıfırlanır, 3 saatlik sayaç yenilenir
  saveGame();
}

/* Gün değişimi: turnuva sonuçlanır + maaşlar ödenir (galeri kaldırıldı) */
function onNewDay() {
  finalizeTourney();
  if (harborEvent && gameHours() > harborEvent.deadline) harborEvent = null;
  payWorkerSalaries();
  resetTourney();
  saveGame();
}
let cargoDelivered = 0;
// Oyun içi saat (gün*24 + saat) — süreli sözleşmelerde kullanılır
const gameHours = () => day * 24 + tod;
const harborRepCount = id => harborRep[id] | 0;
function harborRepLevel(id) {
  const n = harborRepCount(id);
  return n >= 60 ? 3 : n >= 25 ? 2 : n >= 8 ? 1 : 0;
}
function addHarborRep(id, n = 1) {
  if (!id) return;
  harborRep[id] = (harborRep[id] | 0) + n;
}
let market = {}, marketDirty = false, marketNews = [];
const stats = { fish:0, treasure:0, chest:0, ore:0, sold:0, paddle:0, workerDeliveries:0,
  tourneyWins:0, shark:0 };   // görev/başarım ilerlemesi
/* ---- KAPTAN SEVİYESİ (LEVEL) VE KİLİT AÇMA ----
   Görevler, başarımlar, balık/hazine/kargo ve mini oyunlar XP verir. Seviye
   yükseldikçe bazı özelliklerin kilidi açılır (UNLOCKS). XP eğrisi doğrusal:
   Lv → Lv+1 için 100 + (Lv-1)*60 XP. En yüksek seviye: LEVEL_MAX (40). */
let level = 1, xp = 0;
const LEVEL_MAX = 40;
const xpNeeded = l => 100 + (l - 1) * 60;
const ach = {};                              // kazanılan başarımlar (id → true)
const UNLOCKS = [
  { lv:3,  id:'item:sonar',        name:'Sonar',             desc:'Eşyalar mağazasında Sonar satışa açılır' },
  { lv:4,  id:'item:fanus',        name:'Fanus',             desc:'Eşyalar mağazasında Fanus satışa açılır' },
  { lv:5,  id:'upg:turbo',         name:'Turbo Yükseltmesi', desc:'Gemi Yükseltmeleri → Turbo açılır' },
  { lv:6,  id:'item:goldhook',     name:'Altın Kanca',       desc:'Eşyalar mağazasında Altın Kanca açılır' },
  { lv:8,  id:'item:merchantseal', name:'Tüccar Mührü',      desc:'Eşyalar mağazasında Tüccar Mührü açılır' },
  { lv:10, id:'shop:war',          name:'Savaş Gemileri',    desc:'Gemi mağazasında savaş gemileri açılır' }
];
const unlockFor = id => UNLOCKS.find(u => u.id === id);
function isUnlocked(id) { const u = unlockFor(id); return !u || level >= u.lv; }
function lockLabel(id) { const u = unlockFor(id); return u ? ('🔒 Seviye ' + u.lv + ' gerekli') : ''; }
function addXp(n) {
  n = Math.round(n || 0);
  if (!(n > 0)) return;
  xp += n;
  while (level < LEVEL_MAX && xp >= xpNeeded(level)) { xp -= xpNeeded(level); level++; onLevelUp(level); }
  if (level >= LEVEL_MAX) xp = Math.min(xp, xpNeeded(LEVEL_MAX));
  xpFloat(n);
}
/* ---- XP DENGESİ ----
   Görevler (QUESTS) artık ÇOK daha fazla XP verir (QUEST_XP_MUL); görev dışı
   (balık, sandık, maden, kargo, turnuva, işçi üretimi…) tüm kaynakların XP'si
   SIDE_XP_MUL ile azaltılır. Böylece seviye atlamanın ana yolu GÖREV yapmaktır. */
const QUEST_XP_MUL = 3;      // görev XP çarpanı
const SIDE_XP_MUL  = 0.45;   // görev dışı XP çarpanı
function addSideXp(n) { addXp(Math.max(1, Math.round((n || 0) * SIDE_XP_MUL))); }
function onLevelUp(l) {
  try { beep(); } catch (_) {}
  toast('⭐ Seviye ' + l + '! Rütben yükseldi', 'success', 'sistem');
  for (const u of UNLOCKS) if (u.lv === l) toast('🔓 Açıldı: ' + u.name + ' — ' + u.desc, 'success', 'sistem');
  const row = $('levelRow'); if (row) { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 900); }
  checkAchievements();
  saveGame();
}
/* Uçan "+XP" balonu (M: juice) */
function xpFloat(n) {
  const host = $('xpFloatWrap');
  if (!host || sandbox || document.hidden) return;
  const el = document.createElement('div');
  el.className = 'xp-float'; el.textContent = '+' + n + ' XP';
  el.style.left = (44 + Math.random() * 12) + '%';
  host.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}
// Kargo ağırlığı hızı düşürür (paket başına %1.2, en fazla %25)
// Turbo artık PASİF hız değil: Shift ile süreli boost (Boost süresi aşağıda)
const speedMul = () => (1 + 0.12*upg.engine + 0.08*upg.prop) * (1 - Math.min(0.25, cargo.length * 0.012));
function curRodIdx() { for (let i = RODS.length-1; i >= 0; i--) if (ownedR[i] && rodDur[i] > 0) return i; return -1; }
// En iyi sahip olunan kürek otomatik kullanılır
function curPaddleIdx() { for (let i = PADDLES.length-1; i >= 0; i--) if (ownedP[i]) return i; return 0; }

/* ---- GEMİ ÖZELLEŞTİRME (BOYA) ----
   Renkler, gemi gövdesi/güvertesi/yelkenleri üzerine "çarpma" olarak uygulanır
   (materyaller buildHull/makeSail içinde part olarak etiketlenir). */
/* Gemi özelleştirme (boya) SİSTEMİ TAMAMEN KALDIRILDI — ilgili tüm kod silindi. */

/* ---- KAYIT: her dünya kendi bağımsız kaydını tutar ---- */
function collectSave() {
  return {
    // Sandbox'ta da kaydedilir: saklanan değer sonsuz para değil, gerçek kasa (moneyBS).
    money: sandbox ? moneyBS : money,
    ownedS:[...owned], ownedR:[...ownedR], rodDur:[...rodDur], ownedP:[...ownedP], upg:{...upg}, items:{...items},
    bait, inv:[...inv], stats:{...stats}, quests:{...quests},
    ownedSpray: [...ownedSprayers],
    ownedFurn: [...ownedFurnaces],
    krakenTh: krakenThreshold | 0,
    activeQuest, activeQuestBase, pendingQuestReward: pendingQuestReward ? { ...pendingQuestReward } : null, questIdx,
    shipIdx:ship.idx, score, tod, wxName, muted, everStarted,
    hull:ship.hull, hullMax:ship.hullMax, shipHull:{ ...shipHull }, day,
    market: JSON.parse(JSON.stringify(market)),
    marketNews: marketNews.slice(0, 12),
    fanus: { owned:fanus.owned, cap:fanus.cap, t:fanus.t, fish:fanus.fish.map(f => ({ t:'fish', name:f.name, value:f.value })) },
    mapMarks: mapMarks.map(m => ({ x:+m.x.toFixed(1), z:+m.z.toFixed(1) })),
    cargo: cargo.map(c => ({ toId:c.toId, toName:c.toName, tons:c.tons, reward:c.reward, fromName:c.fromName,
      vip:!!c.vip, expires:c.expires ?? null, bonus:c.bonus || 0 })),
    harborRep: { ...harborRep },
    tourney: { day: tourney.day, my: tourney.my | 0, startH: +(tourney.startH || 0) },
    tourneyBots: tourneyBots.map(b => ({ name: b.name, count: b.count | 0, skill: +b.skill || 0.5 })),
    // --- v5 ekonomi durumu ---
    contracts: contracts ? { ...contracts } : null,
    contractDone: { ...contractDone },
    harborEvent: harborEvent ? { ...harborEvent } : null,
    career: { stage: career.stage | 0 },
    collSets: { ...collSets },
    level, xp, ach: { ...ach },
    workers: workers.map(w => ({
      id:w.id, tier:w.tier, name:w.name, shipIdx:w.shipIdx, x:w.x, z:w.z, th:w.th, state:w.state, t:w.t,
      fromId:w.fromId, toId:w.toId, job:w.job ? { ...w.job } : null,
      earned:w.earned, deliveries:w.deliveries, homeId:w.homeId, rest:!!w.rest
    })),
    workerSeq,
    wfT: +workerFishT.toFixed(1),
    // --- Atölye & külçe işçileri ---
    workshop: { owned: !!workshop.owned },
    ingotWorkers: ingotWorkers.map(w => ({
      id:w.id, tier:w.tier, name:w.name, onDuty:!!w.onDuty,
      cur: w.cur ? { oreName:w.cur.oreName, t:w.cur.t, dur:w.cur.dur } : null,
      processed:w.processed | 0, earned:w.earned | 0,
      pending: { ...w.pending }, pendingCount:w.pendingCount | 0, pendingValue:w.pendingValue | 0
    })),
    ingotSeq, ingotDeliverySeq,
    ingotDeliveries: ingotDeliveries.map(d => ({
      id:d.id, workerId:d.workerId, workerName:d.workerName, total:d.total, created:d.created,
      ingots: d.ingots.map(x => ({ name:x.name, count:x.count, value:x.value }))
    })),
    caught: { ...caught }, cargoDelivered,
    oreSeen: { ...oreSeen },
    regionsSeen: [...regionsSeen],
    // Dünyanın kendi hazinelerinden hangileri toplandı (1/0) — dönünce aynı kalır
    tgot: treasures.slice(0, TOTAL_TREASURE).map(t => (t.got ? 1 : 0)),
    tgen: treasureGen >>> 0,
    pos:{ x:ship.x, z:ship.z, th:ship.th }
  };
}
/* ---- AKILLI KAYIT ZAMANLAYICI (Phase 2) ----
   saveGame() artık HER çağrıda serialize edip diske yazmaz. Çok kısa sürede gelen ardışık
   çağrılar (tek işlemde birkaç saveGame) BİRLEŞTİRİLİR: 900 ms sonra tek bir yazım yapılır.
   Böylece gereksiz JSON.stringify + localStorage.setItem maliyeti düşer.
   - Kritik anlarda (dünya değiştirme, sayfa kapanışı) flushSave() bekleyen kaydı ANINDA yazar.
   - Kullanıcı ilerlemesi kaybolmaz: kısa pencere (0.9 sn) + kapanışta garanti yazım. */
let _saveTimer = 0, _savePending = false;
function saveGame() {
  if (!activeWorld) return;            // seçili dünya yoksa yazacak yer yok
  _savePending = true;
  if (_saveTimer) return;              // zaten planlandı → ek çağrı birleşir (çoğaltma yok)
  _saveTimer = setTimeout(_commitSave, 900);
}
function _commitSave() {
  _saveTimer = 0;
  if (!_savePending) return;
  _savePending = false;
  if (!activeWorld) return;
  const t0 = performance.now();
  activeWorld.save = collectSave();    // serialize
  const t1 = performance.now();
  writeWorldSave(activeWorld);         // kayıt kendi localStorage anahtarına yazılır
  saveWorlds();                        // dünya listesi (meta) güncellenir
  try { localStorage.setItem(LASTSAVE_KEY, String(Date.now())); } catch (_) {}   // "son kayıt" bilgisi
  const t2 = performance.now();
  try { PERF.saveSerializeMs = t1 - t0; PERF.saveWriteMs = t2 - t1; } catch (_) {}
}
// Bekleyen kaydı beklemeden ANINDA yazar (dünya değişimi / sayfa kapanışı / kritik işlemler).
function flushSave() {
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = 0; }
  if (_savePending) _commitSave();
}
function loadFrom(d) {
  if (!d) return 0;
  migrateOreSaveData(d);      // eski "... Külçe" maden adlarını "... Cevheri"ne çevir
  money = d.money ?? 500;
  owned = new Set(d.ownedS ?? [0]);
  if (d.ownedR) for (let i = 0; i < RODS.length; i++) ownedR[i] = !!d.ownedR[i];
  rodDur = RODS.map((r, i) => (d.rodDur && isFinite(d.rodDur[i])) ? +d.rodDur[i] : r.dur);
  if (d.ownedP) for (let i = 0; i < ownedP.length; i++) ownedP[i] = !!d.ownedP[i];
  Object.assign(upg, d.upg || {});
  Object.assign(items, d.items || {});
  bait = d.bait ?? 0;
  ownedSprayers = SPRAYERS.map((_, i) => !!(d.ownedSpray && d.ownedSpray[i]));
  if (!ownedSprayers.some(Boolean)) ownedSprayers[0] = true;   // her zaman bir fısfıs olsun
  ownedFurnaces = FURNACES.map((_, i) => !!(d.ownedFurn && d.ownedFurn[i]));
  if (!ownedFurnaces.some(Boolean)) ownedFurnaces[0] = true;   // her zaman bir fırın olsun
  inv.length = 0; (d.inv || []).forEach(x => inv.push(x));
  if (d.stats) Object.assign(stats, d.stats);
  // Kraken eşiği: kayıt varsa onu kullan; yoksa mevcut balık sayısından türet
  // (yüklemde istenmeyen otomatik tetiklenme olmasın).
  krakenThreshold = (typeof d.krakenTh === 'number') ? Math.max(0, d.krakenTh | 0)
    : Math.floor((stats.fish | 0) / 50) * 50;
  level = (typeof d.level === 'number') ? clamp(d.level | 0, 1, LEVEL_MAX) : 1;
  xp = (typeof d.xp === 'number') ? Math.max(0, d.xp | 0) : 0;
  Object.keys(ach).forEach(k => delete ach[k]);
  if (d.ach && typeof d.ach === 'object') for (const k in d.ach) if (d.ach[k]) ach[k] = true;
  if (d.quests) Object.assign(quests, d.quests);
  activeQuest = d.activeQuest ?? null;
  activeQuestBase = d.activeQuestBase ?? 0;
  questIdx = (typeof d.questIdx === 'number') ? Math.max(0, d.questIdx | 0) : QUESTS.filter(q => quests[q.id]).length;
  pendingQuestReward = d.pendingQuestReward ?? null;
  qtSig = '';
  score = d.score ?? 0;
  if (typeof d.tod === 'number') tod = d.tod;
  if (typeof d.day === 'number') day = Math.max(1, d.day | 0);
  /* Tazelik: eski kayıtlarda `fresh` yok → şimdiki zamanı al (bayatlamış görünmesin) */
  for (const it of inv) if (it && it.t === 'fish' && !isFinite(it.fresh)) it.fresh = gameHours();
  if (typeof d.hullMax === 'number') ship.hullMax = clamp(d.hullMax, 30, 1000);
  if (typeof d.hull === 'number') ship.hull = clamp(d.hull, 0, ship.hullMax);
  Object.keys(shipHull).forEach(k => delete shipHull[k]);
  if (d.shipHull && typeof d.shipHull === 'object') for (const k of Object.keys(d.shipHull)) { const v = d.shipHull[k]; if (v && typeof v.hull === 'number') shipHull[k] = { hull: v.hull }; }
  shipHull[ship.idx] = { hull: ship.hull };
  if (d.market && typeof d.market === 'object') market = d.market;
  if (Array.isArray(d.marketNews)) marketNews = d.marketNews.filter(n => n && n.txt).slice(0, 12);
  fanus.owned = false; fanus.cap = FANUS_START; fanus.fish = []; fanus.t = 0;
  if (d.fanus && typeof d.fanus === 'object') {
    fanus.owned = !!d.fanus.owned;
    fanus.cap = clamp((d.fanus.cap | 0) || FANUS_START, FANUS_START, FANUS_MAX);
    fanus.t = Math.max(0, +d.fanus.t || 0);
    fanus.fish = Array.isArray(d.fanus.fish)
      ? d.fanus.fish.filter(f => f && FISH.some(x => x.name === f.name)).map(f => ({ t:'fish', name:f.name, value:+f.value || 0 }))
      : [];
    if (fanus.fish.length > fanus.cap) fanus.fish.length = fanus.cap;
  }
  pendingMapMarks = Array.isArray(d.mapMarks) ? d.mapMarks.map(m => ({ x:+m.x, z:+m.z })).filter(m => isFinite(m.x) && isFinite(m.z)) : [];
  cargo = Array.isArray(d.cargo) ? d.cargo.filter(c => c && isFinite(c.reward)).map(c => ({
    toId: String(c.toId || ''), toName: String(c.toName || 'Liman'),
    tons: clamp(+c.tons || 1, 1, 5), reward: Math.max(0, Math.round(+c.reward || 0)),
    fromName: String(c.fromName || 'Liman'),
    vip: !!c.vip, expires: (c.expires == null ? null : +c.expires), bonus: clamp(+c.bonus || 0, 0, 1)
  })) : [];
  Object.keys(harborRep).forEach(k => delete harborRep[k]);
  if (d.harborRep && typeof d.harborRep === 'object')
    for (const k in d.harborRep) { const v = d.harborRep[k] | 0; if (v > 0) harborRep[k] = v; }
  if (d.tourney && typeof d.tourney === 'object') {
    tourney = { day: d.tourney.day | 0, my: Math.max(0, d.tourney.my | 0), startH: isFinite(d.tourney.startH) ? +d.tourney.startH : gameHours(), done: false };
    tourneyBots = Array.isArray(d.tourneyBots)
      ? d.tourneyBots.filter(b => b && b.name).map(b => ({
          name: String(b.name), count: Math.max(0, b.count | 0), skill: clamp(+b.skill || 0.5, 0.2, 1)
        }))
      : [];
    if (tourney.day !== day || !tourneyBots.length) resetTourney();
  } else resetTourney();
  /* v5 ekonomi durumu (eski kayıtlarda alan yok → güvenli varsayılan) */
  contracts = (d.contracts && typeof d.contracts === 'object') ? { ...d.contracts } : null;
  contractDone = {};
  if (d.contractDone && typeof d.contractDone === 'object') for (const k in d.contractDone) contractDone[k] = d.contractDone[k] | 0;
  harborEvent = (d.harborEvent && typeof d.harborEvent === 'object') ? { ...d.harborEvent } : null;
  career = { stage: clamp((d.career && d.career.stage) | 0, 0, CAREER.length) };
  collSets = {};
  if (d.collSets && typeof d.collSets === 'object') for (const k in d.collSets) if (d.collSets[k]) collSets[k] = true;
  Object.keys(caught).forEach(k => delete caught[k]);
  if (d.caught && typeof d.caught === 'object') for (const k in d.caught) { const v = d.caught[k] | 0; if (v > 0) caught[k] = v; }
  // Maden defteri: eski kayıtlarda alan yok → envanterdeki madenlerden türetilir
  Object.keys(oreSeen).forEach(k => delete oreSeen[k]);
  if (d.oreSeen && typeof d.oreSeen === 'object') for (const k in d.oreSeen) { const v = d.oreSeen[k] | 0; if (v > 0) oreSeen[k] = v; }
  for (const it of inv) if (it.t === 'ore' && !oreSeen[it.name]) oreSeen[it.name] = 1;
  cargoDelivered = Math.max(0, d.cargoDelivered | 0);
  if (Array.isArray(d.regionsSeen)) { regionsSeen.clear(); d.regionsSeen.forEach(id => regionsSeen.add(id)); }
  muted = !!d.muted; everStarted = !!d.everStarted;
  if (d.wxName && WEATHER[d.wxName]) { wxName = d.wxName; tgt = { ...WEATHER[d.wxName] }; cur = { ...WEATHER[d.wxName] }; }
  if (d.pos) { ship.x = d.pos.x; ship.z = d.pos.z; ship.th = d.pos.th; }
  boostT = 0; boostCd = 0;
  // İşçi kaptanlar: modelleri yeniden kur, rota durumunu geri yükle
  clearWorkerModels();
  workers = Array.isArray(d.workers) ? d.workers.filter(w => w && WORKER_TIERS[w.tier]).map(w => ({
    id: w.id | 0, tier: clamp(w.tier | 0, 0, WORKER_TIERS.length - 1), name: String(w.name || 'Kaptan'),
    shipIdx: clamp(w.shipIdx | 0, 0, builders.length - 1),
    x: +w.x || 0, z: +w.z || 0, th: +w.th || 0, v: 0,
    state: (w.state === 'sailing' || w.state === 'loading') ? w.state : 'loading', t: Math.max(0, +w.t || 0),
    fromId: w.fromId || null, toId: w.toId || null, job: w.job || null, rest: !!w.rest,
    earned: Math.max(0, +w.earned || 0), deliveries: Math.max(0, w.deliveries | 0), homeId: w.homeId || null
  })) : [];
  workerSeq = Math.max(1, d.workerSeq | 0, ...workers.map(w => w.id + 1), 1);
  workerFishT = (typeof d.wfT === 'number' && isFinite(d.wfT)) ? clamp(+d.wfT, 0, 59.9) : 0;
  for (const w of workers) spawnWorkerModel(w);
  updateWorkerHud();
  // --- Atölye & külçe işçileri (yeni sistem; eski kayıtlarda alan yok → varsayılan) ---
  loadWorkshopState(d);
  return d.shipIdx ?? 0;
}
/* ---- DÜNYALAR (en fazla 5, her biri kendi kaydına sahip) ---- */
const MODES = [
  { id:'normal',  t:'Normal Oyun', d:'Klasik oynanış — ilerleme kaydedilir',      tag:'Varsayılan' },
  { id:'sandbox', t:'Sandbox',     d:'Sınırsız para — ilerleme yine de kaydedilir', tag:'Serbest' },
  { id:'hunt',    t:'Hazine Avı',  d:'90 saniyede 8 hazine topla',                tag:'Zamana Karşı' }
];
let worlds = [], activeWorld = null;
// Her dünya KENDİ localStorage anahtarında saklanır: her dünyanın gemisi,
// eşyaları, başarımları ve parası birbirinden tamamen ayrıdır.
const worldSaveKey = id => 'acikdeniz_world_save_' + id;
function loadWorlds() {
  try {
    const d = JSON.parse(localStorage.getItem(WORLDS_KEY));
    worlds = Array.isArray(d) ? d : [];
    worlds.forEach(w => { if (w && w.pruned) w.save = null; });
  }
  catch (e) { worlds = []; }
}
// Dünya kayıtlarını kendi anahtarlarından belleğe yükler
function loadWorldSaves() {
  worlds.forEach(w => {
    if (w.pruned) return;                         // budanmış kayıt → yeni dünya gibi açılır
    try {
      const d = JSON.parse(localStorage.getItem(worldSaveKey(w.id)));
      if (d) w.save = d;
    } catch (e) {}
  });
}
/* Depolama bütçesi: toplam dünya kaydı boyutu (anahtar + veri) */
function _lsEntryBytes(k) { try { const v = localStorage.getItem(k); return v ? (v.length + k.length) : 0; } catch (_) { return 0; } }
function worldSavesBytes() { let n = 0; for (const w of worlds) n += _lsEntryBytes(worldSaveKey(w.id)); return n; }
/* Bütçe aşıldıysa en eski dünyaların kayıtlarını siler (aktif dünya ve en yeni
   WORLD_SAVE_KEEP dünya korunur). Silinen kayıtlar "pruned" olarak işaretlenir. */
function pruneWorldSaves(keepId) {
  let total = worldSavesBytes();
  if (total <= WORLD_SAVE_BUDGET) return false;
  const cand = worlds.filter(w => w.id !== keepId).sort((a, b) => (b.created || 0) - (a.created || 0));
  let removed = false;
  for (let i = WORLD_SAVE_KEEP; i < cand.length && total > WORLD_SAVE_BUDGET; i++) {
    const w = cand[i], k = worldSaveKey(w.id);
    const had = _lsEntryBytes(k);
    if (!had) continue;
    try { localStorage.removeItem(k); } catch (_) {}
    total -= had; w.save = null; w.pruned = true; removed = true;
  }
  return removed;
}
function writeWorldSave(w) {
  if (!w || !w.save) return;
  const key = worldSaveKey(w.id);
  let raw;
  try { raw = JSON.stringify(w.save); } catch (_) { return; }
  try {
    localStorage.setItem(key, raw);
    w.pruned = false;
    pruneWorldSaves(w.id);                        // bütçeyi aşma
    return;
  } catch (_) { /* kota doldu → eski kayıtları boşaltıp tekrar dene */ }
  try {
    const victims = worlds.filter(x => x.id !== w.id).sort((a, b) => (a.created || 0) - (b.created || 0));
    for (const v of victims) {
      const vk = worldSaveKey(v.id);
      const had = _lsEntryBytes(vk);
      if (had) { try { localStorage.removeItem(vk); } catch (_) {} v.save = null; v.pruned = true; }
      try { localStorage.setItem(key, raw); w.pruned = false; saveWorlds(); return; } catch (_) {}
    }
  } catch (_) {}
  toast('⚠️ Kayıt başarısız — tarayıcı depolaması dolu olabilir (eski dünyaları silmeyi dene)');
}
function saveWorlds() {
  try {
    // liste yalnızca meta bilgisi tutar; asıl kayıtlar ayrı anahtarlarda
    localStorage.setItem(WORLDS_KEY, JSON.stringify(worlds.map(w => ({
      id:w.id, name:w.name, mode:w.mode, seed:w.seed, created:w.created, pruned: w.pruned ? 1 : undefined
    }))));
  } catch (e) { toast('⚠️ Kayıt başarısız — tarayıcı depolaması kapalı olabilir'); }
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(SETTINGS)); } catch (e) {} }
function loadSettings() {
  try {
    const d = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (!d) return;
    if (typeof d.volume === 'number' && d.volMaster === undefined) d.volMaster = d.volume;   // eski kayıt → ana ses
    Object.assign(SETTINGS, d);
  } catch (e) {}
}
function newWorld(name, mode, seed) {
  const sd = (typeof seed === 'number' && isFinite(seed) && (seed >>> 0)) ? (seed >>> 0)
    : (((Math.random() * 0x7ffffffe) | 0) + 1);
  const w = {
    id: 'w' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
    name: (name || 'Yeni Dünya').slice(0, 24),
    mode: MODES.some(m => m.id === mode) ? mode : 'normal',
    seed: sd, created: Date.now(), save: null
  };
  worlds.push(w); saveWorlds();
  return w;
}
// Eski tek-kayıt sürümünü ilk dünyaya taşır (eski oyuncular ilerlemesini kaybetmesin)
function migrateLegacy() {
  try {
    if (worlds.length) return;
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!d) return;
    const w = newWorld('Eski Dünya', 'normal');
    w.save = d; writeWorldSave(w); saveWorlds();
    localStorage.removeItem(SAVE_KEY);
  } catch (e) {}
}
// Oyun durumunu başlangıç değerlerine döndürür (yeni dünya / dünya değiştirme)
function resetRun() {
  if (krakenActive) { try { krakenClose(); } catch (_) {} }   // aktif boss varsa kapat
  krakenThreshold = 0;
  money = 500;
  owned = new Set([0]);
  for (let i = 0; i < RODS.length; i++) ownedR[i] = i === 0;
  rodDur = RODS.map(r => r.dur);
  for (let i = 0; i < PADDLES.length; i++) ownedP[i] = i === 0;
  ownedSprayers = [true, false, false, false, false];
  ownedFurnaces = [true, false, false, false, false];
  Object.keys(upg).forEach(k => upg[k] = 0);
  Object.keys(stats).forEach(k => stats[k] = 0);
  for (const k in items) items[k] = false;
  fanus.owned = false; fanus.cap = FANUS_START; fanus.fish.length = 0; fanus.t = 0;
  bait = 0; inv.length = 0;
  Object.keys(caught).forEach(k => delete caught[k]);
  Object.keys(oreSeen).forEach(k => delete oreSeen[k]);
  Object.keys(harborRep).forEach(k => delete harborRep[k]);
  resetTourney();
  clearWorkerModels(); workers = []; workerSeq = 1; workerFishT = 0; updateWorkerHud(); resetWorkshopState();
  Object.keys(quests).forEach(k => delete quests[k]);
  questIdx = 0; activeQuest = null; activeQuestBase = 0; pendingQuestReward = null;
  score = 0; everStarted = false;
  level = 1; xp = 0; Object.keys(ach).forEach(k => delete ach[k]);
  sharkPity = 0;
  boostT = 0; boostCd = 0;
  tod = 10; wxName = 'clear'; tgt = { ...WEATHER.clear }; cur = { ...WEATHER.clear };
  if (miniG) { miniG = null; $('fishGame').classList.remove('open'); }
  if (digG) { digG = null; $('digGame').classList.remove('open'); }
  if (fishing) { fishing.bobber.visible = fishing.line.visible = false; fishing = null; }
  clearReelTicks();
  cutscene = null; cutsceneLid = null;
  $('cutscene').classList.remove('open'); $('csReelPanel').classList.remove('open'); document.body.classList.remove('in-cutscene', 'in-minigame');
  ship.idx = 0; ship.thr = 0; ship.v = 0; ship.rud = 0;
  ship.x = 0; ship.z = 0; ship.th = 0.2;             // yeni dünyada başlangıç noktası
  ship.hullMax = hullMaxOf(getModel(0)); ship.hull = ship.hullMax;   // Kalyon: 120 (100 ile gelme hatası düzeltildi)
  ship.collT = 0; ship.stormAcc = 0;
  Object.keys(shipHull).forEach(k => delete shipHull[k]);
  cancelRepair();                                    // bekleyen tamir işi varsa iptal
  mapMarks = []; pendingMapMarks = [];
  cargo = []; cargoJobs = null; cargoDelivered = 0;
  Object.keys(caught).forEach(k => delete caught[k]);
  market = {}; marketDirty = false; marketSlotLast = -1; marketNews = [];
  day = 1;
  regionsSeen.clear(); lastRegionIdx = -1;
    if (harborOpen) { harborOpen = false; harborIsland = null; harborScreen = 'home'; const hb = $('harbor'); if (hb) hb.classList.remove('open'); document.body.classList.remove('harbor-open'); harborSel = null; harborSelGood = null; stageModelKey = null; clearPreview(); setPreviewBg('studio'); }
}
/* ---- DENİZ/ADA KONTROLÜ (GÜVENLİ BAŞLANGIÇ) ----
   Dünya oluşturulurken/yüklenirken gemi bazen bir adanın kara parçasının
   İÇİNDE veya tepesinde doğuyordu (rastgele ada yerleşimi başlangıç noktasına
   denk geliyordu). Aşağıdaki yardımcılar bir noktanın açık denizde olup
   olmadığını GERÇEK kıyı hattına (shoreAt) göre ölçer ve gerekirse en yakın
   yeterli açık deniz noktasına taşır. */
const SPAWN_CLEAR = 26;   // geminin kıyıdan istenen güvenli açıklığı (gövde yarı-kirişi + baş/kıç payı)
const SPAWN_KEEP  = 6;    // yüklenen dünyada: bu açıklıktan fazlaysa konum su üstünde → dokunulmaz (yanaşmış gemi korunur)
// (x,z) noktasının en yakın ada kıyısına işaretli mesafesi (negatif = kara parçasının içinde).
function seaClearance(x, z) {
  let minC = Infinity;
  for (const I of ISLANDS) {
    const dx = x - I.x, dz = z - I.z, d = Math.hypot(dx, dz);
    const shore = I.shore ? shoreAt(I, Math.atan2(dz, dx)) : I.R * 1.15;   // kıyı pişmemişse güvenli tahmin
    const c = d - shore;
    if (c < minC) minC = c;
  }
  return minC;
}
// Nokta yeterli açıklıkta açık denizde mi? (kara parçasının içinde/üstünde değil)
function isSeaAt(x, z) { return seaClearance(x, z) >= SPAWN_CLEAR; }
// Konum istenen açıklıktan (keep) iyiyse aynen döner; aksi halde dışa doğru
// spiral tarayarak (en yakın önce) yeterli açık deniz noktasını bulur.
//   keep = SPAWN_CLEAR → her hâlükârda açık denize yerleş (yeni dünya / MP doğuşu)
//   keep = SPAWN_KEEP  → yalnızca gerçekten karaya oturmuşsa taşı (kayıttan yükleme)
function findSeaSpawn(x0, z0, keep) {
  x0 = +x0 || 0; z0 = +z0 || 0;
  if (keep == null) keep = SPAWN_KEEP;
  if (seaClearance(x0, z0) >= keep) return { x: x0, z: z0 };
  let best = null, bestC = -Infinity;
  for (let ring = 1; ring <= 48; ring++) {
    const rad = ring * 45, steps = Math.max(16, ring * 8);
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      const x = x0 + Math.cos(a) * rad, z = z0 + Math.sin(a) * rad;
      const c = seaClearance(x, z);
      if (c >= SPAWN_CLEAR) return { x: +x.toFixed(2), z: +z.toFixed(2) };
      if (c > bestC) { bestC = c; best = { x, z }; }
    }
  }
  // Tarama yetersiz kaldıysa: tüm adaların erişebileceği en uzak noktanın ötesi garantili açık denizdir.
  let far = 0;
  for (const I of ISLANDS) far = Math.max(far, Math.hypot(I.x, I.z) + I.R * 1.2);
  const a = (x0 || z0) ? Math.atan2(z0, x0) : 0, R = far + 400;
  const p = { x: +(Math.cos(a) * R).toFixed(2), z: +(Math.sin(a) * R).toFixed(2) };
  return seaClearance(p.x, p.z) >= keep ? p : (best || p);
}
// Adaları / hazineleri / balık sürülerini dünya tohumuna göre yeniden kurar.
function generateWorld(seed, tgen) {
  seedWorldRng(seed);
  treasureWorldSeed = (seed >>> 0) || 1;
  treasureGen = (typeof tgen === 'number' && isFinite(tgen)) ? (tgen >>> 0) : 0;
  // Yüzen variller dünya değişiminde sahneden kaldırılır
  barrels.forEach(b => { CULL.drop(b.g); scene.remove(b.g); });
  barrels.length = 0;
  islandObjs.forEach(o => {
    CULL.drop(o.g);
    scene.remove(o.g);
    o.g.traverse(x => { if (x.isMesh && x.geometry) x.geometry.dispose(); });
  });
  islandObjs.length = 0;
  harborIslands.length = 0;
  harborLamps.length = 0;
  harborById.clear();                  // Phase 2: eski dünyanın liman indeksi geçersiz
  lighthouseBeam = null; lighthouseLight = null; lighthouseAtmo = null; atmoMat = null; beamMat = null;
  ISLANDS = genIslands(seed);
  updateIslandUniform();
  ISLANDS.forEach(buildIsland);
  rebuildHarborIndex();                // Phase 2: yeni dünyanın liman arama indeksini kur
  try { if (GLB) GLB.decorateWorld(); } catch (_) {}   // GLB çevre/liman dekorasyonu (fallback: prosedürel)
  placeSchools();
  placeTreasures(treasureGen);
  lastFishCount = -1;
}
function applyWorldMode(mode) {
  gameMode = 'normal';
  if (mode === 'sandbox') { sandbox = true; gameMode = 'sandbox'; moneyBS = money; money = 999999999; sbClear(); sbTogglePanel(false); const tg = $('sbToggle'); if (tg) tg.style.display = ''; }
  else if (mode === 'hunt')   { gameMode = 'hunt';   startHunt(); }
  try { sbInit(); } catch (_) {}   // liman ışınlama düğmeleri dünya üretildikten sonra kurulsun
  updateMoney(false);            // yüklemede sayaç animasyonu/rozet olmasın
}
// Bir dünyayı yükler: kayıt + ada düzeni + mod
function applyWorld(w) {
  if (!w) return;
  // Kayıt bellekte yoksa (geç yükleme) diski bir kez dene; budanmışsa kullanıcıyı bilgilendir.
  if (!w.save && !w.pruned) {
    try { const raw = localStorage.getItem(worldSaveKey(w.id)); if (raw) w.save = JSON.parse(raw); } catch (_) {}
  }
  if (w.pruned && !w.save) toast('⚠️ "' + w.name + '" kaydı depolama sınırı nedeniyle temizlendi — yeni dünya olarak devam ediliyor', 'warn', 'sistem');
  clearMode();                          // önceki modu temizle (sandbox parası geri gelir)
  resetRun();
  activeWorld = w;
  try { localStorage.setItem(LASTW_KEY, w.id); } catch (e) {}
  const shipIdx = w.save ? loadFrom(w.save) : 0;
  const savedTGen = (w.save && typeof w.save.tgen === 'number' && isFinite(w.save.tgen)) ? (w.save.tgen >>> 0) : 0;
  generateWorld(w.seed, savedTGen);
  // Toplanmış hazineler geri gelmesin diye kayıtlı hazine durumu uygulanır
  applyTreasureState(w.save && w.save.tgot, savedTGen);
  // Hazine haritası X işaretleri (hazineler yeni üretildiği için yeniden kurulur)
  restoreMapMarks(pendingMapMarks);
  pendingMapMarks = [];
  // Başlangıç/konum bir adanın kara parçasına (içine veya tepesine) denk gelirse
  // gemiyi en yakın açık deniz noktasına taşı. Yeni dünyada her hâlükârda açık
  // denize yerleş; kayıttan yüklemede yalnızca gerçekten karaya oturmuşsa taşı
  // (limana yanaşmış gemi korunur).
  const sp = findSeaSpawn(ship.x, ship.z, w.save ? SPAWN_KEEP : SPAWN_CLEAR);
  ship.x = sp.x; ship.z = sp.z;
  // Dünya oluşturma VE dünyaya giriş: ilk 10 dk GÜNEŞLİ başlar, sonra hava değişebilir.
  if (!w.save) tod = rnd(8, 11);
  startSunnyGrace();
  applyWorldMode(w.mode);
  selectShip(owned.has(shipIdx | 0) ? (shipIdx | 0) : 0);
  applyItems();
  $('scoreTxt') && ($('scoreTxt').textContent = score + ' / ' + TOTAL_TREASURE);
  updateMenuWorldTag();
}
function updateMenuWorldTag() {
  const el = $('menuWorldTag'); if (!el) return;
  if (!activeWorld) { el.textContent = 'Henüz dünya yok — bir dünya oluştur'; el.classList.add('none'); }
  else {
    el.classList.remove('none');
    const md = MODES.find(m => m.id === activeWorld.mode) || MODES[0];
    el.textContent = activeWorld.name + ' · ' + md.t;
  }
  syncMenuWorldButtons();
  updateMenuProfile();
}
/* ---- ANA MENÜ PROFİL BİLGİLERİ (sol alt) ----
   Kaptan seviyesi, prestij seviyesi/puanı, aktif dünya ve son kayıt zamanı.
   Büyük dashboard kartı DEĞİL: atmosferle uyumlu küçük tipografik satırlar.
   Yalnız metin değişince DOM'a yazılır; menü açıkken ~3 Hz güncellenir. */
let mmProfT = 0;
function mmLastSaveText() {
  let t = 0;
  try { t = +localStorage.getItem(LASTSAVE_KEY) || 0; } catch (_) {}
  if (!t) return (activeWorld && activeWorld.save) ? 'kayıtlı' : '—';
  const d = new Date(t), now = new Date();
  const diff = Math.max(0, (now - d) / 1000);
  const hh = String(d.getHours()).padStart(2, '0'), mi = String(d.getMinutes()).padStart(2, '0');
  if (diff < 60) return 'az önce';
  if (diff < 3600) return Math.floor(diff / 60) + ' dk önce';
  if (d.toDateString() === now.toDateString()) return hh + ':' + mi;
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' }) + ' · ' + hh + ':' + mi;
}
function updateMenuProfile() {
  const set = (id, txt) => { const el = $(id); if (el && el.textContent !== txt) el.textContent = txt; };
  set('mmCaptainLevel', 'Seviye ' + (level | 0));
  let pl = 0, pp = 0;
  try { pl = Prestige.level() | 0; pp = Math.max(0, Prestige.points() | 0); } catch (_) {}
  set('mmPrestigeLevel', String(pl));
  set('mmPrestigePoints', fmt(pp));
  set('mmLastSave', mmLastSaveText());
  const fill = $('mmXpFill');
  if (fill) {
    const need = Math.max(1, xpNeeded(level | 0));
    const w = Math.round(clamp((xp || 0) / need, 0, 1) * 100) + '%';
    if (fill.style.width !== w) fill.style.width = w;
  }
}
/* Hiç dünya yokken ana menüde "Oyuna Başla" + "Dünyalar" yerine tek
   "Dünya Oluştur" düğmesi gösterilir (ilk giriş deneyimi). */
function syncMenuWorldButtons() {
  const none = worlds.length === 0;
  const st = $('menuStart'), wl = $('menuWorlds'), cw = $('menuCreateWorld');
  if (st) st.style.display = none ? 'none' : '';
  if (wl) wl.style.display = none ? 'none' : '';
  if (cw) cw.style.display = none ? '' : 'none';
}
function createWorld(name, mode, seed) {
  if (mpWorldLocked()) { toast('🌐 Çok oyunculu dünyadasın — ayrılana kadar yeni dünya oluşturamazsın'); return; }
  if (activeWorld) flushSave();          // yeni dünyaya geçmeden önce mevcut dünyanın son hâli yazılır
  const w = newWorld(name, mode, seed);
  applyWorld(w);
  startGame();
  toast('🌍 "' + w.name + '" dünyası oluşturuldu — iyi seyirler!');
}
function enterWorld(id, force) {
  if (krakenActive) { try { krakenClose(); } catch (_) {} }   // dünya değişiminde boss takılı kalmasın
  if (!force && mpWorldLocked()) { toast('🌐 Çok oyunculu dünyadasın — önce dünyadan ayrıl'); return; }
  const w = worlds.find(x => x.id === id); if (!w) return;
  if (activeWorld && activeWorld.id !== id) flushSave();   // aktif dünyanın son halini yaz
  applyWorld(w);
  startGame();
  toast('🌍 "' + w.name + '" yüklendi');
}
function deleteWorld(id) {
  if (mpWorldLocked()) { toast('🌐 Çok oyunculu dünyadasın — dünya silemezsin'); return; }
  const i = worlds.findIndex(x => x.id === id); if (i < 0) return;
  const nm = worlds[i].name;
  const wasActive = activeWorld && activeWorld.id === id;
  worlds.splice(i, 1);
  try { localStorage.removeItem(worldSaveKey(id)); } catch (e) {}   // dünyanın kaydını da sil
  saveWorlds();
  if (wasActive) { activeWorld = null; try { localStorage.removeItem(LASTW_KEY); } catch (e) {} }
  toast('🗑 "' + nm + '" dünyası silindi');
  openSub('Dünyalar', true);
  updateMenuWorldTag();
}
function applyItems() {
  // Eşya etkileri (radar/sonar/hız/gövde/satış/tamir) canlı okunur; ayrıca HUD paneli yok.
}

/* ---- YÜKSELTMELER (3D) ---- */
function applyUpgrades() {
  const m = ship.model; if (!m) return;
  // Gövde: her geminin kendi temel dayanıklılığı + yükseltme bonusu. Mevcut gövde korunur (yaralanma durumu değişmez).
  ship.hullMax = hullMaxOf(m);
  ship.hull = clamp(ship.hull, 0, ship.hullMax);
  shipHull[ship.idx] = { hull: ship.hull };
  const _baseDg = SETTINGS.dist === 'near' ? 900 : SETTINGS.dist === 'far' ? 2800 : 1700;
  RENDER_DIST = _baseDg + (upg.radar || 0) * 250;   // radar yükseltmesi görüş menzilini artırır
  if (m.upgG) m.group.remove(m.upgG);
  const g = new THREE.Group(), dY = m.dY || 1, L = m.L;
  m.props = m.baseProps ? m.baseProps.slice() : [];   // gemiye özel dönen parçalar (çark, ağ makarası) korunur
  if (upg.prop > 0) {
    // Kıç tahrik: şaft + askı + alt omurga + dümen + bronz pervane (seviye → kanat sayısı/yarıçap)
    const lv = upg.prop, r = 0.32 + lv * 0.08, y = -0.45, zs = -L / 2;
    const steel = M(0x8a9298, 0.3, 0.9), dark = M(0x2c343c, 0.42, 0.5);
    const shaft = mcyl(0.055, 0.065, 0.9 + lv * 0.12, steel, 0, y, zs + 0.25, 12);
    shaft.rotation.x = Math.PI / 2; g.add(shaft);
    g.add(mbox(0.11, 0.82, 0.22, dark, 0, y + 0.42, zs + 0.55));       // şaft askısı
    g.add(mbox(0.36, 0.12, 0.6, dark, 0, y + 0.84, zs + 0.55));        // gövde bağlantı plakası
    g.add(mbox(0.09, 0.46, 0.75, dark, 0, y - 0.3, zs + 0.2));         // alt omurga (skeg)
    g.add(mbox(0.07, 0.8, 0.44, steel, 0, y + 0.02, zs - 0.42));       // dümen (pervanenin ardında)
    const prop = buildPropUnit(r, 3 + lv);
    prop.position.set(0, y, zs - 0.14); m.props.push(prop); g.add(prop);
    if (lv >= 3) {                                                     // kavitasyon halkası (en üst seviye)
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.4, r * 1.32, 0.2, 18, 1, true), steel);
      noz.rotation.x = Math.PI / 2; noz.position.set(0, y, zs - 0.32); g.add(noz);
    }
  }
  if (upg.engine > 0) {
    const lv = upg.engine;
    g.add(mbox(0.36 + lv*0.05, 0.5, 0.75, M(0x2c3e50,0.5,0.3), 0, 0.55, -L/2 - 0.35));
    g.add(mcyl(0.06,0.06,0.9,M(0x555c62,0.4,0.7),0,0.05,-L/2-0.3));
    const mp = new THREE.Group(); mp.position.set(0,-0.4,-L/2-0.3);
    for (let i = 0; i < 3; i++) {
      const a = i/3*6.283;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.04,0.3,0.1),M(0x9aa0a6,0.4,0.8));
      b.position.set(Math.cos(a)*0.15,Math.sin(a)*0.15,0); b.rotation.z = a+0.6; mp.add(b);
    }
    m.props.push(mp); g.add(mp);
  }
  if (upg.turbo > 0) {
    g.add(mcyl(0.22,0.26,0.55,M(0x3d4750,0.4,0.7),0,dY+0.5,-L/2+1.0,14));
    g.add(mcyl(0.08,0.08,0.42,M(0x222831,0.4,0.7),0,dY+0.95,-L/2+1.0,10));
    g.add(mcyl(0.27,0.27,0.1,M(0xe8e8e8,0.4),0,dY+0.79,-L/2+1.0,14));
  }
  if (upg.hull > 0) {
    // Gövde zırhı: yan plakalar gövde eğimini takip eder + perçin + altın kuşak + baş/kıç takviye
    const plate = withTexture(M(0x8d99a6, 0.34, 0.82), 'metal', 2, 2), rivet = M(0x59636e, 0.4, 0.9), trim = M(0xc9a24a, 0.35, 0.6);
    const B2 = (m.B || 4) * 0.46;                    // gövde yan yüzü (yaklaşık)
    const y = (m.dY || 1) * 0.18;                    // su hattı hizası
    const pH = (m.dY || 1) * 0.5 + 0.3;              // plaka yüksekliği
    const n = upg.hull + 1, seg = L * 0.46 / n;
    for (const sd of [-1, 1]) for (let i = 0; i < n; i++) {
      const z = -L * 0.30 + seg / 2 + i * seg;
      const hp = buildHullPlate(L, y, pH, B2, seg, sd, plate, rivet, trim);
      hp.children.forEach(c => { c.position.z += z; });
      g.add(hp);
    }
    const bow = mbox(0.2, pH * 0.9, L * 0.14, plate, 0, y + 0.2, L * 0.44); bow.rotation.x = -0.28; g.add(bow);
    g.add(mbox(0.24, pH * 1.15, 0.3, plate, 0, y - 0.05, -L * 0.47));   // kıç takviyesi
    g.add(mbox((m.B || 4) * 0.96, 0.14, 0.28, trim, 0, y + pH * 0.5, L * 0.5));
  }
  if (upg.radar > 0) {
    // Radar / menzil yükseltmesi: direk + dönen bar-çanak anten (seviyeye göre büyür)
    const rp = (m.radar && m.radar.position) ? m.radar.position : { x: 0, y: dY + 2.6, z: -L * 0.15 };
    const unit = buildRadarUnit(0.7 + upg.radar * 0.3);
    unit.position.set(rp.x, rp.y, rp.z);
    if (unit.userData.spin) m.props.push(unit.userData.spin);   // anten Y ekseninde sürekli döner
    g.add(unit);
  }
  m.upgG = g; m.group.add(g);
  if (items.lantern && !m.spot) {
    // Fener: önü ve denizi aydınlatan güçlü spot ışığı (görünür huzme modeli yok)
    const spot = new THREE.SpotLight(0xfff2cc, 0, 460, 1.0, 0.35, 1.1);
    spot.position.set(0, dY + 2.0, L*0.16);
    spot.target.position.set(0, -3, L*1.7);          // ileri ve hafif aşağı → denize vurur
    m.group.add(spot, spot.target);
    m.spot = spot;
  }
}
/* ============================================================
   MENÜ KATMANI ETKİLEŞİM DENETİMİ (tek kaynak)
   ------------------------------------------------------------
   Kök neden: #menu.hide yalnız opacity:0 + pointer-events:none
   uyguluyordu. CSS'te pointer-events ALT ELEMANDA yeniden
   açılabildiği için (#menuMain, #menuVersion, #menu.sub #menuSub)
   görünmez menü oyun tuvalinin üzerinde tıklama yutuyordu.
   Burada katman kapatılırken:
     · .hide sınıfı + visibility:hidden (CSS)
     · alt ekran sınıfları (.shop/.sub) sıfırlanır
     · `inert` özniteliği eklenir → tıklama, odak ve erişilebilirlik
       ağacı tamamen kapanır (görünmez panel kalmaz)
   ============================================================ */
function setMenuLayer(open) {
  const mn = $('menu'); if (!mn) return;
  const hidden = !open;
  if (hidden) {
    mn.classList.remove('shop', 'sub');
    menuSel = null; curSub = null;
    try { updateActionBar(); } catch (_) {}
  }
  mn.classList.toggle('hide', hidden);
  try { mn.toggleAttribute('inert', hidden); } catch (_) {}
  mn.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  document.body.classList.toggle('in-menu', open);
}
function pauseGame() {
  started = false; menuOpen = true;
  setMenuLayer(true);               // menü katmanı görünür + etkileşimli + inert KAPALI
  hudHideDockPrompt();          // menüde bayat «yanaş» istemi kalmasın
  // Ses aniden kesilmesin: yumuşakça kısıp sonra askıya al
  if (AC && AC.state === 'running') { fadeMaster(0, 0.5); setTimeout(() => { if (!started && AC && AC.state === 'running') AC.suspend(); }, 580); }
  saveGame();
  const mn = $('menu');
  mn.classList.remove('hide','shop','sub');
  menuSel = null; curSub = null; clearPreview();
  updateActionBar();
  if (everStarted) $('menuStart').textContent = 'Devam Et';
  updateWorkerHud();               // ESC menüsü sağ panelini güncelle
  updateMenuProfile();             // ana menü profil satırları (seviye/prestij/son kayıt)
}
function startGame() {
  if (!activeWorld) { openSub('Dünyalar'); return; }   // dünya yok → önce oluştur
  started = true; everStarted = true; menuOpen = false;
  // Devam eden grafik çapraz geçişi varsa iptal et (oyuna dönerken ekran temiz kalsın)
  try { if (GFXW.pending || GFXW.active) { GFXW.pending = false; GFXW.pendingApply = null; GFXW.active = false; GFXW.lockCam = false; if (GFXW.el) _gfxWipeHide(); } } catch (_) {}
  // NOT: Görev HUD'u yalnız oyuncu "Görevi Al" dediğinde görünür (otomatik gösterme yok).
  if (mapOpen) toggleMap();
  // GUI geçişi: menüden oyuna dönerken HUD yumuşakça belirsin (display değişiminden bağımsız)
  document.body.classList.add('hud-enter');
  setTimeout(() => document.body.classList.remove('hud-enter'), 620);
  setMenuLayer(false);              // menü katmanı tamamen kapanır (görünmez tıklama alanı kalmaz)
  // Ses geri gelsin — aniden değil, yumuşakça aç
  initAudio();
  if (AC) {
    const up = () => fadeMaster(muted ? 0 : SETTINGS.volMaster, 0.5);
    if (AC.state === 'suspended') AC.resume().then(up).catch(() => {}); else up();
  }
  // 1. şahıs modunda duraklatıldıysa devam ederken imleç yeniden kilitlenir
  if (camMode === 1) {
    try { const p = cv && cv.requestPointerLock && cv.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
  }
  startCamBlend(0.95);              // menü kamerasından oyun kamerasına YUMUŞAK dönüş
  saveGame();
}

/* ---- BALIKÇILIK ---- */
let fishing = null, bobber = null, fline = null;
let fishCombo = 0;   // art arda yakalama serisi → değer bonusu
function ensureFishingGfx() {
  if (bobber) return;
  bobber = new THREE.Mesh(new THREE.SphereGeometry(0.14,10,8), new THREE.MeshStandardMaterial({ color:0xff3355, roughness:0.4 }));
  bobber.visible = false; scene.add(bobber);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14*3),3));
  fline = new THREE.Line(g, new THREE.LineBasicMaterial({ color:0xffffff, transparent:true, opacity:0.55 }));
  fline.visible = false; fline.frustumCulled = false; scene.add(fline);
}
// en yakın balık sürüsü (sürünün kenarına olan mesafe)
function nearestSchool() {
  let best = null, bd = 1e9;
  for (const sc of schools) {
    const d = Math.hypot(sc.ax - ship.x, sc.az - ship.z) - sc.rad;
    if (d < bd) { bd = d; best = sc; }
  }
  return { sc: best, d: bd };
}
const MAX_FISH_KNOT = 4;
const knotsOf = v => Math.abs(v) * 1.944;
function toggleFishing() {
  if (miniG || castG.active || sharkG) return;
  if (fishing) { fishing.bobber.visible = false; fishing.line.visible = false; fishing = null; return; }
  const r = curRodIdx();
  if (r < 0) { toast('💔 Kullanılabilir oltan yok! Mağazadan al/tamir et'); return; }
  if (knotsOf(ship.v) > MAX_FISH_KNOT) { toastThrottle('fishslow', 1600, '⚠️ Balık tutmak için yavaşla! (en fazla ' + MAX_FISH_KNOT + ' knot)'); return; }
  const ns = nearestSchool();
  if (!ns.sc || ns.d > 45) { toastThrottle('nofish', 2200, '🐟 Yakınlarda balık sürüsü yok! Haritadan sürüleri bul'); return; }
  openCastGame();
}
/* ---- BALIK YAKALAMA MİNİ OYUNU ---- */
// fw: kırmızı bar genişliği, gw: yeşil bar genişliği, spd: kaçma hızı (nadirlik 0-3)
const MG = [
  { fw:0.32, gw:0.34, spd:0.50 },
  { fw:0.24, gw:0.28, spd:0.78 },
  { fw:0.17, gw:0.24, spd:1.05 },
  { fw:0.15, gw:0.21, spd:1.40 }
];
let miniG = null, lastCastRod = -1, mgHold = false;
function rollFish(quality) {
  const r = curRodIdx(), rod = RODS[r];
  lastCastRod = r;
  rodDur[r]--; if (bait > 0) bait--;
  const q = clamp(quality || 0, 0, 1);
  const t0 = LUCK_TBL[clamp(rod.luck + (upg.lucky || 0), 0, LUCK_TBL.length - 1)];
  // Bölge profili: her bölge farklı nadirlik dağılımı sunar
  const rm = regionAt(ship.x, ship.z).tier;
  const tbl = [(t0[0] + (1-q)*10) * rm[0], (t0[1] + q*5) * rm[1], (t0[2] + q*12) * rm[2], (t0[3] + q*18) * rm[3]];
  const sum = tbl.reduce((a, b) => a + b, 0);
  const roll = Math.random()*100; let acc = 0, tier = 0;
  for (let i = 0; i < 4; i++) { acc += tbl[i]/sum*100; if (roll < acc) { tier = i; break; } }
  const pool = FISH.filter(f => f.r === tier && !f.special);   // özel türler (köpek balığı) normal ruloda çıkmaz
  return pool[(Math.random()*pool.length)|0] || FISH[0];
}
function startMini(f, q) {
  const p = MG[f.r];
  const type = (Math.random()*3)|0;
  let fw = p.fw, gw = p.gw, spd = p.spd;
  if (type === 2) { fw = 0.075; gw = Math.max(0.26, 0.40 - f.r*0.03); spd = 0.40 + f.r*0.12; }
  miniG = { f, type, q:(q || 0), fw, gw, spd, fp:(type === 2 ? 0.5 : 0.5 - p.fw/2), gp:rnd(0.05, 0.6),
            prog:(type === 0 ? 0.35 : 0), t:0, wT:0, wV:spd, hits:0, need:3, mash:0, click:false };
  // ZORLUK: balığın DEĞERİ + nadirliği arttıkça "mash" (hızlı tıkla) ve "timing" (vurgu) zorlaşır.
  // Tip 0 (basılı tut) ve köpek balığı hariç — onlar olduğu gibi kalır.
  const dv = clamp((f.value || 0) / 1400, 0, 1) * 0.65 + (f.r || 0) / 3 * 0.35;
  if (type === 1) { miniG.mashGain = 0.12 - dv * 0.05; miniG.drainMul = 1 + dv * 2.4; }
  if (type === 2) { miniG.need = 3 + Math.round(dv * 3); miniG.tol = 0.32 - dv * 0.16; miniG.spd *= (1 + dv * 0.9); miniG.wV = miniG.spd; }
  // ---- OLTA AVANTAJI: iyi olta → daha geniş yeşil alan, daha kolay makara/tutma ----
  const rIdx = clamp(lastCastRod, 0, RODS.length - 1);
  const radv = RODS.length > 1 ? rIdx / (RODS.length - 1) : 0;
  if (miniG.type === 0) { miniG.gw = Math.min(0.5, miniG.gw * (1 + 0.22 * radv)); miniG.spd *= (1 - 0.12 * radv); }
  else if (miniG.type === 1) { miniG.mashGain *= (1 + 0.28 * radv); miniG.drainMul *= (1 - 0.20 * radv); }
  else if (miniG.type === 2) {
    miniG.gw = Math.min(0.52, miniG.gw * (1 + 0.25 * radv));
    miniG.spd *= (1 - 0.16 * radv);
    miniG.tol = Math.min(0.46, (miniG.tol || 0.3) + 0.05 * radv);
    miniG.wV = miniG.spd;
  }
  $('fgName').textContent = '🎣 ' + f.name;
  $('fgRarity').textContent = RARITY[f.r];
  $('fgRarity').style.color = RARITY_COL[f.r];
  $('fgGreen').style.width = (miniG.gw*100) + '%';
  $('fgRed').style.width = (miniG.fw*100) + '%';
  const hintEl = $('fgHint');
  if (hintEl) hintEl.textContent = miniG.type === 0 ? 'Basılı tut: sağa · Bırak: sola'
    : miniG.type === 1 ? 'Hızlıca tıkla: makarayı çevir' : ('Yeşil alana gelince tıkla — ' + miniG.need + ' kez tuttur');
  const fgc = $('fishGame'); if (fgc) fgc.classList.toggle('mash', miniG.type === 1);
  $('fgPct').textContent = Math.round(miniG.prog*100) + '%';
  const fgEl = $('fishGame'); if (fgEl) fgEl.style.setProperty('--rar', RARITY_COL[f.r]);
  showPreview(buildFishModel(f));
  mgHold = false;
  document.body.classList.add('in-minigame');   // tüm oyun içi GUI'ler gizlenir (hazine ekranı gibi)
  $('fishGame').classList.add('open');
}
function endMini(win) {
  if (!miniG) return;
  if (!win) fishCombo = 0;
  if (win) {
    const mul = (miniG.type === 1 ? 1.2 : miniG.type === 2 ? 1.35 : 1.1) * (0.9 + 0.35*(miniG.q || 0)) * FISH_VALUE_MUL * (items.goldhook ? 1.25 : 1);
    fishCombo++;
    const comboMul = 1 + Math.min(0.6, (fishCombo - 1) * 0.06);   // seri bonusu (en fazla +%60)
    inv.push({ t:'fish', name:miniG.f.name, value: Math.round(miniG.f.value * mul * comboMul), fresh: gameHours() });
    stats.fish = (stats.fish || 0) + 1;
    addSideXp(6 + (miniG.f.r || 0) * 5);                      // balık XP (görev dışı: azaltıldı)
    caught[miniG.f.name] = (caught[miniG.f.name] || 0) + 1;   // balık defteri
    tourneyCatch();                                           // günlük balık turnuvası
    checkAchievements();
    beep();
    toast('🎣 ' + miniG.f.name + ' yakalandı! (' + fmt(miniG.f.value) + ' ₺' + (fishCombo > 1 ? ' · 🔥 Seri ×' + fishCombo : '') + ' — limanda sat)');
  } else toast('💨 Balık kaçtı…');
  const r = lastCastRod;
  if (r >= 0 && ownedR[r] && rodDur[r] <= 0) {
    toast('💔 ' + RODS[r].name + ' kırıldı! Mağazadan tamir et');
    if (fishing) { fishing.bobber.visible = fishing.line.visible = false; fishing = null; }
  }
  if (fishing) { fishing.bobber.visible = fishing.line.visible = false; fishing = null; }
  saveGame();
  miniG = null;
  $('fishGame').classList.remove('open');
  document.body.classList.remove('in-minigame');
  clearPreview();
  try { queueKrakenCheck(); } catch (_) {}      // her 50 başarılı balıkta Kraken kontrolü
}
function updateMini(dt) {
  if (!miniG) return;
  const el = miniG;
  el.t += dt;
  if (el.type === 1) {
    el.prog += (el.mash || 0) * (el.mashGain || 0.12); el.mash = 0;
    el.prog = clamp(el.prog - dt * 0.24 * (el.drainMul || 1), 0, 1);
    $('fgProgress').style.width = (el.prog*100) + '%';
    $('fgPct').textContent = Math.round(el.prog*100) + '%';
    $('fgProgress').style.background = 'linear-gradient(90deg,#14e0a0,#18c6f5)';
    if (el.prog >= 1) endMini(true); else if (el.t > 12) endMini(false);
    return;
  }
  if (el.type === 2) {
    el.fp += el.wV * dt;
    if (el.fp <= 0) { el.fp = 0; el.wV = Math.abs(el.wV); }
    if (el.fp >= 1 - el.fw) { el.fp = 1 - el.fw; el.wV = -Math.abs(el.wV); }
    if (el.click) {
      el.click = false;
      const ov2 = Math.min(el.gp+el.gw, el.fp+el.fw) - Math.max(el.gp, el.fp);
      // Kırmızı işaretçi yeşil bölgeye girdiğinde tutmuş sayılır. Eşik kırmızı barın
      // genişliğine göre ölçülür — eskiden yeşil barın yarısıydı ve kırmızı bar daha
      // ince olduğu için hiçbir tıklama SAYILMIYORDU (bu düzeltildi).
      // Kolaylaştırıldı: eşik 0.5 → 0.32, gereken tutturma 5 → 3 (miniG.need)
      const hit = ov2 >= el.fw * (el.tol == null ? 0.32 : el.tol);
      el.hits = clamp(el.hits + (hit ? 1 : -1), 0, el.need);
      el.gp = rnd(0.05, 0.95 - el.gw);
      if (hit) { const bar = $('fgBar'); if (bar) { bar.classList.add('hit'); setTimeout(() => bar.classList.remove('hit'), 170); } }
    }
    $('fgRed').style.left = (el.fp*100) + '%';
    $('fgGreen').style.left = (el.gp*100) + '%';
    $('fgProgress').style.width = ((el.hits/el.need)*100) + '%';
    $('fgPct').textContent = el.hits + '/' + el.need;
    $('fgProgress').style.background = 'linear-gradient(90deg,#14e0a0,#18c6f5)';
    if (el.hits >= el.need) endMini(true); else if (el.t > 30) endMini(false);
    return;
  }
  if ((el.wT -= dt) <= 0) {
    el.wT = rnd(0.35, 0.9);
    const gc = el.gp + el.gw/2, fc = el.fp + el.fw/2;
    const ov = Math.min(el.gp+el.gw, el.fp+el.fw) - Math.max(el.gp, el.fp);
    if (ov > 0 && Math.random() < 0.55) el.wV = (fc < gc ? -1 : 1) * el.spd * rnd(0.7, 1.3);
    else el.wV = rnd(-1, 1) * el.spd;
  }
  el.fp += el.wV * dt;
  if (el.fp <= 0) { el.fp = 0; el.wV = Math.abs(el.wV); }
  if (el.fp >= 1 - el.fw) { el.fp = 1 - el.fw; el.wV = -Math.abs(el.wV); }
  el.gp += (mgHold ? 1.5 : -1.15) * dt;
  el.gp = clamp(el.gp, 0, 1 - el.gw);
  const overlap = Math.min(el.gp+el.gw, el.fp+el.fw) - Math.max(el.gp, el.fp);
  const inside = Math.max(0, overlap) / el.fw;
  { const bar = $('fgBar'); if (bar) bar.classList.toggle('hit', inside > 0.25); }
  el.prog += inside > 0.25 ? dt*0.38 : -dt*(0.13 + el.spd*0.05);
  el.prog = clamp(el.prog, 0, 1);
  $('fgRed').style.left = (el.fp*100) + '%';
  $('fgGreen').style.left = (el.gp*100) + '%';
  $('fgProgress').style.width = (el.prog*100) + '%';
  $('fgPct').textContent = Math.round(el.prog*100) + '%';
  $('fgProgress').style.background = el.prog > 0.55 ? 'linear-gradient(90deg,#14e0a0,#18c6f5)'
    : el.prog > 0.25 ? 'linear-gradient(90deg,#ffd24a,#ff9a3c)' : 'linear-gradient(90deg,#ff5a5a,#ff2d2d)';
  if (el.prog >= 1) endMini(true);
  else if (el.prog <= 0) endMini(false);
}
function updateFishing(dt, t) {
  if (!fishing || !started || miniG || castG.active || krakenActive) return;
  // 4 knot üstüne çıkarsa olta toplanır
  if (knotsOf(ship.v) > MAX_FISH_KNOT) {
    fishing.bobber.visible = fishing.line.visible = false; fishing = null;
    toastThrottle('fishfast', 2500, '⚠️ Çok hızlandın — olta toplandı (en fazla ' + MAX_FISH_KNOT + ' knot)');
    return;
  }
  const c = Math.cos(ship.th), s = Math.sin(ship.th), L = ship.model.L;
  const bx = ship.x + s*(L/2 + 6), bz = ship.z + c*(L/2 + 6), wh = waveH(bx, bz, t) + 0.08;
  fishing.bobber.position.set(bx, wh, bz);
  // misina fiziği: sarkma + dalga salınımı
  const p = fishing.line.geometry.attributes.position;
  const sx = ship.x + s*L*0.35, sy = ship.y + 1.6, sz = ship.z + c*L*0.35;
  const dist = Math.hypot(bx-sx, bz-sz);
  for (let i = 0; i < 14; i++) {
    const t = i/13;
    const dip = Math.sin(t*Math.PI) * dist*0.13 * (0.75 + 0.25*Math.sin(T*2.1));
    const swy = Math.sin(T*1.6 + t*3) * t * 0.3;
    p.setXYZ(i, sx+(bx-sx)*t + swy, sy+(wh-sy)*t - dip, sz+(bz-sz)*t);
  }
  p.needsUpdate = true;
  fishing.t += dt;
  if (fishing.t >= fishing.need) {
    startMini(rollFish(fishing.q || 0), fishing.q || 0);
    if (fishing) fishing.t = 0;
  }
}
/* ============================================================
   OLTA ATMA MİNİ OYUNU (güç + yön) — doğru anda tıkla ve kilitle
============================================================ */
let castG = { active:false, phase:0, p:0, v:1, zone:0.5, zw:0.2, power:0, angle:0 };
function openCastGame() {
  castG.active = true; castG.phase = 0; castG.power = 0; castG.angle = 0;
  setupCastPhase();
  $('castGame').classList.add('open');
}
function setupCastPhase() {
  castG.p = 0.05; castG.v = (0.75 + Math.random()*0.45) * (castG.phase === 0 ? 1 : 1.15);
  castG.zw = castG.phase === 0 ? 0.22 : 0.17;
  castG.zone = 0.42 + Math.random()*0.45;
  $('cgTitle').textContent = castG.phase === 0 ? 'Güç' : 'Yön';
  $('cgHint').textContent  = castG.phase === 0 ? 'Tıkla: gücü kilitle' : 'Tıkla: yönü kilitle';
}
function updateCastGame(dt) {
  if (!castG.active) return;
  castG.p += castG.v * dt;
  if (castG.p >= 1) { castG.p = 1; castG.v = -Math.abs(castG.v); }
  if (castG.p <= 0) { castG.p = 0; castG.v = Math.abs(castG.v); }
  $('cgKnob').style.left = (castG.p*100) + '%';
  $('cgZone').style.left = ((castG.zone - castG.zw/2)*100) + '%';
  $('cgZone').style.width = (castG.zw*100) + '%';
}
function lockCast() {
  if (!castG.active) return;
  const d = Math.abs(castG.p - castG.zone);
  const acc = clamp(1 - d/(castG.zw*0.55), 0, 1);
  if (castG.phase === 0) { castG.power = acc; castG.phase = 1; setupCastPhase(); }
  else { castG.angle = acc; finishCast(); }
}
function finishCast() {
  const q = castG.power*0.5 + castG.angle*0.5;
  castG.active = false;
  $('castGame').classList.remove('open');
  doCast(q);
}
/* ---- KÖPEK BALIĞI MİNİ OYUNU (nadir) — "DIRECTION CHALLENGE" ----
   Oltaya nadiren köpek balığı gelir. Bu mücadelede oyuncu YÖN TUŞLARINA
   sırayla basar: ekranda rastgele bir yön dizisi (W/A/S/D veya ok tuşları)
   gösterilir ve süre dolmadan doğru sırayla tamamlanmalıdır.
     · 20 tur vardır; tuş sayısı tur ilerledikçe artar (1 → 8).
     · 20. tur FİNALDİR: dört yönün tamamını içeren 8 tuşluk özel kombinasyon.
     · Yanlış tuş veya süre dolması OLTA DAYANIKLILIĞINI düşürür; dayanıklılık
       sıfıra inerse mevcut kırılma sistemi çalışır (rodDur=0 → olta kırıldı).
     · 20 turun tamamı geçilirse mevcut köpek balığı ödülü/ekonomisi aynen işler.
   Kombinasyonlar her mücadelede rastgele üretilir. */
let sharkG = null;
let sharkPity = 0;   // her 20 atışta 1 köpek balığı garantisi
const SHARK_ROUNDS = 20;                          // toplam tur (20 aşama — zorlaştırıldı)
const SHARK_FAILS = 4;                            // kaç yanlış/süre aşımı hakkı var (4 hak)
const SK_LEN = [1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8];   // tur başına tuş sayısı
// Yön tanımları: hem harf (WASD) hem ok tuşu aynı yönü tetikler
const SK_DIRS = [
  { id:'W', glyph:'▲', col:1, row:0, keys:['KeyW', 'ArrowUp'] },
  { id:'A', glyph:'◀', col:0, row:1, keys:['KeyA', 'ArrowLeft'] },
  { id:'S', glyph:'▼', col:1, row:1, keys:['KeyS', 'ArrowDown'] },
  { id:'D', glyph:'▶', col:2, row:1, keys:['KeyD', 'ArrowRight'] }
];
const SK_BY_CODE = {};
SK_DIRS.forEach(d => d.keys.forEach(k => { SK_BY_CODE[k] = d.id; }));
function startSharkGame(rod, quality) {
  if (sharkG) return;
  const q = clamp(quality || 0, 0, 3);
  const rodStart = rod >= 0 ? Math.max(1, rodDur[rod]) : 1;
  const perFail = Math.max(1, Math.ceil(rodStart / SHARK_FAILS));   // hatalı hamle başına dayanıklılık kaybı
  const ov = document.createElement('div'); ov.id = 'sharkGameOverlay';
  ov.style.setProperty('--rar', '#ff4d6d');          // köpek balığı = tehlike rengi (rozet/parıltı)
  // Görünüm, balık tutma mini oyunu (#fishGame) ile AYNI yapıda: üstte rozet + isim + nadirlik,
  // altta aynı genişlikte çubuklar paneli (kombinasyon · tuş takımı · geri sayım · ipucu).
  ov.innerHTML = '<div class="sk-head">'
    + '<div class="sk-name">KÖPEK BALIĞI</div>'
    + '<div class="sk-rar">Efsanevi Av</div>'
    + '</div>'
    + '<div class="sk-spacer"></div>'
    + '<div class="sk-bars">'
    + '<div class="sk-hud">'
    + '<span>TUR <b id="skRound">1</b>/' + SHARK_ROUNDS + '</span>'
    + '<span id="skPips"></span>'
    + '<span>OLTA <span class="sk-durwrap"><b class="sk-durbar" id="skDurBar"></b></span><b id="skDur">—</b></span>'
    + '</div>'
    + '<div class="sk-combo" id="skCombo"></div>'
    + '<div class="sk-keys" id="skPad"></div>'
    + '<div class="sk-progwrap"><div class="sk-prog" id="skTimer"></div><span class="sk-pct" id="skSec">—</span></div>'
    + '<div class="sk-hint" id="skMsg">🦈 Oltayı çevir... hazır ol!</div>'
    + '<div class="sk-foot"><span class="sk-cmd">WASD / ↑ ← ↓ → veya ekrandaki tuşlar</span>'
    + '<button id="skQuit" type="button" class="sk-quit">Bırak (olta kırılır)</button></div>'
    + '</div>';
  // Görünüm/tema style.css'te (#sharkGameOverlay + .sk-*) — balık tutma ekranıyla aynı kurallar.
  document.body.appendChild(ov);
  ov.classList.add('open');
  // Köpek balığı modeli — diğer mini oyunlarla aynı: paylaşılan önizleme, EKRANIN ORTASINDA
  try {
    const _skFish = (typeof FISH !== 'undefined' && FISH.find(f => /Köpek Balığı/i.test(f.name))) || { len: 3.0, col: 0x54636e };
    showPreview(makeSharkModel(_skFish));
  } catch (_) {}
  document.body.classList.add('in-minigame');   // tüm oyun içi GUI'ler gizlenir (hazine ekranı gibi)
  const padEl = ov.querySelector('#skPad'), comboEl = ov.querySelector('#skCombo');
  const msgEl = ov.querySelector('#skMsg'), roundEl = ov.querySelector('#skRound'), pipsEl = ov.querySelector('#skPips');
  const durEl = ov.querySelector('#skDur'), durBarEl = ov.querySelector('#skDurBar');
  const timerEl = ov.querySelector('#skTimer'), secEl = ov.querySelector('#skSec');
  const st = { alive:true, raf:0, last:performance.now(), phase:'ready', round:1, hits:0, fails:0,
    combo:[], idx:0, t:0, tLimit:3, readyT:0.6, pauseT:0, next:1, final:false };
  sharkG = st;
  const keyEls = {}, chipEls = [];
  // Büyük yön tuş takımı (W üstte, A-S-D altta) — ekrandaki tuşlar da çalışır (mobil)
  SK_DIRS.forEach(d => {
    const b = document.createElement('div');
    b.className = 'sk-key';
    b.dataset.dir = d.id;
    b.style.gridColumn = String(d.col + 1);
    b.style.gridRow = String(d.row + 1);
    b.innerHTML = '<span class="g">' + d.glyph + '</span><span class="l">' + d.id + '</span>';
    const tap = (e) => { if (e && e.preventDefault) e.preventDefault(); press(d.id); };
    b.addEventListener('mousedown', tap);
    b.addEventListener('touchstart', tap, { passive:false });
    padEl.appendChild(b);
    keyEls[d.id] = b;
  });
  /* ---- çizim yardımcıları ---- */
  const dirGlyph = id => (SK_DIRS.find(d => d.id === id) || SK_DIRS[0]).glyph;
  const buildChips = () => {                          // turun kombinasyon rozetleri
    comboEl.innerHTML = ''; chipEls.length = 0;
    st.combo.forEach(id => {
      const c = document.createElement('div');
      c.className = 'sk-chip' + (st.final ? ' final' : '');
      c.innerHTML = '<span class="cg">' + dirGlyph(id) + '</span><span class="cl">' + id + '</span>';
      comboEl.appendChild(c); chipEls.push(c);
    });
  };
  const renderChips = () => {
    chipEls.forEach((c, i) => {
      c.classList.toggle('done', i < st.idx);
      c.classList.toggle('now', i === st.idx && st.phase !== 'pause');
    });
  };
  const renderKeys = () => {                          // sıradaki tuş parlar (animasyonlu)
    const want = (st.phase === 'aim' || st.phase === 'ready') ? st.combo[st.idx] : null;
    SK_DIRS.forEach(d => keyEls[d.id].classList.toggle('next', d.id === want));
  };
  const flashKey = (id, cls) => {                     // doğru → yeşil, yanlış → kırmızı efekt
    const el = keyEls[id]; if (!el) return;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 190);
  };
  const renderTimer = () => {
    const fr = st.phase === 'ready' ? 1 : clamp(1 - st.t / st.tLimit, 0, 1);
    timerEl.style.width = (fr * 100).toFixed(1) + '%';
    timerEl.style.background = fr > 0.5 ? 'linear-gradient(90deg,#2fd0a0,#12d8fa)'
      : fr > 0.22 ? 'linear-gradient(90deg,#ffd24a,#ff9a3c)' : 'linear-gradient(90deg,#ff5a5a,#ff2d2d)';
    const left = Math.max(0, st.tLimit - st.t);
    secEl.textContent = st.phase === 'ready' ? 'HAZIR' : st.phase === 'pause' ? '—' : left.toFixed(1) + 's';
    secEl.style.color = st.phase === 'aim' && left < 1 ? '#ff8a8a' : '#ffd7a1';
  };
  const renderHud = () => {                           // tur · ilerleme · olta dayanıklılığı
    roundEl.textContent = String(Math.min(st.round, SHARK_ROUNDS));
    pipsEl.textContent = '✔ ' + st.hits + '/' + SHARK_ROUNDS;   // 20 aşama için kompakt ilerleme
    const cur = rod >= 0 ? Math.max(0, rodDur[rod]) : 0;
    durEl.textContent = cur + '/' + rodStart;
    const fr = clamp(cur / rodStart, 0, 1);
    durBarEl.style.width = (fr * 100).toFixed(0) + '%';
    durBarEl.style.background = fr > 0.6 ? 'linear-gradient(90deg,#2fd0a0,#12d8fa)'
      : fr > 0.25 ? 'linear-gradient(90deg,#ffd24a,#ff9a3c)' : 'linear-gradient(90deg,#ff5a5a,#ff2d2d)';
  };
  const endShark = (win) => {
    if (!st.alive) return; st.alive = false; cancelAnimationFrame(st.raf);
    removeEventListener('keydown', keyDown, true);
    try { ov.remove(); } catch (_) {}
    document.body.classList.remove('in-minigame');
    try { clearPreview(); } catch (_) {}
    if (sharkG === st) sharkG = null;
    if (win) {
      inv.push({ t:'fish', name:'Köpek Balığı', value: 2600 + (quality || 0) * 700, fresh: gameHours() });
      caught['Köpek Balığı'] = (caught['Köpek Balığı'] | 0) + 1;
      stats.fish = (stats.fish || 0) + 1;
      if (rod >= 0 && rodDur[rod] > 0) rodDur[rod] = Math.max(1, rodDur[rod] - 1);
      try { checkAchievements(); } catch (_) {}
      try { beep(); } catch (_) {}
      toast('🦈 Köpek balığını yakaladın! Değerli bir av envanterine eklendi');
    } else {
      if (rod >= 0) rodDur[rod] = 0;
      toast('💔 Olta köpek balığına dayanamadı — KIRILDI! Yeni olta almalısın');
    }
    try { saveGame(); } catch (_) {}
    try { if (curSub === 'Olta Mağazası') openSub('Olta Mağazası', true); } catch (_) {}
    try { updateActionBar(); } catch (_) {}
    try { queueKrakenCheck(); } catch (_) {}    // köpek balığı avı da Kraken sayacını besler
  };
  /* ---- tur & kombinasyon üretimi ---- */
  const skCombo = (r) => {
    const len = SK_LEN[clamp(r, 1, SHARK_ROUNDS) - 1];
    const out = [];
    if (r >= SHARK_ROUNDS) {                          // FİNAL: tüm yönler + ekstralar (en uzun dizi)
      const need = Math.max(4, SK_LEN[SHARK_ROUNDS - 1]);
      const all = SK_DIRS.map(d => d.id);
      for (let i = all.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [all[i], all[j]] = [all[j], all[i]]; }
      out.push(...all);
      while (out.length < need) {
        let extra = SK_DIRS[(Math.random() * SK_DIRS.length) | 0].id;
        const pos = (Math.random() * (out.length + 1)) | 0;
        if (extra === out[pos - 1] || extra === out[pos]) extra = SK_DIRS[(SK_DIRS.findIndex(d => d.id === extra) + 1) % SK_DIRS.length].id;
        out.splice(pos, 0, extra);                    // yan yana aynı tuş olmasın
      }
      return out;
    }
    while (out.length < len) {
      const d = SK_DIRS[(Math.random() * SK_DIRS.length) | 0].id;
      if (out.length && out[out.length - 1] === d) continue;   // üst üste aynı yön gelmesin
      out.push(d);
    }
    return out;
  };
  const roundStart = (r) => {
    st.round = r; st.phase = 'ready'; st.readyT = 0.62; st.t = 0;
    st.combo = skCombo(r); st.idx = 0; st.final = r >= SHARK_ROUNDS;
    // Süre: tuş sayısı arttıkça uzar, tur ilerledikçe kısalır → zorluk belirgin artar
    st.tLimit = Math.max(1.7, (1.7 + 0.78 * st.combo.length) * (1 - 0.02 * (r - 1)) * (1 - 0.04 * q));
    buildChips();
    renderHud(); renderChips(); renderKeys(); renderTimer();
    msgEl.textContent = st.final ? '🔥 FİNAL TUR — dört yönün hepsi bir arada!'
      : r === 1 ? '🦈 Kombinasyona sırayla bas!' : '🦈 Tur ' + r + ' — ' + st.combo.length + ' tuş!';
  };
  const fail = (text) => {                            // ıska → olta dayanıklılığı düşer
    if (!st.alive) return;
    st.fails++;
    if (rod >= 0) rodDur[rod] = Math.max(0, rodDur[rod] - perFail);
    padEl.style.animation = 'skShake .3s ease';
    setTimeout(() => { padEl.style.animation = ''; }, 320);
    msgEl.textContent = text;
    renderHud();
    if (rod < 0 || rodDur[rod] <= 0) { endShark(false); return; }   // dayanıklılık bitti → mevcut kırılma sistemi
    try { saveGame(); } catch (_) {}                                // dayanıklılık kaybı anında kaydedilir
    st.phase = 'pause'; st.pauseT = 0.75; st.next = st.round;       // aynı tur, YENİ rastgele kombinasyon
    renderKeys(); renderChips();
  };
  const press = (dir) => {                            // yön girişi (klavye veya ekrandaki tuş)
    if (!st.alive || !st.combo.length) return;
    if (st.phase !== 'aim' && st.phase !== 'ready') return;
    if (dir !== st.combo[st.idx]) {                   // yanlış tuş → kırmızı efekt + dayanıklılık ↓
      flashKey(dir, 'bad');
      fail('❌ Yanlış tuş (' + dir + ') — olta zorlandı!');
      return;
    }
    flashKey(dir, 'good');                            // doğru tuş → yeşil efekt
    st.idx++;
    if (st.idx >= st.combo.length) {                  // tur tamamlandı
      st.hits++; renderHud();
      if (st.round >= SHARK_ROUNDS) { endShark(true); return; }
      st.phase = 'pause'; st.pauseT = 0.55; st.next = st.round + 1;
      msgEl.textContent = '✔ Tur ' + st.round + ' geçildi! (' + st.hits + '/' + SHARK_ROUNDS + ')';
      renderKeys(); renderChips(); renderTimer();
      return;
    }
    renderChips(); renderKeys();
  };
  ov.querySelector('#skQuit').addEventListener('click', (e) => { e.stopPropagation(); endShark(false); });
  const loop = (now) => {
    if (!st.alive) return;
    if (!document.getElementById('sharkGameOverlay')) { st.alive = false; if (sharkG === st) sharkG = null; return; }
    const dt = Math.min(0.05, (now - st.last) / 1000) || 0; st.last = now;
    if (st.phase === 'ready') {                        // kısa "hazır" anı: sayaç beklemede
      st.readyT -= dt;
      if (st.readyT <= 0) { st.phase = 'aim'; renderKeys(); renderChips(); renderTimer(); }
    } else if (st.phase === 'aim') {
      st.t += dt;
      if (st.t >= st.tLimit) {                         // süre doldu → olta dayanıklılığı düşer
        renderTimer();
        fail('⏱️ Süre doldu — olta zorlandı!');
        if (!st.alive) return;
      } else renderTimer();
    } else if (st.phase === 'pause') {
      st.pauseT -= dt;
      if (st.pauseT <= 0) roundStart(st.next);
    }
    st.raf = requestAnimationFrame(loop);
  };
  const keyDown = (e) => {                             // WASD + ok tuşları (capture: oyun tuşları kapalı)
    if (!st.alive) return;
    if (e.code === 'Escape') { e.preventDefault(); msgEl.textContent = '🦈 Kaçmak yok! Bırakmak için «Bırak» düğmesine bas.'; return; }
    const dir = SK_BY_CODE[e.code];
    if (dir) { e.preventDefault(); press(dir); }
  };
  addEventListener('keydown', keyDown, true);
  roundStart(1);
  st.raf = requestAnimationFrame(loop);
}
/* ============================================================
   KRAKEN BOSS EVENT + DÖNEN İBRE MİNİGAME'İ
   Mevcut balık tutma, olta dayanıklılığı/hasar, para ve GUI altyapısıyla
   ENTEGRE çalışır. Köpek balığı minigame'ini DEĞİŞTİRMEZ.
     · Her 50 başarılı balıkta bir tetiklenir (eşik bazlı; aynı eşikte tekrar yok).
     · 20 başarılı tur = Kraken yenildi → 10.000 ₺ (yalnız bir kez ödenir).
     · En fazla 3 başarısız deneme. Her hatada olta 1 bölüm hasar alır
       (mevcut rodDur/curRodIdx kırılma altyapısı kullanılır — ikinci sistem yok).
   ============================================================ */
let krakenActive = null;                 // aktif boss state (null = yok)
let krakenThreshold = 0;                 // en son tetiklenen 50'nin katı
const KRAKEN_ROUNDS = 20;                // toplam tur
const KRAKEN_FAILS  = 4;                 // en fazla başarısız deneme hakkı (4. de olta kırılır)

/* Başarılı balık sayısı 50'nin katına ulaştıysa bossu tetikle (yalnız bir kez).
   endMini/endShark bitiminde kısa bir gecikmeyle çağrılır ki balık overlay'i önce kapansın. */
function queueKrakenCheck() { setTimeout(() => { try { checkKraken(); } catch (_) {} }, 500); }
function checkKraken() {
  if (krakenActive) return;
  const t = Math.floor((stats.fish | 0) / 50) * 50;
  if (t >= 50 && t > krakenThreshold) { krakenThreshold = t; startKrakenBoss(t); }
}
/* ---- 3D KRAKEN MODELİ (baş + gövde + 8 kıvrımlı dokunaç) ---- */
function makeKrakenModel() {
  const g = new THREE.Group();
  const skin  = M(0x2b3d50, 0.55, 0.15), skin2 = M(0x1b2634, 0.6, 0.2);
  const eyeW  = M(0xf2e6c8, 0.4), eyeB = M(0x0a0e12, 0.3, 0.2), beak = M(0x121820, 0.5, 0.3);
  g.add(msph(3.1, skin, 0, 3.0, 0));                       // manto
  g.add(mcyl(2.4, 3.1, 3.4, skin, 0, 1.2, 0, 18));         // gövde
  const head = msph(2.1, skin2, 0, 3.0, 2.5); head.scale.set(1, 1.12, 1.5); g.add(head);
  [-1.05, 1.05].forEach(x => { g.add(msph(0.62, eyeW, x, 3.5, 3.6)); g.add(msph(0.3, eyeB, x, 3.5, 4.05)); });
  g.add(mbox(0.7, 0.5, 0.9, beak, 0, 2.6, 4.1));           // gaga
  const tent = [];
  for (let i = 0; i < 8; i++) {                            // 8 dokunaç
    const a = (i / 8) * Math.PI * 2;
    const tG = new THREE.Group(); let prev = tG, rr = 1.0;
    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Group();
      seg.add(mcyl(rr, rr * 0.85, 1.5, (s % 2 ? skin : skin2), 0, -0.75, 0, 10));
      seg.position.set(0, -1.4, 0); seg.rotation.x = 0.2; prev.add(seg); prev = seg; rr *= 0.9;
    }
    tG.position.set(Math.cos(a) * 2.1, 1.3, Math.sin(a) * 2.1); tG.rotation.y = -a;
    g.add(tG); tent.push(tG);
  }
  g.userData.tentacles = tent;
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
/* ---- KRAKEN SES EFEKTLERİ (mevcut WebAudio grafiği; sessize alma ayarına saygılı) ---- */
function krakenSfx(kind) {
  if (!AC || muted) return;
  try {
    const t = AC.currentTime;
    const bus = (kind === 'entry' || kind === 'win') ? (audio.alertBus || audio.master || AC.destination)
                                                     : (audio.uiBus || audio.master || AC.destination);
    const tone = (type, f0, f1, dur, vol) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
      o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.08);
    };
    if (kind === 'good')  { tone('triangle', 620, 1180, 0.16, 0.15); return; }
    if (kind === 'bad')   { tone('sawtooth', 240, 90, 0.26, 0.16); return; }
    if (kind === 'tick')  { tone('square', 380, 300, 0.06, 0.05); return; }
    if (kind === 'entry') { tone('sawtooth', 90, 260, 1.2, 0.20); tone('sine', 180, 70, 1.4, 0.14); return; }
    if (kind === 'win')   { tone('triangle', 520, 1040, 0.5, 0.16); setTimeout(() => { try { krakenSfx('good'); } catch (_) {} }, 170); return; }
    if (kind === 'lose')  { tone('sawtooth', 300, 60, 0.7, 0.18); return; }
  } catch (_) {}
}
/* ---- KRAKEN KAMERASI: gemi/kraken etrafında çevreleyen yumuşak orbit ---- */
function updateKrakenCamera(dt) {
  const k = krakenActive; if (!k) return;
  const cx = k.pos.x, cz = k.pos.z;
  const entry = k.phase === 'entry';
  const d = (entry ? 44 - Math.min(1, k.t / 2.4) * 12 : 34);
  const ang = T * (entry ? 0.22 : 0.13) + 0.8;
  const cy = 15 + Math.sin(T * 0.5) * 2.4;
  camera.position.set(cx + Math.sin(ang) * d, cy, cz + Math.cos(ang) * d);
  _tgt.set(cx, 6.5 + Math.sin(T * 0.7) * 0.5, cz);
  camera.lookAt(_tgt);
  const fov = 54;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); onFov(); }
}
/* ---- KRAKEN ARAYÜZÜ (DOM + canvas halka). Sıradan daire değil: parl. kenarlar,
        çentikler, beyaz hedef yayı, kırmızı ibre ve merkez göbek canvas ile çizilir. ---- */
function krBuildOverlay() {
  const ov = document.createElement('div'); ov.id = 'krakenOverlay';
  ov.innerHTML = '<div class="kr-top">'
    + '<div class="kr-title">🐙 KRAKEN</div>'
    + '<div class="kr-sub" id="krSub">Derinlerden yükseliyor…</div>'
    + '</div>'
    + '<div class="kr-spacer"></div>'
    + '<div class="kr-hud">'
    + '<span class="kr-round">TUR <b id="krRound">1</b>/' + KRAKEN_ROUNDS + '</span>'
    + '<span class="kr-fails" id="krFails"></span>'
    + '<span class="kr-rod">OLTA <span class="kr-rodbar"><i id="krRodBar"></i></span><b id="krRod">—</b></span>'
    + '</div>'
    + '<div class="kr-mid">'
    + '<canvas id="krRing"></canvas>'
    + '<div class="kr-msg" id="krMsg">Kraken yüzeye çıkıyor…</div>'
    + '</div>'
    + '<div class="kr-foot">'
    + '<button id="krStop" class="kr-stopbtn" type="button">DURDUR</button>'
    + '<span class="kr-cmd"><kbd>SPACE</kbd> veya DURDUR — ibreyi beyaz alanda durdur</span>'
    + '</div>';
  document.body.appendChild(ov);
  return ov;
}
function krSetupCanvas(k) {
  const cv = k.overlay.querySelector('#krRing'); if (!cv) return;
  const S = Math.round(Math.max(190, Math.min(330, Math.min(innerWidth, innerHeight) * 0.42)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.style.width = S + 'px'; cv.style.height = S + 'px';
  cv.width = Math.round(S * dpr); cv.height = Math.round(S * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  k.canvas = cv; k.cxctx = ctx; k.size = S;
  // Gradyanlar bir kez üretilir (her karede yeniden obje oluşturulmaz).
  const R = S / 2, ringR = R - 20;
  const gb = ctx.createRadialGradient(R, R, ringR * 0.2, R, R, R);
  gb.addColorStop(0, 'rgba(8,26,44,0.42)'); gb.addColorStop(0.72, 'rgba(6,20,34,0.18)'); gb.addColorStop(1, 'rgba(6,16,26,0)');
  const gn = ctx.createLinearGradient(0, 0, ringR, 0); gn.addColorStop(0, '#ff2d2d'); gn.addColorStop(1, '#ff7b7b');
  const gh = ctx.createRadialGradient(R - 3, R - 3, 2, R, R, 16); gh.addColorStop(0, '#e6f0ff'); gh.addColorStop(1, '#46586c');
  k.gradBase = gb; k.gradNeedle = gn; k.gradHub = gh;
}
function krHud() {
  const k = krakenActive; if (!k || !k.overlay) return;
  const q = s => k.overlay.querySelector(s);
  const rEl = q('#krRound'); if (rEl) rEl.textContent = String(k.round);
  const fEl = q('#krFails');
  if (fEl) { let s = ''; for (let i = 0; i < KRAKEN_FAILS; i++) s += (i < (KRAKEN_FAILS - k.fails) ? '❤️' : '🖤'); fEl.textContent = s; }
  const cur = k.rod >= 0 ? Math.max(0, rodDur[k.rod]) : 0;
  const rodEl = q('#krRod'); if (rodEl) rodEl.textContent = cur + '/' + k.rodStart;
  const barEl = q('#krRodBar');
  if (barEl) { const fr = clamp(cur / k.rodStart, 0, 1); barEl.style.width = (fr * 100) + '%';
    barEl.style.background = fr > 0.6 ? 'linear-gradient(90deg,#2fd0a0,#12d8fa)'
      : fr > 0.25 ? 'linear-gradient(90deg,#ffd24a,#ff9a3c)' : 'linear-gradient(90deg,#ff5a5a,#ff2d2d)'; }
}
function krSetMsg(t, col) { const k = krakenActive; if (!k || !k.overlay) return; const m = k.overlay.querySelector('#krMsg'); if (m) { m.textContent = t; m.style.color = col || '#eaf6ff'; } }
function krShake() { const k = krakenActive; if (!k || !k.overlay) return; const m = k.overlay.querySelector('.kr-mid'); if (m) { m.style.animation = 'krShake .34s ease'; setTimeout(() => { m.style.animation = ''; }, 360); } }
/* İbrenin GERÇEK açısını kullanan tek çizim — başarı kontrolü de aynı değeri kullanır. */
function krDraw() {
  const k = krakenActive; if (!k || !k.cxctx) return;
  const c = k.cxctx, S = k.size, R = S / 2, ringR = R - 20, ringW = 16;
  c.clearRect(0, 0, S, S);
  c.fillStyle = k.gradBase; c.beginPath(); c.arc(R, R, R, 0, 7); c.fill();
  c.lineWidth = ringW; c.strokeStyle = 'rgba(120,180,220,0.16)';
  c.beginPath(); c.arc(R, R, ringR, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 2; c.strokeStyle = 'rgba(150,210,255,0.5)';
  c.beginPath(); c.arc(R, R, ringR + ringW / 2, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.arc(R, R, ringR - ringW / 2, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 2; c.strokeStyle = 'rgba(180,220,255,0.35)';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r1 = ringR - ringW / 2 - (i % 4 === 0 ? 13 : 8), r2 = ringR - ringW / 2 - 3;
    c.beginPath(); c.moveTo(R + Math.cos(a) * r1, R + Math.sin(a) * r1); c.lineTo(R + Math.cos(a) * r2, R + Math.sin(a) * r2); c.stroke();
  }
  // beyaz hedef alanı (parlak)
  c.save();
  c.shadowColor = 'rgba(255,255,255,0.9)'; c.shadowBlur = 16;
  c.lineWidth = ringW; c.strokeStyle = '#ffffff';
  c.beginPath(); c.arc(R, R, ringR, k.targetA - k.targetW, k.targetA + k.targetW); c.stroke();
  c.restore();
  // başarı / ıska halka parlaması
  if (k.flashT < 0.36) {
    c.save(); c.globalAlpha = Math.max(0, 1 - k.flashT / 0.36);
    c.shadowColor = k.flash === 'good' ? 'rgba(95,240,180,.9)' : 'rgba(255,90,90,.9)'; c.shadowBlur = 18;
    c.lineWidth = ringW; c.strokeStyle = k.flash === 'good' ? '#5ff0b4' : '#ff5a5a';
    c.beginPath(); c.arc(R, R, ringR, 0, Math.PI * 2); c.stroke(); c.restore();
  }
  // kırmızı ibre
  c.save(); c.translate(R, R); c.rotate(k.ang);
  c.shadowColor = 'rgba(255,60,60,0.9)'; c.shadowBlur = 12; c.fillStyle = k.gradNeedle;
  c.beginPath(); c.moveTo(ringR - 3, 0); c.lineTo(6, -7); c.lineTo(6, 7); c.closePath(); c.fill();
  c.restore();
  // merkez göbek
  c.save();
  c.fillStyle = k.gradHub; c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 8;
  c.beginPath(); c.arc(R, R, 13, 0, 7); c.fill(); c.restore();
}
/* ---- BOSS BAŞLAT ---- */
function startKrakenBoss(threshold) {
  if (krakenActive) return;
  const rod = curRodIdx();
  const rodStart = rod >= 0 ? Math.max(1, rodDur[rod]) : 1;
  const perFail = Math.max(1, Math.ceil(rodStart / 4));   // 4 bölüm → her başarısız tur 1 bölüm hasar
  const ov = krBuildOverlay();
  const k = krakenActive = {
    t: 0, phase: 'entry', alive: true, overlay: ov, rod, rodStart, perFail,
    round: 1, hits: 0, fails: 0, dir: 1, speed: 2, targetA: 0, targetW: 0.35, ang: 0,
    limit: 5, t2: 0, readyT: 0, pauseT: 0, next: 1, stopped: false, pendingWin: false, pendingLose: false,
    rewarded: false, flash: 'good', flashT: 1, model: null, pos: { x: ship.x, z: ship.z }
  };
  k.pos = { x: ship.x, z: ship.z };
  // Modeli ÖNİZLEME sahnesinde göster (köpek balığı gibi): deniz arkada, model ÜSTte döner.
  try {
    showPreview(makeKrakenModel());
    if (previewFit) previewFit.d *= 1.34;                  // Kraken'i biraz daha uzaktan göster
  } catch (_) {}
  k.model = null;
  document.body.classList.add('in-minigame');
  krSetupCanvas(k);
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {}
  krakenSfx('entry');
  try { toast('🐙 KRAKEN ortaya çıktı! İbreyi beyaz alanda durdur', 'warn', 'tehlike'); } catch (_) {}
  krHud(); krDraw();
  // klavye — YALNIZ boss sırasında, capture fazında (oyun tuşları kapalı)
  k._key = (e) => {
    if (!k.alive) return;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;                                // aynı tuş basışı tek kez
      krPressStop();
    }
  };
  addEventListener('keydown', k._key, true);
  const stop = ov.querySelector('#krStop');                // mobil DURDUR düğmesi (tek seferlik)
  if (stop) {
    const tap = (e) => { if (e && e.preventDefault) e.preventDefault();
      if (k._stopLock) return; k._stopLock = true; setTimeout(() => { k._stopLock = false; }, 180); krPressStop(); };
    stop.addEventListener('click', tap);
    stop.addEventListener('touchstart', tap, { passive: false });
  }
  try { updateActionBar(); } catch (_) {}
}
/* ---- TUR KURULUMU ---- */
function krRoundStart(r) {
  const k = krakenActive; if (!k || !k.alive) return;
  const KSPD = 1.4;                                        // minigame %40 daha hızlı
  k.round = r; k.stopped = false; k.phase = 'ready'; k.readyT = 0.40; k.t2 = 0;
  k.dir = Math.random() < 0.5 ? 1 : -1;                    // dönüş yönü her turda değişebilir
  k.speed = Math.min(6.4, (1.9 + (r - 1) * 0.12) * (0.92 + Math.random() * 0.16) * KSPD);  // hız ×1.4
  k.targetW = Math.max(0.20, 0.55 - (r - 1) * 0.0175 + (Math.random() * 0.04 - 0.02)); // tur ilerledikçe belirgin daralır
  k.targetA = Math.random() * Math.PI * 2;
  k.ang = Math.random() * Math.PI * 2;
  k.limit = Math.max(2.0, (5.0 - r * 0.06) / KSPD);        // tur süresi de %40 kısa
  krHud(); krSetMsg('TUR ' + r + ' — HAZIR…', '#ffd7a1'); krakenSfx('tick'); krDraw();
}
/* ---- SPACE / DURDUR: ibreyi GERÇEK açısında durdur ---- */
function krPressStop() {
  const k = krakenActive;
  if (!k || !k.alive || k.phase !== 'play' || k.stopped) return;
  k.stopped = true;
  // İbrenin gerçek açısı ile hedef açısı arasındaki EN KISA açısal fark (0..π).
  // Negatif/çok büyük açılarda da doğru çalışsın diye normalize edilir.
  const TWO = Math.PI * 2;
  let dif = ((k.ang - k.targetA) % TWO + TWO) % TWO;
  if (dif > Math.PI) dif = TWO - dif;
  const hit = dif <= k.targetW;
  k.flash = hit ? 'good' : 'bad'; k.flashT = 0;
  if (hit) {
    k.hits++;
    krakenSfx('good');
    krSetMsg('✅ İsabet! (' + k.hits + '/' + KRAKEN_ROUNDS + ')', '#5ff0b4');
    if (k.hits >= KRAKEN_ROUNDS) { k.pendingWin = true; k.phase = 'pause'; k.pauseT = 0.7; krHud(); return; }
    k.phase = 'pause'; k.pauseT = 0.7; k.next = k.round + 1;
  } else {
    k.fails++;
    if (k.rod >= 0) rodDur[k.rod] = Math.max(0, rodDur[k.rod] - k.perFail);  // mevcut olta dayanıklılığı
    krakenSfx('bad'); krShake();
    krSetMsg('❌ Iska! Kalan deneme: ' + (KRAKEN_FAILS - k.fails), '#ff8a8a');
    if (k.fails >= KRAKEN_FAILS) { if (k.rod >= 0) rodDur[k.rod] = 0; k.pendingLose = true; k.phase = 'pause'; k.pauseT = 0.8; }   // 4. ıska → olta kırılır
    else if (k.rod < 0 || rodDur[k.rod] <= 0) { k.pendingLose = true; k.phase = 'pause'; k.pauseT = 0.8; }
    else { k.phase = 'pause'; k.pauseT = 0.8; k.next = k.round; try { saveGame(); } catch (_) {} }  // aynı tur tekrar
  }
  krHud(); krDraw();
}
/* ---- SONUÇ EKRANI (zafer / yenilgi) + ÖDÜL ---- */
function krakenEnd(win) {
  const k = krakenActive; if (!k) return;
  k.alive = false; k.phase = 'over';
  removeEventListener('keydown', k._key, true);
  const ov = k.overlay;
  if (ov) ov.classList.add('play', win ? 'win' : 'lose');   // kısa tam-ekran parlama; PANEL/BUTON YOK
  if (win) {
    if (!k.rewarded) {                                       // ödül YALNIZ bir kez
      k.rewarded = true;
      // Kraken "yakalanmış balık" olarak envantere girer → limanda satılır.
      inv.push({ t:'fish', name:'Kraken', value:10000, fresh: gameHours() });
      caught['Kraken'] = (caught['Kraken'] | 0) + 1;
      try { checkAchievements(); } catch (_) {}
      krakenSfx('win');
      try { toast('🐙 Kraken yakalandı! Envantere eklendi — limanda sat', 'success', 'para'); } catch (_) {}
    }
  } else {
    krakenSfx('lose');
    if (k.rod >= 0 && rodDur[k.rod] <= 0) {
      try { toast('💔 ' + (RODS[k.rod] ? RODS[k.rod].name : 'Olta') + " Kraken'e dayanamadı — KIRILDI!", 'warn', 'tehlike'); } catch (_) {}
    }
  }
  try { saveGame(); } catch (_) {}
  // Sonuç GUI'si YOK — kısa parlama sonrası OTOMATİK kapanır (tıklama gerekmez).
  setTimeout(() => { try { if (krakenActive === k) krakenClose(); } catch (_) {} }, 900);
}
/* ---- TEMİZLİK: model, overlay, dinleyiciler ve durum ---- */
function krakenClose() {
  const k = krakenActive; if (!k) return;
  removeEventListener('keydown', k._key, true);
  if (k.model) { try { scene.remove(k.model); } catch (_) {} k.model = null; }
  if (k.overlay) { try { k.overlay.remove(); } catch (_) {} }
  document.body.classList.remove('in-minigame');
  krakenActive = null;
  try { clearPreview(); } catch (_) {}
  try { updateActionBar(); } catch (_) {}
  try { saveGame(); } catch (_) {}
}
/* ---- HER KAREDE: giriş animasyonu + tur döngüsü + çizim ---- */
function updateKraken(dt) {
  const k = krakenActive; if (!k) return;
  k.t += dt; if (k.flashT < 1) k.flashT += dt;
  if (k.model) {
    k.model.rotation.z = Math.sin(T * 0.8) * 0.04;
    const tents = k.model.userData.tentacles;
    if (tents) for (let i = 0; i < tents.length; i++) {
      tents[i].rotation.x = 0.1 + Math.sin(T * 1.5 + i) * 0.13;
      tents[i].rotation.y = -((i / tents.length) * Math.PI * 2) + Math.sin(T * 0.9 + i) * 0.14;
    }
  }
  if (k.phase === 'entry') {
    const e = 1 - Math.pow(1 - Math.min(1, k.t / 2.4), 3);
    if (k.model) k.model.position.y = -16 * (1 - e);
    if (k.t >= 2.4) {
      if (k.overlay) k.overlay.classList.add('play');
      const sub = k.overlay && k.overlay.querySelector('#krSub'); if (sub) sub.textContent = 'İbreyi beyaz alanda durdur!';
      krRoundStart(1);
    }
    krDraw(); return;
  }
  if (k.phase === 'ready') {
    k.readyT -= dt;
    if (k.readyT <= 0) { k.phase = 'play'; krSetMsg('⚡ İbre dönüyor — SPACE ile durdur!', '#eaf6ff'); }
    krDraw(); return;
  }
  if (k.phase === 'play') {
    k.t2 += dt; k.ang += k.dir * k.speed * dt;
    if (k.t2 >= k.limit) {                                   // basılmadı → başarısız deneme
      k.stopped = true; k.fails++;
      if (k.rod >= 0) rodDur[k.rod] = Math.max(0, rodDur[k.rod] - k.perFail);
      krakenSfx('bad'); krShake(); krSetMsg('⏱️ Süre doldu — KRAKEN oltayı çekti!', '#ff8a8a');
      if (k.fails >= KRAKEN_FAILS) { if (k.rod >= 0) rodDur[k.rod] = 0; k.pendingLose = true; k.phase = 'pause'; k.pauseT = 0.8; }  // 4. ıska → olta kırılır
      else if (k.rod < 0 || rodDur[k.rod] <= 0) { k.pendingLose = true; k.phase = 'pause'; k.pauseT = 0.8; }
      else { k.phase = 'pause'; k.pauseT = 0.8; k.next = k.round; try { saveGame(); } catch (_) {} }
      krHud(); krDraw(); return;
    }
    krDraw(); return;
  }
  if (k.phase === 'pause') {
    k.pauseT -= dt; krDraw();
    if (k.pauseT <= 0) {
      if (k.pendingWin) { krakenEnd(true); return; }
      if (k.pendingLose) { krakenEnd(false); return; }
      krRoundStart(k.next);
    }
    return;
  }
  krDraw();
}
/* ---- TEST / DEBUG KANCASI (yalnız çağrıldığında çalışır; oyun akışını değiştirmez) ----
   Tarayıcı konsolundan Kraken'i hızlı denemek için:
     __kraken.start()      → bossu hemen başlat (giriş animasyonuyla; ~2.4 sn sonra halka gelir)
     __kraken.start(true)  → giriş animasyonunu ATLA, doğrudan halka/oynanış
     __kraken.fish(50)     → stats.fish = 50 yapıp "her 50 balıkta tetiklenir" mantığını dener
     __kraken.win()        → aktif savaşı anında kazan (10.000 ₺ ödül testi)
     __kraken.lose()       → aktif savaşı anında kaybet
     __kraken.close()      → bossu kapat
     __kraken.state        → aktif boss durumu (yoksa null)
   NOT: Önce "Oyuna Başla" ile denize açılmış olmak en sağlıklı sonucu verir. */
window.__kraken = {
  start(skipEntry) {
    try {
      if (krakenActive) { console.warn('Kraken zaten aktif.'); return krakenActive; }
      startKrakenBoss();
      if (skipEntry && krakenActive) {                     // girişi atla
        const k = krakenActive;
        k.t = 2.4;
        if (k.model) k.model.position.y = 0;
        if (k.overlay) k.overlay.classList.add('play');
        const sub = k.overlay && k.overlay.querySelector('#krSub'); if (sub) sub.textContent = 'İbreyi beyaz alanda durdur!';
        krRoundStart(1);
      }
      return krakenActive;
    } catch (e) { console.error(e); }
  },
  fish(n) {
    try {
      stats.fish = Math.max(0, (n | 0) || 50);
      krakenThreshold = Math.floor(stats.fish / 50) * 50 - 50;   // eşiği geçmiş gibi davran
      checkKraken();
      return stats.fish;
    } catch (e) { console.error(e); }
  },
  win()  { try { krakenEnd(true); } catch (e) { console.error(e); } },
  lose() { try { krakenEnd(false); } catch (e) { console.error(e); } },
  close() { try { krakenClose(); } catch (e) { console.error(e); } },
  tick(dt) { try { updateKraken(dt == null ? 0.05 : dt); } catch (e) { console.error(e); } },   // test: kare adımı
  get state() { return krakenActive; }
};
function doCast(quality) {
  if (krakenActive) return;                 // Kraken savaşı sırasında balık tutma durur
  const r = curRodIdx();
  if (r < 0) { toastThrottle('norod2', 2000, '💔 Kullanılabilir oltan yok! Mağazadan al/tamir et'); return; }
  if (knotsOf(ship.v) > MAX_FISH_KNOT) { toastThrottle('fishslow', 1600, '⚠️ Balık tutmak için yavaşla! (en fazla ' + MAX_FISH_KNOT + ' knot)'); return; }
  const ns2 = nearestSchool();
  if (!ns2.sc || ns2.d > 45) { toastThrottle('nofish', 2200, '🐟 Yakınlarda balık sürüsü yok! Haritadan sürüleri bul'); return; }
  // Köpek balığı: her 20 atışta 1 kez (garanti sayaç — rastgele değil)
  sharkPity++;
  if (sharkPity >= 20) {
    sharkPity = 0;
    startSharkGame(r, Math.round((quality || 0) * 3));
    return;
  }
  ensureFishingGfx();
  fishing = { t:0, need: RODS[r].time * (bait > 0 ? 0.6 : 1), bobber, line:fline, q:quality };
  bobber.visible = fline.visible = true;
}
$('castGame').addEventListener('mousedown', e => { e.preventDefault(); lockCast(); });
$('castGame').addEventListener('touchstart', e => { e.preventDefault(); lockCast(); }, { passive:false });

/* minigame tıklama: tür 1 → makara çevir, tür 2 → yeşil alana kilitle, tür 0 → basılı tut */
function mgPress() {
  if (!miniG) return;
  mgHold = true;
  if (miniG.type === 1) miniG.mash = (miniG.mash || 0) + 1;
  if (miniG.type === 2) miniG.click = true;
}
$('fishGame').addEventListener('mousedown', e => { e.preventDefault(); mgPress(); });
$('fishGame').addEventListener('touchstart', e => { e.preventDefault(); mgPress(); }, { passive:false });
addEventListener('mouseup', () => mgHold = false);
addEventListener('touchend', () => mgHold = false);
addEventListener('blur', () => mgHold = false);

/* ---- BÜYÜK HARİTA (minimap'e tıkla → aç; sürükle → gez; tekerlek → zoom) ---- */
let mapOpen = false, mapT = 0;
const mapView = { cx: 0, cz: 0, zoom: 1 };
// Harita katmanları (fikir #14) + rota waypoint (fikir #11)
const MAP_LAYERS = { harbor: true, cargo: true, treasure: true, fish: true, worker: true };
let mapWaypoints = [];                 // sıralı rota noktaları — gemi sırayla uğrar (FIFO kuyruk)
let autopilot = false;
let autoPath = null, autoPathIdx = 0;  // aktif hedefe (kuyruk başı) ada-dolanan plan
let radarVisible = true;
function autoRange() {
  const lv = clamp(upg.auto | 0, 0, 3);
  return lv <= 0 ? 0 : lv === 1 ? 900 : lv === 2 ? 1800 : Infinity;
}
function autoRangeText() {
  const lv = clamp(upg.auto | 0, 0, 3);
  return lv <= 0 ? 'kilitli' : lv === 1 ? '900 m' : lv === 2 ? '1800 m' : 'tüm harita';
}
/* Rota noktası kapasitesi (yükseltmeyle artar): Lv1 → 1 · Lv2 → 3 · Lv3 → sınırsız */
function maxWaypoints() {
  const lv = clamp(upg.auto | 0, 0, 3);
  return lv >= 3 ? Infinity : lv === 2 ? 3 : 1;
}
function waypointTarget() { return mapWaypoints.length ? mapWaypoints[0] : null; }
/* ---- ROTA PLANLAMA: adaların etrafından dolanan yol noktaları ---- */
function segCircleT(x1, z1, x2, z2, cx, cz, r) {
  const dx = x2 - x1, dz = z2 - z1;
  const fx = x1 - cx, fz = z1 - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return -1;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  if (c < 0) return 0;                        // başlangıç daire içinde
  let disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  return -1;
}
function segPointDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L2 = dx * dx + dz * dz;
  let t = L2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function planRoute(sx, sz, tx, tz) {
  const pts = [{ x: sx, z: sz }];
  let cx = sx, cz = sz, guard = 0;
  while (guard++ < 10) {
    let best = null;
    for (const I of ISLANDS) {
      const r = Math.max(I.R, 6) + 55;       // pay azaltıldı: daha yakın dolaşır
      // Hedef veya mevcut nokta zaten bu adanın payı içindeyse dolaştırma (yaklaşmaya izin ver)
      if (Math.hypot(tx - I.x, tz - I.z) < r + 12) continue;
      if (Math.hypot(cx - I.x, cz - I.z) < r) continue;
      const t = segCircleT(cx, cz, tx, tz, I.x, I.z, r);
      if (t >= 0 && (!best || t < best.t)) best = { I, r, t };
    }
    if (!best) break;
    const I = best.I;
    const dx = tx - cx, dz = tz - cz, L = Math.hypot(dx, dz) || 1;
    const nx = dx / L, nz = dz / L, px = -nz, pz = nx;
    const off = best.r + 12;
    const a = { x: I.x + px * off, z: I.z + pz * off };
    const b = { x: I.x - px * off, z: I.z - pz * off };
    const pick = (Math.hypot(tx - a.x, tz - a.z) < Math.hypot(tx - b.x, tz - b.z)) ? a : b;
    if (Math.hypot(pick.x - cx, pick.z - cz) < 40) break;
    pts.push(pick); cx = pick.x; cz = pick.z;
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - tx, last.z - tz) > 1) pts.push({ x: tx, z: tz });
  // çok yakın ardışık noktaları temizle
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - out[out.length - 1].x, pts[i].z - out[out.length - 1].z) > 12) out.push(pts[i]);
  }
  if (out.length < 2) out.push({ x: tx, z: tz });
  return out;
}
function recomputeAutoPath() {
  const wp = waypointTarget();
  if (!wp) { autoPath = null; autoPathIdx = 0; return; }
  autoPath = planRoute(ship.x, ship.z, wp.x, wp.z);
  autoPathIdx = 1;
}
function toggleAutopilot() {
  if ((upg.auto | 0) <= 0) { toast('🔒 Otopilot için "Otopilot Kontrol Ünitesi" gerekiyor (Gemi Yükseltmeleri)'); return; }
  const wp = waypointTarget();
  if (!wp) { toast('🧭 Önce büyük haritada bir noktaya tıkla (rota seç)'); return; }
  if (!autopilot) {
    const d = Math.hypot(wp.x - ship.x, wp.z - ship.z);
    const rng = autoRange();
    if (isFinite(rng) && d > rng) { toastThrottle('autorange', 2600, '🧭 Hedef menzil dışında · Otopilot: ' + autoRangeText()); return; }
  }
  autopilot = !autopilot;
  document.body.classList.toggle('auto-on', autopilot);
  if (autopilot) recomputeAutoPath();               // güncel konumdan rota planla
  toast(autopilot ? '🧭 Otomatik seyir AÇIK' : '🧭 Otomatik seyir KAPALI', autopilot ? 'success' : '');
}
function stopAutopilot() {
  if (!autopilot) return;
  autopilot = false; document.body.classList.remove('auto-on');
  toast('🧭 Otomatik seyir KAPALI');
}
{ const _ahs = document.getElementById('ahStop'); if (_ahs) _ahs.addEventListener('click', e => { e.preventDefault(); stopAutopilot(); }); }
const MAP_BASE = 7600;                                   // zoom 1 iken görünen dünya YÜKSEKLİĞİ
const MAP_LIMIT = 4600;
/* Harita tuvali DİKDÖRTGEN (16:10). fitBigMap() tuvali ekrana sığdırır ve
   gerçek piksel boyutunu DPR ile ölçekler; çizim CSS (mantıksal) pikselde
   yapılır → yazılar/ikonlar her ekranda aynı boyutta ve net kalır. */
const mapDpr = () => Math.min(2, window.devicePixelRatio || 1);
function mapLogical() {
  const c = $('bigMapCv'), dpr = mapDpr();
  return { w: c.width / dpr, h: c.height / dpr, dpr };
}
const mapK = () => (mapLogical().h || 1000) / MAP_BASE * mapView.zoom;
function fitBigMap() {
  const c = $('bigMapCv'); if (!c) return;
  const aspect = 16 / 10;
  const maxW = Math.max(320, innerWidth * 0.94), maxH = Math.max(240, innerHeight * 0.86);
  let w = maxW, h = w / aspect;
  if (h > maxH) { h = maxH; w = h * aspect; }
  w = Math.round(w); h = Math.round(h);
  c.style.width = w + 'px'; c.style.height = h + 'px';
  const dpr = mapDpr(), iw = Math.round(w * dpr), ih = Math.round(h * dpr);
  if (c.width !== iw || c.height !== ih) { c.width = iw; c.height = ih; }
}
function toggleMap() {
  if (!items.map) { toastThrottle('nomap', 2000, '🗺️ Haritan yok! Mağazadan al'); return; }
  mapOpen = !mapOpen;
  $('bigMap').classList.toggle('open', mapOpen);
  if (mapOpen) { mapView.cx = ship.x; mapView.cz = ship.z; if (mapView.zoom < 1) mapView.zoom = 1; fitBigMap(); drawBigMap(); }
}
function drawBigMap() {
  const cv2 = $('bigMapCv'), c = cv2.getContext('2d');
  const { w: W, h: H, dpr } = mapLogical(), k = mapK();
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = wx => W/2 + (wx - mapView.cx)*k, Y = wz => H/2 + (wz - mapView.cz)*k;
  c.clearRect(0,0,W,H); c.fillStyle = 'rgba(6,24,44,.92)'; c.fillRect(0,0,W,H);
  // dünya koordinatlı ızgara (her 250 birim) — pan/zoom ile birlikte kayar
  c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1;
  const step = 250, halfX = (W/2)/k, halfY = (H/2)/k;
  for (let gx = Math.ceil((mapView.cx - halfX)/step)*step; gx <= mapView.cx + halfX; gx += step) { const x = X(gx); c.beginPath(); c.moveTo(x,0); c.lineTo(x,H); c.stroke(); }
  for (let gz = Math.ceil((mapView.cz - halfY)/step)*step; gz <= mapView.cz + halfY; gz += step) { const y = Y(gz); c.beginPath(); c.moveTo(0,y); c.lineTo(W,y); c.stroke(); }
  // Otopilot menzil çemberi (gemi çevresinde)
  {
    const lv = clamp(upg.auto | 0, 0, 3);
    if (lv > 0) {
      const rng = lv === 1 ? 900 : lv === 2 ? 1800 : 0;   // 0 → tüm harita
      const px = X(ship.x), py = Y(ship.z);
      const rad = rng > 0 ? rng * k : Math.hypot(W, H) * 1.2;
      c.beginPath(); c.arc(px, py, rad, 0, 7);
      c.fillStyle = 'rgba(255,107,61,.055)'; c.fill();
      c.strokeStyle = rng > 0 ? 'rgba(255,107,61,.7)' : 'rgba(255,107,61,.35)';
      c.lineWidth = 1.6; c.setLineDash([7, 6]); c.stroke(); c.setLineDash([]);
      c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'bottom';
      c.fillStyle = 'rgba(255,180,140,.95)';
      const lab = 'OTOPİLOT · ' + (lv === 1 ? '900 m' : lv === 2 ? '1800 m' : 'TÜM HARİTA');
      c.fillText(lab, rng > 0 ? px : W / 2, rng > 0 ? Math.max(14, py - rad - 6) : 18);
    }
  }
  for (const I of ISLANDS) {
    const bio = I.biome || BIOMES[0];
    islandMapPath(c, X(I.x), Y(I.z), I, k, 1.34, 56); c.fillStyle = 'rgba(217,197,138,.9)'; c.fill();
    islandMapPath(c, X(I.x), Y(I.z), I, k, 1.0, 56); c.fillStyle = bio.col; c.fill();
    c.strokeStyle = 'rgba(6,24,44,.55)'; c.lineWidth = 1; c.stroke();
  }
  // Çok noktalı rota zinciri: gemi → 1. nokta (ada-dolanan plan) → 2. → 3. ...
  if (mapWaypoints.length) {
    if (!autoPath) { try { recomputeAutoPath(); } catch (_) {} }
    const chain = [{ x: ship.x, z: ship.z }];
    if (autoPath && autoPath.length > 1) {
      const startI = Math.max(1, autoPathIdx | 0);
      for (let i = startI; i < autoPath.length; i++) chain.push(autoPath[i]);
    } else chain.push(mapWaypoints[0]);
    for (let i = 1; i < mapWaypoints.length; i++) chain.push(mapWaypoints[i]);
    c.save();
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(255,107,61,.20)'; c.lineWidth = 7;          // geniş ışıma
    c.beginPath(); c.moveTo(X(chain[0].x), Y(chain[0].z));
    for (let i = 1; i < chain.length; i++) c.lineTo(X(chain[i].x), Y(chain[i].z));
    c.stroke();
    c.strokeStyle = 'rgba(255,140,80,.95)'; c.lineWidth = 2.4; c.setLineDash([8, 6]);  // kesikli çizgi
    c.beginPath(); c.moveTo(X(chain[0].x), Y(chain[0].z));
    for (let i = 1; i < chain.length; i++) c.lineTo(X(chain[i].x), Y(chain[i].z));
    c.stroke(); c.setLineDash([]);
    // numaralı rota noktaları (kuyruk başı = sıradaki hedef, yeşil vurgulu)
    for (let i = 0; i < mapWaypoints.length; i++) {
      const wx = X(mapWaypoints[i].x), wy = Y(mapWaypoints[i].z), next = (i === 0);
      c.beginPath(); c.arc(wx, wy, next ? 10 : 8, 0, 7);
      c.fillStyle = next ? '#2fffa8' : 'rgba(255,180,92,.92)'; c.fill();
      c.lineWidth = 2; c.strokeStyle = 'rgba(0,0,0,.5)'; c.stroke();
      c.fillStyle = next ? '#06231a' : '#2a1806';
      c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(i + 1), wx, wy + 0.5);
    }
    c.restore();
  }
  // Kargo hedefleri: haritada 📦 / 💎 işareti
  if (cargo.length && MAP_LAYERS.cargo) {
    for (const d of cargoDestMarks()) {
      const isl = harborById.get(d.id);
      if (!isl) continue;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = 'bold 18px sans-serif'; c.fillStyle = 'rgba(255,255,255,.95)';
      c.fillText(d.vip ? '💎' : '📦', X(isl.x), Y(isl.z) - 22);
      c.font = 'bold 10px sans-serif'; c.fillStyle = d.vip ? 'rgba(255,225,140,.98)' : 'rgba(255,210,74,.95)';
      c.fillText(d.n + '×' + (d.vip ? ' VIP' : ''), X(isl.x), Y(isl.z) - 37);
    }
  }
  // bölge etiketleri (dünya koordinatlarında, haritayla birlikte gezer)
  const REG_POS = [[0,-3400],[3400,0],[0,3400],[-3400,0]];
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 13px sans-serif';
  REGIONS.forEach((rg, i) => {
    const x = X(REG_POS[i][0]), y = Y(REG_POS[i][1]);
    if (x < -60 || x > W+60 || y < -60 || y > H+60) return;
    c.fillStyle = rg.col; c.globalAlpha = 0.75; c.fillText(rg.name, x, y); c.globalAlpha = 1;
  });
  // limanlar
  if (MAP_LAYERS.harbor) for (const I of harborIslands) {
    const x = X(I.x), y = Y(I.z);
    if (x < -40 || x > W+40 || y < -40 || y > H+40) continue;
    c.font = 'bold 16px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    // limanın ada üzerindeki tarafı (iskele/dock noktası)
    const hasDock = I.dock && isFinite(I.dock.x) && isFinite(I.dock.z);
    const dx2 = hasDock ? X(I.dock.x) : x, dy2 = hasDock ? Y(I.dock.z) : y;
    if (hasDock) {
      c.strokeStyle = 'rgba(255,210,74,.55)'; c.lineWidth = 1.4; c.setLineDash([4, 4]);
      c.beginPath(); c.moveTo(x, y); c.lineTo(dx2, dy2); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = 'rgba(4,16,28,.85)'; c.beginPath(); c.arc(dx2, dy2, 8, 0, 7); c.fill();
    c.fillStyle = '#ffd24a'; c.fillText('⚓', dx2, dy2 + 1);
    c.font = 'bold 10px sans-serif'; c.fillStyle = '#ffe9a8';
    c.fillText(I.harborName || I.name || 'Liman', x, y + 18);
  }
  // hazine haritası X işaretleri
  for (const m of mapMarks) {
    const x = X(m.x), y = Y(m.z);
    if (x < -30 || x > W+30 || y < -30 || y > H+30) continue;
    c.save(); c.translate(x, y);
    c.strokeStyle = 'rgba(255,80,60,.35)'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-8,-8); c.lineTo(8,8); c.moveTo(8,-8); c.lineTo(-8,8); c.stroke();
    c.strokeStyle = '#ff5544'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(-8,-8); c.lineTo(8,8); c.moveTo(8,-8); c.lineTo(-8,8); c.stroke();
    c.restore();
  }
  // hazineler — kalitesine göre renk (Sıradan gri → Mistik kırmızı)
  if (MAP_LAYERS.treasure) for (const tr of treasures) if (!tr.got) {
    const x = X(tr.x), y = Y(tr.z); if (x < -20 || x > W+20 || y < -20 || y > H+20) continue;
    c.beginPath(); c.arc(x, y, 4, 0, 7); c.fillStyle = REEL_COL[tr.q || 0]; c.fill();
    c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 1; c.stroke();
  }
  // balık sürüleri (haritada)
  if (MAP_LAYERS.fish) for (const sc of schools) {
    const x = X(sc.ax), y = Y(sc.az), r = Math.max(6, sc.rad*k);
    c.beginPath(); c.arc(x,y,r,0,7); c.fillStyle = 'rgba(60,230,255,.14)'; c.fill();
    c.beginPath(); c.arc(x,y,r,0,7); c.strokeStyle = 'rgba(60,230,255,.8)'; c.lineWidth = 1.5; c.stroke();
    c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#3ce6ff'; c.fillText('~', x, y);
  }
  // ---- İŞÇİ GEMİLERİ (fikir #14: katman açıksa) ----
  if (MAP_LAYERS.worker) for (const w of workers) {
    const x = X(w.x), y = Y(w.z);
    if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
    c.save(); c.translate(x, y); c.rotate(Math.PI - w.th);
    c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 6); c.lineTo(0, 3.5); c.lineTo(-5, 6); c.closePath();
    c.fillStyle = w.state === 'sailing' ? '#7ef0b0' : '#8fd8ff'; c.fill(); c.restore();
    c.font = 'bold 10px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#c9ffe9'; c.fillText('👷', x, y - 12);
  }
  // ---- ROTA ÇİZGİSİ (fikir #11) ----
  // Kendi koyduğumuz rota → YEŞİL · kargo/liman rotası → SARI (kalın + ışımalı)
  {
    const wpHead = waypointTarget();
    let routeTo = wpHead;
    let isCargo = false;
    if (!routeTo && cargo.length && MAP_LAYERS.cargo) {
      const d0 = cargoDestMarks()[0];
      const isl = d0 && harborById.get(d0.id);
      if (isl && isl.dock) { routeTo = { x: isl.dock.x, z: isl.dock.z }; isCargo = true; }
    }
    const info = $('mapRouteInfo');
    if (routeTo) {
      const col = isCargo ? '255,210,74' : '47,255,168';      // sarı / yeşil
      // Rota noktası zinciri yukarıda zaten çizildi → yalnızca kargo için düz çizgi çiz
      if (isCargo) {
        const sx = X(ship.x), sy = Y(ship.z), tx = X(routeTo.x), ty = Y(routeTo.z);
        c.save();
        c.lineCap = 'round';
        c.strokeStyle = 'rgba(' + col + ',.22)'; c.lineWidth = 7;
        c.beginPath(); c.moveTo(sx, sy); c.lineTo(tx, ty); c.stroke();
        c.strokeStyle = 'rgba(' + col + ',.96)'; c.lineWidth = 3; c.setLineDash([11, 7]);
        c.beginPath(); c.moveTo(sx, sy); c.lineTo(tx, ty); c.stroke(); c.setLineDash([]);
        c.beginPath(); c.arc(tx, ty, 7, 0, 7); c.fillStyle = 'rgba(' + col + ',.3)'; c.fill();
        c.beginPath(); c.arc(tx, ty, 4.2, 0, 7); c.fillStyle = 'rgb(' + col + ')'; c.fill();
        c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.45)'; c.stroke();
        c.restore();
      }
      // mesafe: rota varsa tüm zincir, kargo ise tek hedef
      let dist;
      if (!isCargo && mapWaypoints.length) {
        dist = 0; let px = ship.x, pz = ship.z;
        for (const w of mapWaypoints) { dist += Math.hypot(w.x - px, w.z - pz); px = w.x; pz = w.z; }
      } else {
        dist = Math.hypot(routeTo.x - ship.x, routeTo.z - ship.z);
      }
      const spd = ship.model ? Math.max(2, ship.model.maxSpeed * 0.6) : 8;
      const eta = Math.max(1, Math.round(dist / spd / 60));
      const label = isCargo ? '📦 Kargo rotası'
        : (mapWaypoints.length > 1 ? ('🧭 Rota · ' + mapWaypoints.length + ' nokta') : '🧭 Rota');
      if (info) info.textContent = label + ' · ' + Math.round(dist) + ' m · ~' + eta + ' dk';
    } else if (info) info.textContent = 'Rotayı görmek için haritaya tıkla · sağ tık: temizle';
  }
  // MP: diğer kaptanlar (renkli + isim)
  try {
    const ps = MP.mapPeers ? MP.mapPeers() : [];
    for (const p of ps) {
      const x = X(p.x), y = Y(p.z);
      if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
      c.save(); c.translate(x, y);
      c.beginPath(); c.arc(0, 0, 6, 0, 7); c.fillStyle = p.color; c.fill();
      c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke();
      c.restore();
      c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = p.color; c.fillText(p.name, x, y - 14);
    }
  } catch (_) {}
  // gemi
  c.save(); c.translate(X(ship.x), Y(ship.z)); c.rotate(Math.PI - ship.th);
  c.beginPath(); c.moveTo(0,-9); c.lineTo(6,7); c.lineTo(0,4); c.lineTo(-6,7); c.closePath(); c.fillStyle = '#18c6f5'; c.fill(); c.restore();
  // bilgi / ipucu
  c.textBaseline = 'alphabetic';
  c.fillStyle = 'rgba(255,255,255,.72)'; c.font = '12px sans-serif'; c.textAlign = 'left';
  c.fillText('Yakınlaştırma: ' + mapView.zoom.toFixed(2) + '×', 14, 20);
  c.textAlign = 'right'; c.fillText('Sürükle: gez · Tekerlek: zoom · Çift tık: gemiye dön · K / ESC: kapat', W-14, H-14);
}
/* fare ile gezme + tekerlek ile yakınlaştırma */
const bmCv = $('bigMapCv'), bmWrap = $('bigMap');
function mapCanvasPos(e) {
  const r = bmCv.getBoundingClientRect();
  const { w, h } = mapLogical();
  return { x: (e.clientX - r.left) * (w / r.width), y: (e.clientY - r.top) * (h / r.height) };
}
function mapZoomAt(px, py, factor) {
  const { w: W, h: H } = mapLogical();
  const k0 = mapK();
  const wx = mapView.cx + (px - W/2)/k0, wz = mapView.cz + (py - H/2)/k0;
  mapView.zoom = clamp(mapView.zoom * factor, 0.5, 6);
  const k1 = mapK();
  mapView.cx = clamp(wx - (px - W/2)/k1, -MAP_LIMIT, MAP_LIMIT);
  mapView.cz = clamp(wz - (py - H/2)/k1, -MAP_LIMIT, MAP_LIMIT);
  drawBigMap();
}
bmCv.addEventListener('wheel', e => {
  if (!mapOpen) return;
  e.preventDefault();
  const p = mapCanvasPos(e);
  mapZoomAt(p.x, p.y, e.deltaY < 0 ? 1.18 : 1/1.18);
}, { passive:false });
let mapDrag = false, mapLastX = 0, mapLastY = 0, mapDownX = 0, mapDownY = 0, mapMoved = false;
function mapWorldAt(e) {
  const p = mapCanvasPos(e), { w, h } = mapLogical(), k = mapK();
  return { x: mapView.cx + (p.x - w / 2) / k, z: mapView.cz + (p.y - h / 2) / k };
}
// Harita katman düğmeleri (fikir #14)
document.querySelectorAll('.map-tool').forEach(b => {
  b.addEventListener('click', () => {
    const key = b.dataset.layer;
    if (!(key in MAP_LAYERS)) return;
    MAP_LAYERS[key] = !MAP_LAYERS[key];
    b.classList.toggle('on', MAP_LAYERS[key]);
    drawBigMap();
  });
});
bmCv.addEventListener('pointerdown', e => {
  if (!mapOpen) return;
  mapDrag = true; mapMoved = false;
  mapLastX = e.clientX; mapLastY = e.clientY;
  mapDownX = e.clientX; mapDownY = e.clientY;
  bmCv.classList.add('dragging');
  try { bmCv.setPointerCapture(e.pointerId); } catch (_) {}
  e.preventDefault();
});
// rotayı temizle (sağ tık VEYA harita aracı düğmesi) — tüm rota noktalarını siler
function clearRoute() {
  const wasAuto = autopilot;
  mapWaypoints.length = 0; autoPath = null; autoPathIdx = 0;
  if (autopilot) { autopilot = false; document.body.classList.remove('auto-on'); }
  try { updateNavLine(); } catch (_) {}
  if (mapOpen) drawBigMap();
  if (wasAuto) toast('🧭 Rota silindi — otopilot kapandı');
}
bmCv.addEventListener('contextmenu', e => {
  if (!mapOpen) return;
  e.preventDefault();
  clearRoute();
});
{ const _mcr = $('mapClearRoute'); if (_mcr) _mcr.addEventListener('click', e => { e.preventDefault(); if (mapOpen) clearRoute(); }); }
addEventListener('pointermove', e => {
  if (!mapDrag) return;
  const r = bmCv.getBoundingClientRect();
  const { w, h } = mapLogical();
  const sx = w / r.width, sy = h / r.height;
  const dx = (e.clientX - mapLastX) * sx, dy = (e.clientY - mapLastY) * sy;
  mapLastX = e.clientX; mapLastY = e.clientY;
  if (Math.hypot(e.clientX - mapDownX, e.clientY - mapDownY) > 4) mapMoved = true;
  if (!dx && !dy) return;
  const k = mapK();
  mapView.cx = clamp(mapView.cx - dx/k, -MAP_LIMIT, MAP_LIMIT);
  mapView.cz = clamp(mapView.cz - dy/k, -MAP_LIMIT, MAP_LIMIT);
  drawBigMap();
});
addEventListener('pointerup', e => {
  if (!mapDrag) return;
  mapDrag = false; bmCv.classList.remove('dragging');
  if (mapOpen && !mapMoved) {
    const p = mapWorldAt(e);
    const wp = { x: clamp(p.x, -MAP_LIMIT, MAP_LIMIT), z: clamp(p.z, -MAP_LIMIT, MAP_LIMIT) };
    const maxW = maxWaypoints();                   // yükseltmeye göre rota noktası: Lv1→1 · Lv2→3 · Lv3→sınırsız
    if (mapWaypoints.length < maxW) {
      mapWaypoints.push(wp);                        // kuyruğa ekle (gemi sırayla uğrar)
    } else if (maxW <= 1) {
      mapWaypoints = [wp];                          // tek nokta modu: yeni tıklama öncekini değiştirir
    } else {
      toastThrottle('wpfull', 2200, '🧭 Rota dolu — en fazla ' + maxW + ' nokta (sağ tık: temizle)');
    }
    try { recomputeAutoPath(); } catch (_) {}      // kuyruk başına ada etrafından dolanan rota
    drawBigMap();
  }
});
addEventListener('pointercancel', () => { if (mapDrag) { mapDrag = false; bmCv.classList.remove('dragging'); } });
// harita arka planına (kartın dışına) tıkla → kapat
bmWrap.addEventListener('click', e => { if (mapOpen && e.target === bmWrap) toggleMap(); });
// çift tıkla → gemiye ortala ve zoom sıfırla
bmCv.addEventListener('dblclick', e => { e.preventDefault(); mapView.cx = ship.x; mapView.cz = ship.z; mapView.zoom = 1; drawBigMap(); });

/* ---- HAZİNE KAZMA (kürek) MİNİ OYUNU ----
   Hazineye değince açılır: arkada sandık 3D modeli, altta tıklayarak dolan bar.
   Bar sürekli boşalır; boşalma hızı hazinenin kalitesine (Sıradan→Mistik) bağlıdır.
   Kürek gücü (fill) her tıklamada barı ne kadar doldurduğunu belirler.
   "Kaya" penceresinde bar KENDİLİĞİNDEN boşalmaz; yalnızca o an tıklamak ceza
   olarak barı düşürür (geçmesini beklemek en iyisidir). */
const DIG_DRAIN = [0.10, 0.17, 0.26, 0.40];   // kalite başına bar boşalma hızı (birim/sn)
function startDig(tr) {
  if (digG || cutscene) return;
  const q = clamp(tr.q || 0, 0, 3), pi = curPaddleIdx(), p = PADDLES[pi];
  const col = RARITY_COL[q];
  try {
    $('dgName').textContent = '📦 Kapalı Sandık';
    $('dgRarity').textContent = TREASURE_R[q];
    $('dgRarity').style.color = col;
    $('digGame').style.setProperty('--rar', col);
    $('dgProgress').style.width = '12%';
    $('dgProgress').style.background = 'linear-gradient(90deg,#ffd24a,#ff8c1a)';
    $('dgPct').textContent = '12%';
    $('dgHint').innerHTML = '🖱️ <b>Hızlıca tıkla</b>: bar dolar · ' + esc(p.name) + ' gücü %' + Math.round(p.fill*100) + ' · ESC: vazgeç';
    showPreview(buildTreasureModel(q));
    document.body.classList.add('in-minigame');   // tüm oyun içi GUI'ler gizlenir (hazine ekranı gibi)
    $('digGame').classList.remove('warn');
    $('digGame').classList.add('open');
    // Gemiyi sabitle: kazma sırasında sürüklenip hazineden uzaklaşmasın (tekrar denenebilsin)
    ship.v = 0; ship.thr = (ship.model && ship.model.minThr) || 0;
    beep();
    // Tüm DOM hazır olduktan sonra state ata → hata olursa digG takılı kalmaz
    digG = { tr, q, fill: p.fill, drain: DIG_DRAIN[q], prog: 0.12, t: 0, stone:false, stoneT: rnd(2.2, 3.4) };
  } catch (e) {
    digG = null;
    console.error('startDig hatası:', e);
    toast('⚠️ Hazine açılamadı, tekrar yaklaş');
    tr.cool = 2;
  }
}
function digPress() {
  if (!digG) return;
  if (digG.stone) {                                   // kaya anı: tıklamak barı düşürür (bar kendiliğinden düşmez)
    digG.prog = clamp(digG.prog - digG.fill * 0.6, 0, 1);
    const w = $('dgProgressWrap'); if (w) { w.classList.add('hit'); setTimeout(() => w.classList.remove('hit'), 90); }
    return;
  }
  digG.prog = clamp(digG.prog + digG.fill, 0, 1);
  $('dgProgress').style.width = (digG.prog*100) + '%';
  $('dgPct').textContent = Math.round(digG.prog*100) + '%';
  const w = $('dgProgressWrap'); if (w) { w.classList.add('hit'); setTimeout(() => w.classList.remove('hit'), 90); }
  if (digG.prog >= 1) endDig(true);
}
function updateDig(dt) {
  if (!digG) return;
  digG.t += dt;
  // RİSK: belirli aralıkla "kaya" penceresi — bu sırada bar KENDİLİĞİNDEN boşalmaz;
  // yalnızca o an tıklarsan ceza olarak bar düşer (digPress).
  digG.stoneT -= dt;
  if (digG.stoneT <= 0) {
    digG.stone = !digG.stone;
    digG.stoneT = digG.stone ? 1.0 : rnd(2.0, 3.2);
    // Kaya anında: bar kırmızıya döner, başlık altında uyarı bandı çıkar, ekran kenarı kırmızı parlar
    const g = $('digGame'); if (g) g.classList.toggle('warn', digG.stone);
    const hz = $('dgHint');
    if (hz) hz.innerHTML = digG.stone
      ? '⚠️ <b>Kaya!</b> Bu sırada bar azalmaz — tıklarsan bar düşer'
      : '⛏️ <b>Hızlıca tıkla</b>: bar dolar · ' + esc(PADDLES[curPaddleIdx()].name) + ' · ESC: vazgeç';
  }
  // Kaya anında bar kendiliğinden boşalmaz; azalma yalnızca tıklamayla olur
  if (!digG.stone) digG.prog = clamp(digG.prog - digG.drain * dt, 0, 1);
  $('dgProgress').style.width = (digG.prog*100) + '%';
  $('dgPct').textContent = Math.round(digG.prog*100) + '%';
  if (digG.prog >= 1) endDig(true);
  else if (digG.prog <= 0) endDig(false);
}
function endDig(win) {
  if (!digG) return;
  const tr = digG.tr, h = waveH(tr.x, tr.z, T);
  digG = null;
  $('digGame').classList.remove('open', 'warn');
  document.body.classList.remove('in-minigame');
  clearPreview();
  if (win) collectTreasure(tr, h);
  else { tr.cool = 3; toast('💨 Sandık kaçtı! Tekrar yaklaşıp dene (daha iyi kürek işini kolaylaştırır)'); }
  saveGame();
}
$('digGame').addEventListener('mousedown', e => { e.preventDefault(); digPress(); });
$('digGame').addEventListener('touchstart', e => { e.preventDefault(); digPress(); }, { passive:false });

/* (Balık Sürüsü bonus mini oyunu kaldırıldı) */

/* ---- MAĞAZA EKRANLARI ---- */
/* ---- GEMİ İSTATİSTİKLERİ (önizlemenin altındaki panel) ---- */
// Gemi istatistikleri gerçek oyun değerlerinden türetilir:
//  hız = model.maxSpeed (knot), ivme = fizikteki ivme katsayısı × maxSpeed,
//  manevra = dönüş hızı (°/sn), dayanıklılık = geminin temel gövdesi + gövde yükseltmesi
// Gemi boyutundan koli (kargo paketi) kapasitesi — kargo sistemiyle aynı formül
function cargoCapOf(m) {
  return m ? clamp(Math.round(m.L * m.B * 0.055) + (upg.crane || 0) * 2, 2, 38) : 4;
}
function shipStatValues(i) {
  const m = getModel(i);
  return {
    name: m.name, kind: m.kind, L: m.L, B: m.B,
    speed: m.maxSpeed * 1.944,
    accel: m.maxSpeed * 0.35 * (m.accel || 1),
    turn:  m.turn * 57.2958,
    dura:  (m.hullBase || 100) + (upg.hull || 0) * 30,
    cargo: cargoCapOf(m)
  };
}
let SHIP_STAT_REF = null;
function shipStatRefs() {
  if (SHIP_STAT_REF) return SHIP_STAT_REF;
  const r = { speed: 1, accel: 1, turn: 1, dura: 1, cargo: 1 };
  for (let i = 0; i < builders.length; i++) {
    const s = shipStatValues(i);
    r.speed = Math.max(r.speed, s.speed); r.accel = Math.max(r.accel, s.accel);
    r.turn = Math.max(r.turn, s.turn);    r.dura = Math.max(r.dura, s.dura);
    r.cargo = Math.max(r.cargo, s.cargo);
  }
  SHIP_STAT_REF = r;
  return r;
}
function hideShipStats() {
  const el = $('shipStats'); if (!el) return;
  el.classList.remove('show'); el.innerHTML = '';
}
function showShipStats(i) {
  const el = $('shipStats'); if (!el || i == null || !SHIP_SHOP[i] || !builders[i]) return;
  const s = shipStatValues(i), ref = shipStatRefs(), sd = SHIP_SHOP[i];
  const rows = [
    ['Hız',          s.speed, ref.speed, s.speed.toFixed(1) + ' knot'],
    ['İvme',         s.accel, ref.accel, s.accel.toFixed(1) + ' m/s²'],
    ['Manevra',      s.turn,  ref.turn,  s.turn.toFixed(0) + ' °/sn'],
    ['Dayanıklılık', s.dura,  ref.dura,  Math.round(s.dura) + ' gövde'],
    ['Koli Kapasitesi', s.cargo, ref.cargo, s.cargo + ' koli 📦']
  ].map(([k, v, rv, txt]) => {
    const pct = clamp(v / Math.max(1e-6, rv), 0, 1) * 100;
    return '<div class="ss-row"><div class="ss-k">' + k + '</div>'
      + '<div class="ss-bar"><i style="width:' + pct.toFixed(0) + '%"></i></div>'
      + '<div class="ss-v">' + txt + '</div></div>';
  }).join('');
  const owner = owned.has(i);
  const locked = !Prestige.shipUnlocked(i);
  el.innerHTML = '<div class="ss-head"><span class="ss-name">' + esc(s.name) + '</span>'
    + '<span class="ss-price">' + (locked ? Prestige.lockText(Prestige.shipReq(i))
      : (owner ? '✔ Sahipsin' : (shipPrice(i) ? fmt(shipPrice(i)) + ' ₺' : 'Başlangıç gemisi'))) + '</span></div>'
    + '<div class="ss-desc">' + esc(sd.desc) + '</div>' + rows
    + '<div class="ss-foot">Boy ' + s.L.toFixed(1) + ' m · Genişlik ' + s.B.toFixed(1) + ' m · '
    + (s.kind === 'sail' ? 'Yelkenli' : 'Motorlu') + ' · Tonaj ~' + Math.round(s.L * s.B * 1.4) + ' t · '
    + 'Koli kapasitesi ' + s.cargo + ' 📦</div>';
  el.classList.add('show');
}
/* ---- TEMBEL FOTO (E7) ----
   Gemi kartının fotoğrafı yalnız kart ekrana girince üretilir; böylece
   mağaza açılışında 10 ayrı 3D render kuyruğa girmez. */
const _lazyObs = ('IntersectionObserver' in window) ? new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    _lazyObs.unobserve(e.target);
    const f = e.target._lazyFill; if (f) f();
  }
}, { rootMargin: '160px' }) : null;
function lazyPhoto(img, key, buildFn) {
  if (!img) return;
  const fill = () => {
    if (img.dataset.done) return;
    img.dataset.done = '1';
    img.src = getPhoto(key, buildFn);
  };
  if (photoCache[key]) { fill(); return; }
  if (!photoManifestReady) { photoManifestPromise.then(fill); return; }   // PNG listesi yüklensin
  if (!_lazyObs) { fill(); return; }
  img._lazyFill = fill;
  _lazyObs.observe(img);
}
/* Gemi kartı görseli — aktif model sistemine göre:
   yeni mod: GLB modeli hazır değilse önce yüklenir, hazır olunca kart görseli
   o geminin GLB modelinden üretilir (eski prosedürel PNG gösterilmez).
   eski mod : hazır PNG (yoksa prosedürel modelden anlık render). */
function shipCardPhoto(img, i) {
  if (!img) return;
  if (ShipModels.useNew() && !ShipModels.assetReady(i)) { ShipModels.load(i); return; }
  delete img.dataset.done;
  lazyPhoto(img, 'ship' + i, () => cloneNoLights(getModel(i).group));
}
function renderShips(body) {
  try { if (ShipModels.useNew()) ShipModels.preloadAll(); } catch (_) {}   // yeni filo: kart görselleri için GLB'leri hazırla
  SHIP_CATS.forEach(cat => {
    const idxs = [];
    builders.forEach((_, i) => { if ((SHIP_CAT[i] || 'sail') === cat.id) idxs.push(i); });
    if (!idxs.length) return;
    idxs.sort((a, b) => (shipPrice(a) - shipPrice(b)) || (a - b));   // UCUZ → PAHALI
    const sec = document.createElement('div'); sec.className = 'ship-cat';
    const hd = document.createElement('div'); hd.className = 'ship-cat-head';
    hd.innerHTML = `<span class="ship-cat-ico">${cat.ico}</span><span class="ship-cat-title">${cat.title}</span><span class="ship-cat-n">${idxs.length} gemi</span>`
      + ((cat.id === 'war' && !isUnlocked('shop:war')) ? ' <span class="shop-badge" style="color:#ff8c1a">🔒 Seviye 10 gerekli</span>' : '');
    const grid = document.createElement('div'); grid.className = 'ship-grid';
    idxs.forEach(i => {
      const locked = !Prestige.shipUnlocked(i);
      const card = document.createElement('button');
      card.className = 'ship-card' + (locked ? ' prestige-locked' : ''); card.dataset.i = i;
      card.innerHTML = `<img alt=""><div class="ship-card-info"><div class="ship-card-name">${getModel(i).name}</div><div class="ship-card-price"></div></div>`
        + (locked ? `<span class="pr-lock-flag">${Prestige.lockText(Prestige.shipReq(i))}</span>` : '');
      shipCardPhoto(card.querySelector('img'), i);
      card.addEventListener('click', () => {
        if (locked) toast('🔒 ' + getModel(i).name + ' — Prestij ' + Prestige.shipReq(i) + ' seviyesinde açılır', 'info', 'sistem');
        if (owned.has(i)) selectShip(i);
        menuSel = { kind:'ship', i };
        try { ShipModels.load(i); } catch (_) {}      // yeni filo: tıklanan geminin GLB modeli yüklenir
        showPreview(cloneNoLights(getModel(i).group));
        showShipStats(i);                       // özellikler önizlemenin altında görünür
        refreshShipCards(); updateActionBar();
      });
      grid.appendChild(card);
    });
    sec.appendChild(hd); sec.appendChild(grid); body.appendChild(sec);
  });
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'Kategorilere ayrılmış gemiler — her bölümde en ucuzdan en pahalıya sıralı. Bir gemiye bas → hız, ivme, manevra ve dayanıklılık değerleri önizlemenin altında listelenir.';
  body.appendChild(note);
  // ekran ilk açıldığında seçili (yoksa kullandığın) geminin özellikleri gösterilir
  showShipStats(menuSel && menuSel.kind === 'ship' ? menuSel.i : ship.idx);
}
function showCaptainStats(tier) {
  const el = $('shipStats'); if (!el) return;
  const t = WORKER_TIERS[clamp(tier | 0, 0, WORKER_TIERS.length - 1)];
  const ship = getModel(t.shipIdx);
  const kn = ship.maxSpeed * 1.944 * t.speed;
  const est = Math.round((280 + 800 * 0.55) * (1 + t.tier * 0.25));
  const pct = (v, m) => (clamp(v / m, 0, 1) * 100).toFixed(0) + '%';
  const rows = [
    ['Hız', pct(kn, 30), kn.toFixed(1) + ' knot'],
    ['Günlük Maaş', pct(t.salary, 2600), fmt(t.salary) + ' ₺/gün'],
    ['Teslimat', pct(est, 900), '≈ ' + fmt(est) + ' ₺'],
    ['Gemi', pct(t.tier + 1, 3), ship.name]
  ].map(([k, w, txt]) => '<div class="ss-row"><div class="ss-k">' + k + '</div>'
    + '<div class="ss-bar"><i style="width:' + w + '"></i></div>'
    + '<div class="ss-v">' + txt + '</div></div>').join('');
  const hired = workers.filter(w => w.tier === t.tier).length;
  const lockReq = Prestige.workerUnlocked(t.tier) ? 0 : Prestige.workerReq(t.tier);
  el.innerHTML = '<div class="ss-head"><span class="ss-name">👷 ' + esc(t.name) + '</span>'
    + '<span class="ss-price">' + (lockReq ? Prestige.lockText(lockReq) : fmt(t.price) + ' ₺') + '</span></div>'
    + '<div class="ss-desc">Limanlar arasında 1\'er paket taşır · oyuncu gemisinden yavaş · günlük maaş</div>'
    + rows
    + '<div class="ss-foot">Gemi: ' + esc(ship.name) + ' · ' + (hired ? 'Alınan: ×' + hired : 'Henüz alınmadı')
    + ' · Toplam maaş: ' + fmt(workerSalaryTotal()) + ' ₺/gün</div>';
  el.classList.add('show');
}
function renderWorkerCaptains(body) {
  if (!body) body = $('subBody');
  clearPreview();
  const wrap = document.createElement('div'); wrap.className = 'invx';
  const head = document.createElement('div'); head.className = 'invx-head';
  head.innerHTML = '<span class="invx-title">İşçi Kaptanlar</span>'
    + '<span class="invx-money">' + workers.length + ' / ' + WORKER_MAX + ' · ' + fmt(workerSalaryTotal()) + ' ₺/gün</span>';
  wrap.appendChild(head);
  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = 'Kaptan satın al; limanlar arasında tek paket taşısın, günlük maaşını öde. Para yetmezse kasa eksiye düşer (kırmızı) ve gelir gelince kapanır.';
  wrap.appendChild(note);
  const list = document.createElement('div'); list.className = 'invx-sec';
  WORKER_TIERS.forEach(t => {
    const hired = workers.filter(w => w.tier === t.tier).length;
    const lockReq = Prestige.workerUnlocked(t.tier) ? 0 : Prestige.workerReq(t.tier);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'wcap' + (workerSelTier === t.tier ? ' sel' : '') + (lockReq ? ' prestige-locked' : '');
    const img = document.createElement('img'); img.alt = '';
    lazyPhoto(img, 'captain' + t.tier, () => buildCaptainModel(t.tier));
    const info = document.createElement('div'); info.className = 'wcap-info';
    info.innerHTML = '<div class="wcap-name">' + esc(t.name) + (hired ? ' <span class="whired">×' + hired + ' alındı</span>' : '') + '</div>'
      + '<div class="wcap-meta">' + esc(getModel(t.shipIdx).name) + ' · hız ' + (t.speedLabel || ('%' + Math.round(t.speed * 100)))
      + ' · 💼 ' + fmt(t.salary) + ' ₺/gün</div>'
      + (lockReq ? '<span class="pr-lock-flag">' + Prestige.lockText(lockReq) + '</span>' : '')
      + '<div class="wcap-price">' + (lockReq ? Prestige.lockText(lockReq) : fmt(t.price) + ' ₺') + '</div>';
    card.append(img, info);
    card.addEventListener('click', () => {
      if (lockReq) toast('🔒 ' + t.name + ' — Prestij ' + lockReq + ' seviyesinde açılır', 'info', 'sistem');
      workerSelTier = t.tier;
      menuSel = { kind:'worker', tier:t.tier };
      showPreview(buildCaptainModel(t.tier));
      showCaptainStats(t.tier);
      body.querySelectorAll('.wcap').forEach(x => x.classList.remove('sel'));
      card.classList.add('sel');
      updateActionBar();
    });
    list.appendChild(card);
  });
  wrap.appendChild(list);
  // Alınan kaptanlar
  const hiredHead = document.createElement('div'); hiredHead.className = 'invx-sech';
  hiredHead.innerHTML = '<span>Alınan Kaptanlar</span><span class="invx-secn">' + workers.length + ' / ' + WORKER_MAX + '</span>';
  wrap.appendChild(hiredHead);
  if (!workers.length) {
    const e = document.createElement('div'); e.className = 'invx-empty';
    e.textContent = 'Henüz işçi kaptan yok. Yukarıdan bir kademe seç ve "İşe Al"a bas.';
    wrap.appendChild(e);
  } else {
    workers.forEach(w => {
      const row = document.createElement('div'); row.className = 'worker-row';
      const status = workerStatusText(w);
      row.innerHTML = '<span class="wr-name">' + esc(w.name) + '</span>'
        + '<span class="wr-st">' + esc(status) + ' · ' + w.deliveries + ' teslimat</span>'
        + '<span class="wr-earn">+' + fmt(w.earned) + ' ₺</span>';
      const fb = document.createElement('button'); fb.type = 'button'; fb.className = 'wr-fire'; fb.textContent = 'İşten Çıkar';
      fb.addEventListener('click', e => { e.stopPropagation(); fireWorker(w.id); });
      row.appendChild(fb);
      wrap.appendChild(row);
    });
  }
  const foot = document.createElement('div'); foot.className = 'q-hint';
  foot.textContent = 'Maaşlar her gece 00:00\'da ödenir. İşçi gemileri haritada 👷 olarak görünür.';
  wrap.appendChild(foot);
  body.innerHTML = '';
  body.appendChild(wrap);
  menuSel = { kind:'worker', tier:workerSelTier };
  showCaptainStats(workerSelTier);
  showPreview(buildCaptainModel(workerSelTier));
  updateActionBar();
}
function renderRods(body) {
  RODS.forEach((r, i) => {
    const own = ownedR[i], brk = own && rodDur[i] <= 0, cur = curRodIdx() === i;
    const div = document.createElement('div'); div.className = 'shop-row';
    if ((menuSel && menuSel.kind === 'rod' && menuSel.i === i)) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${r.name}${cur ? ' <span class="shop-badge">★ kullanımda</span>' : ''}</div>
      <div class="s-sub">❤ ${own ? rodDur[i] + '/' + r.dur : r.dur} · ⏱ ${r.time} sn · 🍀 ${'★'.repeat(r.luck+1)}${brk ? ' · 💔 Kırıldı' : ''}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'rod' + i, () => buildRodModel(i));
    div.addEventListener('click', () => {
      menuSel = { kind:'rod', i };
      showPreview(buildRodModel(i));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    body.appendChild(div);
  });
}
function renderPaddles(body) {
  const curP = curPaddleIdx();
  PADDLES.forEach((p, i) => {
    const own = ownedP[i], cur = curP === i;
    const div = document.createElement('div'); div.className = 'shop-row';
    if (menuSel && menuSel.kind === 'paddle' && menuSel.i === i) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${p.name}${cur ? ' <span class="shop-badge">★ kullanımda</span>' : ''}</div>
      <div class="s-sub">⛏ Güç %${Math.round(p.fill*100)} · ${own ? 'Sahipsin' : fmt(p.price) + ' ₺'}</div>
      <div class="s-sub">${p.desc}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'paddle' + i, () => buildPaddleModel(i));
    div.addEventListener('click', () => {
      menuSel = { kind:'paddle', i };
      showPreview(buildPaddleModel(i));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    body.appendChild(div);
  });
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'En iyi kürek otomatik kullanılır. Kürek gücü arttıkça kazma barı daha hızlı dolar.';
  body.appendChild(note);
}
/* renderPaints kaldırıldı (gemi özelleştirme silindi). */
function renderUpg(body) {
  Object.entries(UPGRADES).forEach(([k, u]) => {
    const lv = upg[k];
    const lockLv = (lv < u.max && !Prestige.upgradeUnlocked(k, lv + 1)) ? Prestige.upgradeReq(k, lv + 1) : 0;
    const div = document.createElement('div'); div.className = 'shop-row' + (lockLv ? ' prestige-locked' : '');
    if (menuSel && menuSel.kind === 'upg' && menuSel.k === k) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${u.name} — Lv ${lv}/${u.max} ${'●'.repeat(lv)}${'○'.repeat(u.max-lv)}${(k === 'turbo' && !isUnlocked('upg:turbo')) ? ' <span class="shop-badge" style="color:#ff8c1a">🔒 Seviye 5 gerekli</span>' : ''}${lockLv ? ' <span class="shop-badge prestige-badge">' + Prestige.lockText(lockLv) + '</span>' : ''}</div>
      <div class="s-sub">${u.desc}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'upg' + k, () => buildUpgModel(k));
    div.addEventListener('click', () => {
      if (lockLv) toast('🔒 ' + u.name + ' Lv' + (lv + 1) + ' — Prestij ' + lockLv + ' seviyesinde açılır', 'info', 'sistem');
      menuSel = { kind:'upg', k };
      showPreview(buildUpgModel(k));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    body.appendChild(div);
  });
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'Bir yükseltme seç → sağdaki 3D gemide canlı görünür';
  body.appendChild(note);
}
function renderItems(body) {
  ITEMS.forEach(it => {
    const isBait = it.id === 'bait';
    const isMap = it.id === 'tmap';
    const isFanus = it.id === 'fanus';
    const ownedIt = isFanus ? fanus.owned : !!items[it.id];
    const locked = it.id === 'sonar' && (upg.radar | 0) < 1;
    const lvLock = !isUnlocked('item:' + it.id);
    const div = document.createElement('div'); div.className = 'shop-row';
    if (menuSel && menuSel.kind === 'item' && menuSel.id === it.id) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${it.name}${isBait ? ` — ×${bait}` : isMap ? ` — ×${mapMarks.length} harita` : (lvLock ? ' <span class="shop-badge" style="color:#ff8c1a">' + lockLabel('item:' + it.id) + '</span>' : locked ? ' <span class="shop-badge" style="color:#ff8c1a">🔒 Radar yükseltmesi gerekli</span>' : (ownedIt ? ' <span class="shop-badge">✔ sahipsin</span>' : ''))}</div>
      <div class="s-sub">${it.desc}${isFanus && fanus.owned ? ` · ${fanus.fish.length}/${fanus.cap} balık` : ''}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'item' + it.id, () => buildItemModel(it.id));
    div.addEventListener('click', () => {
      menuSel = { kind:'item', id:it.id };
      showPreview(buildItemModel(it.id));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    if (isFanus && fanus.owned) {
      const fb = document.createElement('button'); fb.className = 'mini-btn'; fb.type = 'button';
      fb.textContent = '🐠 Fanusu Aç';
      fb.addEventListener('click', e => { e.stopPropagation(); openSub('Fanus', true); });
      div.appendChild(fb);
    }
    body.appendChild(div);
  });
}

/* ---- FANUS (balık üretimi) ---- */
function fanusUpgradeCost() { return fanus.cap >= FANUS_MAX ? 0 : (FANUS_UP[fanus.cap] || 0); }
function upgradeFanus() {
  if (!fanus.owned || fanus.cap >= FANUS_MAX) return;
  const c = fanusUpgradeCost();
  if (money < c) { moneyWarn(); return; }
  money -= c; fanus.cap++;
  updateMoney(); saveGame(); openSub('Fanus', true);
  logNote('🐠 Fanus kapasitesi ' + fanus.cap + ' oldu');
}
function fanusAdd(it) {
  if (!fanus.owned || it.t !== 'fish') return;
  if (fanus.fish.length >= fanus.cap) { toast('🐠 Fanus dolu — önce balık çıkar'); return; }
  const i = inv.indexOf(it); if (i < 0) return;
  inv.splice(i, 1); fanus.fish.push(it);
  saveGame(); openSub('Fanus', true);
}
function fanusRemove(it) {
  const i = fanus.fish.indexOf(it); if (i < 0) return;
  fanus.fish.splice(i, 1); inv.push(it);
  saveGame(); openSub('Fanus', true);
}
function updateFanus(dt) {
  if (!fanus.owned || !started || menuOpen || harborOpen) return;
  fanus.t += dt;
  if (fanus.t < FANUS_CYCLE) return;
  fanus.t = 0;
  if (fanus.fish.length < 2) return;
  if (bait < 1) { toast('🪱 Fanus için balık yemi gerekli!'); return; }
  const free = Math.max(0, fanus.cap - fanus.fish.length);
  const n = Math.min(Math.floor(fanus.fish.length / 2), free);
  if (n <= 0) { toast('🐠 Fanus dolu — balıkları topla'); return; }
  bait--;
  const names = [...new Set(fanus.fish.map(f => f.name))];
  for (let i = 0; i < n; i++) {
    const nm = names[(Math.random() * names.length) | 0];
    const base = FISH.find(f => f.name === nm) || FISH[0];
    fanus.fish.push({ t:'fish', name: base.name, value: base.value, fresh: gameHours() });
  }
  logNote('🐠 Fanus üretimi: +' + n + ' balık');
  if (curSub === 'Fanus') openSub('Fanus', true);
  saveGame();
}
function renderFanus(body) {
  menuSel = null;
  showPreview(buildItemModel('fanus'));
  const head = document.createElement('div'); head.className = 'shop-head';
  head.innerHTML = `<span>🐠 Fanus — ${fanus.fish.length}/${fanus.cap} balık</span><span>🪱 Yem ×${bait}</span>`;
  body.appendChild(head);
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.innerHTML = `Her <b>5 dakikada</b> bir, fanustaki <b>her 2 balık</b> için +1 balık üretir. Her üretim <b>1 balık yemi</b> harcar.` +
    `<br>Sonraki üretime: <b id="fanusNext">${Math.max(0, Math.ceil(FANUS_CYCLE - fanus.t))} sn</b>`;
  body.appendChild(note);
  const cost = fanusUpgradeCost();
  const up = document.createElement('div'); up.className = 'shop-row';
  up.innerHTML = `<div><div class="s-name">Kapasite — ${fanus.cap} / ${FANUS_MAX}</div>
    <div class="s-sub">${cost ? 'Bir slot daha ekle — ' + fmt(cost) + ' ₺' : 'Maksimum kapasiteye ulaşıldı'}</div></div>`;
  if (cost) {
    const b = document.createElement('button'); b.className = 'mini-btn'; b.type = 'button';
    b.textContent = 'Geliştir — ' + fmt(cost) + ' ₺';
    b.disabled = money < cost;
    b.addEventListener('click', upgradeFanus);
    up.appendChild(b);
  }
  body.appendChild(up);
  // Fanustaki balıklar
  const hIn = document.createElement('div'); hIn.className = 'shop-head';
  hIn.innerHTML = `<span>Fanustaki balıklar</span>`;
  body.appendChild(hIn);
  if (!fanus.fish.length) {
    const e = document.createElement('div'); e.className = 'shop-coming'; e.textContent = 'Fanus boş — envanterden en az 2 balık koy.';
    body.appendChild(e);
  } else {
    const groups = new Map();
    for (const f of fanus.fish) {
      const g = groups.get(f.name) || { name:f.name, items:[] };
      groups.set(f.name, g); g.items.push(f);
    }
    for (const g of groups.values()) {
      const row = document.createElement('div'); row.className = 'shop-row';
      row.innerHTML = `<div><div class="s-name">🐟 ${esc(g.name)} <span class="shop-badge">×${g.items.length}</span></div>
        <div class="s-sub">Ortalama ${fmt(g.items[0].value)} ₺</div></div>`;
      const b = document.createElement('button'); b.className = 'mini-btn'; b.type = 'button'; b.textContent = '1 Çıkar';
      b.addEventListener('click', () => fanusRemove(g.items[0]));
      row.appendChild(b); body.appendChild(row);
    }
  }
  // Envanterdeki balıklar
  const hInv = document.createElement('div'); hInv.className = 'shop-head';
  hInv.innerHTML = `<span>Envanterdeki balıklar</span>`;
  body.appendChild(hInv);
  const pool = inv.filter(x => x.t === 'fish');
  if (!pool.length) {
    const e = document.createElement('div'); e.className = 'shop-coming'; e.textContent = 'Envanterde balık yok — olta atarak balık tut.';
    body.appendChild(e);
  } else {
    const groups = new Map();
    for (const f of pool) {
      const g = groups.get(f.name) || { name:f.name, items:[] };
      groups.set(f.name, g); g.items.push(f);
    }
    for (const g of groups.values()) {
      const row = document.createElement('div'); row.className = 'shop-row';
      row.innerHTML = `<div><div class="s-name">🐟 ${esc(g.name)} <span class="shop-badge">×${g.items.length}</span></div>
        <div class="s-sub">Ortalama ${fmt(g.items[0].value)} ₺</div></div>`;
      const b = document.createElement('button'); b.className = 'mini-btn'; b.type = 'button'; b.textContent = '1 Koy';
      b.disabled = fanus.fish.length >= fanus.cap;
      b.addEventListener('click', () => fanusAdd(g.items[0]));
      row.appendChild(b); body.appendChild(row);
    }
  }
  const foot = document.createElement('div'); foot.className = 'shop-coming';
  foot.textContent = 'İpucu: Fanus üretimi için envanterde balık yemi bulundur.';
  body.appendChild(foot);
  updateActionBar();
}
/* ============================================================
   OYUN MODLARI — Sandbox / Hazine Avı
   (Mod artık ana menüden değil, DÜNYA OLUŞTURURKEN seçilir)
============================================================ */
let gameMode = 'normal', sandbox = false, moneyBS = 500;
const hunt = { on:false, t:0, need:90, target:8, got:0 };

/* ============================================================
   SANDBOX: hava durumu / saat kontrolü + model spawnlama
============================================================ */
const sandboxObjs = [];
let _sbClockTxt = '';
let sbHullBonus = 0, sbSpeedMul = 1, sbTimeMul = 1, sbTimePaused = false;
function sbTogglePanel(on) { const p = $('sandboxPanel'); if (!p) return; p.style.display = on ? '' : 'none'; p.dataset.open = on ? '1' : '0'; }
function sbSetTime(h) { tod = ((tod + h) % 24 + 24) % 24; }
function sbRefreshClock() {
  const el = $('sbClock'); if (!el) return;
  const hh = Math.floor(tod), mm = Math.floor((tod - hh) * 60);
  el.textContent = String(hh).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
}
function sbRefreshWeatherBtns() {
  document.querySelectorAll('#sbWeather button').forEach(b => b.classList.toggle('on', b.dataset.w === wxName));
}
function sbSpawn(kind) {
  const a = ship.th + rnd(-0.6, 0.6), d = rnd(22, 40);
  const x = ship.x + Math.sin(a) * d, z = ship.z + Math.cos(a) * d;
  let g = null, cy = 1.5, rad = 3;
  if (kind === 'ship') { const bi = (Math.random() * builders.length) | 0; g = builders[bi]().group; cy = 3; rad = 12; }
  else if (kind === 'chest') { sbSpawnChest((Math.random() * 4) | 0); return; }   // kazılabilir hazine
  else { g = makeBarrel(); }
  if (!g) return;
  g.position.set(x, waveH(x, z, T), z);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(g);
  sandboxObjs.push({ g, item: CULL.add(g, { cy, r: rad, range: () => 700, tag: 'sb-' + kind }),
    x, z, th: a, v: kind === 'ship' ? rnd(1.5, 3.5) : 0, kind });
  toast('🧪 Sandbox: ' + ({ ship:'gemi', chest:'sandık', barrel:'varil' }[kind] || kind) + ' eklendi');
}
function sbClear() {
  for (const o of sandboxObjs) { CULL.drop(o.g); scene.remove(o.g); }
  sandboxObjs.length = 0;
  // Sandbox'ta doğurulan (kazılabilir) hazineleri de temizle
  for (let i = treasures.length - 1; i >= 0; i--) {
    const t = treasures[i];
    if (t.sb) { CULL.drop(t.g); scene.remove(t.g); treasures.splice(i, 1); }
  }
}
// Sandbox'ta doğan modeller: dalgada süzülür, gemiler yavaşça ilerler.
function updateSandbox(dt) {
  if (!sandbox) return;
  const el = $('sbClock');
  if (el) {
    const hh = Math.floor(tod), mm = Math.floor((tod - hh) * 60);
    const txt = String(hh).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
    if (txt !== _sbClockTxt) { _sbClockTxt = txt; el.textContent = txt; }
  }
  const hb = $('sbHull'); if (hb) { const hv = String(Math.round(ship.hullMax)); if (hb.textContent !== hv) hb.textContent = hv; }
  if (!sandboxObjs.length) return;
  for (const o of sandboxObjs) {
    if (o.kind === 'ship') { o.x += Math.sin(o.th) * o.v * dt; o.z += Math.cos(o.th) * o.v * dt; }
    const isShip = o.kind === 'ship';
    o.g.position.set(o.x, waveH(o.x, o.z, T) + (isShip ? -0.1 : 0.05), o.z);
    o.g.rotation.y = o.th;
    if (isShip) o.g.rotation.z = Math.sin(T * 1.3 + o.x * 0.1) * 0.07;
  }
}
function sbRefreshVals() {
  const sp = $('sbSpeed'); if (sp) sp.textContent = '\u00d7' + sbSpeedMul.toFixed(2);
  const hb = $('sbHull'); if (hb) hb.textContent = String(Math.round(ship.hullMax));
  const pp = $('sbPrestigeLv'); if (pp) pp.textContent = Prestige.level() + ' / ' + Prestige.MAX_PRESTIGE;
  const pb = $('sbPause'); if (pb) { pb.textContent = sbTimePaused ? '\u25b6 Devam' : '\u23f8 Durdur'; pb.classList.toggle('on', sbTimePaused); }
  document.querySelectorAll('#sandboxPanel [data-sbts]').forEach(b => b.classList.toggle('on', (+b.dataset.sbts) === sbTimeMul));
}
/* Sandbox: Prestij SEVİYESİNİ artır → yeni seviyeye kadar tüm içerik kilitleri açılır.
   Kalıcı prestij profiline yazar; dünya sıfırlama/prestij sıfırlaması seviyeyi silmez. */
function sbAddPrestigeLevel(n) {
  const add = Math.max(1, Math.round(+n || 1));
  const before = Prestige.level();
  const lv = Prestige.addLevel(add);
  sbRefreshVals();
  try { applyItems(); applyUpgrades(); updateActionBar(); } catch (_) {}
  if (lv === before) {
    toast('🧪 Sandbox: Prestij zaten maksimum (' + lv + '/' + Prestige.MAX_PRESTIGE + ')', 'warn');
  } else {
    toast('🧪 Sandbox: Prestij ' + lv + '/' + Prestige.MAX_PRESTIGE + ' — tüm içerik kilitleri açık');
  }
}
/* Sandbox: tüm içerik kilitlerini tek tıkla aç → Prestij 5 (tüm gemi/yükseltme/işçi/atölye) */
const PRESTIGE_UNLOCK_LEVEL = 5;
function sbUnlockAllPrestige() {
  const need = PRESTIGE_UNLOCK_LEVEL - Prestige.level();
  if (need <= 0) {
    sbRefreshVals();
    toast('🧪 Sandbox: tüm kilitler zaten açık (Prestij ' + Prestige.level() + ')');
    return;
  }
  const lv = Prestige.addLevel(need);
  sbRefreshVals();
  try { applyItems(); applyUpgrades(); updateActionBar(); } catch (_) {}
  toast('🔓 Sandbox: Prestij ' + lv + ' — tüm gemi/yükseltme/işçi/atölye kilitleri açıldı');
}
function sbPop(what) { toast('🧪 Sandbox: ' + what + ' eklendi'); }
function sbSpawnFish() {
  const f = FISH[(Math.random() * FISH.length) | 0];
  const a = ship.th + rnd(-0.6, 0.6), d = rnd(10, 24);
  const x = ship.x + Math.sin(a) * d, z = ship.z + Math.cos(a) * d;
  const g = buildFishModel(f);
  g.scale.multiplyScalar(2 + Math.random() * 3);
  g.position.set(x, waveH(x, z, T) + 0.4, z); g.rotation.y = Math.random() * 6.28;
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(g);
  sandboxObjs.push({ g, item: CULL.add(g, { cy: 0.6, r: 3, range: () => 400, tag: 'sb-fish' }), x, z, th: g.rotation.y, v: 0, kind: 'fish' });
  sbPop('balık');
}
function sbSpawnChest(q) {
  const a = ship.th + rnd(-0.6, 0.6), d = rnd(14, 30);
  const x = ship.x + Math.sin(a) * d, z = ship.z + Math.cos(a) * d;
  // Gerçek hazine nesnesi → yaklaşınca kürekle KAZILIP açılabilir (updateTreasures/startDig).
  const tr = makeTreasure(x, z, clamp(q | 0, 0, 3), false);
  tr.sb = true;
  treasures.push(tr);
  sbPop((RARITY[q] || '') + ' hazine');
}
function sbSetHullBonus(v) {
  sbHullBonus = clamp(v, -90, 600);
  ship.hullMax = hullMaxOf(ship.model);
  ship.hull = clamp(ship.hull, 0, ship.hullMax);
  shipHull[ship.idx] = { hull: ship.hull };
  sbRefreshVals();
}
function sbInstantRepair() {
  if (!ship.model) return;
  if (repairJob) cancelRepair();
  ship.hull = ship.hullMax; shipHull[ship.idx] = { hull: ship.hull };
  updateMoney(); saveGame(); sbRefreshVals();
  if (harborOpen) renderHarbor();
  toast('🧪 Gemi tamir edildi');
}
function sbAllUpgrades() {
  Object.keys(upg).forEach(k => { if (UPGRADES[k]) upg[k] = UPGRADES[k].max; });
  applyUpgrades(); saveGame(); updateActionBar(); sbRefreshVals();
  toast('🧪 Tüm yükseltmeler yapıldı');
}
function sbGiveGear(what) {
  if (what === 'rods') { for (let i = 0; i < ownedR.length; i++) ownedR[i] = true; rodDur = RODS.map(r => r.dur); }
  else if (what === 'paddles') { for (let i = 0; i < ownedP.length; i++) ownedP[i] = true; }
  else if (what === 'items') { for (const k in items) items[k] = true; bait += 50; }
  applyItems(); saveGame(); updateActionBar();
  toast('🧪 Tüm ' + ({ rods:'oltalar', paddles:'kürekler', items:'eşyalar' }[what] || '') + ' alındı');
}
function sbAllShips() { builders.forEach((_, i) => owned.add(i)); saveGame(); updateActionBar(); toast('🧪 Tüm gemiler alındı'); }
function sbInvAdd() {
  for (let i = 0; i < 3; i++) {
    if (Math.random() < 0.6) { const pool = FISH.filter(f => !f.special); const f = pool[(Math.random() * pool.length) | 0]; inv.push({ t:'fish', name:f.name, value: Math.round(f.value * FISH_VALUE_MUL), fresh: gameHours() }); }
    else { const o = ORES[(Math.random() * ORES.length) | 0]; inv.push({ t:'ore', name:o.name, value:o.value }); }
  }
  saveGame(); toast('🧪 Envantere 3 eşya eklendi');
}
function sbInvClear() { inv.length = 0; saveGame(); toast('🧪 Envanter boşaltıldı'); }
function sbTeleport(I) {
  if (!I || !I.dock) return;
  ship.x = I.dock.x; ship.z = I.dock.z; ship.v = 0; ship.thr = 0; ship.rud = 0; ship.yaw = 0;
  toast('🧪 Işınlandın: ' + (I.harborName || I.name || 'Liman'));
}
function sbReset() {
  if (!activeWorld) return;
  activeWorld.save = null;
  applyWorld(activeWorld);
  toast('🧪 Dünya sıfırlandı');
}
function sbInit() {
  const wRow = $('sbWeather');
  if (wRow && !wRow.dataset.built) {
    wRow.dataset.built = '1';
    for (const k of WX_ORDER) {
      const w = WEATHER[k]; if (!w) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.w = k; b.textContent = w.name;
      b.addEventListener('click', () => { setWeather(k); sbRefreshWeatherBtns(); });
      wRow.appendChild(b);
    }
  }
  const cRow = $('sbChestRow');
  if (cRow && !cRow.dataset.built) {                 // hazine nadirlik düğmeleri
    cRow.dataset.built = '1';
    const lbl = document.createElement('span'); lbl.className = 'sb-mini'; lbl.textContent = 'Hazine'; cRow.appendChild(lbl);
    RARITY.forEach((nm, q) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = nm;
      b.addEventListener('click', () => sbSpawnChest(q));
      cRow.appendChild(b);
    });
  }
  const ports = $('sbPorts');
  if (ports && harborIslands.length && ports.childElementCount !== harborIslands.length) {
    ports.innerHTML = '';                            // liman teleport düğmeleri (dünya yüklenince yeniden kurulur)
    harborIslands.forEach(I => {
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = '⚓ ' + (I.harborName || I.name || 'Liman');
      b.addEventListener('click', () => sbTeleport(I));
      ports.appendChild(b);
    });
  }
  if (!sbInit._bound) {                 // tek seferlik dinleyiciler (tekrar init'te çoğalmasın)
    sbInit._bound = true;
  document.querySelectorAll('#sandboxPanel [data-sbt]').forEach(b =>
    b.addEventListener('click', () => { sbSetTime(+b.dataset.sbt); sbRefreshClock(); }));
  document.querySelectorAll('#sandboxPanel [data-sbts]').forEach(b =>
    b.addEventListener('click', () => { sbTimeMul = +b.dataset.sbts || 1; sbRefreshVals(); }));
  const pb = $('sbPause'); if (pb) pb.addEventListener('click', () => { sbTimePaused = !sbTimePaused; sbRefreshVals(); });
  document.querySelectorAll('#sandboxPanel [data-sbspd]').forEach(b =>
    b.addEventListener('click', () => { sbSpeedMul = clamp(sbSpeedMul + (+b.dataset.sbspd) / 100, 0.25, 6); sbRefreshVals(); }));
  document.querySelectorAll('#sandboxPanel [data-sbhull]').forEach(b =>
    b.addEventListener('click', () => sbSetHullBonus(sbHullBonus + (+b.dataset.sbhull))));
  const rb = $('sbRepair'); if (rb) rb.addEventListener('click', () => sbInstantRepair());
  const ub = $('sbUpgrades'); if (ub) ub.addEventListener('click', () => sbAllUpgrades());
  document.querySelectorAll('#sandboxPanel [data-sbgear]').forEach(b =>
    b.addEventListener('click', () => sbGiveGear(b.dataset.sbgear)));
  const as = $('sbAllShips'); if (as) as.addEventListener('click', () => sbAllShips());
  const spp = $('sbPrestigeLevel'); if (spp) spp.addEventListener('click', () => sbAddPrestigeLevel(1));
  const spu = $('sbPrestigeUnlock'); if (spu) spu.addEventListener('click', () => sbUnlockAllPrestige());
  document.querySelectorAll('#sandboxPanel [data-sbs]').forEach(b =>
    b.addEventListener('click', () => {
      const k = b.dataset.sbs;
      if (k === 'clear') sbClear();
      else if (k === 'fish') sbSpawnFish();
      else sbSpawn(k);
    }));
  const ia = $('sbInvAdd'); if (ia) ia.addEventListener('click', () => sbInvAdd());
  const ic = $('sbInvClear'); if (ic) ic.addEventListener('click', () => sbInvClear());
  const rs = $('sbReset'); if (rs) rs.addEventListener('click', () => sbReset());
  const cx = $('sbClose'); if (cx) cx.addEventListener('click', () => sbTogglePanel(false));
  const tg = $('sbToggle'); if (tg) tg.addEventListener('click', () => {
    const p = $('sandboxPanel');
    if (p) { const on = p.dataset.open !== '1'; sbTogglePanel(on); if (on) sbRefreshVals(); }
  });
  }  // tek seferlik dinleyici bloğu sonu
  sbRefreshWeatherBtns(); sbRefreshClock(); sbRefreshVals();
}
sbInit();

function clearMode() {
  hunt.on = false;
  if (sandbox) { money = moneyBS; sandbox = false; updateMoney(false); }
  sbTogglePanel(false); sbClear();
  const tgl = $('sbToggle'); if (tgl) tgl.style.display = 'none';
  gameMode = 'normal';
  setCamMode(0);
  const bh = $('modeHud'); if (bh) bh.style.display = 'none';
}

/* ---- HAZİNE AVI MODU ---- */
function startHunt() {
  hunt.on = true; hunt.t = 0; hunt.got = 0;
  for (let i = 0; i < 10; i++) {
    const a = rnd(0, 6.283), r = rnd(60, 220);
    treasures.push(makeTreasure(ship.x + Math.cos(a)*r, ship.z + Math.sin(a)*r));
  }
  const bh = $('modeHud'); if (bh) bh.style.display = 'block';
  toast('⚠️ Hazine Avı! 90 sn içinde 8 hazine topla');
}
function updateHunt(dt) {
  if (!hunt.on) return;
  hunt.t += dt;
  const bh = $('modeHud');
  if (bh) bh.textContent = '💰 Hazine: ' + hunt.got + '/' + hunt.target + ' · Süre: ' + Math.max(0, Math.ceil(hunt.need - hunt.t)) + ' sn';
  if (hunt.got >= hunt.target) { const g = prestigeGain(5000); money += g; updateMoney(); toast('🏆 Hazine Avı bitti! +' + fmt(g) + ' TL'); clearMode(); }
  else if (hunt.t >= hunt.need) { const g = prestigeGain(hunt.got * 250); money += g; updateMoney(); toast('⌛ Süre bitti! → +' + fmt(g) + ' TL'); clearMode(); }
}
/* ============================================================
   BAŞARIMLAR (geri getirildi) — her başarım XP + bildirim verir
============================================================ */
const ACHIEVEMENTS = [
  { id:'a_fish1',   name:'İlk Av',          desc:'İlk balığını yakala',           test:()=>(stats.fish||0)>=1,        xp:30 },
  { id:'a_fish25',  name:'Balıkçı',         desc:'25 balık yakala',               test:()=>(stats.fish||0)>=25,       xp:120 },
  { id:'a_tre3',    name:'Defineci',        desc:'3 hazine topla',                test:()=>(stats.treasure||0)>=3,    xp:80 },
  { id:'a_chest5',  name:'Sandık Meraklısı',desc:'5 sandık aç',                   test:()=>(stats.chest||0)>=5,       xp:90 },
  { id:'a_ore10',   name:'Madenci',         desc:'10 maden çıkar',                test:()=>(stats.ore||0)>=10,        xp:90 },
  { id:'a_sold25',  name:'Tüccar',          desc:'25 eşya sat',                   test:()=>(stats.sold||0)>=25,       xp:100 },
  { id:'a_cargo10', name:'Kargocu',         desc:'10 kargo teslim et',            test:()=>(cargoDelivered||0)>=10,   xp:140 },
  { id:'a_tour1',   name:'Turnuva Şampiyonu',desc:'Bir balık turnuvası kazan',    test:()=>(stats.tourneyWins||0)>=1, xp:120 },
  { id:'a_ship3',   name:'Filo',            desc:'3 gemiye sahip ol',             test:()=>owned.size>=3,             xp:120 },
  { id:'a_lv5',     name:'Deniz Kurdu',     desc:'5. seviyeye ulaş',              test:()=>level>=5,                  xp:150 },
  { id:'a_lv10',    name:'Efsane Kaptan',   desc:'10. seviyeye ulaş',             test:()=>level>=10,                 xp:250 },
  { id:'a_allreg',  name:'Kaşif',           desc:'Tüm bölgeleri keşfet (4)',      test:()=>regionsSeen.size>=REGIONS.length, xp:200 }
];
let _achBusy = false;
function checkAchievements() {
  if (_achBusy) return;
  _achBusy = true;
  try {
    for (const a of ACHIEVEMENTS) {
      if (ach[a.id]) continue;
      let ok = false; try { ok = !!a.test(); } catch (_) {}
      if (ok) { ach[a.id] = true; toast('🏅 Başarım: ' + a.name + ' — ' + a.desc, 'success', 'sistem'); addSideXp(a.xp || 25); }
    }
    // v5: sözleşme / acil iş / kariyer / koleksiyon ilerlemesi
    updateContract(); updateHarborEvent(); updateCareer(); checkCollections();
  } finally { _achBusy = false; }
}
/* ============================================================
   AYARLAR
============================================================ */
const SETTINGS = { quality: 'high', scale: 1, aa: false, dist: 'normal', water: 'high', fps: false,
  fpsCap: 60,          // kare hızı sınırı (0 = sınırsız) → yüksek Hz ekranlarda CPU tasarrufu
  // ---- Grafik profili & kendi kendini optimize eden katman ----
  profile: 'custom',   // 'custom' | 'ultra' | 'performance' | 'integrated' (ilk açılışta donanıma göre atanır)
  dynRes: false,       // dinamik çözünürlük — HİÇBİR kalite profili bunu zorlamaz; yalnız kullanıcı açarsa devreye girer
  perfPanel: false,    // ayrıntılı performans paneli (varsayılan kapalı)
  // ---- Ses Seviyeleri (Ayarlar > Ses Ayarları) ----
  volMaster: 0.8,      // ana ses
  volAmbient: 0.8,     // deniz + hava durumu (rüzgâr/yağmur)
  volUi: 0.7,          // buton / arayüz tıkları
  volAlert: 0.9,       // uyarı sesleri (korna, gök gürültüsü, tehlike)
  // ---- Kontroller (Ayarlar > Kontroller) ----
  sens: 1, invY: false, autoCam: true, camDist: 36,
  // ---- Atmosferik Işıklandırma (Ayarlar > Atmosfer) — hepsi varsayılan AÇIK ----
  atmoSunMoon: true, atmoLensFlare: true, atmoGodRays: true, atmoBloom: true,
  atmoEye: true, atmoOcean: true, atmoQuality: 'high',
  // ---- NEXT-GEN GRAFİK: PBR · AO · yansıma · gölge · deniz · ıslaklık ----
  advLight: true, ao: 'high', ssr: 'high', envRefl: true, contact: true,
  advShadow: true, shadow: 2048,
  texQuality: 'high', normalMaps: true, roughMaps: true, aniso: 8, pbr: true,
  seaQ: 'high', seaRefl: true, seaFoam: true, seaShore: true, seaCaustic: true, waveDetail: 'high',
  seaWake: true, seaEnv: false,
  grade: true, wetFX: true, smaa: true,
  modelDetail: true,
  // ---- GEMİ MODEL SİSTEMİ (Ayarlar → Grafik → 3D Modeller) ----
  // false (varsayılan): yeni GLB filo modelleri (assets/models/ships/fleet-XX-*.glb)
  // true              : eski prosedürel Three.js modelleri (fleet-models.js) + eski kart görselleri
  legacyShipModels: false };
// Kalite ön ayarından türeyen değerler. 'scale' kullanıcı ölçeklemesiyle çarpılır.
const QUALITY_CAP = { low: 0.75, mid: 1.1, high: 1.5 };
let _aaApplied = false;   // başlangıçta makeRenderer(false) ile kuruldu

/* ============================================================
   DONANIM ALGISI · KALİTE PROFİLLERİ · DİNAMİK ÇÖZÜNÜRLÜK
   Yalnız EK ölçüm/sevk katmanıdır: mevcut render ve oyun mantığı değişmez.
   - Donanım yalnız tarayıcıdan gerçekten okunabilen WebGL bilgileriyle sınıflanır.
   - Profil yalnız gerekli optimizasyon parametrelerini değiştirir; kullanıcı "Özel" ile
     her ayarı elle kontrol edebilir.
============================================================ */
const HW = { ready: false, renderer: '', vendor: '', maxTex: 0, webgl2: false, integrated: false, recommend: 'performance' };
function detectHardware() {
  if (HW.ready) return HW;
  try {
    const gl = renderer.getContext();
    HW.webgl2 = !!(window.WebGL2RenderingContext && gl instanceof window.WebGL2RenderingContext);
    HW.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rs = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const vs = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '') : '';
    HW.renderer = rs; HW.vendor = vs;
    const s = (rs + ' ' + vs).toLowerCase();
    const soft = /swiftshader|llvmpipe|software|basic render/.test(s);
    const integ = /intel|hd graphics|uhd graphics|iris|mali|adreno|powervr|videocore/.test(s);
    HW.integrated = soft || integ;
    HW.recommend = HW.integrated ? 'integrated' : 'high';   // masaüstü GPU → PBR açık "Yüksek"; dahili/zayıf → "Dahili GPU"
  } catch (_) {}
  HW.ready = true;
  return HW;
}
/* Profiller yalnız optimizasyon parametrelerini değiştirir (görsel tasarım/efektler korunur).
   NOT: Dahili GPU profili düşük görsel kalite DEMEK DEĞİLDİR — mid kalite + tüm atmosfer
   efektleri açık kalır; yalnız gereksiz GPU/CPU yükü azaltılır. */
const GFX_PROFILES = {
  ultra:       { quality:'high', scale:1,   aa:true,  water:'high', dist:'far',
                 atmoSunMoon:true, atmoLensFlare:true, atmoGodRays:true, atmoBloom:true, atmoEye:true, atmoOcean:true, atmoQuality:'ultra',
                 advLight:true, ao:'ultra', ssr:'ultra', envRefl:true, contact:true, advShadow:true, shadow:4096,
                 texQuality:'ultra', normalMaps:true, roughMaps:true, aniso:16, pbr:true,
                 seaQ:'ultra', seaRefl:true, seaFoam:true, seaShore:true, seaCaustic:true, waveDetail:'high', seaWake:true, seaEnv:false, grade:true, wetFX:true, smaa:true },
  high:        { quality:'high', scale:1,   aa:false, water:'high', dist:'far',
                 atmoSunMoon:true, atmoLensFlare:true, atmoGodRays:true, atmoBloom:true, atmoEye:true, atmoOcean:true, atmoQuality:'high',
                 advLight:true, ao:'high', ssr:'high', envRefl:true, contact:true, advShadow:true, shadow:2048,
                 texQuality:'high', normalMaps:true, roughMaps:true, aniso:8, pbr:true,
                 seaQ:'high', seaRefl:true, seaFoam:true, seaShore:true, seaCaustic:true, waveDetail:'high', seaWake:true, seaEnv:false, grade:true, wetFX:true, smaa:true },
  balanced:    { quality:'high', scale:1,   aa:false, water:'high', dist:'normal',
                 atmoSunMoon:true, atmoLensFlare:true, atmoGodRays:true, atmoBloom:true, atmoEye:true, atmoOcean:true, atmoQuality:'high',
                 advLight:true, ao:'medium', ssr:'high', envRefl:true, contact:true, advShadow:true, shadow:2048,
                 texQuality:'high', normalMaps:true, roughMaps:true, aniso:4, pbr:true,
                 seaQ:'high', seaRefl:true, seaFoam:true, seaShore:true, seaCaustic:true, waveDetail:'mid', seaWake:true, seaEnv:false, grade:true, wetFX:true, smaa:true },
  performance: { quality:'high', scale:1,   aa:false, water:'high', dist:'normal',
                 atmoSunMoon:true, atmoLensFlare:true, atmoGodRays:true, atmoBloom:true, atmoEye:true, atmoOcean:true, atmoQuality:'high',
                 advLight:true, ao:'off', ssr:'off', envRefl:false, contact:false, advShadow:false, shadow:1024,
                 texQuality:'mid', normalMaps:false, roughMaps:false, aniso:2, pbr:false,
                 seaQ:'high', seaRefl:true, seaFoam:true, seaShore:true, seaCaustic:false, waveDetail:'mid', seaWake:true, seaEnv:false, grade:true, wetFX:false, smaa:false },
  integrated:  { quality:'mid',  scale:0.9, aa:false, water:'high', dist:'normal',
                 atmoSunMoon:true, atmoLensFlare:true, atmoGodRays:true, atmoBloom:true, atmoEye:true, atmoOcean:true, atmoQuality:'medium',
                 advLight:true, ao:'off', ssr:'off', envRefl:false, contact:false, advShadow:false, shadow:1024,
                 texQuality:'mid', normalMaps:false, roughMaps:false, aniso:2, pbr:false,
                 seaQ:'mid', seaRefl:true, seaFoam:true, seaShore:true, seaCaustic:false, waveDetail:'mid', seaWake:true, seaEnv:false, grade:true, wetFX:false, smaa:false }
};
function applyGfxProfile(key) {
  const real = key === 'auto' ? detectHardware().recommend : key;
  if (real === 'custom' || !GFX_PROFILES[real]) { SETTINGS.profile = 'custom'; return 'custom'; }
  Object.assign(SETTINGS, GFX_PROFILES[real]);
  SETTINGS.profile = real;
  return real;
}
// İlk açılışta (kayıtlı ayar yoksa) donanıma göre profil seç. Kayıtlı ayar varsa DOKUNMA.
function initAutoProfile() {
  let has = false; try { has = !!localStorage.getItem(SETTINGS_KEY); } catch (_) {}
  if (has) return;
  applyGfxProfile('auto');
  try { saveSettings(); } catch (_) {}
}

/* ---- DİNAMİK ÇÖZÜNÜRLÜK ----
   Başlangıç faktörü 1.0 (tam kalite). Yalnız FPS uzun süre düşük VE darboğaz GPU ise
   (CPU payı kare süresinin küçük bir kısmı) küçük adımlarla iner; FPS yükselince yavaşça
   geri çıkar. Salınım önleyici cooldown vardır. Kullanıcı "Dinamik Çözünürlük: Kapalı" diyebilir. */
const DYN = { factor: 1, win: 0, frames: 0, lowT: 0, highT: 0, cpuMs: 0, cooldown: 0, basePR: 1, applied: 1, pending: 0 };
/* Çözünürlük değişimini YALNIZ bekleyen hedef olarak işaretler. Gerçek uygulama kare
   BAŞINDA (_commitPixelRatio) render'dan ÖNCE yapılır. Böylece:
   - renderer.setPixelRatio (çizim tamponunu temizler) kare ortasında çağrılıp
     "kısa süreli siyah kare" oluşturmaz;
   - değer değişmediyse setPixelRatio HİÇ çağrılmaz (gereksiz canvas sıfırlama yok). */
function _applyPixelRatio() {
  DYN.pending = Math.max(0.4, DYN.basePR * (SETTINGS.dynRes === true ? DYN.factor : 1));
}
function _commitPixelRatio() {
  const target = DYN.pending;
  if (!target) return;
  DYN.pending = 0;
  try {
    if (Math.abs(target - renderer.getPixelRatio()) < 1e-4) { DYN.applied = target; return; }   // değişmedi → dokunma
    renderer.setPixelRatio(target);
    resizeAtmosphere();
    onFov();
    DYN.applied = target;
  } catch (_) { DYN.applied = target; }
}
function updateDynamicRes(dt) {
  if (SETTINGS.dynRes !== true) return;   // yalnız kullanıcı açıkça açtıysa (hiçbir profil zorlamaz)
  // Kullanıcı bilinçli düşük FPS sınırı koyduysa (30/50) "düşük FPS" beklenen durumdur:
  // çözünürlüğü boşuna kısma.
  if (SETTINGS.fpsCap && SETTINGS.fpsCap <= 50) return;
  DYN.win += dt; DYN.frames++;
  if (DYN.win < 0.5) return;
  const fps = DYN.frames / DYN.win, frameMs = (DYN.win / DYN.frames) * 1000;
  DYN.win = 0; DYN.frames = 0; DYN.cooldown = Math.max(0, DYN.cooldown - 0.5);
  const gpuBound = DYN.cpuMs < frameMs * 0.55;            // CPU payı düşük → GPU darboğazı
  if (fps < 45 && gpuBound) { DYN.lowT += 0.5; DYN.highT = 0; }
  else if (fps > 57) { DYN.highT += 0.5; DYN.lowT = 0; }
  else { DYN.lowT = 0; DYN.highT = 0; }
  let changed = false;
  if (DYN.lowT >= 2 && DYN.cooldown <= 0 && DYN.factor > 0.6) { DYN.factor = Math.max(0.6, DYN.factor - 0.05); DYN.cooldown = 1.5; changed = true; }
  else if (DYN.highT >= 4 && DYN.cooldown <= 0 && DYN.factor < 1) { DYN.factor = Math.min(1, DYN.factor + 0.03); DYN.cooldown = 2.5; changed = true; }
  if (changed) _applyPixelRatio();
}

/* ---- PERFORMANS PANELİ (Phase 17) ----
   Varsayılan KAPALI (Ayarlar → Grafik → Performans Paneli). Yalnız görünürken ve
   2 Hz'de güncellenir → ölçümün kendisi kare yüküne ek yük bindirmez.
   Draw call / üçgen / doku / geometri sayıları renderer.info'dan; nesne sayıları CULL'dan;
   FPS / 1% low / kare süresi kare-zamanı halkasından; CPU süresi animate() içinde ölçülür. */
const PERF = { frames: [], t: 0, cpuMs: 0,
  // Phase 2 ek metrikler (yalnız panel açıkken güncellenir → normal oyunda ek yük yok)
  workerMs: 0, hudMs: 0, miniMs: 0, worldGenMs: 0,
  saveSerializeMs: 0, saveWriteMs: 0, longTasks: 0, longTaskMs: 0 };
// Ana iş parçacığı uzun görevleri (tarayıcı destekliyorsa). Hafif bir sayaç; panel açıkken gösterilir.
try {
  if (typeof PerformanceObserver !== 'undefined') {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { PERF.longTasks++; PERF.longTaskMs += e.duration; }
    }).observe({ entryTypes: ['longtask'] });
  }
} catch (_) {}
function _p1low(arr) {
  const n = arr.length; if (!n) return 0;
  const k = Math.max(1, Math.floor(n * 0.01)); const s = arr.slice().sort((a, b) => b - a);
  let sum = 0; for (let i = 0; i < k; i++) sum += s[i]; return sum / k;
}
function _fmtK(n) { return n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n); }
function _pp(k, v) { return '<div class="pp-row"><span class="pp-k">' + k + '</span><span class="pp-v">' + v + '</span></div>'; }
function paintPerfPanel() {
  const el = $('perfPanel'); if (!el) return;
  const info = renderer.info, r = info.render || {}, mem = info.memory || {};
  const fr = PERF.frames, n = fr.length;
  let sum = 0; for (let i = 0; i < n; i++) sum += fr[i];
  const avgMs = n ? sum / n : 0, avgFps = avgMs ? 1000 / avgMs : 0;
  const curFps = n ? 1000 / fr[n - 1] : 0, low1 = _p1low(fr), lowFps = low1 ? 1000 / low1 : 0;
  const w = renderer.domElement.width, h = renderer.domElement.height, pr = renderer.getPixelRatio();
  const passes = (atmo && atmo.composer) ? atmo.composer.passes.filter(p => p.enabled !== false).length : 0;
  const parts = (wakePS.liveN || 0) + (sprayPS.liveN || 0) + (smokePS.liveN || 0) + (goldPS.liveN || 0);
  let memTxt = 'n/a'; try { if (performance && performance.memory) memTxt = (performance.memory.usedJSHeapSize / 1048576).toFixed(1) + ' MB'; } catch (_) {}
  el.innerHTML = '<div class="pp-row pp-h"><span>📊 Performans</span><button type="button" class="pp-x" id="ppClose">✕</button></div>'
    + _pp('FPS (anlık / ort.)', curFps.toFixed(0) + ' / ' + avgFps.toFixed(0))
    + _pp('1% low', lowFps.toFixed(0) + ' <i>(' + low1.toFixed(1) + ' ms)</i>')
    + _pp('Kare süresi', avgMs.toFixed(1) + ' ms')
    + _pp('CPU ana thread', PERF.cpuMs.toFixed(2) + ' ms')
    + _pp('Draw call', r.calls != null ? r.calls : '—')
    + _pp('Üçgen', r.triangles != null ? _fmtK(r.triangles) : '—')
    + _pp('Görünür / kayıtlı', CULL.visibleCount + ' / ' + CULL.count)
    + _pp('Aktif parçacık', parts)
    + _pp('Doku / geometri', (mem.textures || 0) + ' / ' + (mem.geometries || 0))
    + _pp('Render çözünürlük', w + '×' + h + ' <i>PR ' + pr.toFixed(2) + '</i>')
    + _pp('Dinamik ölçek', SETTINGS.dynRes === true ? (DYN.factor * 100).toFixed(0) + '%' : 'kapalı')
    + _pp('Aktif post-process', passes)
    + _pp('İşçi AI', PERF.workerMs.toFixed(2) + ' ms')
    + _pp('HUD güncelleme', PERF.hudMs.toFixed(2) + ' ms')
    + _pp('Mini görüntüleyici', PERF.miniMs.toFixed(2) + ' ms')
    + _pp('Kayıt (seri/yaz)', PERF.saveSerializeMs.toFixed(1) + ' / ' + PERF.saveWriteMs.toFixed(1) + ' ms')
    + (PERF.worldGenMs > 0 ? _pp('Dünya önizleme üretimi', PERF.worldGenMs.toFixed(1) + ' ms') : '')
    + _pp('Uzun görev / süre', PERF.longTasks + ' / ' + PERF.longTaskMs.toFixed(0) + ' ms')
    + _pp('Bellek (heap)', memTxt);
  const x = $('ppClose'); if (x) x.addEventListener('click', () => setPerfPanel(false));
}
function perfFrame(dt, cpuMs) {
  PERF.cpuMs = cpuMs;
  if (SETTINGS.perfPanel !== true) return;
  PERF.frames.push(dt * 1000); if (PERF.frames.length > 240) PERF.frames.shift();
  PERF.t += dt; if (PERF.t < 0.5) return; PERF.t = 0; paintPerfPanel();
}
function setPerfPanel(on) {
  SETTINGS.perfPanel = !!on;
  const el = $('perfPanel'); if (el) el.style.display = on ? '' : 'none';
  if (on) { PERF.frames.length = 0; PERF.t = 0.6; }
  try { saveSettings(); } catch (_) {}
}
/* Antialias yalnızca WebGL bağlamı kurulurken verilebildiği için ayar değişince
   renderer yeniden oluşturulur. Maliyet: bir kare (yükleme sırasında olur). */
function rebuildRenderer(aa) {
  if (aa === _aaApplied) return;              // aynı ayar → gereksiz yeniden kurulum yapılmaz
  const old = renderer;
  try { old.domElement.remove(); } catch (e) {}
  try { old.forceContextLoss(); } catch (e) {}   // eski WebGL bağlamını bırak (tarayıcı bağlam limiti)
  try { old.dispose(); } catch (e) {}
  renderer = makeRenderer(aa);
  _aaApplied = aa;
  bindCanvas(renderer.domElement);            // yeni tuval (eski tuval DOM'dan çıktı → eski dinleyiciler gitti)
  rebuildAtmosphere();                        // post-processing zinciri yeni renderer'a bağlanır
  applySettings();
}
function applySettings() {
  // AA yalnızca yeni WebGL bağlamında etkinleşir → ayar farklıysa renderer bir kez yeniden kurulur.
  if (SETTINGS.aa !== _aaApplied) { rebuildRenderer(SETTINGS.aa); return; }
  const q = SETTINGS.quality;
  // Düşük / Performans / Dahili GPU → PBR ve ağır doku haritaları KAPALI (performans)
  const perfMode = (SETTINGS.profile === 'performance' || SETTINGS.profile === 'integrated');
  const lowQ = perfMode || q === 'low' || q === 'mid';
  // 0) PBR doku motoru: kalite + harita anahtarları (düşük modda PBR/normal/roughness kapalı)
  try {
    configureTextures({
      quality: lowQ ? 'low' : (SETTINGS.texQuality || 'high'),
      normal:  lowQ ? false : (SETTINGS.normalMaps !== false),
      rough:   lowQ ? false : (SETTINGS.roughMaps !== false),
      pbr:     lowQ ? false : (SETTINGS.pbr !== false),
      aniso:   lowQ ? 1 : ((+SETTINGS.aniso) || 8)
    });
    // PBR durumu (açık/kapalı/kalite) değiştiyse MEVCUT malzemelere de uygula (ultra'da geri gelir)
    const _pbrKey = (lowQ ? 'off' : 'on') + '|' + (lowQ ? 'low' : (SETTINGS.texQuality || 'high')) + '|'
      + ((SETTINGS.pbr !== false) ? 1 : 0) + ((SETTINGS.normalMaps !== false) ? 1 : 0) + ((SETTINGS.roughMaps !== false) ? 1 : 0);
    if (_pbrKey !== _lastPBRKey) { _lastPBRKey = _pbrKey; _refreshPBRScene(); }
  } catch (_) {}
  // 1) Çözünürlük ölçekleme: kalite tavanı × kullanıcı ölçeği × dinamik faktör
  const cap = (QUALITY_CAP[q] || 1.5) * (SETTINGS.scale || 1);
  DYN.basePR = Math.max(0.4, Math.min(devicePixelRatio, cap));
  _applyPixelRatio();                     // bekleyen hedef; gerçek uygulama kare başında (siyah kırpışma yok)
  // 2) Gölgeler: gelişmiş gölge anahtarı + çözünürlük (SETTINGS.shadow) + kalite profili
  const shadows = q === 'high' && SETTINGS.advShadow !== false && !perfMode;
  renderer.shadowMap.enabled = shadows;
  if (sunLight) sunLight.castShadow = shadows;
  if (sunLight) {
    let want = (+SETTINGS.shadow) || 2048;
    if (!shadows) want = 512;
    else if (SETTINGS.scale < 1) want = Math.min(want, 1024);
    if (sunLight.shadow.mapSize.x !== want) {
      sunLight.shadow.mapSize.set(want, want);
      if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
    }
    // Gölge kamerası sahneye uygun (gemi + yakın çevre) — geniş alana dağıtıp kaliteyi bozma.
    const ext = want >= 4096 ? 110 : want >= 2048 ? 90 : 70;
    const sc = sunLight.shadow.camera;
    if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 560; sc.updateProjectionMatrix(); }
    sunLight.shadow.bias = -0.0006; sunLight.shadow.normalBias = 0.06;   // titreme/acne/lekeleri önler
    // Ana döngü shadow pass'i 2 karede bir tazeler (animate → shadow.needsUpdate).
    sunLight.shadow.autoUpdate = false;
    sunLight.shadow.needsUpdate = true;
  }
  // 3) Detay limitleri (parçacık sayısı, bitki/balık/martı adedi, dalga detayı)
  GFX.low = q === 'low' || perfMode;
  GFX.rain = (perfMode || q === 'low') ? 900 : q === 'mid' ? 1800 : 3600;
  GFX.wakeRate = (perfMode || q === 'low') ? 0.45 : q === 'mid' ? 0.75 : 1;
  // ---- ADA SİSTEMİ KALİTE SEVİYESİ (LOW…ULTRA) ----
  // Düşük: basit arazi, az bitki. Orta: orta detay. Yüksek: yoğun bitki/gölge. Ultra: en yoğun.
  ISLAND_QUALITY = (perfMode || q === 'low') ? 0 : q === 'mid' ? 1
    : (SETTINGS.profile === 'ultra' || SETTINGS.seaQ === 'ultra' || SETTINGS.texQuality === 'ultra') ? 3 : 2;
  if (waterMat && waterMat.uniforms && waterMat.uniforms.uIslShape)
    waterMat.uniforms.uIslShape.value = ISLAND_QUALITY >= 1 ? 1 : 0;   // kıyı dokusu (düşükte daire)
  // (Yelken deformasyonu artık zaman tabanlı: 30 Hz, normaller ~10 Hz → updateShip)
  GFX.seaDet = SETTINGS.water === 'low' ? 0 : 1;
// ---- DENİZ KALİTESİ: örgü yoğunluğu + dalga katmanı + köpük yoğunluğu ----
  const sq = SETTINGS.seaQ || 'high';
  if (q === 'low' || sq === 'low') setWaterGeo(72, 100);
  else if (q === 'mid' || sq === 'mid') setWaterGeo(94, 136);
  else if (sq === 'ultra') setWaterGeo(140, 208);
  else setWaterGeo(114, 168);
  if (perfMode) setWaterGeo(84, 118);               // performans/dahili: hafif deniz örgüsü
  // Dalga katmanı sayısı (JS fizik + shader uWaveN AYNI olmalı → gemi doğru sallanır)
  const wq = (q === 'low') ? 'low' : sq;
  waveCount = waveCountForQuality(wq);
  if (waterMat && waterMat.uniforms) {
    waterMat.uniforms.uWaveN.value = waveCount;
    waterMat.uniforms.uFoamAmt.value = sq === 'low' ? 0.65 : sq === 'mid' ? 0.85 : sq === 'ultra' ? 1.18 : 1.0;
  }
  // 4) Görüş mesafesi + sis
  RENDER_DIST = SETTINGS.dist === 'near' ? 900 : SETTINGS.dist === 'far' ? 2800 : 1700;
  RENDER_DIST += (upg.radar || 0) * 250;            // Radar yükseltmesi gerçekten menzil katar
  if (q === 'low') RENDER_DIST = Math.min(RENDER_DIST, 950 + (upg.radar || 0) * 250);
  if (perfMode) RENDER_DIST = Math.min(RENDER_DIST, 1500 + (upg.radar || 0) * 250);
  scene.fog.density = SETTINGS.dist === 'near' ? 0.0018 : SETTINGS.dist === 'far' ? 0.0009 : 0.0012;
  if (q === 'low') scene.fog.density = Math.max(scene.fog.density, 0.0016);
  // Okyanus yüzeyi, sisin tamamen örttüğü mesafeye kadar çizilir (görünür kenar yok).
  if (waterMat && waterMat.uniforms) waterMat.uniforms.uFar.value = RENDER_DIST + 320;
  applyGfxSwitches();
  // 5) Ses kanalları: ana ses + deniz/hava, arayüz ve uyarı kanalları
  if (AC && audio.master) {
    try {
      audio.master.gain.value = muted ? 0 : SETTINGS.volMaster;
      if (audio.ambBus)   audio.ambBus.gain.value   = SETTINGS.volAmbient;
      if (audio.uiBus)    audio.uiBus.gain.value    = SETTINGS.volUi;
      if (audio.alertBus) audio.alertBus.gain.value = SETTINGS.volAlert;
    } catch (_) {}
  }
  // 6) FPS sayacı + performans paneli
  const fr = $('fpsRow'); if (fr) fr.style.display = SETTINGS.fps ? '' : 'none';
  const pp = $('perfPanel'); if (pp) pp.style.display = SETTINGS.perfPanel === true ? '' : 'none';
  // 7) Kontroller: kayıtlı kamera mesafesi yalnızca açılışta uygulanır (kullanıcı zoom'unu ezmesin)
  if (!_camApplied) { _camApplied = true; camDist = clamp(SETTINGS.camDist || 36, 14, 110); }
  applyAtmosphereSettings();     // atmosferik post-processing ayarları (anında etki)
  resizeAtmosphere();            // pixel ratio / çözünürlük değişince zinciri yeniden boyutla
  onFov();
}
// Mobil: mobil için güvenli grafik profili (düşük pixel ratio + AA kapalı + orta kalite)
window.__mobileOptimize = function () {
  try {
    if (SETTINGS.quality === 'high') SETTINGS.quality = 'mid';
    if (SETTINGS.aa) SETTINGS.aa = false;
    if ((SETTINGS.scale || 1) > 0.85) SETTINGS.scale = 0.85;
    applySettings();
    if (typeof saveGame === 'function') saveGame();
    return true;
  } catch (_) { return false; }
};
let _camApplied = false;
// Ağır sahne öğelerini ayara göre açar/kapatır (deniz detayı, deniz feneri ışını, gölge ışığı).
function applyGfxSwitches() {
  const low = GFX.low;
  if (waterMat && waterMat.uniforms && waterMat.uniforms.uDetail)
    waterMat.uniforms.uDetail.value = GFX.seaDet;      // dalga/dalgalanma detay katmanı
  // Yağmur tümden kapatılmaz: parçacık sayısı GFX.rain ile sınırlanır (updateRain).
  // Deniz feneri: Yüksek/Ultra'da GERÇEK ışık + güçlü ışın; düşükte yalnız sönük ışın.
  const hiQ = !low && (SETTINGS.quality === 'high' || SETTINGS.profile === 'ultra' || SETTINGS.ssr === 'ultra' || SETTINGS.ssr === 'high');
  if (lighthouseBeam) lighthouseBeam.visible = hiQ || !low;
  if (beamMat) beamMat.opacity = hiQ ? ((SETTINGS.profile === 'ultra' || SETTINGS.ssr === 'ultra') ? 0.30 : 0.22) : 0.10;
  if (lighthouseLight) { lighthouseLight.visible = hiQ; lighthouseLight.intensity = hiQ ? ((SETTINGS.profile === 'ultra' || SETTINGS.ssr === 'ultra') ? 155 : 100) : 0; }
  if (lighthouseAtmo) { lighthouseAtmo.visible = hiQ; if (atmoMat) atmoMat.opacity = hiQ ? 0.20 : 0; }
  if (ship.model && ship.model.gfxDetail) ship.model.gfxDetail.visible = (SETTINGS.modelDetail !== false);   // gemi süs detayları (kullanıcı ayarı; profilden bağımsız)
  // AI kaptan gemileri: detaylar yalnız yüksek grafikte. Ayar değişince modelleri yeniden kur.
  for (const w of workers) {
    if (!w.model) continue;
    if (w.model._hasDetail !== workerDetailsOn()) { spawnWorkerModel(w); continue; }
    if (w.model.gfxDetail) w.model.gfxDetail.visible = workerDetailsOn();
  }
  if (sunLight) sunLight.visible = true;
}
/* Ayarlar > Grafik > "Gemi Detayları": model-details ile üretilen süslemeleri aç/kapat. */
function applyModelDetail() {
  const on = SETTINGS.modelDetail !== false;
  if (ship.model && ship.model.gfxDetail) ship.model.gfxDetail.visible = on;
  for (const w of workers) { if (w.model && w.model.gfxDetail) w.model.gfxDetail.visible = on && workerDetailsOn(); }
  try { previewGroup.traverse(o => { if (o.name === 'Denizcilik detayları') o.visible = on; }); } catch (_) {}
}
/* ---- ANA MENÜ: SÜRÜM NOTLARI (README.md "Sürüm günlüğü" bölümünden okunur) ---- */
function _vnFmt(s) {
  let x = String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  x = x.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  return x;
}
function openVersionNotes() {
  let ov = document.getElementById('versionNotes');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'versionNotes'; ov.className = 'vn-overlay';
    ov.innerHTML = '<div class="vn-card"><div class="vn-head"><span>📜 Sürüm Notları</span>'
      + '<button class="vn-close" type="button" title="Kapat">✕</button></div>'
      + '<div class="vn-body" id="vnBody"><div class="vn-load">Yükleniyor…</div></div></div>';
    document.body.appendChild(ov);
    const close = () => ov.classList.remove('open');
    ov.querySelector('.vn-close').addEventListener('click', close);
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
  }
  requestAnimationFrame(() => ov.classList.add('open'));
  if (ov._loaded) return;
  const body = ov.querySelector('#vnBody');
  fetch('README.md', { cache: 'no-store' }).then(r => (r && r.ok ? r.text() : '')).then(txt => {
    const lines = String(txt || '').split(/\r?\n/);
    let inLog = false; const items = [];
    for (const ln of lines) {
      if (/^###\s*Sürüm günlüğü/i.test(ln)) { inLog = true; continue; }
      if (inLog && /^#{1,3}\s/.test(ln)) break;
      if (inLog) { const m = ln.match(/^-\s+\*\*(.+?)\*\*\s+—\s+(.*)$/); if (m) items.push({ v: m[1], d: m[2] }); }
    }
    if (body) body.innerHTML = items.length
      ? items.map(it => {
          const raw = String(it.d || '');
          const parts = raw.split('·').map(s => s.trim()).filter(Boolean);
          const arr = parts.length > 1 ? parts : [raw];
          const lines = arr.map(s => '<div class="vn-line">• ' + _vnFmt(s) + '</div>').join('');
          return '<div class="vn-item"><div class="vn-ver">' + _vnFmt(it.v) + '</div><div class="vn-desc">' + lines + '</div></div>';
        }).join('')
      : '<div class="vn-load">Sürüm notları bulunamadı.</div>';
    ov._loaded = true;
  }).catch(() => { if (body) body.innerHTML = '<div class="vn-load">Sürüm notları yüklenemedi (README.md erişilemedi).</div>'; });
}
/* ---- AYARLAR: ortak satır yardımcıları (seçenek / kaydırıcı) ---- */
function setHead(body, t) { const h = document.createElement('div'); h.className = 'shop-head'; h.innerHTML = '<span>' + t + '</span>'; body.appendChild(h); }
function setBackBtn(body, target) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'menu-btn set-link';
  b.textContent = '◀ ' + target;
  b.addEventListener('click', () => openSub(target));
  body.appendChild(b);
}
// Grafik ekranı satırları için: geçiş animasyonu yalnız bu ekranlarda ve yalnız
// görsel etkili satırlarda tetiklenir (ses/kontrol/FPS gibi satırlar atlanır).
let _gfxUIActive = false;
const _GFX_NONVISUAL = new Set(['Dinamik Çözünürlük', 'FPS Sayacı', 'Performans Paneli', 'FPS Sınırı', 'Gemi Detayları (Süslemeler)']);
function _gfxChangeIsVisual(title) { return !_GFX_NONVISUAL.has(title); }
function setOptRow(body, title, opts, cur, cb, redraw) {
  const w = document.createElement('div'); w.className = 'set-row';
  w.innerHTML = '<div class="set-t">' + title + '</div>';
  const bar = document.createElement('div'); bar.className = 'set-opts';
  const isGfx = _gfxUIActive;                       // satır oluşturulurken yakalanır (ekran kapsamı)
  opts.forEach(o => {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'set-opt' + (o[0] === cur ? ' sel' : ''); b.textContent = o[1];
    b.addEventListener('click', () => {
      const commit = () => { cb(o[0]); saveSettings(); applySettings(); if (redraw) redraw(); };
      if (isGfx && _gfxChangeIsVisual(title)) gfxWipeRequest(commit);   // çapraz sinematik geçiş
      else commit();
    });
    bar.appendChild(b);
  });
  w.appendChild(bar); body.appendChild(w);
}
const pctTxt = v => Math.round(v * 100) + '%';
function setSliderRow(body, title, min, max, step, cur, cb, fmtV, onTest) {
  const w = document.createElement('div'); w.className = 'set-row';
  const lab = document.createElement('div'); lab.className = 'set-t';
  lab.textContent = title;                                 // satır başlığı ("Ana Ses" gibi)
  const val = document.createElement('span'); val.className = 'set-val'; val.textContent = fmtV(cur);
  lab.appendChild(val);
  const r = document.createElement('input');
  r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(cur);
  r.addEventListener('input', () => { const v = parseFloat(r.value); val.textContent = fmtV(v); cb(v); saveSettings(); applySettings(); });
  if (onTest) r.addEventListener('change', onTest);
  w.appendChild(lab); w.appendChild(r); body.appendChild(w);
}
/* ---- AYARLAR ANA EKRANI: kategoriler (Mağaza gibi çok bölümlü) ---- */
function renderSettingsMenu(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  const cats = [
    ['Ayarlar: Grafikler',  'Grafikler & Atmosfer'],
    ['Ayarlar: Kontroller', 'Kontroller'],
    ['Ayarlar: Ses',        'Ses Ayarları'],
    ['Ayarlar: Kurtarma',   'Kurtarma']
  ];
  setHead(body, subIconFor('Ayarlar') + '<span class="set-cat-name">Ayarlar</span>');
  cats.forEach(([key, name]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'menu-btn';      // Mağaza menüsüyle aynı görünüm
    b.innerHTML = subIconFor(key) + '<span class="set-cat-name">' + name + '</span>';
    b.addEventListener('click', () => openSub(key));
    body.appendChild(b);
  });
  // 💾 Kaydet (ana menüden buraya taşınmıştı)
  setHead(body, 'Oyun Kaydı');
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button'; saveBtn.className = 'menu-btn set-link';
  saveBtn.textContent = 'Şimdi Kaydet';
  saveBtn.addEventListener('click', () => {
    if (!activeWorld) { toast('⚠️ Önce bir dünya oluştur!'); openSub('Dünyalar'); return; }
    saveGame();
    saveBtn.textContent = 'Kaydedildi';
    setTimeout(() => { saveBtn.textContent = 'Şimdi Kaydet'; }, 1600);
  });
  body.appendChild(saveBtn);
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'Ayarlar tarayıcıya (localStorage) kaydedilir ve seçim anında uygulanır. '
    + 'İlerleme ayrıca her 60 saniyede bir, dünya değiştirirken ve oyunu kapatırken otomatik kaydedilir.';
  body.appendChild(note);
}
/* ---- GRAFİK AYARLARI 2.0: GENEL + SAĞA AÇILAN KATEGORİ PANELİ ----
   Solda yalnız "genel" ayarlar (profil, donanıma göre optimize, kalite,
   çözünürlük, AA). Ayrıntılı ayarlar kategorilere ayrıldı; kategoriye
   basınca sağa doğru detay paneli açılır. Seçili kategori hatırlanır. */
let _gfxCat = null;
const GFX_CAT_DEFS = [
  { id: 'deniz', ico: '🌊', name: 'Deniz & Dalga' },
  { id: 'isik',  ico: '💡', name: 'Işık & Gölge' },
  { id: 'doku',  ico: '🧱', name: 'Doku & Malzeme' },
  { id: 'model3d', ico: '🧊', name: '3D Modeller' },
  { id: 'atmo',  ico: '🌅', name: 'Atmosfer' },
  { id: 'perf',  ico: '⚡', name: 'Performans' }
];
// Bir kategorinin ayrıntı satırlarını host'a basar.
function _gfxFillDetail(id, host, redraw) {
  const P = (t, o, c, cb) => setOptRow(host, t, o, c, cb, redraw);
  if (id === 'deniz') {
    P('Deniz Detayı', [['high','Yüksek'],['low','Düşük']], SETTINGS.water, v => { SETTINGS.water = v; SETTINGS.profile = 'custom'; });
    P('Deniz Kalitesi', [['low','Low (Düşük)'],['mid','Medium (Orta)'],['high','High (Yüksek)'],['ultra','Ultra']], SETTINGS.seaQ || 'high', v => { SETTINGS.seaQ = v; SETTINGS.profile = 'custom'; });
    P('Dalga Detayı', [['low','Düşük'],['mid','Orta'],['high','Yüksek']], SETTINGS.waveDetail || 'high', v => { SETTINGS.waveDetail = v; SETTINGS.profile = 'custom'; });
    P('Deniz Yansımaları', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaRefl !== false, v => { SETTINGS.seaRefl = v; SETTINGS.profile = 'custom'; });
    P('Dinamik Yansımalar (Ortam)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaEnv !== false, v => { SETTINGS.seaEnv = v; SETTINGS.profile = 'custom'; });
    P('Deniz Köpükleri', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaFoam !== false, v => { SETTINGS.seaFoam = v; SETTINGS.profile = 'custom'; });
    P('Gemi İzi (Wake)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaWake !== false, v => { SETTINGS.seaWake = v; SETTINGS.profile = 'custom'; });
    P('Kıyı Efektleri', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaShore !== false, v => { SETTINGS.seaShore = v; SETTINGS.profile = 'custom'; });
    P('Su Altı Işık Efektleri', [[true,'Açık'],[false,'Kapalı']], SETTINGS.seaCaustic !== false, v => { SETTINGS.seaCaustic = v; SETTINGS.profile = 'custom'; });
  } else if (id === 'isik') {
    P('Gelişmiş Işıklandırma', [[true,'Açık'],[false,'Kapalı']], SETTINGS.advLight !== false, v => { SETTINGS.advLight = v; SETTINGS.profile = 'custom'; });
    P('Ambient Occlusion (SSAO)', [['off','Kapalı'],['low','Düşük'],['medium','Orta'],['high','Yüksek'],['ultra','Ultra']], SETTINGS.ao || 'off', v => { SETTINGS.ao = v; SETTINGS.profile = 'custom'; });
    P('Işın İzleme / Yansımalar (Ultra)', [['off','Kapalı'],['low','Düşük'],['high','Yüksek'],['ultra','Ultra']], SETTINGS.ssr || 'off', v => { SETTINGS.ssr = v; SETTINGS.profile = 'custom'; });
    P('Environment Reflections', [[true,'Açık'],[false,'Kapalı']], SETTINGS.envRefl !== false, v => { SETTINGS.envRefl = v; SETTINGS.profile = 'custom'; });
    P('Contact Shadows', [[true,'Açık'],[false,'Kapalı']], SETTINGS.contact !== false, v => { SETTINGS.contact = v; SETTINGS.profile = 'custom'; });
    P('Gelişmiş Gölgeler', [[true,'Açık'],[false,'Kapalı']], SETTINGS.advShadow !== false, v => { SETTINGS.advShadow = v; SETTINGS.profile = 'custom'; });
    P('Gölge Çözünürlüğü', [[512,'512'],[1024,'1024'],[2048,'2048'],[4096,'4096']], (+SETTINGS.shadow) || 2048, v => { SETTINGS.shadow = v; SETTINGS.profile = 'custom'; });
  } else if (id === 'doku') {
    P('Texture Quality', [['low','Düşük'],['mid','Orta'],['high','Yüksek'],['ultra','Ultra']], SETTINGS.texQuality || 'high', v => { SETTINGS.texQuality = v; SETTINGS.profile = 'custom'; });
    P('PBR Materials', [[true,'Açık'],[false,'Kapalı']], SETTINGS.pbr !== false, v => { SETTINGS.pbr = v; SETTINGS.profile = 'custom'; });
    P('Gemi Detayları (Süslemeler)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.modelDetail !== false, v => { SETTINGS.modelDetail = v; applyModelDetail(); });
    P('Normal Maps', [[true,'Açık'],[false,'Kapalı']], SETTINGS.normalMaps !== false, v => { SETTINGS.normalMaps = v; SETTINGS.profile = 'custom'; });
    P('Roughness Maps', [[true,'Açık'],[false,'Kapalı']], SETTINGS.roughMaps !== false, v => { SETTINGS.roughMaps = v; SETTINGS.profile = 'custom'; });
    P('Anisotropic Filtering', [[1,'1x'],[2,'2x'],[4,'4x'],[8,'8x'],[16,'16x']], (+SETTINGS.aniso) || 8, v => { SETTINGS.aniso = v; SETTINGS.profile = 'custom'; });
  } else if (id === 'atmo') {
    P('Güneş ve Ay Işıklandırması', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoSunMoon, v => { SETTINGS.atmoSunMoon = v; SETTINGS.profile = 'custom'; });
    P('Lens Flare', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoLensFlare, v => { SETTINGS.atmoLensFlare = v; SETTINGS.profile = 'custom'; });
    P('God Rays (Işın Huzmeleri)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoGodRays, v => { SETTINGS.atmoGodRays = v; SETTINGS.profile = 'custom'; });
    P('Bloom ve Parlama', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoBloom, v => { SETTINGS.atmoBloom = v; SETTINGS.profile = 'custom'; });
    P('Göz Adaptasyonu', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoEye, v => { SETTINGS.atmoEye = v; SETTINGS.profile = 'custom'; });
    P('Deniz Işık Yansımaları', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoOcean, v => { SETTINGS.atmoOcean = v; SETTINGS.profile = 'custom'; });
    P('Işık Kalitesi (God Rays / Bloom)', [['low','Düşük'],['medium','Orta'],['high','Yüksek'],['ultra','Ultra']], SETTINGS.atmoQuality, v => { SETTINGS.atmoQuality = v; SETTINGS.profile = 'custom'; });
    P('Color Grading & Vignette', [[true,'Açık'],[false,'Kapalı']], SETTINGS.grade !== false, v => { SETTINGS.grade = v; SETTINGS.profile = 'custom'; });
    P('Islak Yüzey Efektleri', [[true,'Açık'],[false,'Kapalı']], SETTINGS.wetFX !== false, v => { SETTINGS.wetFX = v; SETTINGS.profile = 'custom'; });
    P('SMAA (Kenar Yumuşatma)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.smaa !== false, v => { SETTINGS.smaa = v; SETTINGS.profile = 'custom'; });
  } else if (id === 'perf') {
    P('Görüş Mesafesi', [['near','Yakın'],['normal','Normal'],['far','Uzak']], SETTINGS.dist, v => { SETTINGS.dist = v; SETTINGS.profile = 'custom'; });
    P('Dinamik Çözünürlük', [[true,'Otomatik'],[false,'Kapalı']], SETTINGS.dynRes === true, v => { SETTINGS.dynRes = v; if (v) DYN.factor = 1; });
    P('FPS Sınırı', [[30,'30'],[60,'60'],[120,'120'],[0,'Sınırsız']], SETTINGS.fpsCap, v => { SETTINGS.fpsCap = v; });
    P('FPS Sayacı', [[true,'Göster'],[false,'Gizle']], SETTINGS.fps, v => { SETTINGS.fps = v; fpsSamples.length = 0; });
    P('Performans Paneli', [[true,'Göster'],[false,'Gizle']], SETTINGS.perfPanel === true, v => { setPerfPanel(v); });
  } else if (id === 'model3d') {
    // ---- GEMİ MODEL SİSTEMİ: eski prosedürel ↔ yeni GLB filo (varsayılan: yeni GLB) ----
    P('Eski Gemi Modellerini Kullan', [[true,'Açık'],[false,'Kapalı']], SETTINGS.legacyShipModels === true, v => {
      SETTINGS.legacyShipModels = !!v;
      try { ShipModels.setMode(); } catch (_) {}
    });
    const shipNote = document.createElement('div'); shipNote.className = 'gfx-note';
    shipNote.textContent = 'Yeni GLB gemi modelleri yerine oyunun önceki Three.js modellerini ve görsellerini kullanır. '
      + 'Kapalıyken bütün gemiler (oyuncu, liman/işçi gemileri, çok oyunculu gemiler ve gemi seçim görselleri) '
      + 'yeni GLB filo modellerini kullanır.';
    host.appendChild(shipNote);
    P('3D Model Kalitesi', [['auto','AUTO'],['low','Low'],['medium','Medium'],['high','High'],['ultra','Ultra']], (GLB ? GLB.qualityMode : 'auto'), v => { if (GLB) GLB.setQualityMode(v); });
    P('GLB Çevre Dekorasyonu', [[true,'Açık'],[false,'Kapalı']], (GLB ? GLB.decorEnabled : true), v => { if (GLB) GLB.setDecorEnabled(v); });
    P('3D Adalar (GLB)', [[true,'Açık'],[false,'Kapalı']], (GLB ? GLB.cats.islands : true), v => { if (GLB) GLB.setCat('islands', v); });
    P('3D Limanlar (GLB)', [[true,'Açık'],[false,'Kapalı']], (GLB ? GLB.cats.ports : true), v => { if (GLB) GLB.setCat('ports', v); });
    P('3D NPC (GLB)', [[true,'Açık'],[false,'Kapalı']], (GLB ? GLB.cats.npc : true), v => { if (GLB) GLB.setCat('npc', v); });
    P('3D Çevre Detayı', [[true,'Açık'],[false,'Kapalı']], (GLB ? GLB.cats.environment : true), v => { if (GLB) GLB.setCat('environment', v); });
    P('Animasyon Kalitesi', [['low','Low'],['medium','Medium'],['high','High']], (GLB ? GLB.animQuality : 'high'), v => { if (GLB) GLB.setAnimQuality(v); });
    P('Uzak Model Detayı', [['low','Low'],['medium','Medium'],['high','High']], (GLB ? GLB.farDetail : 'high'), v => { if (GLB) GLB.setFarDetail(v); });
    P('3D Deniz Canlıları', [[true,'Açık'],[false,'Kapalı']], false, v => { if (GLB && v) GLB.setCat('creatures', true); });
    P('3D Eşyalar', [[true,'Açık'],[false,'Kapalı']], false, v => { if (GLB && v) GLB.setCat('items', true); });
    const mn = document.createElement('div'); mn.className = 'gfx-note';
    mn.textContent = 'GLB aktif: Adalar, Limanlar, NPC, Çevre ve GEMİLER (yeni GLB filo modelleri). Eski prosedürel gemilere dönmek için «Eski Gemi Modellerini Kullan». Deniz Canlıları / Eşyalar için doğrulanmış set yok — prosedürel fallback çalışır.';
    host.appendChild(mn);
  }
}
/* ---- AYARLAR: GRAFİKLER ---- */
function renderSettingsGfx(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  const ms = $('menuSub');
  if (ms) ms.classList.add('gfx-settings');
  if (ms && !_gfxCat) ms.classList.remove('gfx-open');
  const wasOpen = !!(ms && ms.classList.contains('gfx-open'));
  const redraw = () => renderSettingsGfx(body);
  setBackBtn(body, 'Ayarlar');
  setHead(body, '🎛️ Grafik');
  _gfxUIActive = true;                 // bu ekrandaki görsel satırlar çapraz geçişle uygulanır
  const wrap = document.createElement('div'); wrap.className = 'gfx-wrap';
  const left = document.createElement('div'); left.className = 'gfx-left';
  wrap.appendChild(left);
  // --- GENEL AYARLAR (tek bakışta anlaşılır) ---
  const _pk = (SETTINGS.profile === 'ultra') ? 'ultra' : (SETTINGS.profile === 'high') ? 'high'
    : (SETTINGS.profile === 'balanced') ? 'balanced' : (SETTINGS.profile === 'performance') ? 'performance'
    : (SETTINGS.profile === 'integrated') ? 'integrated' : 'custom';
  setOptRow(left, 'Kalite Profili',
    [['performance','Performans'],['balanced','Dengeli'],['high','Yüksek'],['ultra','Ultra'],['integrated','Dahili GPU'],['custom','Özel']],
    _pk, v => { applyGfxProfile(v); }, redraw);
  const autoBtn = document.createElement('button'); autoBtn.type = 'button'; autoBtn.className = 'menu-btn set-link';
  autoBtn.textContent = '🔍 Donanıma Göre Optimize Et';
  autoBtn.addEventListener('click', () => {
    const hw = detectHardware();
    gfxWipeRequest(() => {
      applyGfxProfile('auto'); saveSettings(); applySettings();
      if (typeof toast === 'function') toast('🎛️ Önerilen profil: ' + String(SETTINGS.profile).toUpperCase()
        + (hw.renderer ? ' · ' + hw.renderer.replace(/\s+/g, ' ').slice(0, 46) : ''), 'success', 'sistem');
      redraw();
    });
  });
  left.appendChild(autoBtn);
  setOptRow(left, 'Grafik Kalitesi', [['low','Düşük'],['mid','Orta'],['high','Yüksek']], SETTINGS.quality, v => { SETTINGS.quality = v; SETTINGS.profile = 'custom'; }, redraw);
  // 3D model ayarları ayrı «🧊 3D Modeller» kategorisine taşındı (sağ detay paneli).
  const modelHint = document.createElement('div'); modelHint.className = 'gfx-note';
  modelHint.textContent = '3D model kalitesi, GLB dekorasyon ve ada/liman/NPC/çevre modelleri → aşağıdaki «🧊 3D Modeller» kategorisi.';
  left.appendChild(modelHint);
  setOptRow(left, 'Çözünürlük Ölçeği', [[0.5,'50%'],[0.75,'75%'],[1,'100%'],[1.25,'125%']], SETTINGS.scale, v => { SETTINGS.scale = v; SETTINGS.profile = 'custom'; }, redraw);
  setOptRow(left, 'Kenar Yumuşatma (AA)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.aa, v => { SETTINGS.aa = v; SETTINGS.profile = 'custom'; }, redraw);
  // --- AYRINTILI AYAR KATEGORİLERİ (sağa açılan panel) ---
  const ch = document.createElement('div'); ch.className = 'gfx-cat-head'; ch.textContent = 'Ayrıntılı Ayarlar';
  left.appendChild(ch);
  const cats = document.createElement('div'); cats.className = 'gfx-cats';
  GFX_CAT_DEFS.forEach(c => {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'gfx-cat' + (_gfxCat === c.id ? ' sel' : '');
    b.innerHTML = '<span class="ci">' + c.ico + '</span><span class="cn">' + c.name + '</span><span class="cv">›</span>';
    b.addEventListener('click', () => { _gfxCat = (_gfxCat === c.id) ? null : c.id; renderSettingsGfx(body); });
    cats.appendChild(b);
  });
  left.appendChild(cats);
  const note = document.createElement('div'); note.className = 'gfx-note';
  note.textContent = '«Donanıma Göre Optimize Et» GPU’na uygun profili seçer. Profil tüm ayrıntıları birlikte ayarlar; ayrıntılı bir ayarı değiştirince profil «Özel» olur.';
  left.appendChild(note);
  // --- SAĞ DETAY PANELİ ---
  const det = document.createElement('aside'); det.className = 'gfx-detail';
  const cat = _gfxCat ? GFX_CAT_DEFS.find(c => c.id === _gfxCat) : null;
  if (cat) {
    det.classList.add('open');                       // kendi .open sınıfı → üst sınıfa bağımlı olmadan daima görünür
    const dh = document.createElement('div'); dh.className = 'gfx-detail-head';
    const ti = document.createElement('span'); ti.className = 'gfx-detail-title';
    ti.innerHTML = '<span>' + cat.ico + '</span>' + cat.name;
    const cl = document.createElement('button'); cl.type = 'button'; cl.className = 'gfx-close';
    cl.textContent = '✕'; cl.title = 'Paneli kapat';
    cl.addEventListener('click', () => { _gfxCat = null; renderSettingsGfx(body); });
    dh.append(ti, cl); det.appendChild(dh);
    const db = document.createElement('div'); db.className = 'gfx-detail-body';
    _gfxFillDetail(cat.id, db, redraw);
    det.appendChild(db);
  }
  wrap.appendChild(det);
  body.appendChild(wrap);
  // Menü genişliği: gfx-open SENKRON eklenir (rAF gecikmesi yok → panel hemen görünür).
  if (ms) ms.classList.toggle('gfx-open', !!_gfxCat);
  _gfxUIActive = false;
}
/* (Eski tek-sütun grafik satırları yeni kategori sistemine taşındı) */
/* (Eski deniz/atmosfer satırları yeni "Deniz & Dalga" ve "Atmosfer" kategorilerine taşındı) */
/* ---- AYARLAR: ATMOSFERİK IŞIKLANDIRMA ----
   Güneş/ay ışıklandırması, god rays, lens flare, bloom, göz adaptasyonu ve
   deniz yansımalarını bağımsız açıp kapatır. Değişiklik anında uygulanır
   (applySettings → applyAtmosphereSettings) ve localStorage'a kaydedilir. */
function renderSettingsAtmo(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  const redraw = () => renderSettingsAtmo(body);
  setBackBtn(body, 'Ayarlar');
  setHead(body, '🌅 Atmosferik Işıklandırma');
  _gfxUIActive = true;
  setOptRow(body, 'Güneş ve Ay Işıklandırması', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoSunMoon, v => { SETTINGS.atmoSunMoon = v; }, redraw);
  setOptRow(body, 'Lens Flare', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoLensFlare, v => { SETTINGS.atmoLensFlare = v; }, redraw);
  setOptRow(body, 'God Rays (Işın Huzmeleri)', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoGodRays, v => { SETTINGS.atmoGodRays = v; }, redraw);
  setOptRow(body, 'Bloom ve Parlama', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoBloom, v => { SETTINGS.atmoBloom = v; }, redraw);
  setOptRow(body, 'Göz Adaptasyonu', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoEye, v => { SETTINGS.atmoEye = v; }, redraw);
  setOptRow(body, 'Deniz Işık Yansımaları', [[true,'Açık'],[false,'Kapalı']], SETTINGS.atmoOcean, v => { SETTINGS.atmoOcean = v; }, redraw);
  setOptRow(body, 'Işık Kalitesi', [['low','Düşük'],['medium','Orta'],['high','Yüksek'],['ultra','Ultra']], SETTINGS.atmoQuality, v => { SETTINGS.atmoQuality = v; }, redraw);
  const hint = document.createElement('div'); hint.className = 'shop-coming';
  hint.textContent = 'Bu seçenekler gerçek zamanlı HDR post-processing zincirini denetler. '
    + 'Bir efekt «Kapalı» yapıldığında ilgili render işlemi tamamen durur (GPU tasarrufu); '
    + 'güneş, ay ve normal ortam aydınlatması bundan etkilenmez. Işık Kalitesi; god rays örnek '
    + 'sayısını ve bloom ağırlığını birlikte ayarlar.';
  body.appendChild(hint);
  _gfxUIActive = false;
}
/* ---- AYARLAR: KONTROLLER ---- */
function renderSettingsCtrl(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  setBackBtn(body, 'Ayarlar');
  setHead(body, '🕹️ Kontroller');
  setSliderRow(body, 'Fare Hassasiyeti', 0.3, 2.5, 0.1, SETTINGS.sens, v => { SETTINGS.sens = v; }, v => v.toFixed(1) + '×');
  setOptRow(body, 'Ters Y Ekseni', [[true,'Açık'],[false,'Kapalı']], SETTINGS.invY, v => { SETTINGS.invY = v; }, () => renderSettingsCtrl(body));
  setOptRow(body, 'Kamerayı Otomatik Ortala', [[true,'Açık'],[false,'Kapalı']], SETTINGS.autoCam, v => { SETTINGS.autoCam = v; }, () => renderSettingsCtrl(body));
  setSliderRow(body, 'Kamera Mesafesi', 14, 110, 2, SETTINGS.camDist, v => { SETTINGS.camDist = v; camDist = v; }, v => Math.round(v) + ' m');
  const hint = document.createElement('div'); hint.className = 'shop-coming';
  hint.textContent = 'Kamera mesafesini oyun içinde fare tekerleğiyle de değiştirebilirsin. '
    + '«Ters Y Ekseni» fareyi yukarı sürüklerken kameranın aşağı bakmasını sağlar (uçuş oyunu tarzı).';
  body.appendChild(hint);
  appendControls(body);           // ⌨️ Kontroller listesi
}
/* ---- AYARLAR: SES AYARLARI (ana ses + 3 kanal) ---- */
function renderSettingsAudio(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  setBackBtn(body, 'Ayarlar');
  setHead(body, '🔊 Ses Seviyeleri');
  // Kaydırıcı hareket ederken ses motoru kurulur/açılır → ayarın etkisi anında duyulur
  const live = () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume().catch(() => {}); };
  setSliderRow(body, 'Ana Ses', 0, 1, 0.05, SETTINGS.volMaster,
    v => { live(); SETTINGS.volMaster = v; }, pctTxt, () => uiClick());
  setSliderRow(body, 'Deniz & Hava Durumu', 0, 1, 0.05, SETTINGS.volAmbient,
    v => { live(); SETTINGS.volAmbient = v; }, pctTxt);
  setSliderRow(body, 'Buton Sesleri', 0, 1, 0.05, SETTINGS.volUi,
    v => { live(); SETTINGS.volUi = v; }, pctTxt, () => uiClick());
  setSliderRow(body, 'Uyarı Sesleri', 0, 1, 0.05, SETTINGS.volAlert,
    v => { live(); SETTINGS.volAlert = v; }, pctTxt, () => warnSfx(false));
  const muteBtn = document.createElement('button');
  muteBtn.type = 'button'; muteBtn.className = 'menu-btn set-link';
  const paintMute = () => { muteBtn.textContent = muted ? '🔇 Sesi Aç (M tuşu)' : '🔊 Sessize Al (M tuşu)'; };
  muteBtn.addEventListener('click', () => { toggleMute(); paintMute(); });
  paintMute();
  body.appendChild(muteBtn);
  const hint = document.createElement('div'); hint.className = 'shop-coming';
  hint.textContent = 'Ana Ses tüm sesleri birlikte ölçekler; kanallar birbirinden bağımsızdır. '
    + '«Deniz & Hava Durumu» dalga, rüzgâr ve yağmur sesini; «Buton Sesleri» menü tıklarını; «Uyarı Sesleri» korna, gök gürültüsü ve tehlike uyarılarını kısar.';
  body.appendChild(hint);
}
/* ---- AYARLAR: KURTARMA ----
   Otomatik kurtarma YOKTUR. Bu ekrandaki «Gemiyi Kurtar» düğmesine basınca
   gemi en yakın limana çekilir. Ücret limana uzaklıkla artar; para yetmezse
   kasa eksiye düşer. Bekleme boyunca karartılmış ekranda beyaz çubuk görünür. */
function renderSettingsRescue(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  setBackBtn(body, 'Ayarlar');
  setHead(body, '🆘 Kurtarma');
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'menu-btn set-link';
  btn.textContent = '🆘 Gemiyi Kurtar';
  btn.addEventListener('click', rescueNowFromMenu);
  body.appendChild(btn);
  const info = document.createElement('div'); info.className = 'shop-coming';
  info.innerHTML = 'Gemi en yakın limana çekilir. Ücret limana uzaklıkla artar: '
    + `taban <b>${fmt(RESCUE_COST_BASE)} ₺</b> + <b>${RESCUE_COST_PER_M} ₺/m</b>, `
    + `süre ~<b>${RESCUE_WAIT_MIN}–${RESCUE_WAIT_MAX} sn</b>. `
    + 'Kasa yetmezse ücret yine düşülür ve <b>kasa eksiye</b> inebilir. '
    + 'Kurtarma bittiğinde gemi iskeleye yanaşır ve liman ekranı açılır.';
  body.appendChild(info);
}

/* ---- KAPTANLIK: SEKMELER (Seviye / Başarımlar / Görevler) ---- */
let captainTab = 'level';
function renderCareerTab(host) {
  const head = document.createElement('div'); head.className = 'shop-head';
  head.innerHTML = '<span>🎖️ Kariyer</span><span>' + career.stage + ' / ' + CAREER.length + ' aşama</span>';
  host.appendChild(head);
  const rows = document.createElement('div'); rows.className = 'cap-rows';
  CAREER.forEach((st, i) => {
    const done = i < career.stage, cur = i === career.stage;
    let ok = false; try { ok = !!st.ok(); } catch (_) {}
    const r = document.createElement('div');
    r.className = 'cap-row ' + (done ? 'ok' : cur ? (ok ? 'ok' : 'active') : 'locked');
    r.innerHTML = `<span class="cr-lv">${done ? '✔' : cur ? (ok ? '✔ hazır' : '⏳') : '🔒'}</span>`
      + `<span class="cr-n">${esc(st.name)}<div class="cr-d">${esc(st.desc)} · +${fmt(st.money)} ₺ · +${st.xp} XP</div></span>`;
    rows.appendChild(r);
  });
  host.appendChild(rows);
  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = 'Aşamalar otomatik tamamlanır: koşul sağlandığında ödül kasaya eklenir.';
  host.appendChild(note);
}

/* ---- LİDERLİK TABLOSU: canlı yenileme desteği ----
   Bot kaptanlar balık tuttukça sayılar artsın diye tablo açıkken saniyede 1 kez
   yalnızca satırlar yeniden çizilir (tüm ekran değil). */
let boardRowsEl = null, boardMpOn = false, boardLiveT = 0, _boardSig = '';
function boardRowsData() {
  if (boardMpOn) { try { return (MP.boardPlayers ? MP.boardPlayers() : []); } catch (_) { return []; } }
  return tourneyBoard();
}
function paintBoardRows() {
  const el = boardRowsEl;
  if (!el || !el.isConnected) { boardRowsEl = null; return; }
  const rows = boardRowsData();
  if (boardMpOn) rows.sort((a, b) => (b.ft | 0) - (a.ft | 0));
  if (!rows.length) {
    if (_boardSig !== 'empty') { _boardSig = 'empty'; el.innerHTML = '<div class="invx-empty">Bağlı kaptan yok.</div>'; }
    return;
  }
  // Phase 2: içerik değişmediyse innerHTML'i YENİDEN kurma (tablo her saniye yenileniyor).
  let sig = '';
  for (const r of rows) sig += r.name + ':' + (r.me ? 1 : 0) + ':' + (r.ft | 0) + ':' + (r.count | 0) + ':' + (r.money | 0) + ':' + (r.tr | 0) + '|';
  if (sig === _boardSig) return;
  _boardSig = sig;
  el.innerHTML = rows.map((r, i) => {
    const rank = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '#' + (i + 1);
    const me = r.me ? ' <span class="invx-secn">(sen)</span>' : '';
    const sub = boardMpOn
      ? ((r.ft | 0) + ' balık · 💰 ' + fmt(r.money | 0) + ' ₺ · 💎 ' + (r.tr | 0))
      : ((r.count | 0) + ' balık');
    return '<div class="cap-row' + (r.me ? ' ok' : '') + '"><span class="cr-lv">' + rank + '</span>'
      + '<span class="cr-n">' + esc(r.name) + me + '<div class="cr-d">' + sub + '</div></span></div>';
  }).join('');
}
function renderBoardTab(host) {
  // Çok oyunculuda yapay "bot" kaptanlar gizlenir → yerine o an BAĞLI gerçek kaptanlar gösterilir.
  let mpOn = false, mpCount = 0;
  try { mpOn = !!(MP.isJoined && MP.isJoined()); } catch (_) {}
  if (mpOn) { try { mpCount = (MP.boardPlayers ? MP.boardPlayers() : []).length; } catch (_) { mpCount = 0; } }
  boardMpOn = mpOn;

  const remH = Math.max(0, TOURNEY_HOURS - (gameHours() - (tourney.startH || gameHours())));
  const head = document.createElement('div'); head.className = 'shop-head';
  head.innerHTML = mpOn
    ? '<span>🏆 Liderlik · Canlı</span><span>' + mpCount + ' kaptan</span>'
    : '<span>🏆 Balık Turnuvası</span><span>⏱ ' + remH.toFixed(1) + ' sa</span>';
  host.appendChild(head);
  const hint = document.createElement('div'); hint.className = 'q-hint';
  hint.textContent = mpOn
    ? 'Bu tablo o an bağlı GERÇEK kaptanları gösterir — balık sayısına göre sıralanır. Burada bot rakip yoktur.'
    : 'Her tur 3 oyun saati sürer ve her gün sıfırlanır. Ödüller: 🥇 ' + fmt(TOURNEY_PRIZES[0]) + ' ₺ · 🥈 ' + fmt(TOURNEY_PRIZES[1]) + ' ₺ · 🥉 ' + fmt(TOURNEY_PRIZES[2]) + ' ₺. Bot kaptanlar oyun oynarken de balık tutar.';
  host.appendChild(hint);
  const rows = document.createElement('div'); rows.className = 'cap-rows';
  host.appendChild(rows);
  boardRowsEl = rows; boardLiveT = 0; _boardSig = '';   // yeni tablo → imza sıfırlanır (ilk çizim yapılır)
  paintBoardRows();
  const last = document.createElement('div'); last.className = 'q-hint';
  if (mpOn) {
    last.textContent = 'Balık ödülü için bağlı kaptanlarla yarışıyorsun. Odadan ayrılınca bot turnuvası geri gelir.';
  } else {
    last.textContent = tourneyFinal
      ? ('Son sonuç (G' + tourneyFinal.day + '): ödül alacak kaptan: ' + tourneyFinal.name + ' · ' + tourneyFinal.count + ' balık')
      : 'Henüz sonuçlanan bir gün yok.';
  }
  host.appendChild(last);
}

function renderCaptain(body) {
  menuSel = null; clearPreview(); body.innerHTML = '';
  const tabs = document.createElement('div'); tabs.className = 'cap-tabs';
  [['level','Seviye'], ['ach','Başarımlar'], ['quests','Görevler'],
   ['career','Kariyer'], ['prestige','Prestij'], ['board','Liderlik']].forEach(([id, label]) => {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'cap-tab' + (captainTab === id ? ' sel' : '');
    b.textContent = label;
    b.addEventListener('click', () => { captainTab = id; renderCaptain(body); });
    tabs.appendChild(b);
  });
  body.appendChild(tabs);

  const host = document.createElement('div'); host.className = 'cap-tabbody';
  body.appendChild(host);

  if (captainTab === 'quests') { renderQuests(host); return; }   // görevler artık bu sekmelerin içinde
  if (captainTab === 'career') { renderCareerTab(host); return; }
  if (captainTab === 'prestige') { Prestige.renderScreen(host); const bb = $('buyBtn'); if (bb) bb.style.display = 'none'; updateActionBar(); return; }
  if (captainTab === 'board') { renderBoardTab(host); return; }

  const need = xpNeeded(level);
  const hero = document.createElement('div'); hero.className = 'cap-hero';
  hero.innerHTML = `<div class="cap-lvl">Lv ${level}</div>
    <div class="cap-meta"><div class="cap-title">⭐ Kaptan Rütbesi</div>
    <div class="cap-bar"><div style="width:${(clamp(xp / Math.max(1, need), 0, 1) * 100).toFixed(0)}%"></div></div>
    <div class="cr-d" style="margin-top:6px">${xp} / ${need} XP · sonraki seviyeye ${Math.max(0, need - xp)} XP</div></div>`;
  host.appendChild(hero);

  if (captainTab === 'level') {
    const h1 = document.createElement('div'); h1.className = 'shop-head';
    h1.innerHTML = '<span>🔓 Kilit Açmalar</span><span>Seviye ile açılır</span>';
    host.appendChild(h1);
    const rows = document.createElement('div'); rows.className = 'cap-rows';
    UNLOCKS.forEach(u => {
      const r = document.createElement('div');
      const ok = level >= u.lv;
      r.className = 'cap-row ' + (ok ? 'ok' : 'locked');
      r.innerHTML = `<span class="cr-lv">${ok ? '✔ AÇIK' : 'Lv ' + u.lv}</span>`
        + `<span class="cr-n">${esc(u.name)}<div class="cr-d">${esc(u.desc)}</div></span>`;
      rows.appendChild(r);
    });
    host.appendChild(rows);
  } else {
    const h2 = document.createElement('div'); h2.className = 'shop-head';
    const got = ACHIEVEMENTS.filter(a => ach[a.id]).length;
    h2.innerHTML = `<span>🏅 Başarımlar</span><span>${got} / ${ACHIEVEMENTS.length}</span>`;
    host.appendChild(h2);
    const ar = document.createElement('div'); ar.className = 'cap-rows';
    ACHIEVEMENTS.forEach(a => {
      const r = document.createElement('div');
      const ok = !!ach[a.id];
      r.className = 'cap-row ' + (ok ? 'ok' : 'locked');
      r.innerHTML = `<span class="cr-lv">${ok ? '🏅' : '🔒'}</span>`
        + `<span class="cr-n">${esc(a.name)}<div class="cr-d">${esc(a.desc)} · +${a.xp} XP</div></span>`;
      ar.appendChild(r);
    });
    host.appendChild(ar);
  }

  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'XP kazan: balık tut, hazine topla, kargo teslim et, görev ve başarım tamamla.';
  host.appendChild(note);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}

/* (HIZLI SEYAHAT KALDIRILDI) */

/* ============================================================
   DÜNYA EKRANLARI (oluştur / seç / sil)
============================================================ */
let delArm = null, pendingWorldName = '', pendingWorldMode = 'normal';
function worldSaveMoney(w) {
  if (w.mode === 'sandbox') return '∞';
  if (w.pruned && !w.save) return 'kayıt temizlendi';
  return fmt((w.save && typeof w.save.money === 'number') ? w.save.money : 500) + ' ₺';
}
function renderWorlds(board) {
  menuSel = null; clearPreview(); board.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'wgal-wrap';
  const head = document.createElement('div'); head.className = 'wgal-head';
  head.innerHTML = '<span class="wgal-title">Dünyalar</span>'
    + '<span class="wgal-count">' + worlds.length + ' dünya</span>';
  wrap.appendChild(head);
  const wLocked = mpWorldLocked();
  const mpOn = (typeof MP !== 'undefined' && MP.isJoined) ? MP.isJoined() : false;
  const mpRoom = (typeof MP !== 'undefined' && MP.currentWorldId) ? MP.currentWorldId() : null;
  if (wLocked) {
    const b = document.createElement('div'); b.className = 'wgal-locked';
    b.textContent = '🌐 Çok oyunculu dünyadasın — ayrılana kadar dünya oluşturma/değiştirme kapalı.';
    wrap.appendChild(b);
  }
  if (!worlds.length) {
    const e = document.createElement('div'); e.className = 'q-hint';
    e.textContent = 'Henüz dünya yok — sağdaki kartla ilk dünyanı oluştur.';
    wrap.appendChild(e);
  }
  const gal = document.createElement('div'); gal.className = 'wgal';
  worlds.forEach(w => {
    const md = MODES.find(m => m.id === w.mode) || MODES[0];
    const isAct = activeWorld && activeWorld.id === w.id;
    const card = document.createElement('article');
    card.className = 'wg-card' + (isAct ? ' active' : '') + (delArm === w.id ? ' armed' : '');
    card.innerHTML =
      '<div class="wg-thumb"><img src="' + worldPhoto(w) + '" alt="">'
      + '<span class="wg-mode">' + esc(md.t) + '</span>'
      + (isAct ? '<span class="wg-now">✔ Oynanıyor</span>' : '') + '</div>'
      + '<div class="wg-body"><div class="wg-name">' + esc(w.name) + '</div>'
      + '<div class="wg-meta">💰 ' + worldSaveMoney(w) + '</div>'
      + '<div class="wg-seed">🌱 tohum ' + (w.seed >>> 0) + ' · 🗓️ ' + new Date(w.created).toLocaleDateString('tr-TR') + '</div>'
      + '<div class="wg-btns"><button class="wg-play" type="button">▶ ' + (isAct ? 'Devam Et' : 'Oyna') + '</button>'
      + (mpOn && mpRoom === w.id
          ? '<button class="wg-mpstop" type="button" title="MP dünyasını kapat">⛔</button>'
          : '<button class="wg-mpstart" type="button" title="Multiplayer olarak başlat">🌐</button>')
      + '<button class="wg-del' + (delArm === w.id ? ' armed' : '') + '" type="button">'
      + (delArm === w.id ? '⚠️ Emin?' : '🗑') + '</button></div></div>';
    card.querySelector('.wg-play').addEventListener('click', () => enterWorld(w.id));
    const btnMp = card.querySelector('.wg-mpstart');
    if (btnMp) btnMp.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!activeWorld || activeWorld.id !== w.id) enterWorld(w.id);
      else if (!started) startGame();
      MP.openPanel();
    });
    const btnStop = card.querySelector('.wg-mpstop');
    if (btnStop) btnStop.addEventListener('click', (ev) => {
      ev.stopPropagation();
      MP.stopMP();
      setTimeout(() => renderWorlds(board), 60);
    });
    card.querySelector('.wg-del').addEventListener('click', () => {
      if (delArm !== w.id) { delArm = w.id; renderWorlds(board); return; }
      delArm = null; deleteWorld(w.id);
    });
    if (wLocked) card.querySelectorAll('button').forEach(b => { if (!b.classList.contains('wg-mpstop')) { b.disabled = true; b.style.opacity = '.5'; b.style.cursor = 'not-allowed'; } });
    gal.appendChild(card);
  });
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'wg-card wg-new';
  add.disabled = wLocked;
  add.innerHTML = '<span class="wg-plus">➕</span>'
    + '<span class="wg-newt">Yeni Dünya Oluştur</span>';
  add.addEventListener('click', () => {
    if (wLocked) return;
    delArm = null; openWorldCreate();
  });
  gal.appendChild(add);
  wrap.appendChild(gal);
  board.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}
/* 'Dünya Oluştur' artık menü ekranı değil, tam ekran modal olarak açılır: bkz. openWorldCreate() */

/* ============================================================
   KONTROLLER EKRANI
============================================================ */
const CONTROLS = [
  ['W / S', 'Gazı artır / azalt'],
  ['A / D', 'Dümen: sola / sağa'],
  ['Boşluk', 'Gazı sıfırla (dur)'],
  ['F', 'Balık tut / oltayı topla'],
  ['K', 'Haritayı aç / kapat'],
  ['E', 'Limana yanaş (yavaşlayarak yaklaş)'],
  ['Minimap (tıkla)', 'Büyük haritayı aç / kapat'],
  ['Harita: sürükle / tekerlek', 'Gezin / yakınlaştır (çift tık: gemiye dön)'],
  ['Harita: sol tık / sağ tık', 'Rota noktası ekle (çoklu, sırayla) / rotayı temizle'],
  ['Hazine (üstüne git)', 'Kürek ile kaz — hızlıca tıkla'],
  ['C', 'Kamera: dış ↔ gemi köprüsü'],
  ['H', 'Korna'],
  ['M', 'Sesi aç / kapat'],
  ['ESC', 'Duraklat / menü'],
  ['Sol/Sağ tık + sürükle', 'Kamerayı döndür'],
  ['Tekerlek', 'Yakınlaş / uzaklaş'],
  ['Mini oyun', 'Tıkla / basılı tut'],
  ['Hazine kazma', 'Hızlıca tıkla (bar dolar)']
];
// Kontroller listesini verilen gövdeye basar (Ayarlar ekranı kullanır)
function appendControls(body) {
  const head = document.createElement('div'); head.className = 'shop-head';
  head.innerHTML = '<span>⌨️ Kontroller</span>';
  body.appendChild(head);
  CONTROLS.forEach(([k, d]) => {
    const row = document.createElement('div'); row.className = 'ctrl-row';
    row.innerHTML = '<span class="ctrl-key">' + k + '</span><span class="ctrl-desc">' + d + '</span>';
    body.appendChild(row);
  });
}
/* ---- GÖREVLER ---- */
const QUESTS = [
  { id:'q1',  diff:'Kolay', title:'İlk Av',              desc:'3 balık yakala', kind:'fish', need:3, reward:400 },
  { id:'q2',  diff:'Kolay', title:'Işığı Yak',           desc:'Mağazadan Fener satın al', kind:'itemBuy', target:'lantern', need:1, reward:500 },
  { id:'q3',  diff:'Kolay', title:'Taze Hamsi',          desc:'Bir Hamsi yakala', kind:'fishFind', target:'Hamsi', need:1, reward:600 },
  { id:'q4',  diff:'Kolay', title:'Küçük Define',        desc:'2 hazine topla', kind:'treasure', need:2, reward:800 },
  { id:'q5',  diff:'Orta',  title:'İlk Gemin',           desc:'Mağazadan Yelkenli Yat satın al', kind:'shipBuy', shipIdx:1, need:1, reward:2500 },
  { id:'q6',  diff:'Orta',  title:'Sandık Meraklısı',    desc:'3 sandık aç', kind:'chest', need:3, reward:1600 },
  { id:'q7',  diff:'Orta',  title:'Cevherci',            desc:'Demir Cevheri bul (sandık/varil)', kind:'oreFind', target:'Demir Cevheri', need:1, reward:1500 },
  { id:'q8',  diff:'Orta',  title:'Tüccar',              desc:'15 eşya sat', kind:'sold', need:15, reward:2000 },
  { id:'q9',  diff:'Orta',  title:'Balıkçı',             desc:'10 balık yakala', kind:'fish', need:10, reward:2200 },
  { id:'q10', diff:'Zor',   title:'Madenci',             desc:'30 maden çıkar', kind:'ore', need:30, reward:3000 },
  { id:'q11', diff:'Zor',   title:'Altın Dokunuş',       desc:'Mağazadan Altın Kanca satın al', kind:'itemBuy', target:'goldhook', need:1, reward:3500 },
  { id:'q12', diff:'Zor',   title:'Ticaret Gemisi',      desc:'Mağazadan Yük Gemisi satın al', kind:'shipBuy', shipIdx:2, need:1, reward:6000 },
  { id:'q13', diff:'Zor',   title:'Define Avcısı',       desc:'12 hazine topla', kind:'treasure', need:12, reward:5500 },
  { id:'q14', diff:'Zor',   title:'Deniz Kurdu',         desc:'25 balık yakala', kind:'fish', need:25, reward:6000 },
  { id:'q15', diff:'Ekstra Zor', title:'Mavi Ateş',      desc:'Bir Safir bul (sandık/varil)', kind:'oreFind', target:'Safir', need:1, reward:8000 },
  { id:'q16', diff:'Ekstra Zor', title:'Sandık Ustası',  desc:'10 sandık aç', kind:'chest', need:10, reward:9000 },
  { id:'q17', diff:'Ekstra Zor', title:'Okyanus Efsanesi', desc:'120 balık yakala', kind:'fish', need:120, reward:20000 },
  // ---- YENİ GÖREV ZİNCİRİ (korsan yok) ----
  { id:'q18', diff:'Kolay', title:'Ağ At', desc:'5 balık yakala', kind:'fish', need:5, reward:700, xp:40 },
  { id:'q19', diff:'Kolay', title:'Kıyı Kaşifi', desc:'2 bölge keşfet', kind:'explore', need:2, reward:900, xp:50 },
  { id:'q20', diff:'Kolay', title:'İlk Teslimat', desc:'1 kargo paketi teslim et', kind:'deliver', need:1, reward:1000, xp:60 },
  { id:'q21', diff:'Orta', title:'Balıkçı Ustası', desc:'15 balık yakala', kind:'fish', need:15, reward:2600, xp:80 },
  { id:'q22', diff:'Orta', title:'Turnuva Şampiyonu', desc:'Günlük balık turnuvasını kazan', kind:'tourney', need:1, reward:2400, xp:90 },
  { id:'q23', diff:'Orta', title:'Define Sandığı', desc:'5 hazine topla', kind:'treasure', need:5, reward:2200, xp:80 },
  { id:'q24', diff:'Orta', title:'Maden Topla', desc:'5 maden çıkar', kind:'ore', need:5, reward:2000, xp:70 },
  { id:'q25', diff:'Orta', title:'Körfez Kaptanı', desc:'3 bölge keşfet', kind:'explore', need:3, reward:2600, xp:90 },
  { id:'q26', diff:'Orta', title:'Filo Kur', desc:'3 gemiye sahip ol', kind:'shipCount', need:3, reward:3000, xp:100 },
  { id:'q27', diff:'Orta', title:'Kürek Ustası', desc:'2 kürek satın al', kind:'paddle', need:2, reward:2400, xp:80 },
  { id:'q28', diff:'Zor', title:'Pazarlıkçı', desc:'40 eşya sat', kind:'sold', need:40, reward:4200, xp:130 },
  { id:'q29', diff:'Zor', title:'Ticaret Ağı', desc:'10 kargo paketi teslim et', kind:'deliver', need:10, reward:6000, xp:180 },
  { id:'q30', diff:'Zor', title:'Seviye Kaptanı', desc:'5. seviyeye ulaş', kind:'level', need:5, reward:3000, xp:150 },
  { id:'q31', diff:'Zor', title:'Koleksiyoncu', desc:'10 farklı balık türü yakala', kind:'fishSpecies', need:10, reward:5200, xp:150 },
  { id:'q32', diff:'Zor', title:'Hazine Avcısı', desc:'15 hazine topla', kind:'treasure', need:15, reward:6500, xp:170 },
  { id:'q33', diff:'Zor', title:'Maden Kralı', desc:'20 maden çıkar', kind:'ore', need:20, reward:6000, xp:170 },
  { id:'q34', diff:'Zor', title:'Denizci', desc:'4 bölge keşfet', kind:'explore', need:4, reward:5000, xp:150 },
  { id:'q35', diff:'Zor', title:'Kargo Baronu', desc:'25 kargo paketi teslim et', kind:'deliver', need:25, reward:12000, xp:240 },
  { id:'q36', diff:'Zor', title:'Yüzen Servet', desc:'25 balık yakala', kind:'fish', need:25, reward:7000, xp:180 },
  { id:'q37', diff:'Ekstra Zor', title:'Limanlar Fatihi', desc:'Tüm bölgeleri keşfet (4)', kind:'explore', need:4, reward:14000, xp:300 },
  { id:'q38', diff:'Ekstra Zor', title:'Altın Balıkçı', desc:'60 balık yakala', kind:'fish', need:60, reward:15000, xp:320 },
  { id:'q39', diff:'Ekstra Zor', title:'Köpek Balığı Avcısı', desc:'Bir Köpek Balığı yakala', kind:'fishFind', target:'Köpek Balığı', need:1, reward:12000, xp:300 },
  { id:'q40', diff:'Ekstra Zor', title:'Efsane Kaptan', desc:'10. seviyeye ulaş', kind:'level', need:10, reward:20000, xp:400 },
  { id:'q41', diff:'Ekstra Zor', title:'Sandık Kralı', desc:'20 sandık aç', kind:'chest', need:20, reward:18000, xp:350 },
  // ---- EK GÖREV ZİNCİRİ v2 ----
  { id:'q42', diff:'Orta', title:'Kıyı Kuryesi', desc:'3 kargo paketi teslim et', kind:'deliver', need:3, reward:3200, xp:110 },
  { id:'q43', diff:'Orta', title:'Maden Aşığı', desc:'8 maden çıkar', kind:'ore', need:8, reward:3000, xp:100 },
  { id:'q44', diff:'Zor', title:'Derin Sular', desc:'8 farklı balık türü yakala', kind:'fishSpecies', need:8, reward:4800, xp:140 },
  { id:'q45', diff:'Zor', title:'Hazine Peşinde', desc:'8 hazine topla', kind:'treasure', need:8, reward:4200, xp:130 },
  { id:'q46', diff:'Zor', title:'Rüzgâr Ustası', desc:'7. seviyeye ulaş', kind:'level', need:7, reward:5000, xp:160 },
  { id:'q47', diff:'Ekstra Zor', title:'Açık Deniz Kaptanı', desc:'12. seviyeye ulaş', kind:'level', need:12, reward:16000, xp:360 },
  { id:'q48', diff:'Ekstra Zor', title:'Büyük Tüccar', desc:'80 eşya sat', kind:'sold', need:80, reward:14000, xp:320 },
  { id:'q49', diff:'Ekstra Zor', title:'Kürek Koleksiyoncusu', desc:'3 kürek satın al', kind:'paddle', need:3, reward:12000, xp:300 },
  { id:'q50', diff:'Orta', title:'Vinci Kur', desc:'Kargo Vinci satın al', kind:'itemBuy', target:'crane', need:1, reward:2600, xp:90 },
  { id:'q53', diff:'Kolay', title:'Palamut Peşinde', desc:'Bir Palamut yakala', kind:'fishFind', target:'Palamut', need:1, reward:900, xp:50 },
  { id:'q54', diff:'Orta', title:'Lüfer Avı', desc:'Bir Lüfer yakala', kind:'fishFind', target:'Lüfer', need:1, reward:1500, xp:80 },
  { id:'q55', diff:'Zor', title:'Barlam Ustası', desc:'Bir Barlam yakala', kind:'fishFind', target:'Barlam', need:1, reward:3000, xp:120 },
  { id:'q56', diff:'Orta', title:'Yeni Türler', desc:'12 farklı balık türü yakala', kind:'fishSpecies', need:12, reward:5200, xp:150 },
  { id:'q57', diff:'Orta', title:'Kalkan Avı', desc:'Bir Kalkan yakala', kind:'fishFind', target:'Kalkan', need:1, reward:2200, xp:90 },
  { id:'q58', diff:'Zor', title:'Orfoz Ustası', desc:'Bir Orfoz yakala', kind:'fishFind', target:'Orfoz', need:1, reward:4000, xp:140 },
  // ---- UZUN VADE (endgame) ----
  { id:'q60', diff:'Ekstra Zor', title:'Pazar İmparatoru', desc:'120 eşya sat', kind:'sold', need:120, reward:22000, xp:400 },
  { id:'q61', diff:'Ekstra Zor', title:'Okyanus Efsanesi II', desc:'200 balık yakala', kind:'fish', need:200, reward:30000, xp:500 },
  { id:'q62', diff:'Ekstra Zor', title:'Sandık Avcısı', desc:'30 sandık aç', kind:'chest', need:30, reward:26000, xp:450 },
  { id:'q63', diff:'Ekstra Zor', title:'Amiral', desc:'20. seviyeye ulaş', kind:'level', need:20, reward:40000, xp:600 },
  { id:'q64', diff:'Ekstra Zor', title:'Lojistik Devi', desc:'50 kargo paketi teslim et', kind:'deliver', need:50, reward:24000, xp:420 },
  { id:'q65', diff:'Ekstra Zor', title:'Hazine İmparatoru', desc:'30 hazine topla', kind:'treasure', need:30, reward:30000, xp:500 },
  { id:'q68', diff:'Zor', title:'Çarpışmasız', desc:'15 kargo paketi teslim et', kind:'deliver', need:15, reward:8000, xp:200 },
  { id:'q70', diff:'Ekstra Zor', title:'Doğa Bilimci', desc:'15 farklı balık türü yakala', kind:'fishSpecies', need:15, reward:8000, xp:200 },
  { id:'q71', diff:'Ekstra Zor', title:'Sandık Koleksiyoncusu', desc:'40 sandık aç', kind:'chest', need:40, reward:30000, xp:520 },
  { id:'q72', diff:'Ekstra Zor', title:'Efsane Amirali', desc:'25. seviyeye ulaş', kind:'level', need:25, reward:60000, xp:700 }
];
const DIFF_COL = { 'Kolay':'#3ce6b0', 'Orta':'#ffd24a', 'Zor':'#ff8c1a', 'Ekstra Zor':'#ff4d6d' };
const quests = {};   // id -> true (tamamlandı)
let questIdx = 0;    // zincirdeki sıradaki görev indeksi
function renderQuestsLegacy(board) {
  menuSel = null; clearPreview();
  board.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'quests';
  const doneN = QUESTS.filter(q => quests[q.id]).length;
  const head = document.createElement('div'); head.className = 'q-headline';
  head.innerHTML = '<span class="q-h">📋 Görev Tahtası</span><span class="q-hsub">' + doneN + ' / ' + QUESTS.length + ' tamamlandı</span>';
  wrap.appendChild(head);
  const hint = document.createElement('div'); hint.className = 'q-hint';
  hint.textContent = 'Görevini kendin seç: seçtiğin görev ekranın üstündeki görev toast\'ında takip edilir, tamamlanınca ödül ekranı açılır.';
  wrap.appendChild(hint);

  const act = QUESTS.find(q => q.id === activeQuest && !quests[q.id]);
  const box = document.createElement('div'); box.className = 'q-active';
  if (act) {
    const p = questProg(act);
    box.innerHTML = '<div class="qa-top"><span class="qa-tag">🎯 AKTİF GÖREV</span>'
      + '<span class="q-diff" style="background:' + DIFF_COL[act.diff] + '">' + act.diff + '</span></div>'
      + '<div class="qa-title">' + esc(act.title) + '</div>'
      + '<div class="qa-desc">' + esc(act.desc) + '</div>'
      + '<div class="q-barwrap"><div class="q-bar" style="width:' + (p / act.need * 100).toFixed(0) + '%"></div></div>'
      + '<div class="qa-foot"><span>' + p + ' / ' + act.need + '</span><span class="qa-rw">' + fmt(act.reward) + ' ₺</span></div>';
    const drop = document.createElement('button');
    drop.type = 'button'; drop.className = 'qa-drop'; drop.textContent = '✕ Görevi Bırak';
    drop.addEventListener('click', () => {
      activeQuest = null; updateQuestTrack(true); saveGame(); renderQuests(board);
    });
    box.appendChild(drop);
  } else {
    box.innerHTML = '<div class="qa-empty">🎯 Aktif görev yok — aşağıdan bir görev seç.</div>';
  }
  wrap.appendChild(box);

  const grid = document.createElement('div'); grid.className = 'q-grid';
  QUESTS.forEach(q => {
    if (quests[q.id]) return;
    const isAct = activeQuest === q.id;
    const p = isAct ? questProg(q) : 0;                 // seçilmemiş görev 0'dan başlar
    const ready = isAct && p >= q.need;
    const card = document.createElement('div');
    card.className = 'qcard' + (isAct ? ' is-active' : '') + (ready ? ' is-ready' : '');
    card.innerHTML = '<div class="qc-top"><span class="q-diff" style="background:' + DIFF_COL[q.diff] + '">' + q.diff + '</span>'
      + '<span class="qc-rw">' + fmt(q.reward) + ' ₺</span></div>'
      + '<div class="q-title">' + esc(q.title) + '</div>'
      + '<div class="q-desc">' + esc(q.desc) + '</div>'
      + '<div class="q-barwrap"><div class="q-bar" style="width:' + (p / q.need * 100).toFixed(0) + '%"></div></div>';
    const foot = document.createElement('div'); foot.className = 'qc-foot';
    foot.innerHTML = '<span class="q-prog">' + p + ' / ' + q.need + '</span>';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'q-pick';
    btn.textContent = isAct ? '✔ Aktif Görev' : '🎯 Görevi Seç';
    btn.disabled = isAct;
    btn.addEventListener('click', () => { if (!isAct) pickQuest(q.id); });
    foot.appendChild(btn);
    card.appendChild(foot);
    grid.appendChild(card);
  });
  if (!grid.children.length) {
    const e = document.createElement('div'); e.className = 'q-hint';
    e.textContent = '🎉 Tüm görevleri tamamladın!';
    grid.appendChild(e);
  }
  wrap.appendChild(grid);

  const doneArr = QUESTS.filter(q => quests[q.id]);
  if (doneArr.length) {
    const dh = document.createElement('div'); dh.className = 'q-donehead';
    dh.textContent = '🏁 Tamamlananlar (' + doneArr.length + ')';
    wrap.appendChild(dh);
    const dl = document.createElement('div'); dl.className = 'q-donelist';
    doneArr.forEach(q => {
      const r = document.createElement('div'); r.className = 'q-doneitem';
      r.innerHTML = '<span class="q-donecheck">✔</span><span class="q-dtitle">' + esc(q.title) + '</span>'
        + '<span class="q-dreward">+' + fmt(q.reward) + ' ₺</span>';
      dl.appendChild(r);
    });
    wrap.appendChild(dl);
  }
  board.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}
function renderQuests(board) {
  menuSel = null; clearPreview();
  board.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'quests';
  const total = QUESTS.length, doneN = Math.min(questIdx, total);
  const head = document.createElement('div'); head.className = 'q-headline';
  head.innerHTML = '<span class="q-h">📋 Görev Zinciri</span><span class="q-hsub">' + doneN + ' / ' + total + ' tamamlandı</span>';
  wrap.appendChild(head);
  const hint = document.createElement('div'); hint.className = 'q-hint';
  hint.textContent = 'Görevleri sen seçmezsin — oyun sıradaki görevi verir. Görevi alıp tamamla, ödülü kap.';
  wrap.appendChild(hint);
  const q = QUESTS[questIdx];
  const box = document.createElement('div'); box.className = 'q-active';
  if (!q) {
    box.innerHTML = '<div class="qa-empty">🎉 Tüm görevleri tamamladın! Efsane bir kaptansın.</div>';
    wrap.appendChild(box);
  } else {
    const p = questProg(q), doneQ = p >= q.need, active = activeQuest === q.id;
    box.innerHTML = '<div class="qa-top"><span class="qa-tag">🎯 SIRADAKİ GÖREV</span>'
      + '<span class="q-diff" style="background:' + (DIFF_COL[q.diff] || '#3ce6b0') + '">' + q.diff + '</span></div>'
      + '<div class="qa-title">' + esc(q.title) + '</div>'
      + '<div class="qa-desc">' + esc(q.desc) + '</div>'
      + '<div class="q-barwrap"><div class="q-bar" style="width:' + Math.min(100, p / q.need * 100).toFixed(0) + '%"></div></div>'
      + '<div class="qa-foot"><span>' + p + ' / ' + q.need + '</span><span class="qa-rw">' + fmt(q.reward) + ' ₺</span></div>';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'q-pick';
    if (doneQ) { btn.textContent = '🎁 Ödülü Al'; btn.addEventListener('click', () => completeQuest(q)); }
    else if (!active) { btn.textContent = '🎯 Görevi Al'; btn.addEventListener('click', () => { assignQuest(q); renderQuests(board); }); }
    else { btn.textContent = '✔ Devam Ediyor'; btn.disabled = true; }
    box.appendChild(btn);
    wrap.appendChild(box);
    const nq = QUESTS[questIdx + 1];
    if (nq) { const nx = document.createElement('div'); nx.className = 'q-hint'; nx.textContent = '⏭️ Sıradaki: ' + nq.title + ' — ' + nq.desc; wrap.appendChild(nx); }
  }
  board.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}
function invPhoto(type, name, q) {
  // Balık/maden tablosunda bulunamayan bir isim gelirse (eski kayıt vb.) jenerik
  // model kullanılır — daha önce burada `undefined` model kurulmaya çalışılıp
  // "Cannot read properties of undefined (reading 'len')" hatası veriyordu.
  if (type === 'fish' && name === 'Kraken') return getPhoto('fish:Kraken', () => makeKrakenModel());   // Kraken avı kartı
  if (type === 'fish') return getPhoto('fish:' + name, () => buildFishModel(FISH.find(f => f.name === name) || null));
  if (type === 'ore')  return getPhoto('ore:' + name,  () => buildOreModel(ORES.find(o => o.name === name) || null));
  if (type === 'ingot') return getPhoto('ingot:' + name, () => buildIngotModel(INGOT_BY_NAME.get(name) || null));
  if (type === 'barrel') return getPhoto('barrel', () => makeBarrel());
  if (type === 'rod') {
    let ri = 0; for (let i = 0; i < RODS.length; i++) if (RODS[i].name === name) { ri = i; break; }
    return getPhoto('rod' + ri, () => buildRodModel(ri));
  }
  if (type === 'paddle') {
    let pi = 0; for (let i = 0; i < PADDLES.length; i++) if (PADDLES[i].name === name) { pi = i; break; }
    return getPhoto('paddle' + pi, () => buildPaddleModel(pi));
  }
  if (type === 'ship') {                                 // gemi fotoğrafı (isimle eşleşen)
    let si = -1;
    for (let i = 0; i < builders.length; i++) { if (getModel(i) && getModel(i).name === name) { si = i; break; } }
    if (si < 0) si = 0;
    return getPhoto('ship' + si, () => cloneNoLights(getModel(si).group));
  }
  if (type === 'treasure') {                             // özel hazineler: kendi renkli sandığı / gemide gemi fotoğrafı
    if (name === 'Olta Hazinesi')  return getPhoto('treasure_green', () => buildTreasureModel(3, 'green'));
    if (name === 'Kürek Hazinesi') return getPhoto('treasure_red',   () => buildTreasureModel(3, 'red'));
    if (name === 'Gemi Hazinesi') {
      const ri = shipTreasureIconIdx();
      return getPhoto('treasure_ship_' + ri, () => cloneNoLights(getModel(ri).group));
    }
  }
  const qq = clamp(q | 0, 0, 3);
  return getPhoto('chest' + qq, () => buildTreasureModel(qq));   // nadirliğe göre sandık görseli
}
function renderInventory(board) {
  menuSel = null; clearPreview();
  board.innerHTML = '';
  const fishL = inv.filter(x => x.t === 'fish');
  const oreL  = inv.filter(x => x.t === 'ore');
  const ingL  = inv.filter(x => x.t === 'ingot');
  const trL   = inv.filter(x => x.t === 'treasure');
  const barL  = inv.filter(x => x.t === 'barrel');
  const val = fishL.reduce((s, x) => s + (x.value || 0), 0) + oreL.reduce((s, x) => s + (x.value || 0), 0)
    + ingL.reduce((s, x) => s + (x.value || 0), 0);

  const wrap = document.createElement('div'); wrap.className = 'invx';
  const head = document.createElement('div'); head.className = 'invx-head';
  head.innerHTML = '<span class="invx-title">Envanter</span>'
    + '<span class="invx-money">' + fmt(val) + ' ₺ değerinde</span>';
  wrap.appendChild(head);

  // balık / maden / hazine: isim bazlı kartlar + 3D fotoğraf
  const groupSec = (list, kind, icon, label) => {
    const sec = document.createElement('section'); sec.className = 'invx-sec';
    const tot = list.reduce((s, o) => s + (o.value || 0), 0);
    const h = document.createElement('div'); h.className = 'invx-sech';
    h.innerHTML = '<span>' + icon + ' ' + label + '</span><span class="invx-secn">' + list.length + ' adet'
      + (tot ? ' · ' + fmt(tot) + ' ₺' : '') + '</span>';
    sec.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'invx-grid';
    if (!list.length) {
      const e = document.createElement('div'); e.className = 'invx-empty';
      e.textContent = label + ' için henüz bir şey yok.';
      grid.appendChild(e);
    } else {
      const groups = new Map();
      list.forEach(o => {
        const k = o.name + '|' + (o.q || 0);
        const g = groups.get(k) || { name:o.name, q:o.q || 0, n:0, v:0, fresh:(o.t === 'fish' ? o.fresh : undefined) };
        if (o.t === 'fish' && isFinite(o.fresh) && (!isFinite(g.fresh) || +o.fresh < +g.fresh)) g.fresh = o.fresh;
        g.n++; g.v += o.value || 0; groups.set(k, g);
      });
      groups.forEach(g => {
        const card = document.createElement('div'); card.className = 'icard';
        const qq = clamp(g.q, 0, 3);
        const sub = kind === 'fish' ? '🐟 Balık' : kind === 'ore' ? '⛏️ Maden'
          : kind === 'ingot' ? '🔥 Külçe' : kind === 'barrel' ? '🛢️ Varil'
          : (g.name === 'Gemi Hazinesi' ? '🚢 Gemi Hazinesi'
            : g.name === 'Olta Hazinesi' ? '🎣 Olta Hazinesi'
            : g.name === 'Kürek Hazinesi' ? '🏓 Kürek Hazinesi'
            : ('📦 ' + TREASURE_R[qq]));
        const price = (kind === 'treasure' || kind === 'barrel')
          ? (g.v ? '<div class="ic-val">' + fmt(g.v) + ' ₺</div>' : '<div class="ic-val muted">açılmamış</div>')
          : '<div class="ic-val">' + fmt(g.v) + ' ₺</div>';
        // v5: balık tazeliği (taze → iyi → solgun → bayat) kartta görünür
        let frHtml = '';
        if (kind === 'fish') {
          const fm = freshMul({ t: 'fish', fresh: g.fresh });
          const fcls = fm >= 1 ? 'ok' : fm >= 0.9 ? 'mid' : 'bad';
          frHtml = '<div class="ic-fr ' + fcls + '">' + freshLabel({ t: 'fish', fresh: g.fresh }) + '</div>';
        }
        card.innerHTML = '<div class="ic-img"><img src="' + invPhoto(kind, g.name, g.q) + '" alt=""></div>'
          + '<div class="ic-name">' + esc(g.name) + '</div>'
          + '<div class="ic-sub">' + sub + ' · ×' + g.n + '</div>' + frHtml + price;
        card.addEventListener('click', () => {
          if (kind === 'fish') {
            if (g.name === 'Kraken') showPreview(makeKrakenModel());          // Kraken kartı: 3D model
            else { const f = FISH.find(x => x.name === g.name); if (f) showPreview(buildFishModel(f)); }
          }
          else if (kind === 'ore') { const o = ORES.find(x => x.name === g.name); if (o) showPreview(buildOreModel(o)); }
          else if (kind === 'ingot') { const dd = INGOT_BY_NAME.get(g.name); if (dd) showPreview(buildIngotModel(dd)); }
          else if (kind === 'barrel') showPreview(makeBarrel());
          else if (g.name === 'Gemi Hazinesi') { try { showPreview(cloneNoLights(getModel(shipTreasureIconIdx()).group)); } catch (_) {} }
          else if (g.name === 'Olta Hazinesi') showPreview(buildTreasureModel(3, 'green'));
          else if (g.name === 'Kürek Hazinesi') showPreview(buildTreasureModel(3, 'red'));
          else showPreview(buildTreasureModel(g.q));
        });
        if (kind === 'treasure' || kind === 'barrel') {
          const ob = document.createElement('button');
          ob.type = 'button'; ob.className = 'ic-open'; ob.textContent = '🔓 Aç';
          ob.addEventListener('click', ev => {
            ev.stopPropagation();
            const obj = kind === 'barrel'
              ? inv.find(x => x.t === 'barrel')
              : inv.find(x => x.t === 'treasure' && (x.q || 0) === qq && (x.name || 'Hazine Sandığı') === g.name);
            if (obj) startChestCutscene(obj);
          });
          card.appendChild(ob);
        }
        grid.appendChild(card);
      });
    }
    sec.appendChild(grid);
    wrap.appendChild(sec);
  };

  groupSec(fishL, 'fish', '🐟', 'Balıklar');
  groupSec(barL, 'barrel', '🛢️', 'Variller');
  groupSec(trL, 'treasure', '📦', 'Hazineler');

  

  // Birden çok hazine varsa "Tümünü Aç" — tüm sandıkların çevirme sayısı toplanır
  if (trL.length > 1) {
    const act = document.createElement('div'); act.className = 'invx-actions';
    const totalSpins = trL.reduce((s, c) => s + ((c.ship || c.rod || c.paddle) ? 1 : ((c.q || 0) >= 3 ? 3 : clamp(2 + (c.q || 0), 2, 5))), 0);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'invx-openall';
    b.textContent = '🔓 Tümünü Aç (' + trL.length + ' sandık)';
    b.addEventListener('click', () => startChestCutsceneAll());
    act.appendChild(b);
    const n = document.createElement('span'); n.className = 'invx-openall-n';
    n.textContent = 'Toplam ' + totalSpins + ' çevirme';
    act.appendChild(n);
    wrap.appendChild(act);
  }

  // eşyalar (mağazadan alınanlar)
  const ownedItems = ITEMS.filter(it => it.id === 'bait' ? bait > 0 : it.id === 'fanus' ? fanus.owned : !!items[it.id]);
  const itSec = document.createElement('section'); itSec.className = 'invx-sec';
  const ith = document.createElement('div'); ith.className = 'invx-sech';
  ith.innerHTML = '<span>🛍️ Eşyalar</span><span class="invx-secn">' + ownedItems.length + ' adet</span>';
  itSec.appendChild(ith);
  const itGrid = document.createElement('div'); itGrid.className = 'invx-grid';
  if (!ownedItems.length) {
    const e = document.createElement('div'); e.className = 'invx-empty';
    e.textContent = 'Mağazadan eşya al — harita, fener, sonar…';
    itGrid.appendChild(e);
  } else {
    ownedItems.forEach(it => {
      const card = document.createElement('div'); card.className = 'icard';
      const qty = it.id === 'bait' ? ('×' + bait + ' yem')
        : it.id === 'fanus' ? ('fanus: ' + fanus.fish.length + ' balık') : 'elinde';
      card.title = it.desc;
      card.innerHTML = '<div class="ic-img"><span class="ic-emoji">' + (ITEM_ICO[it.id] || '🧰') + '</span></div>'
        + '<div class="ic-name">' + esc(it.name) + '</div>'
        + '<div class="ic-sub">' + qty + '</div>';
      card.addEventListener('click', () => logNote('🛍️ ' + it.name + ' — ' + it.desc));
      itGrid.appendChild(card);
    });
  }
  itSec.appendChild(itGrid);
  wrap.appendChild(itSec);

  groupSec(oreL, 'ore', '⛏️', 'Madenler');
  groupSec(ingL, 'ingot', '🔥', 'Külçeler');

  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = '💰 Balık ve madenleri satmak için bir limana yanaş (E).';
  wrap.appendChild(note);
  board.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}

/* ============================================================
   UI BAĞLANTILARI
============================================================ */
document.querySelectorAll('#wxBtns .btn').forEach(b => b.addEventListener('click', () => setWeather(b.dataset.w)));
$('menuStart').addEventListener('click', () => {
  if (!activeWorld) { toast('🌍 Önce bir dünya oluştur!'); openSub('Dünyalar'); return; }
  startGame();
});
document.querySelectorAll('#menu .menu-btn[data-menu]').forEach(b =>
  b.addEventListener('click', () => logNote('🚧 Bu bölüm yakında!')));
$('btnShop').addEventListener('click', () => $('menu').classList.add('shop'));
$('shopBack').addEventListener('click', () => $('menu').classList.remove('shop'));
// İlk giriş: "Dünya Oluştur" doğrudan dünya oluşturma modalını açar
const _mcw = $('menuCreateWorld');
if (_mcw) _mcw.addEventListener('click', () => openWorldCreate());
/* (bildirim merkezi düğmesi kaldırıldı) */
// Minimap'e tıklayınca da büyük harita açılır/kapanır (harita eşyası gerekir)
$('minimap').addEventListener('click', e => {
  e.stopPropagation();
  if (!started || menuOpen || miniG || digG || cutscene || castG.active) return;
  toggleMap();
});
document.querySelectorAll('#menu .menu-btn[data-shop]').forEach(b =>
  b.addEventListener('click', () => {
    // Ana menüden açılan bölümlerde (Envanter vb.) 'shop' katmanını açma → "Geri" ana menüye dönsün
    if (b.closest('#menuShop')) $('menu').classList.add('shop'); else $('menu').classList.remove('shop');
    openSub(b.dataset.shop);
  }));
$('subBack').addEventListener('click', () => {
  // Ayarlar alt ekranlarında «Geri» ana menüye değil, Ayarlar kategorilerine döner
  if (curSub && curSub.indexOf('Ayarlar: ') === 0) { openSub('Ayarlar'); return; }
  // İşçi alt ekranlarından «Geri» → İşçiler seçim ekranı
  if (curSub === 'Gemi İşçileri' || curSub === 'Külçe İşçileri') { openSub('İşçiler'); return; }
  closeSub();
});
// Buton sesleri: tüm menü/HUD düğmeleri tıklanınca kısa bir arayüz sesi (Buton Sesleri kanalı)
document.addEventListener('click', e => {
  const t = e.target;
  if (t && t.closest && t.closest('button, .ship-card, .icard, .menu-btn')) uiClick();
}, true);
// "Oyunu Kaydet" düğmesi ana menüden çıkarıldı → Ayarlar ekranındaki kaydet düğmesi kullanılır.
const _csDone = $('csDone');
if (_csDone) _csDone.addEventListener('click', closeChestCutscene);
const _csFast = $('csFast');
if (_csFast) _csFast.addEventListener('click', () => { if (cutscene) { cutscene.fast = true; setFastBtn(false); } });
$('prevShip').addEventListener('click', () => cycleOwnedShip(-1));
$('nextShip').addEventListener('click', () => cycleOwnedShip(1));

/* ---- ANA MENÜ KLAVYE GEZİNTİSİ (↑ / ↓ + Enter) ----
   Yalnız ana menü ekranı açıkken çalışır; alt ekranlara/oyuna karışmaz. */
document.addEventListener('keydown', e => {
  if (!menuOpen || started) return;
  const mn = $('menu');
  if (!mn || mn.classList.contains('sub') || mn.classList.contains('shop') || mn.classList.contains('hide')) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  try { if (Prestige.isBusy()) return; } catch (_) {}
  const qd = $('questDone'), wc = $('worldCreate');
  if ((qd && qd.classList.contains('open')) || (wc && wc.classList.contains('open'))) return;
  if (e.code !== 'ArrowDown' && e.code !== 'ArrowUp' && e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
  const items = [...document.querySelectorAll('#menuMain .mm-item')]
    .filter(b => b.offsetParent !== null && !b.disabled);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
    e.preventDefault();
    const next = i < 0 ? (e.code === 'ArrowDown' ? 0 : items.length - 1)
                       : (i + (e.code === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  } else if (i >= 0) {
    e.preventDefault(); items[i].click();
  }
}, true);

/* ============================================================
   MAĞAZA — ALTI EKRAN & GEMİ KARTLARI
============================================================ */
const SHIP_SHOP = [
  // NOT: Gemi fiyatları ikinci kez %40 artırıldı (toplamda ~+%96). 0 = başlangıç gemisi.
  { price: 0,      desc: 'Dengeli ve güçlü klasik kalyon' },
  { price: 4900,   desc: 'Hızlı ve çevik yelkenli yat' },
  { price: 15680,  desc: 'Ağır tonaj, yüksek taşıma' },
  { price: 9800,   desc: 'Kısa ve çok çevik, güçlü motor' },
  { price: 23520,  desc: 'İki tekne, yüksek hız ve denge' },
  { price: 39200,  desc: 'En hızlı ve en şık motor yat' },
  { price: 6272,   desc: 'Ucuz ve dayanıklı balıkçı teknesi' },
  { price: 18620,  desc: 'İki katlı yolcu vapuru, çok sağlam' },
  { price: 29400,  desc: 'Çok hızlı yarış teknesi, ince gövde' },
  { price: 58800,  desc: 'Üç direkli ağır firkateyn, yelkenli' },
  // ---- YENİ GEMİLER ----
  { price: 35280,  desc: 'Hızlı askeri hücumbot — baş topu ve radar' },
  { price: 50960,  desc: 'Çift gövdeli sürat katamaranı, çok hızlı' },
  { price: 43120,  desc: 'Dev konteyner gemisi, yüksek taşıma' },
  { price: 78400,  desc: 'Petrol tankeri — en yüksek dayanıklılık' },
  { price: 31360,  desc: 'Yolcu feribotu — geniş salon, çift rampa' },
  { price: 21560,  desc: 'Trol teknesi — dayanıklı balıkçı gemisi' },
  { price: 17640,  desc: 'Klasik ahşap gulet, zarif yelkenli' },
  { price: 66640,  desc: 'Üç gövdeli yarış trimaranı, çok hızlı' },
  { price: 117600, desc: 'Zırhlı savaş firkateyni — toplar ve füze rampaları' },
  { price: 166600, desc: 'Üç katlı lüks mega yat — havuzlu güverte' },
  // ---- EK GEMİLER (speed + lüks flagship) ----
  { price: 38900,  desc: 'Jet sürat — keskin gövde, yüksek hız' },
  { price: 61000,  desc: 'Fırtına katamaranı — çift gövde, çok hızlı' },
  { price: 300000, flagship: true, desc: '👑 Kraliyet İncisi — her şeyin en iyisi, amiral gemisi' }
];

/* ---- GEMİ FİYATLANDIRMA (özelliklere göre +%20) ----
   Fiyat = özellik puanı × K × 2.16 (kademeli +%80). K, flagship (Kraliyet İncisi) 300.000 ₺
   olacak şekilde kalibre edilir; flagship +%80 kademesinden muaftır, başlangıç gemisi 0. */
function shipPriceScore(m) {
  const L = m.L || 12, B = m.B || 4;
  const size = Math.max(4, L * B) / 10;
  const speedK = (m.maxSpeed || 10) * 1.944;
  const hull = m.hullBase || 100;
  const cargo = clamp(Math.round(L * B * 0.055), 2, 38);
  const turn = (m.turn || 0.5) * 57.2958;
  const accel = (m.maxSpeed || 10) * 0.35 * (m.accel || 1);
  return size * (1 + speedK / 30) * (1 + hull / 120) * (1 + cargo / 10) * (1 + turn / 90) * (1 + accel / 16);
}
let _shipPriceK = 0;
function _shipPriceScale() {
  if (_shipPriceK) return _shipPriceK;
  let flagI = SHIP_SHOP.findIndex(s => s && s.flagship);
  if (flagI < 0) flagI = builders.length - 1;
  const sc = shipPriceScore(getModel(flagI)) || 1;
  _shipPriceK = 300000 / Math.max(1e-3, sc);
  return _shipPriceK;
}
function shipPrice(i) {
  const s = SHIP_SHOP[i];
  if (!s) return 0;
  if (i === 0) return 0;                         // başlangıç gemisi ücretsiz
  if (s.flagship) return 300000;                 // Kraliyet İncisi: sabit 300.000 ₺
  if (typeof s._price === 'number') return s._price;
  const score = shipPriceScore(getModel(i));
  let p = Math.round(score * _shipPriceScale() * 2.16 / 100) * 100;   // kademeli +%80
  p = Math.max(1000, Math.min(299000, p));       // flagship'ten pahalı olmasın
  s._price = p;
  return p;
}

/* Gemi mağazası kategorileri — her bölümde gemiler UCUZDAN PAHALIYA sıralanır. */
const SHIP_CATS = [
  { id:'speed',     ico:'⚡', title:'Hız Tekneleri' },
  { id:'sail',      ico:'⛵', title:'Yelkenli Gemiler' },
  { id:'cargo',     ico:'📦', title:'Kargo Tekneleri' },
  { id:'passenger', ico:'🛳️', title:'Yolcu Gemileri' },
  { id:'fishing',   ico:'🎣', title:'Balıkçı Tekneleri' },
  { id:'luxury',    ico:'🛥️', title:'Lüks Yatlar' },
  { id:'war',       ico:'⚔️', title:'Savaş Gemileri' }
];
// builders indeksine göre kategori (sırası builders ile birebir aynı tutulmalı).
const SHIP_CAT = [
  'sail','sail','cargo','cargo','sail','luxury','fishing','passenger','speed','sail',
  'war','speed','cargo','cargo','passenger','fishing','sail','sail','war','luxury',
  // yeni gemiler (speed + lüks flagship)
  'speed','speed','luxury'
];

// ---- KART FOTOĞRAFLARI: tercihen hazır PNG, yoksa çalışma anında offscreen render ----
// PNG'ler `tools/generate-photos.mjs` ile üretilir ve `assets/photos/manifest.json`e yazılır.
const photoCache = {};
let photoManifest = {}, photoManifestReady = false, photoManifestPromise = null;
try {
  photoManifestPromise = fetch('assets/photos/manifest.json')
    .then(r => (r && r.ok ? r.json() : null))
    .then(m => { if (m && typeof m === 'object') photoManifest = m; })
    .catch(() => {})
    .finally(() => { photoManifestReady = true; });
} catch (e) { photoManifestReady = true; }
// Gemi görselleri YALNIZCA güncel sürümle üretilmiş manifest'ten kullanılır;
// eski (yanlış) gemi PNG'si gösterilmez → çalışma anında modelden render edilir.
// v3: `ship<i>` = YENİ GLB filo PNG'si, `shipLegacy<i>` = eski prosedürel filo PNG'si.
const FLEET_PHOTO_VER = 3;
function photoSrc(key) {
  const p = photoManifest[key];
  const sm = /^ship(\d+)$/.exec(key);
  if (sm) {
    if (photoManifest.__fleet !== FLEET_PHOTO_VER) return null;
    // Eski prosedürel model modu → prosedürel filo PNG'si (yoksa anlık render).
    if (typeof ShipModels !== 'undefined' && !ShipModels.useNew()) {
      return photoManifest['shipLegacy' + sm[1]] || null;
    }
    return p || null;        // yeni GLB filo modu → GLB'den üretilmiş hazır PNG
  }
  return p;
}
// Çalışma anında offscreen WebGL render (PNG yoksa yedek yol)
function renderPhotoRT(buildFn) {
  const w = 340, h = 200;
  const rt = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
  rt.setPixelRatio(2); rt.setSize(w, h);
  rt.toneMapping = THREE.ACESFilmicToneMapping; rt.toneMappingExposure = 1.05;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xdfeaff, 0x2a3c4c, 2.0));
  const sun = new THREE.DirectionalLight(0xfff0d0, 2.6); sun.position.set(6, 9, 4); sc.add(sun);
  const cam = new THREE.PerspectiveCamera(40, w / h, 0.01, 800);
  const obj = buildFn();
  let box = visibleBox(obj);
  if (box.isEmpty()) box = new THREE.Box3().setFromObject(obj);
  const ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  obj.position.sub(ctr); sc.add(obj);
  const d = Math.max(size.x, size.y, size.z) * 1.55;
  cam.position.set(d * 0.8, d * 0.42, d * 0.72); cam.lookAt(0, 0, 0);
  rt.render(sc, cam);
  const url = rt.domElement.toDataURL();
  rt.dispose(); rt.forceContextLoss();
  return url;
}
// Kart görseli üretilemezse (bilinmeyen tür vb.) kullanılan şeffaf "?" görseli
const PHOTO_PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="170" height="100">'
  + '<text x="85" y="64" font-size="46" text-anchor="middle" opacity="0.35">❔</text></svg>');
function getPhoto(key, buildFn) {
  if (photoCache[key]) return photoCache[key];
  const png = photoSrc(key);                       // hazır PNG varsa onu kullan (render yok)
  if (png) { photoCache[key] = png; return png; }
  let url = null;
  try { url = renderPhotoRT(buildFn); }            // yoksa çalışma anında üret (yedek)
  catch (e) { console.warn('Kart görseli üretilemedi:', key, e); }
  photoCache[key] = url || PHOTO_PLACEHOLDER;      // üretilemezse kart boş kalmasın
  return photoCache[key];
}
// PNG üretici betiği (`tools/generate-photos.mjs`) bu fonksiyonu çağırır: tüm kart
// görsellerini çalışma anında render edip dataURL olarak döndürür.
window.__exportCardPhotos = (opts = {}) => {
  const out = {};
  /* Gemi fotoğrafları: aktif grafik modelinden (GLB ya da prosedürel) render edilir.
     opts.prefix  → anahtar ön eki (varsayılan 'ship'; eski filo için 'shipLegacy')
     opts.shipsOnly → yalnız gemi fotoğrafları (diğer kart aileleri atlanır) */
  const prefix = typeof opts.prefix === 'string' ? opts.prefix : 'ship';
  builders.forEach((_, i) => { out[prefix + i] = renderPhotoRT(() => cloneNoLights(getModel(i).group)); });
  if (opts.shipsOnly) return out;
  RODS.forEach((_, i) => { out['rod' + i] = renderPhotoRT(() => buildRodModel(i)); });
  PADDLES.forEach((_, i) => { out['paddle' + i] = renderPhotoRT(() => buildPaddleModel(i)); });
  Object.keys(UPGRADES).forEach(k => { out['upg' + k] = renderPhotoRT(() => buildUpgModel(k)); });
  ITEMS.forEach(it => { out['item' + it.id] = renderPhotoRT(() => buildItemModel(it.id)); });
  WORKER_TIERS.forEach(t => { out['captain' + t.tier] = renderPhotoRT(() => buildCaptainModel(t.tier)); });
  SPRAYERS.forEach((_, i) => { out['sprayer' + i] = renderPhotoRT(() => buildSprayerModel(i)); });                 // fısfıslar
  INGOT_TIERS.forEach(t => { out['ingotworker' + t.tier] = renderPhotoRT(() => buildIngotWorkerModel(t.tier)); }); // külçe işçileri
  FURNACES.forEach((_, i) => { out['furnace' + i] = renderPhotoRT(() => buildFurnaceModel(i)); });                 // fırınlar
  for (const f of FISH) out['fish:' + f.name] = renderPhotoRT(() => buildFishModel(f));
  for (const o of ORES) out['ore:' + o.name] = renderPhotoRT(() => buildOreModel(o));
  for (let q = 0; q < 4; q++) out['chest' + q] = renderPhotoRT(() => buildTreasureModel(q));
  out['barrel'] = renderPhotoRT(() => makeBarrel());
  return out;
};
function getShipPhotos() {
  return builders.map((_, i) => getPhoto('ship' + i, () => cloneNoLights(getModel(i).group)));
}
// gemi klonlarında point light'lar olmasın (sahne ışık sayısı sabit kalsın)
function cloneNoLights(src) {
  const c = src.clone(true);
  const lights = [];
  c.traverse(o => { if (o.isLight) lights.push(o); });
  lights.forEach(l => { if (l.parent) l.parent.remove(l); });
  // Fotoğraf / mağaza önizleme klonlarında model detayları HER ZAMAN görünür olsun
  // (kalite ayarı "düşük" olsa bile kart görselleri eksik görünmesin).
  c.traverse(o => { if (o.name === 'Denizcilik detayları' || o.name === 'Fleet static') o.visible = true; });
  return c;
}

/* ---- ÖNİZLEME 3D (AYRI SAHNE — haritadan bağımsız, her zaman ışıklı "stüdyo") ----
   Bu sahne ana deniz sahnesinden tamamen ayrıdır: modeller suya/karanlığa girmez,
   gece-gündüz fark etmeksizin sabit ve parlak ışıklarla gösterilir.            */
const previewScene = new THREE.Scene();
const previewCam = new THREE.PerspectiveCamera(45, innerWidth/innerHeight, 0.01, 500);
// stüdyo arka planı: kameranin önüne yapışan, SOL kenarı yumuşakça şeffaflaşan bir düzlem.
// Menüdeki deniz ile önizleme alanı arasında keskin çizgi yerine yumuşak geçiş sağlar.
previewScene.add(previewCam);   // kamera sahneye eklenir ki alt nesnesi (arka plan) çizilsin
const previewBg = (() => {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const cc = cv.getContext('2d');
  // YATAY geçiş: sağda az turuncu -> sola doğru siyah -> (fade ile) şeffaf
  const gr = cc.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0.00, '#070708');
  gr.addColorStop(0.55, '#08080a');
  gr.addColorStop(0.78, '#150d09');
  gr.addColorStop(0.90, '#3a1c0b');
  gr.addColorStop(0.965, '#8a3c14');
  gr.addColorStop(1.00, '#cf6420');
  cc.fillStyle = gr; cc.fillRect(0, 0, 256, 256);
  // sağ kenarı saran sıcak turuncu glow (model sağda)
  const glow = cc.createRadialGradient(238, 130, 4, 238, 130, 168);
  glow.addColorStop(0.00, 'rgba(255,132,52,0.42)');
  glow.addColorStop(0.55, 'rgba(255,104,32,0.14)');
  glow.addColorStop(1.00, 'rgba(255,90,20,0)');
  cc.fillStyle = glow; cc.fillRect(0, 0, 256, 256);
  const fade = cc.createLinearGradient(0, 0, 256, 0);
  fade.addColorStop(0.00, 'rgba(0,0,0,0)');
  fade.addColorStop(0.10, 'rgba(0,0,0,0.16)');
  fade.addColorStop(0.28, 'rgba(0,0,0,0.6)');
  fade.addColorStop(0.52, 'rgba(0,0,0,1)');
  fade.addColorStop(1.00, 'rgba(0,0,0,1)');
  cc.globalCompositeOperation = 'destination-in';
  cc.fillStyle = fade; cc.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({ map:tex, transparent:true, depthTest:true, depthWrite:false, fog:false, toneMapped:false }));
  bg.renderOrder = -1; bg.frustumCulled = false;
  previewCam.add(bg);
  return bg;
})();
const studioPreviewTex = previewBg.material.map;
// Tersane arka planı: endüstriyel hangar, çelik kirişler, vinç ve sarı-siyah zemin şeritleri
const yardPreviewTex = (() => {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  const cc = cv.getContext('2d');
  const gr = cc.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#26313d'); gr.addColorStop(0.45, '#1a232d'); gr.addColorStop(1, '#0a1017');
  cc.fillStyle = gr; cc.fillRect(0, 0, 512, 512);
  // arka duvar panelleri
  for (let i = 0; i < 7; i++) {
    const x = i * 74 + 8;
    cc.fillStyle = 'rgba(120,140,160,.07)'; cc.fillRect(x, 0, 66, 512);
    cc.fillStyle = 'rgba(0,0,0,.18)'; cc.fillRect(x + 64, 0, 4, 512);
  }
  // dikey çelik kolonlar
  [40, 150, 300, 410, 480].forEach(x => {
    cc.fillStyle = 'rgba(70,84,98,.55)'; cc.fillRect(x, 0, 22, 512);
    cc.fillStyle = 'rgba(190,210,230,.14)'; cc.fillRect(x, 0, 4, 512);
    cc.fillStyle = 'rgba(20,26,32,.5)'; cc.fillRect(x + 18, 0, 5, 512);
  });
  // çapraz makas kirişler
  cc.strokeStyle = 'rgba(120,140,160,.18)'; cc.lineWidth = 6;
  for (let y = 40; y < 300; y += 86) {
    cc.beginPath(); cc.moveTo(0, y); cc.lineTo(512, y + 60); cc.stroke();
    cc.beginPath(); cc.moveTo(512, y); cc.lineTo(0, y + 60); cc.stroke();
  }
  // tavan vinç yolu
  cc.fillStyle = 'rgba(60,74,88,.65)'; cc.fillRect(0, 26, 512, 14);
  cc.fillStyle = 'rgba(255,190,60,.16)'; cc.fillRect(0, 40, 512, 3);
  // vinç kancası ve halat
  cc.strokeStyle = 'rgba(30,38,46,.85)'; cc.lineWidth = 3;
  cc.beginPath(); cc.moveTo(410, 40); cc.lineTo(410, 220); cc.stroke();
  cc.beginPath(); cc.arc(410, 234, 14, 0, Math.PI * 1.6); cc.stroke();
  cc.fillStyle = 'rgba(255,190,60,.5)'; cc.fillRect(398, 218, 24, 8);
  // asılı zincir
  cc.strokeStyle = 'rgba(150,165,180,.35)'; cc.lineWidth = 2;
  cc.beginPath(); cc.moveTo(150, 84); cc.lineTo(150, 190); cc.stroke();
  cc.beginPath(); cc.arc(150, 198, 9, 0, Math.PI * 2); cc.stroke();
  // sıcak çalışma lambaları
  [[90, 110, 'rgba(255,170,60,.30)'], [330, 80, 'rgba(120,190,255,.22)'], [200, 140, 'rgba(255,140,50,.18)']].forEach(([x, y, col]) => {
    const rad = cc.createRadialGradient(x, y, 4, x, y, 120);
    rad.addColorStop(0, col); rad.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = rad; cc.fillRect(x - 120, y - 120, 240, 240);
  });
  // zemin + sarı-siyah şerit
  cc.fillStyle = 'rgba(10,14,20,.75)'; cc.fillRect(0, 400, 512, 112);
  cc.fillStyle = 'rgba(255,190,40,.5)';
  for (let x = -40; x < 560; x += 56) {
    cc.save(); cc.translate(x, 400); cc.rotate(-0.35); cc.fillRect(0, 0, 28, 18); cc.restore();
  }
  // sol kenar yumuşak geçiş (menü paneliyle kaynaşsın)
  const fade = cc.createLinearGradient(0, 0, 512, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.10, 'rgba(0,0,0,0.16)');
  fade.addColorStop(0.28, 'rgba(0,0,0,0.6)');
  fade.addColorStop(0.52, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  cc.globalCompositeOperation = 'destination-in';
  cc.fillStyle = fade; cc.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();
// Liman arka planı: alacakaranlık liman — gökyüzü, uzak vinç siluetleri, deniz ve sıcak ışıklar
const harborPreviewTex = (() => {
  const W = 1024, H = 576, HZ = Math.round(H * 0.56);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const sky = c.createLinearGradient(0, 0, 0, HZ);
  sky.addColorStop(0, '#050f1b'); sky.addColorStop(0.5, '#0d2a42');
  sky.addColorStop(0.82, '#1e5a78'); sky.addColorStop(1, '#2d7c95');
  c.fillStyle = sky; c.fillRect(0, 0, W, HZ);
  const glow = c.createRadialGradient(W * 0.7, HZ * 0.97, 6, W * 0.7, HZ * 0.97, W * 0.55);
  glow.addColorStop(0, 'rgba(255,196,130,.40)'); glow.addColorStop(0.45, 'rgba(255,150,90,.12)');
  glow.addColorStop(1, 'rgba(255,150,90,0)');
  c.fillStyle = glow; c.fillRect(0, 0, W, HZ + 30);
  for (let i = 0; i < 110; i++) {
    const x = Math.random() * W, y = Math.random() * HZ * 0.72;
    c.fillStyle = 'rgba(214,238,255,' + (0.05 + Math.random() * 0.24).toFixed(2) + ')';
    const s = Math.random() < 0.88 ? 1.2 : 2;
    c.fillRect(x, y, s, s);
  }
  c.fillStyle = 'rgba(6,16,26,.82)';
  [[30,150,26],[70,96,34],[120,170,22],[300,120,40],[352,180,26],[700,140,30],[750,90,42],[820,160,24],[900,120,34]]
    .forEach(([x, hh, w]) => c.fillRect(x, HZ - hh, w, hh));
  c.strokeStyle = 'rgba(5,13,22,.9)'; c.lineWidth = 5;
  [[180,120],[470,150],[640,110],[950,135]].forEach(([x, hh]) => {
    c.beginPath(); c.moveTo(x, HZ); c.lineTo(x, HZ - hh); c.stroke();
    c.beginPath(); c.moveTo(x - 46, HZ - hh + 16); c.lineTo(x + 60, HZ - hh + 16); c.stroke();
    c.beginPath(); c.moveTo(x + 34, HZ - hh + 16); c.lineTo(x + 34, HZ - hh + 52); c.stroke();
  });
  const sea = c.createLinearGradient(0, HZ, 0, H);
  sea.addColorStop(0, '#123a52'); sea.addColorStop(0.35, '#0a2439'); sea.addColorStop(1, '#040f1a');
  c.fillStyle = sea; c.fillRect(0, HZ, W, H - HZ);
  const path = c.createLinearGradient(0, HZ, 0, H);
  path.addColorStop(0, 'rgba(255,190,120,.22)'); path.addColorStop(1, 'rgba(255,190,120,0)');
  c.fillStyle = path; c.fillRect(W * 0.55, HZ, W * 0.3, H - HZ);
  for (let i = 0; i < 46; i++) {
    const t = i / 46, y = HZ + 6 + (H - HZ) * t * t;
    const w = 40 + Math.random() * 150, x = Math.random() * (W - w);
    c.fillStyle = 'rgba(150,205,235,' + (0.05 + 0.16 * (1 - t)).toFixed(2) + ')';
    c.fillRect(x, y, w, 1.4);
  }
  const foot = c.createLinearGradient(0, H * 0.72, 0, H);
  foot.addColorStop(0, 'rgba(2,7,13,0)'); foot.addColorStop(1, 'rgba(2,7,13,.92)');
  c.fillStyle = foot; c.fillRect(0, H * 0.72, W, H * 0.28);
  const vig = c.createRadialGradient(W / 2, H * 0.48, H * 0.2, W / 2, H * 0.48, H * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.55)');
  c.fillStyle = vig; c.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();
function setPreviewBg(kind) {
  previewBg.material.map = kind === 'yard' ? yardPreviewTex : kind === 'harbor' ? harborPreviewTex : studioPreviewTex;
  previewBg.material.needsUpdate = true;
  previewBg.userData.kind = kind;
}
previewScene.add(new THREE.HemisphereLight(0xf2f7ff, 0x2c3a48, 2.0));
previewScene.add(new THREE.AmbientLight(0xffffff, 0.95));
// Önizleme ışıkları: ana + dolgu + kenar + arka
for (const [c, i, x, y, z] of [[0xffffff,2.8,5,8,4],[0x9ac8ff,1.5,-5,2,-5],[0xffe0b0,1.8,-3,4,-6],[0xdce9ff,1.2,3,-2,-7]]) {
  const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); previewScene.add(l);
}
const previewGroup = new THREE.Group(); previewGroup.visible = false; previewScene.add(previewGroup);
let previewObj = null, previewSpin = null, menuSel = null, curSub = null, previewFit = null;
/* ---- LİMAN 3D VİTRİNİ: elle döndürme / yakınlaştırma ---- */
let previewIn = 1, previewFitK = 1;
let previewExiting = false, previewExitT = 0;
const previewDrag = { rotX: 0.06, rotY: 0.55, zoom: 1, dragging: false, lastX: 0, lastY: 0, lastAct: 0, vx: 0, vy: 0 };
function previewDragReset() {
  previewDrag.rotX = 0.06; previewDrag.rotY = 0.55; previewDrag.zoom = 1;
  previewDrag.dragging = false; previewDrag.vx = 0; previewDrag.vy = 0;
  previewDrag.lastAct = (typeof performance !== 'undefined' ? performance.now() : Date.now());
}
/* Modelin en alt noktalarının yatay ortalaması = "yer temas noktası".
   Eğik duran oltalar/kürekler bbox merkezine göre ortalanınca dairenin dışında kalıyordu. */
function contactPoint(obj, box) {
  const minY = box.min.y, band = Math.max(0.015, (box.max.y - minY) * 0.12);
  let sx = 0, sz = 0, n = 0;
  const v = new THREE.Vector3();
  obj.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    const p = o.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(p.count / 700));    // örnekleme: mesh başına en fazla ~700 nokta
    for (let i = 0; i < p.count; i += stride) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (v.y <= minY + band) { sx += v.x; sz += v.z; n++; }
    }
  });
  if (!n) return { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 };
  return { x: sx / n, z: sz / n };
}
/* Yalnız GÖRÜNÜR mesh'lerin sınır kutusu (gizli prosedürel gövde kadrajı bozmasın). */
function visibleBox(root) {
  const b = new THREE.Box3();
  if (!root) return b;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    let v = o; while (v && v !== root) { if (v.visible === false) return; v = v.parent; }
    if (o.visible === false) return;
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingBox) return;
    b.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  return b;
}
function showPreview(obj) {
  _clearPreviewNow(); previewExiting = false;
  obj.updateWorldMatrix(true, true);
  let box = visibleBox(obj);
  if (box.isEmpty()) box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  // Dikeyde bbox merkezi, yatayda taban temas noktası → model dairenin tam ortasında durur
  const big = Math.max(size.x, size.y, size.z) > 6;      // gemiler: bbox merkeziyle tam ortala
  const cc = big ? { x: ctr.x, z: ctr.z } : contactPoint(obj, box);
  obj.position.x -= cc.x; obj.position.z -= cc.z; obj.position.y -= ctr.y;
  // Dönme/ölçekleme sarıcı grup üzerinden yapılır → model kendi ekseninde değil,
  // DÜNYA ekseninde (dairenin tam ortasında) döner.
  const spin = new THREE.Group(); spin.add(obj); previewGroup.add(spin);
  // modelin altına zemin — modele göre küçük ve tam ortalanmış
  const mx = Math.max(size.x, size.z), m = Math.max(size.x, size.y, size.z);
  const pr = clamp(Math.max(mx * 0.62, m * 0.30), 0.22, 6.5);
  const plat = new THREE.Mesh(new THREE.CircleGeometry(pr, 48),
    new THREE.MeshStandardMaterial({ color: 0x0e1c29, roughness: 0.55, metalness: 0.15 }));
  plat.rotation.x = -Math.PI/2; plat.position.set(0, -size.y/2 - 0.02, 0); previewGroup.add(plat);
  const ring = new THREE.Mesh(new THREE.RingGeometry(pr * 0.97, pr, 48),
    new THREE.MeshBasicMaterial({ color: 0x2f7fc0, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI/2; ring.position.set(0, -size.y/2 - 0.01, 0); previewGroup.add(ring);
  previewGroup.visible = true;
  previewObj = obj; previewSpin = spin;
  // Kamera mesafesi: küçük parçalar ekranı doldurmasın → ölçek normalize edilir
  previewFit = { d: clamp(m * 1.85, 1.1, 28) };
  previewIn = 0;                                   // yumuşak fade-in (ani model değişimi olmaz)
  if (harborOpen) previewDragReset();
}
function _clearPreviewNow() {
  while (previewGroup.children.length) previewGroup.remove(previewGroup.children[0]);
  previewGroup.visible = false; previewObj = null; previewSpin = null; previewFit = null;
  if (typeof hideShipStats === 'function') hideShipStats();
}
function clearPreview() {
  // Görünür bir model varsa önce yumuşak kapanış animasyonu başlat (sonra temizlenir)
  if (previewGroup.visible && previewObj && menuOpen && !harborOpen) {
    previewExiting = true; previewExitT = 0;
    if (typeof hideShipStats === 'function') hideShipStats();
    return;
  }
  previewExiting = false;
  _clearPreviewNow();
}

/* ---- öğe modelleri ---- */
/* Deniz canlısı avı: önizleme/envanterde canlının kendi 3D modeli kullanılır. */
function buildSeaModel(kind) {
  if (kind === 'turtle') return makeTurtle();
  if (kind === 'ray') return makeRay();
  return makeDolphin();
}
/* Köpek balığı modeli — köpek balığı mücadelesinin (startSharkGame) ödülü.
   Envanter kartı görseli, balık defteri ve 3D önizlemede kullanılır.
   Torpido gövde + basık baş, büyük üçgen sırt yüzgeci, çatal kuyruk,
   geriye süpürülmüş göğüs yüzgeçleri, 4 solungaç yarığı ve dişli ağız. */
function makeSharkModel(f) {
  const L = (f && f.len) || 3.0;
  const col = new THREE.Color((f && f.col) || 0x54636e);
  const g = new THREE.Group();
  const skin = withTexture(new THREE.MeshStandardMaterial({ color: col.getHex(), roughness:0.34, metalness:0.40,
    emissive: col.clone().multiplyScalar(0.12) }), 'scale', 3, 2);
  const bellyMat = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color(0xffffff), 0.74), roughness:0.55, metalness:0.06 });
  const finMat = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color(0x0a0f14), 0.32), roughness:0.46, metalness:0.24, side:THREE.DoubleSide });
  // gövde (torpido) + beyaz karın
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 26, 20), skin);
  body.scale.set(0.32*L, 0.40*L, 1.00*L); g.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 22, 16), bellyMat);
  belly.scale.set(0.26*L, 0.26*L, 0.92*L); belly.position.set(0, -0.09*L, 0.02*L); g.add(belly);
  // baş + basık burun
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 22, 16), skin);
  head.scale.set(0.24*L, 0.34*L, 0.56*L); head.position.set(0, -0.01*L, 0.40*L); g.add(head);
  const snoutG = new THREE.ConeGeometry(0.09*L, 0.30*L, 12);
  snoutG.rotateX(Math.PI/2); snoutG.scale(1, 0.62, 1);
  const snout = new THREE.Mesh(snoutG, skin);
  snout.position.set(0, -0.02*L, 0.80*L); g.add(snout);
  // kuyruk sapı + çatal kuyruk (üst lop büyük → köpek balığına özgü heteroserkal kuyruk)
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.09*L, 0.13*L, 0.34*L, 12), skin);
  ped.rotation.x = Math.PI/2; ped.position.set(0, -0.01*L, -0.52*L); g.add(ped);
  const tailG = new THREE.ConeGeometry(0.22*L, 0.56*L, 3);
  tailG.rotateX(-0.50); tailG.scale(0.10, 1, 0.80);
  const tail = new THREE.Mesh(tailG, finMat); tail.position.set(0, 0.24*L, -0.66*L); g.add(tail);
  const tailG2 = new THREE.ConeGeometry(0.14*L, 0.36*L, 3);
  tailG2.rotateZ(Math.PI); tailG2.rotateX(0.45); tailG2.scale(0.10, 1, 0.80);
  const tail2 = new THREE.Mesh(tailG2, finMat); tail2.position.set(0, -0.14*L, -0.62*L); g.add(tail2);
  // sırt yüzgeci (büyük üçgen) + ikinci sırt yüzgeci
  const dorsG = new THREE.ConeGeometry(0.24*L, 0.48*L, 3);
  dorsG.rotateX(-0.14); dorsG.scale(0.10, 1, 0.80);
  const dors = new THREE.Mesh(dorsG, finMat); dors.position.set(0, 0.18*L, -0.02*L); g.add(dors);
  const dors2G = new THREE.ConeGeometry(0.11*L, 0.20*L, 3);
  dors2G.rotateX(-0.18); dors2G.scale(0.10, 1, 0.75);
  const dors2 = new THREE.Mesh(dors2G, finMat); dors2.position.set(0, 0.12*L, -0.44*L); g.add(dors2);
  // anal yüzgeç
  const analG = new THREE.ConeGeometry(0.10*L, 0.19*L, 3);
  analG.rotateZ(Math.PI); analG.rotateX(0.22); analG.scale(0.10, 1, 0.75);
  const anal = new THREE.Mesh(analG, finMat); anal.position.set(0, -0.15*L, -0.46*L); g.add(anal);
  // göğüs yüzgeçleri: dışa ve geriye doğru uzanır, hafif aşağı
  [-1, 1].forEach(s => {
    const fg = new THREE.ConeGeometry(0.13*L, 0.48*L, 3);
    fg.rotateZ(-s * (Math.PI/2 + 0.26));      // dışa + hafif aşağı
    fg.rotateY(s * 0.34);                     // geriye süpür
    fg.scale(1, 0.12, 1);                     // yatay fin → ince
    const fin = new THREE.Mesh(fg, finMat);
    fin.position.set(s*0.10*L, -0.10*L, 0.24*L); g.add(fin);
  });
  // solungaç yarıkları (her yanda 4 tane)
  const dark = M(0x0b0e12, 0.3);
  [-1, 1].forEach(s => {
    for (let i = 0; i < 4; i++) {
      const gl = new THREE.Mesh(new THREE.TorusGeometry(0.105*L - i*0.012*L, 0.0065*L, 5, 14, Math.PI*0.85), dark);
      gl.position.set(s*0.115*L, 0.005*L, 0.34*L - i*0.09*L);
      gl.rotation.y = s*Math.PI/2; gl.rotation.z = s*Math.PI*0.08; g.add(gl);
    }
  });
  // ağız + dişler
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.072*L, 0.015*L, 6, 16, Math.PI), dark);
  mouth.position.set(0, -0.055*L, 0.78*L); mouth.rotation.x = Math.PI/2; g.add(mouth);
  const toothMat = M(0xf4f8fb, 0.25);
  for (let i = 0; i < 7; i++) {
    const a = -0.75 + i*0.25;
    const tg = new THREE.ConeGeometry(0.016*L, 0.05*L, 5); tg.rotateZ(Math.PI);
    const t = new THREE.Mesh(tg, toothMat);
    t.position.set(Math.sin(a)*0.072*L, -0.070*L, 0.78*L + Math.cos(a)*0.072*L); g.add(t);
  }
  // gözler
  const eyeW = M(0xf8fafc, 0.2), eyeB = M(0x0b0e12, 0.25);
  [-1, 1].forEach(s => {
    g.add(msph(0.058*L + 0.012, eyeW, s*0.105*L, 0.065*L, 0.56*L));
    g.add(msph(0.032*L + 0.008, eyeB, s*0.125*L, 0.065*L, 0.61*L));
  });
  return g;
}
function buildFishModel(f) {
  if (f && f.special === 'shark') return makeSharkModel(f);
  if (f && f.sea) return buildSeaModel(f.sea);
  // Bilinmeyen tür (eski kayıtlarda kalmış isim vb.) → jenerik balık: çökme yok.
  if (!f) f = { name:'?', col:0x9fb8c8, r:0, len:0.7 };
  const g = new THREE.Group(), L = f.len || 0.7;
  const vi = Math.max(0, FISH.findIndex(x => x.name === f.name));
  const v = vi % 5;                                  // türe göre 5 farklı form
  const fat  = [1.0, 1.24, 0.86, 1.34, 0.92][v];     // gövde dolgunluğu
  const long = [1.0, 0.88, 1.24, 0.94, 1.28][v];     // uzunluk
  const finK = [1.0, 1.35, 0.85, 1.55, 1.15][v];     // yüzgeç boyu
  const striped = (v === 1 || v === 3);
  const col = new THREE.Color(f.col);
  const mat = withTexture(new THREE.MeshStandardMaterial({ color:f.col, roughness:0.26, metalness:0.55, emissive:col.clone().multiplyScalar(0.10) }), 'scale', 3, 3);
  const bellyMat = new THREE.MeshStandardMaterial({ color:col.clone().lerp(new THREE.Color(0xffffff), 0.75), roughness:0.5, metalness:0.1 });
  const finMat = new THREE.MeshStandardMaterial({ color:col.clone().lerp(new THREE.Color(0x0a0f14), 0.25), roughness:0.4, metalness:0.25, side:THREE.DoubleSide });
  // gövde + baş + karın (türe göre oranlar değişir)
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 22, 16), mat);
  body.scale.set(0.30*L, 0.44*L*fat, 1.05*L*long); g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), mat);
  head.scale.set(0.27*L*fat, 0.36*L*fat, 0.46*L*long); head.position.z = 0.40*L*long; g.add(head);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), bellyMat);
  belly.scale.set(0.235*L, 0.29*L*fat, 0.95*L*long); belly.position.set(0, -0.075*L*fat, 0.03*L); g.add(belly);
  // kuyruk (çatal) — türe göre boyut
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.34*L*finK, 0.60*L*long*finK, 3), finMat);
  tail.geometry.rotateX(Math.PI/2); tail.scale.set(0.12, 1, 1); tail.position.set(0, -0.01*L, -0.90*L*long); g.add(tail);
  const tail2 = new THREE.Mesh(new THREE.ConeGeometry(0.18*L*finK, 0.42*L*long*finK, 3), finMat);
  tail2.geometry.rotateX(Math.PI/2); tail2.scale.set(0.12, 1, 1); tail2.rotation.z = Math.PI;
  tail2.position.set(0, 0.06*L, -0.80*L*long); g.add(tail2);
  // sırt yüzgeci
  const dors = new THREE.Mesh(new THREE.ConeGeometry(0.24*L*finK, 0.46*L*finK, 3), finMat);
  dors.scale.set(0.14, 1, 1); dors.position.set(0, 0.23*L*fat, -0.02*L); dors.rotation.x = -0.10; g.add(dors);
  // anal yüzgeç
  const anal = new THREE.Mesh(new THREE.ConeGeometry(0.15*L*finK, 0.28*L*finK, 3), finMat);
  anal.scale.set(1, 1, 0.14); anal.position.set(0, -0.32*L*fat, -0.34*L*long); anal.rotation.z = Math.PI; g.add(anal);
  // göğüs yüzgeçleri
  [-1, 1].forEach(s => {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.17*L*finK, 0.34*L*finK, 3), finMat);
    fin.scale.set(1, 1, 0.13); fin.position.set(s*0.225*L*fat, -0.13*L*fat, 0.22*L*long);
    fin.rotation.z = s*1.15; fin.rotation.x = 0.25; g.add(fin);
  });
  // çizgili türler için desen
  const bandM = new THREE.MeshStandardMaterial({ color:col.clone().lerp(new THREE.Color(0x0b0f14), 0.55), roughness:0.5 });
  if (striped) for (let i = 0; i < 4; i++) {
    const z = (-0.3 + i*0.2)*L*long;
    const st = new THREE.Mesh(new THREE.TorusGeometry(1,0.045,5,24),bandM);
    const profile = Math.sqrt(Math.max(0.08,1-(z/(0.525*L*long))**2));
    st.scale.set(0.152*L*profile,0.222*L*fat*profile,0.7*L);
    st.position.set(0,0,z); g.add(st);
  }
  // ağız + gözler + solungaç
  const dark = M(0x0b0e12, 0.3);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.055*L, 0.016*L, 6, 12, Math.PI), dark);
  mouth.position.set(0, -0.05*L, 0.70*L); mouth.rotation.x = Math.PI/2; g.add(mouth);
  const eyeW = M(0xf8fafc, 0.2), eyeB = M(0x0b0e12, 0.25);
  [-1, 1].forEach(s => {
    g.add(msph(0.085*L+0.015, eyeW, s*0.165*L, 0.07*L, 0.53*L));
    g.add(msph(0.045*L+0.008, eyeB, s*0.20*L, 0.07*L, 0.60*L));
  });
  [-1, 1].forEach(s => {
    const gill = new THREE.Mesh(new THREE.TorusGeometry(0.12*L, 0.008*L, 5, 14, Math.PI*0.9), dark);
    gill.position.set(s*0.20*L, 0.02*L, 0.30*L); gill.rotation.y = s*Math.PI/2; g.add(gill);
  });
  return g;
}
/* ---- HAZİNE SANDIĞI SÜSLERİ (nadirliğe göre) ----
   Sıradan  → klasik ahşap sandık (temel model, ek süs yok)
   Nadir    → gümüş kuşak + mavi mühürlü kilit + parıltı bulutu
   Efsanevi → mor büyülü sandık: çalışan büyü halkaları + parlayan taşlar
   Mitik    → altın sandık: ışın direkleri + halkalar + yoğun parıltı
   (Süs tablosu TREASURE_SKIN, hazine bölümünde yukarıda tanımlıdır.) */
// Sandığa nadirlik süsünü ekler: kuşaklar, mühür taşları, halkalar, ışın, parıltı.
// Kapak (chest.lid) ayrı grup olduğu için kapak bantları ona eklenir → açılış animasyonu korunur.
function treasureDecor(chest, q) {
  if (!q) return chest;                                   // Sıradan: dokunmuyoruz
  const sk = TREASURE_SKIN[q], g = chest.g, lid = chest.lid;
  const metal = withTexture(M(sk.metal, 0.26, 0.94), 'metal', 2, 2);
  const gemMat = new THREE.MeshStandardMaterial({ color:sk.glow, emissive:sk.glow, emissiveIntensity:1.7, roughness:0.2, metalness:0.45 });
  const ringMat = new THREE.MeshBasicMaterial({ color:sk.ring, transparent:true, opacity:sk.op, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide });
  for (const sx of [-1, 1]) for (const sz of [-1, 1])       // köşe köşebentleri
    g.add(mbox(0.1, 0.72, 0.1, metal, sx * 0.72, 0, sz * 0.46));
  for (let i = 0; i < sk.band; i++) {                       // gövde + kapak kuşakları
    const x = sk.band === 1 ? 0 : -0.55 + i * (1.1 / (sk.band - 1));
    g.add(mbox(0.09, 0.7, 1.02, metal, x, 0, 0));
    lid.add(mbox(0.09, 0.3, 1.0, metal, x, 0.15, 0.52));
  }
  g.add(mbox(0.34, 0.3, 0.09, metal, 0, 0.06, 0.55));       // kilit plakası
  g.add(msph(0.07, gemMat, 0, 0.06, 0.61));                 // mühür taşı
  for (let i = 0; i < sk.runes; i++) {                      // kuşak üstü parlayan taşlar
    const x = -0.5 + i * (1.0 / Math.max(1, sk.runes - 1));
    g.add(msph(0.045, gemMat, x, 0.32, 0.53));
  }
  if (q >= 2) {                                             // çalışan büyü halkaları
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.028, 8, 36), ringMat);
    r1.rotation.x = Math.PI / 2; r1.position.y = 0.1; g.add(r1);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.022, 8, 30), ringMat);
    r2.rotation.set(Math.PI / 2 * 0.35, 0.5, 0); r2.position.y = 0.38; g.add(r2);
  }
  if (q === 3) {                                            // mitik: köşe ışın direkleri
    const bm = new THREE.MeshBasicMaterial({ color:sk.glow, transparent:true, opacity:0.2, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide });
    for (const [dx, dz] of [[-0.7,-0.5],[0.7,-0.5],[-0.7,0.5],[0.7,0.5]]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 5.0, 6, 1, true), bm);
      beam.position.set(dx, 2.4, dz); g.add(beam);
    }
  }
  const N = 10 + q * 5;                                     // parıltı bulutu
  const pg = new THREE.BufferGeometry(), pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i*3] = (Math.random()-0.5)*2.0; pos[i*3+1] = 0.1 + Math.random()*1.7; pos[i*3+2] = (Math.random()-0.5)*1.8; }
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.add(new THREE.Points(pg, new THREE.PointsMaterial({ color:sk.glow, size:0.085, transparent:true, opacity:0.85, blending:THREE.AdditiveBlending, depthWrite:false })));
  return chest;
}
function buildTreasureModel(q = 0, tint) {
  const c = treasureDecor(detailedChest(), clamp(q | 0, 0, 3));
  if (tint) tintGroup(c.g, tint);
  return c.g;
}

/* ---- MADENLER & AÇILABİLİR SANDIK (cutscene) ---- */
const ORES = [
  { name:'Bakır Cevheri',  value:60,   col:0xb87333, r:0 },
  { name:'Gümüş Cevheri',  value:140,  col:0xc0c8d0, r:1 },
  { name:'Altın Cevheri',  value:300,  col:0xffc244, r:2 },
  { name:'Yakut',          value:520,  col:0xe0455a, r:2 },
  { name:'Zümrüt',         value:640,  col:0x2ecc71, r:3 },
  { name:'Elmas',          value:900,  col:0x9fe8ff, r:3 },
  // --- yeni madenler (D) ---
  { name:'Kalay Cevheri',  value:45,   col:0xa8b2bb, r:0 },
  { name:'Demir Cevheri',  value:80,   col:0x71797f, r:0 },
  { name:'Obsidyen',       value:210,  col:0x2b2b35, r:1 },
  { name:'Ametist',        value:380,  col:0x9b6bd6, r:2 },
  { name:'Safir',          value:1150, col:0x2a6bd6, r:3 },
  { name:'Kurşun Cevheri', value:120,  col:0x6a7076, r:0 },
  { name:'Nikel Cevheri',  value:180,  col:0x8d9aa5, r:1 },
  { name:'Titanyum Cevheri', value:260, col:0x9fb0bd, r:1 },
  { name:'Akuamarin',      value:620,  col:0x5fd0d8, r:3 },
  { name:'Turmalin',       value:700,  col:0x2fa08a, r:3 }
];

/* Eski kayıtlardaki "... Külçe" adlı CEVHERLERİ "... Cevheri" adına taşır.
   (Külçe = işlenmiş ürün; cevher = doğal maden. Karışıklığı bitirir.) */
const OLD_ORE_RENAME = {
  'Bakır Külçe':'Bakır Cevheri', 'Gümüş Külçe':'Gümüş Cevheri', 'Altın Külçe':'Altın Cevheri',
  'Kalay Külçe':'Kalay Cevheri', 'Kurşun Külçe':'Kurşun Cevheri', 'Titanyum Külçe':'Titanyum Cevheri'
};
function migrateOreSaveData(d) {
  if (!d || typeof d !== 'object') return;
  if (Array.isArray(d.inv)) for (const it of d.inv) {
    if (!it) continue;
    if (it.t === 'ore' && OLD_ORE_RENAME[it.name]) it.name = OLD_ORE_RENAME[it.name];
    if (it.t === 'ingot') { const dd = ingotDefByName(it.name); if (dd) it.value = dd.value; }   // yeni külçe değeri
  }
  if (d.oreSeen && typeof d.oreSeen === 'object') {
    for (const old in OLD_ORE_RENAME) {
      const nw = OLD_ORE_RENAME[old];
      if (d.oreSeen[old] != null) { d.oreSeen[nw] = (d.oreSeen[nw] | 0) + (d.oreSeen[old] | 0); delete d.oreSeen[old]; }
    }
  }
  if (d.market && typeof d.market === 'object') {
    for (const hid in d.market) {
      const h = d.market[hid]; if (!h || !h.goods) continue;
      for (const old in OLD_ORE_RENAME) {
        const a = 'o|' + old, b = 'o|' + OLD_ORE_RENAME[old];
        if (h.goods[a]) { h.goods[b] = h.goods[a]; delete h.goods[a]; }
      }
    }
  }
}

/* ============================================================
   LİMAN EKONOMİSİ — PİYASA / AL-SAT / ONARIM
============================================================ */
// Limanlarda alınıp satılabilen mallar (balık + maden)
const GOODS = [
  ...FISH.filter(f => f.r <= 2).map(f => ({ key:'f|' + f.name, t:'fish', name:f.name, base:f.value, icon:'🐟' })),
  ...ORES.filter(o => o.r <= 2).map(o => ({ key:'o|' + o.name, t:'ore', name:o.name, base:o.value, icon:'⛏️' }))
];
// İki anahtarla da aranabilsin: 'fish|Hamsi' (envanter türü) ve 'f|Hamsi' (piyasa anahtarı)
const GOOD_BY_NAME = new Map();
GOODS.forEach(g => { GOOD_BY_NAME.set(g.t + '|' + g.name, g); GOOD_BY_NAME.set(g.key, g); });

// Deterministik karıştırma: aynı liman her zaman aynı mal çeşitlerini satar
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}
// Fiyat geçmişi: her mal için son N saatlik fiyatlar (borsa grafiği için)
const PRICE_HIST = 40;
function seedHist(I, g, ratio) {
  const hist = [];
  let r = ratio;
  const id = I.harborId || 'h';
  for (let k = PRICE_HIST - 1; k >= 0; k--) {
    hist.push(Math.max(1, Math.round(g.base * r * harborBias(I, g))));
    r = clamp(r * (1 + (hashStr(id + '|' + g.key + '|h' + k) - 0.5) * 0.09), 0.75, 1.32);
  }
  return hist;
}
function ensureMarket(I) {
  const id = I.harborId || ('h' + (I.seed || 0));
  let h = market[id];
  if (h && h.goods) {
    // eski kayıtlarda geçmiş yok → geriye dönük üret
    for (const g of GOODS) {
      const st = h.goods[g.key];
      if (st && !Array.isArray(st.hist)) st.hist = seedHist(I, g, st.ratio);
    }
    return h;
  }
  h = market[id] = { goods: {}, slot: -1 };
  // Her limanın kendine özgü 4-6 çeşidi olur
  const ranked = GOODS.map(g => ({ g, v: hashStr(id + ':' + g.key) })).sort((a, b) => b.v - a.v);
  const n = 4 + Math.floor(hashStr(id + ':n') * 3);
  ranked.slice(0, n).forEach(({ g, v }) => {
    const cap = 3 + Math.floor(hashStr(id + g.key + ':cap') * 9);
    const ratio = 0.88 + v * 0.32;
    h.goods[g.key] = { stock: cap, cap, ratio, delta: 0, hist: seedHist(I, g, ratio) };
  });
  return h;
}
// Fiyat endeksi: her oyun saatinde (= ~15 gerçek saniye) çok hafif dalgalanır.
// Tek seferlik fiyat değişimi ±200 ₺ ile sınırlıdır.
let marketSlotLast = -1;
const marketClock = () => {
  const hh = Math.floor(tod % 24), mm = Math.floor((tod % 1) * 60);
  return 'G' + day + ' · ' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
};
function harborBias(I, g) { return 0.88 + hashStr((I.harborId || 'h') + '|' + g.key) * 0.3; }
function updateMarket() {
  const slot = Math.floor(tod) + day * 24;
  if (slot === marketSlotLast) return;
  marketSlotLast = slot;
  const moves = [];
  for (const I of harborIslands) {
    const h = ensureMarket(I);
    if (h.slot === slot) continue;
    if (h.slot < 0) { h.slot = slot; continue; }        // ilk kurulum: fiyat oynamasın
    const steps = clamp(slot - h.slot, 1, 4);
    h.slot = slot;
    for (const g of GOODS) {
      const st = h.goods[g.key]; if (!st) continue;
      const bias = harborBias(I, g);
      const prevRatio = st.ratio;
      const prevPrice = Math.max(1, Math.round(g.base * prevRatio * bias));
      const maxD = 200 / Math.max(1, g.base * bias);       // tek seferde en fazla ±200 ₺
      let ratio = st.ratio;
      for (let s = 0; s < steps; s++) {
        const r = hashStr((I.harborId || 'h') + '|' + g.key + '|' + (slot - s));
        ratio = ratio * (1 + (r - 0.5) * 0.055) + (1 - ratio) * 0.02;
      }
      ratio = clamp(ratio, prevRatio - maxD, prevRatio + maxD);
      st.ratio = clamp(ratio, 0.75, 1.32);
      st.delta = clamp(Math.round(g.base * st.ratio * bias) - prevPrice, -200, 200);
      st.stock = Math.min(st.cap, st.stock + steps);
      // geçmişe yeni fiyatları ekle (adım başına 1 kayıt)
      if (!Array.isArray(st.hist)) st.hist = seedHist(I, g, prevRatio);
      for (let s = 0; s < steps; s++) {
        st.hist.push(Math.max(1, Math.round(g.base * st.ratio * bias)));
        if (st.hist.length > PRICE_HIST) st.hist.shift();
      }
      if (Math.abs(st.delta) >= 1) moves.push({ name:g.name, ico:g.icon, delta:st.delta, harbor:I.harborName || I.name || 'Liman' });
    }
    marketDirty = true;
  }
  if (!harborIslands.length) return;
  const best = new Map();
  for (const m of moves) { const cur = best.get(m.name); if (!cur || Math.abs(m.delta) > Math.abs(cur.delta)) best.set(m.name, m); }
  const arr = [...best.values()].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const time = marketClock();
  const notes = [];
  for (const m of arr.slice(0, 3)) notes.push({ txt: m.name + (m.delta > 0 ? ' ▲ +' : ' ▼ ') + fmt(m.delta) + ' ₺ · ' + m.harbor, cls: m.delta > 0 ? 'up' : 'down', time });
  // Değişmeyen bir mal varsa onu da haber yap
  let still = null;
  for (const g of GOODS) {
    if (best.has(g.name)) continue;
    if (harborIslands.some(I => ensureMarket(I).goods[g.key])) { still = g; break; }
  }
  if (still) notes.push({ txt: still.name + ' değişmedi · fiyat sabit', cls:'flat', time });
  if (!notes.length) notes.push({ txt:'Piyasa sakin · fiyatlar değişmedi', cls:'flat', time });
  marketNews = notes.concat(marketNews).slice(0, 12);
  if (harborOpen) renderBorsa(harborIsland);
}
function harborPrice(I, g, st, spread) {
  const s = st || ensureMarket(I).goods[g.key];
  const ratio = s ? s.ratio : 1;
  return Math.max(1, Math.round(g.base * ratio * harborBias(I, g) * (spread || 1)));
}
// Limanın oyuncuya ödeyeceği birim fiyat (envanterdeki eşya için)
function harborItemPrice(I, it) {
  // Külçe: satış fiyatı SABİT ve ait olduğu cevherin değerinin TAM 3 katı (INGOT_MUL).
  if (it && it.t === 'ingot') {
    const dd = INGOT_BY_NAME.get(it.name);
    return dd ? dd.value : Math.max(1, Math.round(+it.value || 0));
  }
  const g = GOOD_BY_NAME.get(it.t + '|' + it.name);
  const st = g ? ensureMarket(I).goods[g.key] : null;
  const base = it.value || (g ? g.base : 10);
  const ratio = st ? st.ratio : 0.95;
  const bias = 0.9 + hashStr((I.harborId || 'h') + '|sell|' + it.name) * 0.24;
  // v5: tazelik (balık) + koleksiyon seti bonusu + liman itibarı satışı etkiler
  const fresh = (it && it.t === 'fish') ? freshMul(it) : 1;
  const coll = (it && it.t === 'fish') ? collBonus('fish') : (it && it.t === 'ore') ? collBonus('ore') : 1;
  const rep = 1 + (I && I.harborId ? harborRepLevel(I.harborId) : 0) * 0.04;
  const fishm = (it && it.t === 'fish') ? (1 + 0.10 * (upg.fishmaster || 0)) : 1;
  return Math.max(1, Math.round(base * ratio * bias * (items.merchantseal ? 1.15 : 1) * fresh * coll * rep * fishm));
}
function marketTrend(st) {
  if ((st.delta || 0) > 0) return { cls:'up', txt:'▲ yükseliyor' };
  if ((st.delta || 0) < 0) return { cls:'down', txt:'▼ düşüyor' };
  return { cls:'flat', txt:'— dengede' };
}
/* ---- YANAŞMA ---- */
function nearestHarbor() {
  let I = null, bd = 1e9;
  for (const h of harborIslands) {
    if (!h.dock) continue;
    const d = Math.hypot(ship.x - h.dock.x, ship.z - h.dock.z);
    if (d < bd) { bd = d; I = h; }
  }
  return { I, d: bd };
}
function tryDock() {
  if (!started || menuOpen || harborOpen || miniG || digG || cutscene) return;
  const nh = nearestHarbor();
  if (!nh.I || nh.d > nh.I.dock.r + 6) { toast('⚓ Yanaşmak için bir limanın iskelesine yaklaş'); return; }
  if (knotsOf(ship.v) > 3.2) { toastThrottle('dockslow', 1800, '⚠️ Yanaşmak için yavaşla (3 knot altı)'); return; }
  openHarbor(nh.I);
}
/* ============================================================
   KARGO / TESLİMAT (D1)
   Limanda 3 ilan üretilir (gün + ada tohumu → deterministik). Kabul
   edilen paketler gemiye yüklenir; haritada hedef liman 📦 ile
   işaretlenir. Hedef limana yanaşınca paket başına ödül ödenir.
   Kapasite GEMİYE göre değişir → yük/büyük gemiler çok daha fazla taşır.
============================================================ */
function cargoCap() {
  return cargoCapOf(ship.model);   // tek kaynak: cargoCapOf (2–38, vinç bonusu dahil)
}
function cargoTotalTons() { let t = 0; for (const c of cargo) t += c.tons; return t; }
function otherHarbors(I) { return harborIslands.filter(h => h !== I); }
function cargoSpaceLeft() { return Math.max(0, cargoCap() - cargo.length); }
function ensureCargoJobs(I) {
  if (cargoJobs && cargoJobs.isl === I && cargoJobs.day === day) return cargoJobs;
  const list = [], dests = otherHarbors(I);
  if (dests.length) {
    const R = mulberry32((((I.seed | 0) * 2654435761) ^ (day * 40503)) >>> 0);
    const rep = harborRepLevel(I.harborId);
    let vipUsed = false;
    const JOB_COUNT = 5;                          // kargo ilanı: 5 gözüksün
    for (let k = 0; k < JOB_COUNT; k++) {
      const to = dests[Math.min(dests.length - 1, Math.floor(R() * dests.length))];
      const dist = Math.hypot(to.x - I.x, to.z - I.z);
      // VIP kargo: nadir (%8 + itibar), tek paket, çok yüksek ödeme
      const vip = !vipUsed && R() < (0.08 + rep * 0.02);
      if (vip) vipUsed = true;
      let n, tons, reward, hours, bonus;
      if (vip) {
        n = 1; tons = 2 + Math.floor(R() * 3);
        reward = Math.round((520 + tons * 120) * (0.9 + dist / 900) * (1 + 0.05 * rep));
        hours = 10 + Math.floor(R() * 4); bonus = 0.5;
      } else {
        n = 1 + Math.floor(R() * 3); tons = 1 + Math.floor(R() * 3);
        reward = Math.round((70 + tons * 34) * (0.75 + dist / 1400) * (1 + 0.05 * rep));
        hours = 14 + Math.floor(R() * 10); bonus = 0.25;
      }
      list.push({ id:k, toId:to.harborId, toName:to.harborName || to.name || 'Liman',
        toIsl:to, fromName:I.harborName || I.name || 'Liman', n, tons, reward, dist:Math.round(dist),
        vip, hours, bonus });
    }
  }
  cargoJobs = { isl:I, day, list };
  return cargoJobs;
}
function acceptCargoJob(job) {
  if (!job || job.done) return;
  const free = cargoSpaceLeft();
  if (free <= 0) { toast('📦 Kargo kapasitesi dolu (' + cargoCap() + ' paket)'); return; }
  const take = Math.min(free, job.n);
  // GamePass "Kargo Süresi +2 Saat": süre kabul anında BİR kez hesaplanır (job.hours değiştirilmez → tekrar eklenmez)
  const hours = GamePass.cargoHours(job.hours || 4);
  const gpBonusH = GamePass.cargoBonusHours();
  for (let i = 0; i < take; i++)
    cargo.push({ toId:job.toId, toName:job.toName, tons:job.tons, reward:job.reward, fromName:job.fromName,
      vip:!!job.vip, expires: gameHours() + hours, bonus: job.bonus || 0 });
  job.n -= take;
  if (job.n <= 0) job.done = true;
  saveGame();
  toast('📦 ' + take + ' paket yüklendi → ' + job.toName + ' (' + fmt(job.reward * take) + ' ₺)'
    + (job.vip ? ' · 💎 VIP' : '') + ' · ⏱ ' + hours + ' sa' + (gpBonusH ? ' (+' + gpBonusH + ' sa GamePass)' : ''));
  if (harborOpen) renderHarbor();
}
/* Teslim ödemesi: süresinde → bonus, gecikirse ceza (%40 kesinti) */
function cargoPay(c) {
  const onTime = c.expires == null || gameHours() <= c.expires;
  const mul = onTime ? 1 + (c.bonus || 0) : 0.6;
  return { pay: Math.max(1, Math.round(c.reward * mul)), onTime };
}
function deliverCargo(I) {
  if (!cargo.length || !I || !I.harborId) return 0;
  let sum = 0, n = 0, vipN = 0, late = 0;
  for (let i = cargo.length - 1; i >= 0; i--) {
    if (cargo[i].toId !== I.harborId) continue;
    const r = cargoPay(cargo[i]);
    sum += r.pay; n++; if (cargo[i].vip) vipN++; if (!r.onTime) late++;
    cargo.splice(i, 1);
  }
  if (!n) return 0;
  const gain = prestigeGain(sum);
  money += gain; cargoDelivered += n; addHarborRep(I.harborId, n);
  addSideXp(Math.max(6, Math.round(sum / 50)) + n * 4);       // teslimat XP (görev dışı)
  updateMoney(); checkAchievements(); saveGame();
  toast('📦 ' + n + ' paket teslim edildi: +' + fmt(gain) + ' ₺' + (vipN ? ' · 💎 VIP ×' + vipN : '') + (late ? ' · ⏱ ' + late + ' gecikti' : ''));
  return n;
}
// TEK paket teslimi (kargo listesindeki satırlar bunu çağırır)
function deliverCargoOne(I, item) {
  const idx = cargo.indexOf(item);
  if (idx < 0 || !I || item.toId !== I.harborId) return;
  cargo.splice(idx, 1);
  const r = cargoPay(item);
  const gain = prestigeGain(r.pay);
  money += gain; cargoDelivered++; addHarborRep(I.harborId, 1);
  addSideXp(Math.max(5, Math.round(r.pay / 50)) + 4);         // teslimat XP (görev dışı)
  updateMoney(); checkAchievements(); saveGame();
  toast((item.vip ? '💎 VIP' : '📦') + ' 1 paket teslim edildi: +' + fmt(gain) + ' ₺' + (r.onTime ? ' · ⏱ zamanında' : ' · ⏱ geç kaldı'));
  if (harborOpen) renderHarbor();
}
function cargoDestMarks() {
  const map = new Map();
  for (const c of cargo) {
    const m = map.get(c.toId) || { id:c.toId, name:c.toName, n:0, vip:false };
    m.n++; if (c.vip) m.vip = true; map.set(c.toId, m);
  }
  return [...map.values()];
}
/* ============================================================
   İŞÇİ KAPTANLAR (fikir #6)
   Mağazadan "İşçi Kaptanlar" kategorisinden alınır (MAX 3).
   Limanlar arasında 1'er paket taşır, oyuncudan yavaştır, günlük maaş alır.
   Para yetmezse kasa eksiye düşer (kırmızı) ve gelir gelince kapanır.
============================================================ */
const WORKER_MAX = 3;
const WORKER_TIERS = [
  { tier:0, name:'Çırak Kaptan',      shipIdx:1, price:42000,  salary:900,  speed:0.80, coat:0x2f7fc0, hat:0x0b1a2a, trim:0x8fd8ff },
  { tier:1, name:'Tecrübeli Kaptan',  shipIdx:6, price:75000,  salary:1600, speed:1.10, coat:0x1e6f5c, hat:0x14181e, trim:0x7ef0b0 },
  { tier:2, name:'Usta Kaptan',       shipIdx:2, price:100000, salary:2600, speed:1.36, coat:0x2c4a6e, hat:0xf2efe4, trim:0xffd24a },
  { tier:3, name:'Sürat Kaptanı',     shipIdx:8, price:150000, salary:4000, speed:1.60, speedLabel:'×2', coat:0xb3201b, hat:0xf2efe4, trim:0xffd24a }
];
const CAPTAIN_NAMES = ['Barbaros','Piri','Seydi','Kılıç','Turgut','Uluç','Seyfullah','Hızır','Murat','Cezayirli','Kemal','Rauf'];
let workers = [], workerSeq = 1, workerSelTier = 0, workerHudT = 0, _mwpSig = '';
let workerFishT = 0;   // GamePass "Gemi İşçileri Balık Tutma" zamanlayıcısı (sn, çevrimdışı kazanç YOK)

/* ============================================================
   KÜLÇE ÜRETİMİ — VERİ MODELİ (atölye + külçe işçileri)
   ------------------------------------------------------------
   Her maden/cevherin bir "saf külçe" karşılığı vardır ve külçenin
   satış değeri, ait olduğu cevherin değerinin TAM 3 katıdır (INGOT_MUL).
   Bu blok init (applyWorld → loadFrom/resetRun) ÖNCESİNDE tanımlanır;
   böylece kayıt yükleme sırasında TDZ hatası oluşmaz.
   ============================================================ */
const INGOT_MUL = 3;
const WORKSHOP_PRICE = 62000;
function baseOreName(name) {
  return String(name).replace(/\s*Külçesi$/i, '').replace(/\s*Külçe$/i, '')
    .replace(/\s*Cevheri$/i, '').trim();
}
function ingotNameFor(oreName) {
  const b = baseOreName(oreName);
  return (b || oreName) + ' Külçesi';
}
const INGOT_DEFS = ORES.map(o => ({
  name: ingotNameFor(o.name), oreName: o.name,
  value: Math.round(o.value * INGOT_MUL), col: o.col, r: o.r
}));
const INGOT_BY_NAME = new Map(INGOT_DEFS.map(d => [d.name, d]));
const INGOT_BY_ORE = new Map(INGOT_DEFS.map(d => [d.oreName, d]));
function ingotDefForOre(oreName) { return INGOT_BY_ORE.get(oreName) || null; }
function ingotDefByName(name) { return INGOT_BY_NAME.get(name) || null; }

const INGOT_MAX = 4;
const INGOT_TIERS = [
  // speed = bir külçe için geçen süre (saniye): Çırak 20 sn · Usta 10 sn · Baş Dökümcü 5 sn
  { tier:0, name:'Çırak Külçeci',  price:30000,  salary:700,  speed:20, quality:1.00, coat:0x6a4a32, trim:0xffb35a },
  { tier:1, name:'Usta Külçeci',   price:68000,  salary:1400, speed:10, quality:1.05, coat:0x4a3a5e, trim:0x9fd0ff },
  { tier:2, name:'Baş Dökümcü',    price:120000, salary:2400, speed:5,  quality:1.12, coat:0x7a2418, trim:0xffd24a }
];
const INGOT_NAMES = ['Karaoğlan','Demirci','Yusuf','Anvil','Söğüt','Dursun','Kadir','Mevlüt','Usta Hamza','Batur','Cengiz','Erdem'];
const ingotSeen = {};   // külçe keşif sayacı (envanter/kitap için)
let workshop = { owned:false };
let ingotWorkers = [], ingotSeq = 1;
let ingotDeliveries = [], ingotDeliverySeq = 1;
function ingotSalaryTotal() {
  return ingotWorkers.reduce((s, w) => s + ((INGOT_TIERS[w.tier] || INGOT_TIERS[0]).salary || 0), 0);
}

/* ---- FISFIS (sprey) — cevher yıkama aletleri ----
   Daha iyi fısfıs = yıkamada daha büyük alanı temizler. En iyi sahip
   olunan fısfıs otomatik kullanılır (kürek/olta mantığı gibi). */
const SPRAYERS = [
  { name:'Eski Fısfıs',  price:0,     radius:1.00, col:0x6a7a86, desc:'Temel fısfıs — küçük alan temizler.' },
  { name:'Bakır Fısfıs', price:1500,  radius:1.30, col:0xb87333, desc:'Daha geniş püskürtme alanı.' },
  { name:'Gümüş Fısfıs', price:5000,  radius:1.65, col:0xc0c8d0, desc:'Geniş ve düzgün temizlik.' },
  { name:'Altın Fısfıs', price:14000, radius:2.05, col:0xffc244, desc:'Çok geniş alanı tek hamlede temizler.' },
  { name:'Elmas Fısfıs', price:36000, radius:2.55, col:0x9fe8ff, desc:'En güçlü — dev temizlik alanı.' }
];
let ownedSprayers = [true, false, false, false, false];
function curSprayIdx() { for (let i = SPRAYERS.length - 1; i >= 0; i--) if (ownedSprayers[i]) return i; return 0; }
function curSprayer() { return SPRAYERS[curSprayIdx()] || SPRAYERS[0]; }

/* ---- FIRIN (ocak) — külçe üretiminde madeni ısıtma (eritme) süresini hızlandırır ----
   Daha iyi fırın = ısıtma o kadar hızlı. En iyi sahip olunan fırın otomatik kullanılır
   (fısfıs/olta mantığı gibi). */
const FURNACES = [
  { name:'Taş Fırın',    price:0,      heat:1.00, col:0x6b6258, desc:'Temel taş ocak — yavaş ısıtır.' },
  { name:'Kil Fırın',    price:2400,   heat:1.30, col:0xb6743a, desc:'Isıyı %30 daha hızlı yükseltir.' },
  { name:'Demir Fırın',  price:7200,   heat:1.65, col:0x8792a0, desc:'Yüksek sıcaklık — %65 hızlı eritme.' },
  { name:'Buhar Fırını', price:18000,  heat:2.10, col:0x4fb8d8, desc:'Buhar destekli — iki katından hızlı.' },
  { name:'Ejder Ocağı',  price:44000,  heat:2.70, col:0xff7a2e, desc:'Efsanevi — madeni neredeyse anında eritir.' }
];
let ownedFurnaces = [true, false, false, false, false];
function curFurnaceIdx() { for (let i = FURNACES.length - 1; i >= 0; i--) if (ownedFurnaces[i]) return i; return 0; }
function curFurnace() { return FURNACES[curFurnaceIdx()] || FURNACES[0]; }
/* Kayıttan atölye + külçe işçileri verisini güvenli biçimde geri yükler. */
function loadWorkshopState(d) {
  workshop = { owned: !!(d && d.workshop && d.workshop.owned) };
  ingotWorkers = [];
  if (d && Array.isArray(d.ingotWorkers)) {
    for (const w of d.ingotWorkers) {
      if (!w) continue;
      const tier = clamp(w.tier | 0, 0, INGOT_TIERS.length - 1);
      const pending = {};
      if (w.pending && typeof w.pending === 'object') {
        for (const k in w.pending) {
          const n = Math.max(0, w.pending[k] | 0);
          if (n > 0 && ingotDefByName(k)) pending[k] = n;
        }
      }
      let pendingCount = 0, pendingValue = 0;
      for (const k in pending) {
        pendingCount += pending[k];
        const dd = ingotDefByName(k); pendingValue += (dd ? dd.value : 0) * pending[k];
      }
      let cur = null;
      if (w.cur && typeof w.cur === 'object' && ingotDefForOre(w.cur.oreName)) {
        cur = { oreName: String(w.cur.oreName), t: Math.max(0, +w.cur.t || 0),
                dur: Math.max(0.5, +w.cur.dur || INGOT_TIERS[tier].speed) };
      }
      ingotWorkers.push({
        id: w.id | 0, tier, name: String(w.name || 'Külçeci'), onDuty: !!w.onDuty, cur,
        processed: Math.max(0, w.processed | 0), earned: Math.max(0, w.earned | 0),
        pending, pendingCount, pendingValue
      });
    }
  }
  ingotSeq = Math.max(1, (d && (d.ingotSeq | 0)) || 0, ...ingotWorkers.map(w => w.id + 1), 1);
  ingotDeliveries = [];
  if (d && Array.isArray(d.ingotDeliveries)) {
    for (const dv of d.ingotDeliveries) {
      if (!dv || !Array.isArray(dv.ingots)) continue;
      const ingots = dv.ingots.filter(x => x && ingotDefByName(x.name) && (x.count | 0) > 0)
        .map(x => ({ name: String(x.name), count: Math.max(1, x.count | 0),
                     value: ingotDefByName(x.name).value }));
      if (!ingots.length) continue;
      const total = ingots.reduce((s, x) => s + x.value * x.count, 0);
      ingotDeliveries.push({ id: dv.id | 0, workerId: dv.workerId | 0,
        workerName: String(dv.workerName || 'Külçeci'), ingots, total, created: +dv.created || Date.now() });
    }
  }
  ingotDeliverySeq = Math.max(1, (d && (d.ingotDeliverySeq | 0)) || 0, ...ingotDeliveries.map(x => x.id + 1), 1);
}
function resetWorkshopState() {
  workshop = { owned:false };
  ingotWorkers = []; ingotSeq = 1;
  ingotDeliveries = []; ingotDeliverySeq = 1;
}

/* Kaptan figürü — her kademe farklı palto/şapka/şerit ile 3D model */
function buildCaptainModel(tier) {
  const t = WORKER_TIERS[clamp(tier | 0, 0, WORKER_TIERS.length - 1)];
  const g = new THREE.Group();
  const coat = M(t.coat, 0.62), hat = M(t.hat, 0.55), trim = M(t.trim, 0.35, 0.55),
        skin = M(0xd8a477, 0.8), boot = M(0x14181e, 0.55), beard = M(0x3a2f26, 0.9);
  // bacaklar + botlar
  [-0.15, 0.15].forEach(x => {
    g.add(mcyl(0.095, 0.11, 0.62, boot, x, 0.33, 0, 8));
    g.add(mbox(0.24, 0.13, 0.40, boot, x, 0.065, 0.05));
  });
  // palto (pelerinimsi alt kısım + gövde)
  g.add(mcyl(0.40, 0.30, 0.42, coat, 0, 0.78, 0, 14));
  g.add(mcyl(0.30, 0.36, 0.72, coat, 0, 1.20, 0, 14));
  // kemer + altın toka
  g.add(mcyl(0.315, 0.325, 0.09, boot, 0, 1.02, 0, 14));
  g.add(mbox(0.14, 0.11, 0.06, trim, 0, 1.02, 0.30));
  // kollar + eller
  [-0.34, 0.34].forEach(x => {
    const arm = mcyl(0.085, 0.10, 0.72, coat, x, 1.20, 0, 8);
    arm.rotation.z = x > 0 ? -0.10 : 0.10; g.add(arm);
    g.add(msph(0.075, skin, x * 1.02, 0.86, 0.02));
  });
  // boyun + kafa + sakal
  g.add(mcyl(0.10, 0.12, 0.12, skin, 0, 1.58, 0, 10));
  g.add(msph(0.20, skin, 0, 1.76, 0));
  g.add(mbox(0.24, 0.10, 0.08, beard, 0, 1.66, 0.15));
  // kaptan şapkası: bant + tepe + siperlik + arma
  g.add(mcyl(0.215, 0.215, 0.10, hat, 0, 1.90, 0, 16));
  g.add(mcyl(0.20, 0.24, 0.16, hat, 0, 1.99, 0, 16));
  g.add(mbox(0.40, 0.045, 0.20, hat, 0, 1.895, 0.18));
  g.add(mbox(0.10, 0.06, 0.02, trim, 0, 1.99, 0.23));
  // kademe süsleri: şeritler / altın düğmeler / dürbün
  const stripes = t.tier + 1;
  for (let i = 0; i < stripes; i++) g.add(mcyl(0.31, 0.31, 0.025, trim, 0, 1.10 + i * 0.075, 0, 14));
  for (let i = 0; i < 2 + t.tier; i++) g.add(msph(0.028, trim, 0, 1.30 + i * 0.13, 0.335));
  if (t.tier >= 1) {
    const glass = mcyl(0.055, 0.075, 0.34, M(0x39424b, 0.4, 0.7), 0.42, 0.90, 0.20, 10);
    glass.rotation.z = Math.PI / 2; glass.rotation.y = 0.35; g.add(glass);
    g.add(msph(0.075, trim, 0.58, 0.90, 0.30));
  }
  if (t.tier >= 2) {
    g.add(mbox(0.30, 0.10, 0.03, trim, 0, 1.40, 0.335));      // göğüs nişanı
    g.add(msph(0.055, trim, 0, 1.40, 0.35));
  }
  // Kademe ayırt edici ekstra süsler
  if (t.tier >= 1) {
    [-0.30, 0.30].forEach(x => g.add(mbox(0.16, 0.05, 0.10, trim, x, 1.52, 0.0)));   // apolet
  }
  if (t.tier >= 2) {
    g.add(mbox(0.10, 0.14, 0.10, trim, 0, 2.12, 0));                                   // şapka arması
    g.add(mcyl(0.02, 0.02, 0.18, M(0x9e2b25, 0.6), 0, 2.24, 0, 6));                   // tüy sapı
    g.add(msph(0.05, M(0xc0392b, 0.5), 0, 2.34, 0));                                   // kırmızı tüy
  }
  if (t.tier >= 3) {
    const cape = mcyl(0.42, 0.46, 0.5, M(t.coat, 0.7), 0, 0.9, -0.06, 16); cape.scale.z = 0.7; g.add(cape);
    g.add(mbox(0.22, 0.16, 0.06, M(0xffd24a, 0.3, 0.9), 0, 1.02, 0.31));               // altın toka
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
function workerSalaryTotal() { return workers.reduce((s, w) => s + (WORKER_TIERS[w.tier] ? WORKER_TIERS[w.tier].salary : 0), 0); }
function workerStatusText(w) {
  if (w.state === 'loading') return 'limanda yükleme';
  const to = harborById.get(w.toId);
  return '→ ' + (to ? (to.harborName || to.name || 'Liman') : 'rota');
}

// AI kaptan gemilerinin denizcilik detayları YALNIZ yüksek grafikte gösterilir (oyuncu gemisiyle aynı).
function workerDetailsOn() { return SETTINGS.modelDetail !== false && SETTINGS.quality === 'high'; }
function spawnWorkerModel(w) {
  removeWorkerModel(w);
  const idx = builders[w.shipIdx] ? w.shipIdx : 0;
  let m = builders[idx]();
  const det = workerDetailsOn();
  if (det) {                                       // bizim gemideki korkuluk/halat/borda detayları
    m = improveShip(m, idx);
    m.group.traverse(o => { if (o.isMesh && o.material !== glowMat && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });
  }
  const lights = [];
  m.group.traverse(o => { if (o.isLight) lights.push(o); });
  lights.forEach(l => { if (l.parent) l.parent.remove(l); });
  m._hasDetail = det;
  m.gfxDetail = m.group.getObjectByName('Denizcilik detayları') || null;
  if (m.gfxDetail) m.gfxDetail.visible = det;
  try { ShipModels.sync(m, idx); } catch (_) {}   // işçi kaptan gemisi de aktif model sistemini kullanır
  m.group.position.set(w.x, 0, w.z);
  scene.add(m.group);
  w.model = m;
  CULL.add(m.group, { cy: 2, r: Math.max(8, m.L * 0.7), range: () => RENDER_DIST + 220, tag: 'worker' });
}
function removeWorkerModel(w) {
  if (!w || !w.model || !w.model.group) return;
  try { CULL.drop(w.model.group); } catch (_) {}
  scene.remove(w.model.group);
  w.model = null;
}
function clearWorkerModels() { for (const w of workers) removeWorkerModel(w); }
function hireWorker(tierIdx) {
  if (!activeWorld) { toast('🌍 İşçi almak için önce bir dünya oluştur'); return; }
  const t = WORKER_TIERS[clamp(tierIdx | 0, 0, WORKER_TIERS.length - 1)];
  if (workers.length >= WORKER_MAX) { toast('👷 En fazla ' + WORKER_MAX + ' işçi kaptan alabilirsin'); return; }
  if (!Prestige.workerUnlocked(t.tier)) { toast('🔒 ' + t.name + ' — Prestij ' + Prestige.workerReq(t.tier) + ' seviyesinde açılır', 'warn', 'sistem'); return; }
  if (money < t.price) { moneyWarn(); return; }
  if (!harborIslands.length) { toast('⚓ İşe alım için liman gerekli'); return; }
  money -= t.price;
  const home = nearestHarbor().I || harborIslands[0];
  const w = {
    id: workerSeq++, tier: t.tier,
    name: CAPTAIN_NAMES[(workers.length + Math.floor(rnd(0, CAPTAIN_NAMES.length))) % CAPTAIN_NAMES.length],
    shipIdx: t.shipIdx,
    x: home.dock.x, z: home.dock.z,
    th: rnd(0, 6.283), v: 0,
    state: 'loading', t: 3, fromId: home.harborId, toId: null, job: null,
    earned: 0, deliveries: 0, homeId: home.harborId
  };
  spawnWorkerModel(w);
  workers.push(w);
  updateMoney(); saveGame(); updateWorkerHud();
  toast('👷 ' + w.name + ' işe alındı! Günlük maaş ' + fmt(t.salary) + ' ₺ · ' + getModel(t.shipIdx).name);
  renderWorkerCaptains($('subBody'));
}
function fireWorker(id) {
  const i = workers.findIndex(w => w.id === id);
  if (i < 0) return;
  removeWorkerModel(workers[i]);
  workers.splice(i, 1);
  saveGame(); updateWorkerHud();
  toast('👋 İşçi kaptan işten çıkarıldı');
  renderWorkerCaptains($('subBody'));
}
function chooseWorkerRoute(w) {
  const from = harborById.get(w.fromId) || harborIslands[0];
  if (!from) { w.state = 'idle'; return; }
  const dests = otherHarbors(from);
  if (!dests.length) { w.state = 'idle'; return; }
  const t = WORKER_TIERS[w.tier];
  // Yavaş kaptanlar yakın limanı tercih eder → günlük kazanç/maaş dengesi.
  // Sıralama yalnız KARŞILAŞTIRMA gerektirir → sqrt yerine kareli mesafe (Math.hypot yerine d²).
  const fx = from.x, fz = from.z;
  const ranked = dests.map(h => ({ h, d2: (h.x - fx) * (h.x - fx) + (h.z - fz) * (h.z - fz) })).sort((a, b) => a.d2 - b.d2);
  const pick = ranked[Math.min(ranked.length - 1, Math.floor(rnd(0, Math.min(2, ranked.length))))];
  const dist = Math.sqrt(pick.d2);                 // ödül için gerçek mesafe yalnız seçilen limanda
  const vip = Math.random() < 0.04;
  const reward = Math.round((280 + dist * 0.55) * (vip ? 3 : 1) * (1 + t.tier * 0.25));
  w.fromId = from.harborId; w.toId = pick.h.harborId;
  w.job = { reward, vip, dist };
  w.state = 'sailing'; w.t = 0;
}
function deliverWorker(w, to) {
  const job = w.job;
  if (!job || !to) { w.state = 'loading'; w.t = 1.5; w.toId = null; return; }
  const gain = prestigeGain(job.reward);
  money += gain;
  w.earned += gain; w.deliveries++;
  stats.workerDeliveries = (stats.workerDeliveries || 0) + 1;
  addHarborRep(to.harborId, 1);
  cargoDelivered++;
  updateMoney();
  logNote('👷 ' + w.name + ': ' + (job.vip ? '💎 VIP' : '📦') + ' teslimat → ' + (to.harborName || to.name) + ' +' + fmt(gain) + ' ₺');
  showWorkerPop(w.name + ' · +' + fmt(gain) + ' ₺', (to.harborName || to.name || 'Liman') + ' · ' + (job.vip ? '💎 VIP kargo' : '📦 kargo'));
  w.x = to.dock.x; w.z = to.dock.z; w.v = 0;
  w.fromId = to.harborId; w.toId = null; w.job = null;
  w.state = 'loading'; w.t = 2.5;
  saveGame(); updateWorkerHud();
}

/* İskele trafik verisi: kare başına bir kez hazırlanır, işçi başına tekrar taranmaz. */
const _workBusyDock = new Map();
function workerIslandGuard(w) {
  for (let k = 0; k < ISLANDS.length; k++) {
    const I = ISLANDS[k];
    const dx = w.x - I.x, dz = w.z - I.z, d2 = dx * dx + dz * dz;
    // Kıyı yarıçapının ulaşabileceği en uzak mesafe (shoreMax ≤ R*1.18). Bunun dışındaki ada
    // bu işçiyi itemez → pahalı shoreAt()/atan2/sqrt atlanır. Sonuç BİREBİR aynıdır.
    const reach = (I.shoreMax || I.R * 1.18) + 6;
    if (d2 > reach * reach) continue;
    const d = Math.sqrt(d2);
    if (d < 1e-3) { w.x += 1; continue; }
    const shore = (I.shore ? shoreAt(I, Math.atan2(dz, dx)) : I.R * 0.95) + 6;
    if (d < shore) {
      w.x = I.x + (dx / d) * shore;
      w.z = I.z + (dz / d) * shore;
      w.v *= 0.5;
    }
  }
}
function workerSteer(w, tx, tz) {
  let steer = Math.atan2(tx - w.x, tz - w.z);
  for (let k = 0; k < ISLANDS.length; k++) {
    const I = ISLANDS[k];
    const ix = I.x - w.x, iz = I.z - w.z;
    const di2 = ix * ix + iz * iz;
    // Ada bu işçiyi etkileyebileceği en uzak mesafe: min(460, shoreMax+210). Bu sınırın
    // dışındaki ada ne "keep" ne "ileri kaçınma" dalına girer → atlanır (davranış aynı).
    const reach = (I.shoreMax || I.R * 1.18) + 210;
    const limit = reach < 460 ? reach : 460;
    if (di2 > limit * limit) continue;
    const di = Math.sqrt(di2);
    const shore = (I.shore ? shoreAt(I, Math.atan2(w.z - I.z, w.x - I.x)) : I.R * 0.95);
    const keep = shore + 60;
    if (di < keep) {
      // Ada çemberindeyiz: hedefe en yakın teğet yönünde dolaş (radyal kaçış yerine)
      const toIsl = Math.atan2(ix, iz);              // işçiden adaya doğru yön
      const tangA = toIsl + Math.PI / 2, tangB = toIsl - Math.PI / 2;
      const da = Math.abs(Math.atan2(Math.sin(tangA - steer), Math.cos(tangA - steer)));
      const db = Math.abs(Math.atan2(Math.sin(tangB - steer), Math.cos(tangB - steer)));
      let next = da < db ? tangA : tangB;
      // Çok derindeyse hafifçe dışa doğru harmanla
      if (di < keep - 30) {
        const away = Math.atan2(w.x - I.x, w.z - I.z);
        const sx = Math.sin(next) * 0.7 + Math.sin(away) * 0.3;
        const sz = Math.cos(next) * 0.7 + Math.cos(away) * 0.3;
        next = Math.atan2(sx, sz);
      }
      steer = next;
    } else {
      // Ada önümüzdeyse teğet yönde kaç
      const ahead = ix * Math.sin(w.th) + iz * Math.cos(w.th);
      if (ahead > 0 && di < keep + 150) {
        const cross = ix * Math.cos(w.th) - iz * Math.sin(w.th);
        steer += (cross > 0 ? -1 : 1) * 0.6;
      }
    }
  }
  return steer;
}
/* ---- İŞÇİ AYIRMA (Phase 2) ----
   Mevcut davranış birebir korunur: minimum 17 birim mesafe, çakışınca iki tarafa yarım itme.
   - Küçük işçi sayısında (≤4) doğrudan çift karşılaştırması en hızlısıdır.
   - İşçi sayısı artınca O(n²) yerine Spatial Hash Grid kullanılır: her işçi yalnız kendi
     hücresi ve 8 komşu hücredeki işçilerle karşılaştırılır. Aynı çift iki kez hesaplanmaz.
   Uzaklık karşılaştırmaları kareli mesafeyle yapılır → gereksiz sqrt/hypot yok. */
const WORKER_SEP_MIN = 17;        // minimum ayrılma mesafesi (metre) — eski kural
const WORKER_SEP_CELL = 17;       // grid hücre boyutu = minD → minD çiftleri komşu hücrede
const _sepBuckets = new Map();    // hücre anahtarı → işçi dizisi (yeniden kullanılır)
const _sepKeyArr = [];            // bu karede dolu hücre anahtarları
const _sepKeyX = [], _sepKeyZ = [];   // dolu hücrelerin koordinatları (komşu aramasında Math.floor tekrarı yok)
const _SEP_NBR = [[1, 0], [1, 1], [1, -1], [0, 1]];   // ileri komşu yönleri (her çift bir kez)
// İki hücrenin işçileri arasında ayırma uygular; çift başına yalnız düşük indeksli işçi "a" olur.
function _sepApply(arrA, arrB, minD, minD2) {
  for (let p = 0; p < arrA.length; p++) {
    const a = arrA[p];
    for (let q = 0; q < arrB.length; q++) {
      const b = arrB[q];
      if (b._seq <= a._seq) continue;
      let dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 >= minD2) continue;
      let d = Math.sqrt(d2);
      if (d < 0.01) { dx = rnd(-1, 1); dz = rnd(-1, 1); d = Math.sqrt(dx * dx + dz * dz) || 1; }
      const push = (minD - d) * 0.5, nx = dx / d, nz = dz / d;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
    }
  }
}
function workerSeparationPairs() {
  const n = workers.length, minD = WORKER_SEP_MIN, minD2 = minD * minD;
  for (let i = 0; i < n; i++) {
    const a = workers[i];
    for (let j = i + 1; j < n; j++) {
      const b = workers[j];
      let dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 >= minD2) continue;                          // uzak çift → sqrt/push YOK
      let d = Math.sqrt(d2);
      if (d < 0.01) { dx = rnd(-1, 1); dz = rnd(-1, 1); d = Math.sqrt(dx * dx + dz * dz) || 1; }
      const push = (minD - d) * 0.5, nx = dx / d, nz = dz / d;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
    }
  }
}
function workerSeparationGrid() {
  const n = workers.length, minD = WORKER_SEP_MIN, minD2 = minD * minD, cell = WORKER_SEP_CELL;
  _sepBuckets.clear(); _sepKeyArr.length = 0; _sepKeyX.length = 0; _sepKeyZ.length = 0;
  for (let i = 0; i < n; i++) {
    const w = workers[i];
    w._seq = i;
    const cx = Math.floor(w.x / cell), cz = Math.floor(w.z / cell);
    const key = ((cx & 0xffff) * 65536) + (cz & 0xffff);
    let arr = _sepBuckets.get(key);
    if (!arr) { arr = []; _sepBuckets.set(key, arr); _sepKeyArr.push(key); _sepKeyX.push(cx); _sepKeyZ.push(cz); }
    arr.push(w);
  }
  const KN = _sepKeyArr.length;
  for (let s = 0; s < KN; s++) {
    const arr = _sepBuckets.get(_sepKeyArr[s]);
    _sepApply(arr, arr, minD, minD2);                       // hücre içi çiftler
    const cx = _sepKeyX[s], cz = _sepKeyZ[s];
    for (let k = 0; k < 4; k++) {                           // 4 ileri komşu (her hücre çifti bir kez)
      const nkey = (((cx + _SEP_NBR[k][0]) & 0xffff) * 65536) + ((cz + _SEP_NBR[k][1]) & 0xffff);
      const b2 = _sepBuckets.get(nkey);
      if (b2) _sepApply(arr, b2, minD, minD2);
    }
  }
}
/* İşçi ayırma stratejisi (ÖLÇÜME göre seçilir — tools/perf-test.mjs):
   Kareli-mesafeli ikili karşılaştırma küçük/orta işçi sayısında en hızlısıdır (sqrt yok).
   Spatial Hash Grid, işçi sayısı ~100'ü aştığında belirgin biçimde hızlanır (ölçüm:
   n=200'de ~2x, n=400'de ~2.5x). Eşiğin altında grid kurulum yükü (Map) kazancından fazladır.
   Oyun en fazla WORKER_MAX (şu an 3) işçi kullanır → normalde ikili yöntem çalışır; grid,
   kapasite artırılırsa ölçeklenmeyi sağlar. */
const WORKER_SEP_GRID_MIN = 120;
function workerSeparate() {
  if (workers.length >= WORKER_SEP_GRID_MIN) workerSeparationGrid();
  else workerSeparationPairs();
}
/* ---- GAMEPASS: GEMİ İŞÇİLERİ BALIK TUTMA ----
   Yalnız çevrimiçi simülasyonda (updateWorkers çağrılırken) çalışır; çevrimdışı
   kazanç üretmez. Çalışan (görevde, rest olmayan) en az bir işçi varken her
   60 saniyede 1 rastgele balık oyuncunun envanterine eklenir. Aynı GamePass
   birden fazla balık üretmez (tek sayaç, dakikada en fazla 1). */
function updateWorkerFishing(dt) {
  const step = GamePass.workerFishStep(workerFishT, dt, workers.some(w => !w.rest));
  workerFishT = step.acc;
  if (!step.catch) return;
  const pool = FISH.filter(f => !f.special);      // mevcut türler (Köpek Balığı özel avdır)
  if (!pool.length) return;
  const f = pool[(Math.random() * pool.length) | 0];
  inv.push({ t:'fish', name:f.name, value: Math.round(f.value * FISH_VALUE_MUL), fresh: gameHours() });
  caught[f.name] = (caught[f.name] | 0) + 1;
  stats.fish = (stats.fish || 0) + 1;
  checkAchievements();
  saveGame();
  if (harborOpen && harborScreen === 'sell') { try { renderHarbor(); } catch (_) {} }
  showWorkerPop('🎣 İşçi balık tuttu: ' + f.name, 'Envantere eklendi · ' + fmt(Math.round(f.value * FISH_VALUE_MUL)) + ' ₺');
}
function updateWorkers(dt) {
  // GamePass "Gemi İşçileri Balık Tutma": çalışan işçi varsa dakikada 1 balık (işçi yoksa sayaç sıfırlanır)
  updateWorkerFishing(dt);
  if (!workers.length) return;
  /* ---- İSKELE TRAFİK YÖNETİCİSİ (Phase 2) ----
     Önceden her seyreden işçi, "aynı iskeleye giden/kimin önce varacağı" bilgisini bulmak için
     TÜM işçileri tarıyordu (O(n²)). Şimdi bu ortak trafik verisi kare başına BİR kez hazırlanır:
       1) seyreden işçilere hedef iskelesi + iskeleye uzaklığı önceden hesaplanır,
       2) her hedef iskele için "iskelede yükleme yapan işçi var mı" bir kez çıkarılır.
     Böylece işçi başına tekrar eden liman araması ve hypot hesabı kalkar. */
  _workBusyDock.clear();
  for (let i = 0; i < workers.length; i++) {
    const o = workers[i];
    o._dock = null; o._dockDist = 0;
    if (o.rest || o.state !== 'sailing' || !o.toId) continue;
    const h = harborById.get(o.toId);
    const dk = h && h.dock ? h.dock : null;
    if (!dk) continue;
    o._dock = dk;
    const dx = o.x - dk.x, dz = o.z - dk.z;
    o._dockDist = Math.sqrt(dx * dx + dz * dz);
  }
  for (let i = 0; i < workers.length; i++) {
    const o = workers[i];
    if (!o._dock || _workBusyDock.has(o.toId)) continue;
    const dk = o._dock; let busy = false;
    for (let j = 0; j < workers.length; j++) {
      const p = workers[j];
      if (p.state !== 'loading') continue;
      const dx = p.x - dk.x, dz = p.z - dk.z;
      if (dx * dx + dz * dz < 2025) { busy = true; break; }   // 45² → sqrt yok
    }
    _workBusyDock.set(o.toId, busy);
  }
  for (const w of workers) {
    if (!w.model) spawnWorkerModel(w);
    if (w.rest) {   // atölyeden "görevden çıkarıldı": AI durur, gemi yerinde bekler
      if (w.state === 'sailing') { w.state = 'loading'; w.t = 0; w.job = null; w.toId = null; }
      w.v *= 0.9;
      if (w.model) {
        w.model.group.position.set(w.x, waveH(w.x, w.z, T) * 0.55, w.z);
        w.model.group.rotation.set(0, w.th, 0, 'YXZ');
      }
      continue;
    }
    if (w.state === 'idle') chooseWorkerRoute(w);
    if (w.state === 'loading') {
      w.t -= dt;
      if (w.t <= 0) chooseWorkerRoute(w);
    } else if (w.state === 'sailing') {
      const to = harborById.get(w.toId);
      if (!to || !to.dock) { chooseWorkerRoute(w); continue; }
      const dock = to.dock;
      // Hedefe uzaklık ve "iskelede yükleme var mı" önceden hesaplandı (kare başına bir kez).
      const dDock = w._dockDist || Math.hypot(dock.x - w.x, dock.z - w.z);
      let loading = !!_workBusyDock.get(w.toId), closer = false;
      if (dDock < 100) {
        // Yalnız kendi iskelesine giden işçiler karşılaştırılır (O(n²) yerine hedef başına grup).
        for (const o of workers) {
          if (o === w) continue;
          if (o.toId === w.toId && o.state === 'sailing') {
            const od = o._dockDist;
            if (od < dDock - 6 || (Math.abs(od - dDock) <= 6 && o.id < w.id)) { closer = true; break; }
          }
        }
      }
      const wait = dDock < 100 && (loading || closer);
      let tx = dock.x, tz = dock.z;
      if (wait) {
        const ang = dDock > 1 ? Math.atan2(w.x - dock.x, w.z - dock.z) : w.th;
        tx = dock.x + Math.sin(ang) * 85;
        tz = dock.z + Math.cos(ang) * 85;
      }
      const steer = workerSteer(w, tx, tz);
      const diff = Math.atan2(Math.sin(steer - w.th), Math.cos(steer - w.th));
      w.th += clamp(diff, -1.6 * dt, 1.6 * dt);
      const baseTv = (WORKER_TIERS[w.tier] ? WORKER_TIERS[w.tier].speed : 0.45) * 16;
      const tv = baseTv * (wait ? 0.35 : 1);
      w.v += (tv - w.v) * (1 - Math.exp(-dt * 0.8));
      w.x += Math.sin(w.th) * w.v * dt;
      w.z += Math.cos(w.th) * w.v * dt;
      if (!wait && dDock < 30) { deliverWorker(w, to); _workBusyDock.set(to.harborId, true); continue; }
    }
    workerIslandGuard(w);
    // Oyuncu gemisiyle iç içe geçmesin
    if (ship.model) {
      const pdx = w.x - ship.x, pdz = w.z - ship.z;
      let pd = Math.hypot(pdx, pdz);
      if (pd < 0.01) { pd = 0.01; }
      const pr = 6.5 + ship.model.B * 0.5;
      if (pd < pr) {
        w.x = ship.x + (pdx / pd) * pr;
        w.z = ship.z + (pdz / pd) * pr;
        w.v *= 0.2;
      }
    }
    if (w.model) {
      const m = w.model;
      m.group.position.set(w.x, waveH(w.x, w.z, T) * 0.55, w.z);
      m.group.rotation.set(0, w.th, Math.sin(T * 0.9 + w.id) * 0.02, 'YXZ');
      try { GLB.animateParts(m, dt, { v: w.v }); } catch (_) {}   // GLB yelken/çark/pervane
    }
  }
  workerSeparate();
  workerHudT += dt;
  if (workerHudT > 0.5) { workerHudT = 0; if (menuOpen) renderMenuWorkerPanel(); }
}
/* İşçi teslimatı — başarım divi gibi sağ üstten gelir, kısa süre sonra gider */
function showWorkerPop(title, sub) {
  const el = $('workerPop'); if (!el) return;
  el.innerHTML = '<div class="ach-ico">👷</div><div><div class="ach-cap">İşçi Teslimatı</div>'
    + '<div class="ach-name2">' + esc(title) + '</div>'
    + '<div style="font-size:11px;opacity:.85;margin-top:2px">' + esc(sub) + '</div></div>';
  el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3300);
  beep();
}
/* ESC menüsünün sağ tarafındaki işçi paneli (eski HUD panelinin yerine) */
function renderMenuWorkerPanel(force) {
  const el = $('menuWorkerPanel'); if (!el) return;
  if (!workers.length) {
    if (_mwpSig !== 'empty') { _mwpSig = 'empty'; el.classList.remove('show'); el.innerHTML = ''; }
    return;
  }
  // Phase 2: panel her 0.5 sn yeniden kuruluyordu. İçerik değişmediyse (aynı durum/maaş/sayaç)
  // innerHTML'i YENİDEN üretme → gereksiz DOM yazımı ve string birleştirme yok.
  const nextH = Math.max(0, 24 - tod);
  let sig = workers.length + '|' + (money < 0 ? 1 : 0) + '|' + nextH.toFixed(1);
  for (const w of workers) sig += '|' + w.id + ':' + w.state + ':' + w.deliveries + ':' + Math.round(w.earned) + ':' + (w.toId || '');
  if (!force && sig === _mwpSig) { el.classList.add('show'); return; }
  _mwpSig = sig;
  el.classList.add('show');
  const total = workerSalaryTotal();
  let html = '<div class="mwp-head"><span>👷 İşçi Kaptanlar</span><span class="mwp-total">' + workers.length + ' / ' + WORKER_MAX + '</span></div>';
  for (const w of workers) {
    const tier = WORKER_TIERS[w.tier] || WORKER_TIERS[0];
    const cls = w.state === 'sailing' ? 'sailing' : w.state === 'loading' ? 'loading' : '';
    html += '<div class="mwp-row"><div class="mwp-top"><span class="mwp-dot ' + cls + '"></span>'
      + '<span class="mwp-name">' + esc(w.name) + ' <span style="font-weight:600;color:#8fd8ff">· ' + esc(tier.name) + '</span></span>'
      + '<span class="mwp-earn">+' + fmt(w.earned) + ' ₺</span></div>'
      + '<div class="mwp-meta">' + esc(workerStatusText(w)) + ' · ' + w.deliveries + ' teslimat · 💼 ' + fmt(tier.salary) + ' ₺/gün</div></div>';
  }
  html += '<div class="mwp-foot">Günlük toplam maaş <b>' + fmt(total) + ' ₺</b> · sonraki ödeme ~' + nextH.toFixed(1) + ' sa'
    + '<br>Maaşlar gece 00:00\'da ödenir' + (money < 0 ? ' · <b style="color:#ff8a8a">Kasa ekside!</b>' : '') + '</div>';
  el.innerHTML = html;
}
function updateWorkerHud() { renderMenuWorkerPanel(); }
function payWorkerSalaries() {
  if ((!workers.length && !ingotWorkers.length) || sandbox) return;
  const total = workerSalaryTotal() + ingotSalaryTotal();
  if (total <= 0) return;
  money -= total;                                  // para yetmezse negatif kalır (kırmızı)
  updateMoney(); saveGame();
  logNote('💼 Günlük işçi maaşları ödendi: -' + fmt(total) + ' ₺ · Kasa ' + fmt(money) + ' ₺');
  toastThrottle('salary', 2600, '💼 İşçi maaşları: -' + fmt(total) + ' ₺' + (money < 0 ? ' · Kasa ekside!' : ''),
    money < 0 ? 'warn' : 'success');
  updateWorkerHud();
}

function buildCargoBox(count, vip) {
  const g = new THREE.Group();
  const n = clamp((count | 0) || 1, 1, 6);
  const wood = withTexture(M(0xb07a42, 0.85), 'plank', 2, 2);
  const strap = M(0x5a5f66, 0.5, 0.4), rope = M(0x8a7350, 0.9);
  const goldMat = M(0xd9b24a, 0.25, 0.95);
  const boxW = 1.20, boxH = 0.90, boxD = 0.95, gap = 0.08;
  const perRow = n <= 2 ? n : 3;
  const rows = Math.ceil(n / perRow);
  let placed = 0;
  for (let r = 0; r < rows; r++) {
    const cols = Math.min(perRow, n - placed);
    for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (boxW + gap);
      const y = boxH / 2 + r * (boxH + gap), z = 0;
      g.add(mbox(boxW, boxH, boxD, wood, x, y, z));
      g.add(mbox(boxW + 0.06, 0.10, boxD + 0.04, strap, x, y + 0.27, z));
      g.add(mbox(boxW + 0.06, 0.10, boxD + 0.04, strap, x, y - 0.27, z));
      g.add(mbox(0.08, boxH + 0.04, boxD + 0.04, rope, x, y, z));
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.34),
        new THREE.MeshStandardMaterial({ color:0xf2e6c8, roughness:0.9 }));
      label.position.set(x, y + 0.07, z + boxD / 2 + 0.006); g.add(label);
      if (vip) {
        g.add(mbox(boxW + 0.08, 0.05, boxD + 0.06, goldMat, x, y + boxH / 2 + 0.01, z));
        g.add(mbox(0.14, 0.16, 0.06, goldMat, x, y - 0.04, z + boxD / 2 + 0.03));
      }
      placed++;
    }
  }
  if (vip) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.03, 8, 48),
      new THREE.MeshBasicMaterial({ color:0xffd24a, transparent:true, opacity:0.55 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.03; g.add(ring);
  }
  return g;
}
let harborSelJob = null;
function renderHarborCargo(body, I) {
  const jobs = ensureCargoJobs(I), free = cargoSpaceLeft();
  const repLv = harborRepLevel(I.harborId), repN = harborRepCount(I.harborId);
  const wrap = document.createElement('div');
  wrap.className = 'hb-cards';
  // ---- TESLİM: bu limana ait paketler (otomatik değil, butonla) ----
  const here = cargo.filter(c => c.toId === I.harborId);
  if (here.length) {
    const sum = here.reduce((s, c) => s + cargoPay(c).pay, 0);
    const hd = document.createElement('div');
    hd.className = 'hb-sec';
    hd.textContent = `🚚 Bu limana ${here.length} paket · ${fmt(sum)} ₺`;
    wrap.appendChild(hd);
    here.forEach(c => {
      const rem = c.expires == null ? null : c.expires - gameHours();
      const row = document.createElement('div');
      row.className = 'hb-deliver' + (c.vip ? ' vip' : '');
      const info = document.createElement('div');
      info.className = 'd-info';
      info.innerHTML = `<div class="d-t">${c.vip ? '💎 VIP' : '📦'} ${c.tons} ton</div>`
        + `<div class="d-s">${esc(c.fromName)} → ${esc(c.toName)}`
        + (rem == null ? '' : ' · ⏱ ' + (rem > 0 ? rem.toFixed(1) + ' sa' : 'süre doldu')) + '</div>';
      const b = document.createElement('button');
      b.className = 'mini-btn'; b.type = 'button';
      b.style.borderColor = 'rgba(60,230,176,.6)';
      b.textContent = 'Teslim Et +' + fmt(cargoPay(c).pay) + ' ₺';
      b.addEventListener('click', () => deliverCargoOne(I, c));
      row.append(info, b);
      wrap.appendChild(row);
    });
  }
  const head = document.createElement('div');
  head.className = 'hb-sec';
  head.innerHTML = `📦 Kapasite ${cargo.length}/${cargoCap()} · ${cargoTotalTons()} ton · boş ${free}`
    + ` · ⭐ Lv ${repLv} · ${repN} teslimat`;
  wrap.appendChild(head);
  if (cargo.length) {
    const carry = document.createElement('div');
    carry.className = 'hb-hintrow';
    carry.innerHTML = '🧭 <span>Taşınan: ' + cargoDestMarks().map(d => (d.vip ? '💎' : '📦') + esc(d.name) + ' ×' + d.n).join(' · ') + '</span>';
    wrap.appendChild(carry);
  }
  if (!jobs.list.length) {
    const e = document.createElement('div');
    e.className = 'hb-empty';
    e.innerHTML = `<div class="e-ico">🌊</div><div class="e-t">Kargo ilanı yok</div>
      <div class="e-d">Bu dünyada tek liman var — teslimat için ikinci bir liman gerekir.</div>`;
    wrap.appendChild(e);
    body.appendChild(wrap);
    return;
  }
  for (const j of jobs.list) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'hb-cargo' + (j.vip ? ' vip' : '') + (harborSelJob === j.id ? ' sel' : '');
    card.disabled = !!j.done || free <= 0;
    card.innerHTML = `<div class="c-top"><span>${esc(j.fromName)} → ${esc(j.toName)}</span>${j.vip ? '<span class="c-badge">💎 VIP</span>' : ''}</div>`
      + `<div class="c-route">${j.done ? 'Teslimat tamamlandı' : esc(j.toName) + ' limanına teslimat'}</div>`
      + `<div class="c-meta"><span class="c-chip">📦 ${j.n} paket</span><span class="c-chip">⚖ ${j.tons} ton/paket</span>`
      + `<span class="c-chip">📏 ${j.dist} m</span><span class="c-chip">⏱ ${j.hours} sa</span></div>`
      + `<div class="c-foot"><span>Kazanç</span><span class="c-pay">+${fmt(j.reward * Math.max(0, j.n))} ₺`
      + `<small>+%${Math.round((j.bonus || 0) * 100)} zamanında</small></span></div>`;
    card.addEventListener('click', () => { harborSelJob = j.id; renderHarbor(); });
    wrap.appendChild(card);
  }
  body.appendChild(wrap);
}
function syncHarborCargoStage(I) {
  const nameEl = $('harborStageName'), tagEl = $('harborStageTag'), sell = $('harborStageSell');
  if (!sell) return;
  const jobs = ensureCargoJobs(I);
  previewFitK = 1.02;
  // Bu limana teslim edilecek paket varsa birincil işlem TESLİMAT olur
  const here = cargo.filter(c => c.toId === I.harborId);
  if (here.length) {
    const sum = here.reduce((s, c) => s + cargoPay(c).pay, 0);
    const tons = here.reduce((s, c) => s + c.tons, 0);
    const anyVip = here.some(c => c.vip);
    if (nameEl) nameEl.textContent = '🚚 Teslimat Hazır';
    if (tagEl) tagEl.textContent = here.length + ' paket · ' + tons + ' ton · 3D kargo vitrini';
    const key = 'cargo-deliver:' + here.length + (anyVip ? 'v' : '');
    if (stageModelKey !== key) { stageModelKey = key; showPreview(buildCargoBox(here.length, anyVip)); }
    sell.innerHTML = '';
    const card = document.createElement('div'); card.className = 'hb-actioncard';
    card.innerHTML = `<div class="hb-act-k">Teslim ödemesi</div><div class="hb-act-v">${fmt(sum)} ₺</div>`
      + `<div class="hb-act-d">Kapasite <b>${cargo.length}/${cargoCap()}</b> · ${here.length} paket bu limanda`
      + (anyVip ? ' · 💎 VIP paket var' : '') + '</div>';
    sell.appendChild(card);
    const b = document.createElement('button'); b.className = 'stage-sell'; b.type = 'button';
    b.innerHTML = `<span>${here[0].vip ? '💎' : '📦'} 1 Paket Teslim Et</span><span class="pr">+${fmt(cargoPay(here[0]).pay)} ₺</span>`;
    b.addEventListener('click', () => deliverCargoOne(I, here[0]));
    sell.appendChild(b);
    const hint = document.createElement('div'); hint.className = 'stage-hint';
    hint.textContent = 'Her paket TEK TEK teslim edilir · listeden paket seçebilirsin';
    sell.appendChild(hint);
    return;
  }
  const j = jobs.list.find(x => x.id === harborSelJob && !x.done) || jobs.list.find(x => !x.done) || null;
  harborSelJob = j ? j.id : null;
  sell.innerHTML = '';
  if (!j) {
    if (nameEl) nameEl.textContent = '📦 Kargo';
    if (tagEl) tagEl.textContent = 'İlan kalmadı';
    previewFitK = 1.16;
    if (stageModelKey !== 'ship-cargo') showHarborShipPreview('ship-cargo');
    sell.innerHTML = '<div class="stage-pick">Bu limanda teslimat ilanı kalmadı.<br>Başka bir limana uğrayıp yeni ilanlara bak.</div>';
    return;
  }
  if (nameEl) nameEl.textContent = '📦 ' + j.toName;
  if (tagEl) tagEl.textContent = j.n + ' paket · ' + j.tons + ' ton/paket · ' + j.dist + ' m';
  const key = 'cargo:' + j.id + ':' + j.n + (j.vip ? 'v' : '');
  if (stageModelKey !== key) { stageModelKey = key; showPreview(buildCargoBox(j.n, j.vip)); }
  const take = Math.min(cargoSpaceLeft(), j.n);
  const card = document.createElement('div'); card.className = 'hb-actioncard';
  const shownHours = GamePass.cargoHours(j.hours || 4);
  const gpH = GamePass.cargoBonusHours();
  card.innerHTML = `<div class="hb-act-k">Ödül</div><div class="hb-act-v">${fmt(j.reward * j.n)} ₺</div>`
    + `<div class="hb-act-d">${esc(j.fromName)} → <b>${esc(j.toName)}</b><br>`
    + `<b>${j.n}</b> paket · <b>${j.tons}</b> ton/paket · ⏱ ${shownHours} sa${gpH ? ` <span style="color:#5cf3c1">(GamePass +${gpH})</span>` : ''} · +%${Math.round((j.bonus || 0) * 100)} zamanında bonus`
    + `<br>Kapasite <b>${cargo.length}/${cargoCap()}</b></div>`;
  sell.appendChild(card);
  const b = document.createElement('button'); b.className = 'stage-sell'; b.type = 'button';
  b.innerHTML = take > 0 ? `<span>📦 ${take} Paket Kabul Et</span><span class="pr">+${fmt(j.reward * take)} ₺</span>`
                         : '<span>📦 Kapasite Dolu</span>';
  b.disabled = take <= 0;
  b.addEventListener('click', () => acceptCargoJob(j));
  sell.appendChild(b);
  const hint = document.createElement('div'); hint.className = 'stage-hint';
  hint.textContent = 'Hedef liman haritada 📦 ile işaretlenir · Oraya yanaşınca ödeme yapılır';
  sell.appendChild(hint);
}
function openHarbor(I) {
  if (!I || !I.dock) return;
  if (camMode) setCamMode(0);              // limanda 3. şahıs vitrin kamerası
  harborIsland = I; harborOpen = true;
  ensureMarket(I);
  if (mapOpen) toggleMap();
  if (fishing) { fishing.bobber.visible = fishing.line.visible = false; fishing = null; }
  // Gemiyi iskeleye yanaştır
  ship.x = I.dock.x; ship.z = I.dock.z;
  ship.th = Math.atan2(I.dock.x - I.x, I.dock.z - I.z);
  // Yanaşma anındaki hız ve gaz SAKLANIR → limandan ayrılınca gemi kaldığı
  // yerden devam eder (motorlu gemilerin negatif rölanti gazı geri gitmeye yol açmaz).
  ship.resumeV = Math.max(0, ship.v);
  ship.resumeThr = Math.max(0, ship.thr);
  ship.v = 0; ship.rud = 0; ship.yaw = 0;
  if (ship.model) ship.thr = 0;
  { const _hbO = $('harbor'); if (_hbO) { _hbO.classList.remove('closing'); _hbO.classList.add('open'); } }
  document.body.classList.add('harbor-open');
  setPreviewBg('harbor');
  harborSel = null; harborSelGood = null; stageModelKey = null;
  harborSellQty = 1; borsaQty = 1;
  previewIn = 0; previewDragReset();
  maybeHarborEvent(I);                                    // B6: acil iş kontrolü
  setHarborScreen('home');
  saveGame();
}
function closeHarbor() {
  if (!harborOpen) return;
  harborOpen = false; harborIsland = null; harborScreen = 'home';
  harborSel = null; harborSelGood = null; stageModelKey = null;
  const _hbEl = $('harbor');
  const _hbDone = () => {
    // Yeniden açıldıysa (closing kaldırıldıysa) yanlışlıkla gizleme
    if (_hbEl && _hbEl.classList.contains('closing')) {
      _hbEl.classList.remove('closing'); _hbEl.classList.remove('open');
      document.body.classList.remove('harbor-open');
    }
  };
  if (_hbEl && _hbEl.classList.contains('open') && !_hbEl.classList.contains('closing')) {
    _hbEl.classList.add('closing');
    setTimeout(_hbDone, 340);            // ters (çıkış) animasyonu bitince gizle
  } else {
    _hbDone();
  }
  // Yanaşmadan önceki hareket geri yüklenir: gemi geriye kaymaz, aynı yönde devam eder.
  ship.v = Math.max(0, ship.resumeV || 0);
  ship.thr = Math.max(0, ship.resumeThr || 0);
  ship.rud = 0; ship.yaw = 0;
  clearPreview(); setPreviewBg('studio');
  saveGame();
}
// Tersane vitrini: seçili geminin 3D modeli (boyalar uygulanmış)
function showHarborShipPreview(key) {
  const src = ship.model && ship.model.group ? ship.model.group : builders[ship.idx]().group;
  const clone = cloneNoLights(src);
  clone.rotation.set(0, 0, 0);       // sudaki yalpa (pitch/roll) sıfırlanır → gemi DÜZ durur
  clone.position.set(0, 0, 0);
  showPreview(clone);
  stageModelKey = key || 'ship';
}
// Tersane görünümünde aksiyon rayı: gemi adı + onarım özeti + hasar görselleştirmesi
function syncHarborRepairStage() {
  const nameEl = $('harborStageName'), tagEl = $('harborStageTag'), sell = $('harborStageSell');
  const sname = (ship.model && ship.model.name) || 'Gemin';
  if (nameEl) nameEl.textContent = '🚢 ' + sname;
  if (tagEl) tagEl.textContent = 'Tersane · 3D gemi önizleme';
  const pct = harborHullPct();
  const cost = harborRepairCost();
  // Hasar görselleştirmesi: 3D sahnenin üzerine kırmızı vinyet + gövde rozeti
  const dmg = $('harborDmg');
  if (dmg) {
    const on = pct < 0.999;
    dmg.classList.toggle('on', on);
    dmg.classList.toggle('crit', pct <= 0.3);
    const inner = dmg.querySelector('.hb-dmg-badge');
    if (on) {
      const html = `🔧 Hasar <b>%${Math.round((1 - pct) * 100)}</b> · Gövde <b>${Math.ceil(ship.hull)}/${ship.hullMax}</b>`;
      if (inner) { if (inner.innerHTML !== html) inner.innerHTML = html; }
      else {
        const b = document.createElement('div'); b.className = 'hb-dmg-badge'; b.innerHTML = html; dmg.appendChild(b);
      }
    } else if (inner) inner.remove();
  }
  if (!sell) return;
  sell.innerHTML = '';
  if (repairJob) {                        // Tamir sürüyor: bekleme + çekiç animasyonu
    const card = document.createElement('div'); card.className = 'hb-actioncard';
    card.innerHTML = `<div class="hb-act-k">Tamir sürüyor</div>`
      + `<div class="hb-act-v">🔧 Gemi tamir ediliyor…</div>`
      + `<div class="hb-act-d">Gövde <b>${Math.ceil(ship.hull)} / ${ship.hullMax}</b> · çekiç gemiyi onarıyor</div>`;
    sell.appendChild(card);
    const hint = document.createElement('div'); hint.className = 'stage-hint';
    hint.textContent = 'Tamir bitene kadar bekle — bitince hasar tamamen giderilir';
    sell.appendChild(hint);
    if (tagEl) tagEl.textContent = '🔧 Gemi tamir ediliyor…';
    return;
  }
  const card = document.createElement('div'); card.className = 'hb-actioncard';
  card.innerHTML = `<div class="hb-act-k">Onarım bedeli</div>`
    + `<div class="hb-act-v">${cost > 0 ? fmt(cost) + ' ₺' : 'Gövde Sağlam'}</div>`
    + `<div class="hb-act-d">Gövde <b>${Math.ceil(ship.hull)} / ${ship.hullMax}</b> · `
    + `${cost > 0 ? 'tam onarım tüm hasarı giderir' : 'gövde tam dayanıklılıkta'}</div>`;
  sell.appendChild(card);
  const b = document.createElement('button'); b.className = 'stage-sell'; b.type = 'button';
  b.innerHTML = cost <= 0 ? '<span>✔ Gövde Sağlam</span>' : `<span>🔧 Tam Onar</span><span class="pr">${fmt(cost)} ₺</span>`;
  b.disabled = cost <= 0 || money < cost;
  b.addEventListener('click', () => repairHull(null));
  sell.appendChild(b);
  const part = 30, partCost = Math.max(1, Math.ceil(Math.min(part, ship.hullMax - ship.hull) * 6));
  const b2 = document.createElement('button'); b2.className = 'stage-sell-all'; b2.type = 'button';
  b2.innerHTML = `🔧 30 Onar · <b>${fmt(partCost)} ₺</b>`;
  b2.disabled = (ship.hullMax - ship.hull) < 0.5 || money < partCost;
  b2.addEventListener('click', () => repairHull(part));
  sell.appendChild(b2);
  const hint = document.createElement('div'); hint.className = 'stage-hint';
  hint.textContent = 'Onarım sürelidir — hasar büyüdükçe süre uzar';
  sell.appendChild(hint);
}
const HARBOR_SCREENS = ['home', 'sell', 'cargo', 'borsa', 'repair', 'workshop'];
function setHarborScreen(view) {
  harborScreen = HARBOR_SCREENS.includes(view) ? view : 'home';
  stageModelKey = null;                 // ekran değişince 3D vitrin yeniden kurulur
  previewIn = 0;                        // 3D model yumuşak fade-in yapsın (ani geçiş olmaz)
  if (harborScreen === 'borsa') borsaQty = 1;
  if (harborOpen) renderHarbor();
}
// Liman vitrini: seçili envanter öğesi (yoksa gemi)
let harborSel = null;        // { t:'fish'|'ore', name }
let harborSelGood = null;    // borsa grafiğinde seçili mal key
let harborSellQty = 1;       // Satış ekranı adet seçici
let borsaQty = 1;            // Borsa ekranı adet seçici

/* ---- LİMAN EKRANI ---- */
function harborHullPct() { return clamp(ship.hull / Math.max(1, ship.hullMax), 0, 1); }
function harborRepairCost() { return Math.max(0, Math.ceil((ship.hullMax - ship.hull) * 6 * (items.repairkit ? 0.7 : 1))); }
/* ---- TAMİR: süreli (hasar ↑ → süre ↑) + ekran üstü animasyon ----
   Tamir başlatılınca para düşer, arka plan kararır; ekranda beyaz çekiçli
   «Gemi Tamir Ediliyor» yazısı + kalan süre görünür. Bitince gövde tam dolar. */
let repairJob = null;   // sürmekte olan tamir işi ({ t, dur, take, startHull, cost })
function repairOverlay(on) { const el = $('repairOverlay'); if (el) el.classList.toggle('open', !!on); }
function cancelRepair() { repairJob = null; repairOverlay(false); }
function updateRepair(dt) {
  if (!repairJob) return;
  repairJob.t += dt;
  const k = clamp(repairJob.t / repairJob.dur, 0, 1);
  ship.hull = clamp(repairJob.startHull + repairJob.take * k, 0, ship.hullMax);
  const sEl = $('repairSec'); if (sEl) sEl.textContent = String(Math.max(0, Math.ceil(repairJob.dur - repairJob.t)));
  const pEl = $('repairPct'); if (pEl) pEl.textContent = Math.round(k * 100) + '%';
  const tagEl = $('harborStageTag');
  if (tagEl) tagEl.textContent = '🔧 Gemi tamir ediliyor… %' + Math.round(k * 100);
  if (k >= 1) {
    ship.hull = clamp(repairJob.startHull + repairJob.take, 0, ship.hullMax);
    shipHull[ship.idx] = { hull: ship.hull };
    const take = repairJob.take, cost = repairJob.cost;
    repairJob = null; repairOverlay(false);
    toast('🔧 Gövde onarıldı: +' + Math.ceil(take) + ' · -' + fmt(cost) + ' ₺');
    updateMoney(); saveGame();
    if (harborOpen && harborScreen === 'repair') renderHarbor();
  }
}
function repairHull(amount) {
  if (!harborIsland || repairJob) return;
  const need = ship.hullMax - ship.hull;
  if (need <= 0.01) { toast('🔧 Gövde zaten sağlam'); return; }
  const take = amount == null ? need : Math.min(need, amount);
  const cost = Math.max(1, Math.ceil(take * 6 * (items.repairkit ? 0.7 : 1)));
  if (money < cost) { moneyWarn(); return; }
  money -= cost; updateMoney();
  repairJob = { t: 0, dur: clamp(1.5 + take * 0.12, 1.5, 15), take, startHull: ship.hull, cost };
  repairOverlay(true);
  saveGame(); renderHarbor();
  toast('🔧 Gemi tamir ediliyor… (~' + Math.ceil(repairJob.dur) + ' sn)');
}
/* ============================================================
   KURTARMA (RESCUE) — «Gemiyi Kurtar» düğmesiyle manuel limana çekilme
   Ayarlar > Kurtarma ekranındaki düğmeye basınca gemi en yakın limana
   götürülür; ücret limana uzaklıkla artar (para yetmezse kasa eksiye düşer)
   ve bekleme süresi boyunca karartılmış ekranda beyaz ilerleme çubuğu
   gösterilir. Süre bitince gemi iskeleye yanaştırılır + liman açılır.
   OTOMATİK tetikleme yoktur; yalnızca düğme ile çalışır.
============================================================ */
const RESCUE_COST_BASE = 200;        // ₺ sabit taban ücret
const RESCUE_COST_PER_M = 2;         // ₺/m → limana uzaklık başına
const RESCUE_WAIT_MIN = 5;           // sn (en kısa bekleme)
const RESCUE_WAIT_MAX = 40;          // sn (en uzun bekleme)
const RESCUE_WAIT_PER_M = 1 / 120;   // sn/m → 1200 m ≈ 10 sn

let rescueJob = null;        // sürmekte olan kurtarma ({ t, dur, cost, I, dist, reason })
let rescuing = false;        // gemi kurtarma sırasında donar (updateShip bu bayrağı okur)

const rescueCostFor = d => Math.round(RESCUE_COST_BASE + Math.max(0, d) * RESCUE_COST_PER_M);
const rescueWaitFor = d => clamp(RESCUE_WAIT_MIN + Math.max(0, d) * RESCUE_WAIT_PER_M, RESCUE_WAIT_MIN, RESCUE_WAIT_MAX);
function rescueOverlay(on) { const el = $('rescueOverlay'); if (el) el.classList.toggle('open', !!on); }

function startRescue(reason) {
  if (rescueJob || !started || !ship.model) return;
  const nh = nearestHarbor();
  if (!nh.I || !nh.I.dock || !isFinite(nh.d)) { toast('🆘 Kurtarma: menzilde liman yok', 'warn', 'sistem'); return; }
  const I = nh.I;
  const dist = Math.max(0, Math.hypot(ship.x - I.dock.x, ship.z - I.dock.z));
  const cost = rescueCostFor(dist);
  const dur = rescueWaitFor(dist);
  money -= cost; updateMoney();                     // para yetmezse kasa eksiye düşer
  ship.v = 0; ship.thr = 0; ship.rud = 0; ship.yaw = 0;
  rescuing = true;
  rescueJob = { t: 0, dur, cost, I, dist, reason };
  const fill = $('rescueFill'); if (fill) fill.style.width = '0%';
  const sub = $('rescueSub'); if (sub) sub.textContent = '≈ ' + fmt(cost) + ' ₺ · ~' + Math.ceil(dur) + ' sn';
  rescueOverlay(true);
  toast('🆘 Limana götürülüyorsun... (−' + fmt(cost) + ' ₺)', 'warn', 'sistem');
  warnSfx(true);
  saveGame();
}
function updateRescue(dt) {
  if (!rescueJob) return;
  rescueJob.t += dt;
  const k = clamp(rescueJob.t / rescueJob.dur, 0, 1);
  const fill = $('rescueFill'); if (fill) fill.style.width = (k * 100).toFixed(1) + '%';
  const sub = $('rescueSub');
  if (sub) sub.textContent = '≈ ' + fmt(rescueJob.cost) + ' ₺ · ~' + Math.max(0, Math.ceil(rescueJob.dur - rescueJob.t)) + ' sn';
  if (k >= 1) finishRescue();
}
function finishRescue() {
  const job = rescueJob; rescueJob = null; rescuing = false;
  rescueOverlay(false);
  if (job && job.I && job.I.dock) {
    openHarbor(job.I);                              // iskeleye yanaştır + limanı aç
    toast('🆘 Limana ulaştın · −' + fmt(job.cost) + ' ₺', 'success', 'sistem');
  }
  updateMoney(); saveGame();
}
/* «Gemiyi Kurtar» düğmesi: menüden çağrılır → oyuna dönüp kurtarmayı başlatır.
   Otomatik tetikleme YOKTUR; kurtarma yalnızca bu düğmeyle çalışır. */
function rescueNowFromMenu() {
  if (!activeWorld) { toast('⚠️ Önce bir dünya oluştur!', 'warn', 'sistem'); return; }
  if (rescueJob) return;                               // zaten kurtarma sürüyor
  if (!ship.model) { toast('⚠️ Gemi hazır değil', 'warn', 'sistem'); return; }
  if (menuOpen) startGame();                           // menüyü kapat → oyuna dön
  setTimeout(() => startRescue('manual'), 60);         // menü kapanışı otursun
}
/* Belirli sayıda eşya sat (Satış ve Borsa ekranları ortak kullanır) */
function harborSellCount(type, name, count) {
  const I = harborIsland; if (!I) return;
  const want = Math.max(1, count | 0);
  let n = 0, sum = 0;
  for (let i = inv.length - 1; i >= 0 && n < want; i--) {
    const it = inv[i];
    if (it.t !== type || it.name !== name) continue;
    sum += harborItemPrice(I, it); n++; inv.splice(i, 1);
    const g = GOOD_BY_NAME.get(it.t + '|' + it.name);
    if (g) { const st = ensureMarket(I).goods[g.key]; if (st) st.stock = Math.min(st.cap, st.stock + 1); }
  }
  if (!n) return;
  const gain = prestigeGain(sum);
  money += gain; stats.sold = (stats.sold || 0) + n;
  updateMoney(); checkAchievements(); saveGame(); renderHarbor();
  toast('💰 ' + n + '× ' + name + ' satıldı: +' + fmt(gain) + ' ₺');
}
function harborSellGroup(type, name) {
  const I = harborIsland; if (!I) return;
  let n = 0, sum = 0;
  for (let i = inv.length - 1; i >= 0; i--) {
    const it = inv[i];
    if (it.t !== type || it.name !== name) continue;
    const p = harborItemPrice(I, it);
    sum += p; n++; inv.splice(i, 1);
    const g = GOOD_BY_NAME.get(it.t + '|' + it.name);
    if (g) { const st = ensureMarket(I).goods[g.key]; if (st) st.stock = Math.min(st.cap, st.stock + 1); }
  }
  if (!n) return;
  const gain = prestigeGain(sum);
  money += gain; stats.sold = (stats.sold || 0) + n;
  updateMoney(); checkAchievements(); saveGame(); renderHarbor();
  toast('💰 ' + n + '× ' + name + ' satıldı: +' + fmt(gain) + ' ₺');
}
function harborSellAll() {
  const I = harborIsland; if (!I) return;
  const sellables = inv.filter(it => it.t === 'fish' || it.t === 'ore' || it.t === 'ingot');
  if (!sellables.length) { toast('🎒 Satacak balık/maden/külçe yok'); return; }
  const finish = () => {
    let n = 0, sum = 0;
    for (let i = inv.length - 1; i >= 0; i--) {
      const it = inv[i];
      if (it.t !== 'fish' && it.t !== 'ore' && it.t !== 'ingot') continue;
      sum += harborItemPrice(I, it); n++; inv.splice(i, 1);
    }
    if (!n) return;
    const gain = prestigeGain(sum);
    money += gain; stats.sold = (stats.sold || 0) + n;
    updateMoney(); checkAchievements(); saveGame(); renderHarbor();
    toast('💰 ' + n + ' eşya satıldı: +' + fmt(gain) + ' ₺');
  };
  // Envanter kartları teker teker hızlıca silinsin
  const cards = Array.prototype.slice.call(document.querySelectorAll('#harborBody .hb-prod'));
  if (cards.length) {
    cards.forEach((c, i) => { c.style.animationDelay = (i * 45) + 'ms'; c.classList.add('sell-out'); });
    setTimeout(finish, Math.min(650, cards.length * 45 + 300));
  } else finish();
}
// Liman yan paneli: borsa fiyatları ve son değişimler
function renderBorsa(I) {
  const list = $('borsaList'); if (!list || !I) return;
  const h = ensureMarket(I);
  const rows = [];
  let sum = 0, cnt = 0;
  const avail = [];
  for (const g of GOODS) {
    const st = h.goods[g.key]; if (!st) continue;
    avail.push({ g, st });
    sum += st.ratio; cnt++;
  }
  // seçili mal yoksa/limanda yoksa ilkini seç
  if (!avail.some(a => a.g.key === harborSelGood)) harborSelGood = avail.length ? avail[0].g.key : null;
  for (const { g, st } of avail) {
    const price = harborPrice(I, g, st);
    const d = st.delta || 0;
    const bars = barStrip(st.hist, 10);
    rows.push({ d, html: `<div class="borsa-row${g.key === harborSelGood ? ' active' : ''}" data-good="${esc(g.key)}">
      <div class="borsa-ico">${g.icon}</div>
      <div class="borsa-main"><div class="borsa-name">${esc(g.name)}</div><div class="borsa-stock">Stok ${st.stock}/${st.cap}</div></div>
      <div class="borsa-bars">${bars}</div>
      <div class="borsa-price">${fmt(price)} ₺</div>
      <div class="borsa-chg ${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}">${d > 0 ? '▲ +' : d < 0 ? '▼ ' : '• '}${d === 0 ? 'sabit' : fmt(d) + ' ₺'}</div></div>` });
  }
  list.innerHTML = rows.length ? rows.map(r => r.html).join('') : '<div class="borsa-empty">Bu limanda borsa yok</div>';
  list.querySelectorAll('.borsa-row').forEach(row => row.addEventListener('click', () => {
    harborSelGood = row.dataset.good;
    renderHarbor();
  }));
  const avg = cnt ? sum / cnt : 1;
  const el = $('borsaMood');
  if (el) {
    el.textContent = (avg > 1.1 ? 'Yüksek ' : avg < 0.92 ? 'Düşük ' : 'Normal ') + avg.toFixed(2) + '×';
    el.style.color = avg > 1.1 ? '#ff8c7a' : avg < 0.92 ? '#3ce6b0' : '#ffd24a';
  }
  renderBorsaChart(I);
  renderBorsaTrade(I);
}
// satır içi mini sütunlar (son değişimler)
function barStrip(hist, n) {
  if (!Array.isArray(hist) || hist.length < 2) return '';
  const arr = hist.slice(-n - 1);
  const segs = [];
  for (let i = 1; i < arr.length; i++) {
    const dir = arr[i] > arr[i - 1] ? 'up' : arr[i] < arr[i - 1] ? 'down' : '';
    const hgt = Math.abs(arr[i] - arr[i - 1]);
    segs.push({ dir, hgt });
  }
  const mx = Math.max(1, ...segs.map(s => s.hgt));
  return segs.map(s => `<i class="${s.dir}" style="height:${Math.round(20 * (0.28 + 0.72 * s.hgt / mx))}px"></i>`).join('');
}
// Fiyat geçmişini ÇİZGİ grafiği olarak çizer (liman borsa paneli).
function drawPriceChart(cv, hist) {
  if (!cv || !Array.isArray(hist) || !hist.length) return;
  const wrap = cv.parentElement;
  const w = Math.max(120, wrap.clientWidth), hh = Math.max(80, wrap.clientHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr);
  }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, hh);
  const padL = 8, padR = 8, padT = 14, padB = 16;
  const gw = w - padL - padR, gh = hh - padT - padB;
  const mn = Math.min(...hist), mx = Math.max(...hist);
  const span = Math.max(1, mx - mn);
  const yOf = v => padT + gh * (1 - (v - mn) / span);
  const n = hist.length;
  const xOf = i => padL + (n <= 1 ? gw / 2 : gw * i / (n - 1));
  // yatay kılavuz çizgileri
  c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = padT + (gh / 3) * i;
    c.beginPath(); c.moveTo(padL, y); c.lineTo(padL + gw, y); c.stroke();
  }
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([xOf(i), yOf(hist[i])]);
  const rising = hist[n - 1] >= hist[0];
  const lineCol = rising ? '#3ce6b0' : '#ff6b6b';
  // çizgi altı alan dolgusu
  const area = c.createLinearGradient(0, padT, 0, padT + gh);
  area.addColorStop(0, rising ? 'rgba(60,230,176,.30)' : 'rgba(255,107,107,.30)');
  area.addColorStop(1, 'rgba(0,0,0,0)');
  c.beginPath();
  c.moveTo(pts[0][0], padT + gh);
  for (const [x, y] of pts) c.lineTo(x, y);
  c.lineTo(pts[n - 1][0], padT + gh);
  c.closePath(); c.fillStyle = area; c.fill();
  // ana çizgi (yumuşak renk geçişli)
  const lg = c.createLinearGradient(padL, 0, padL + gw, 0);
  lg.addColorStop(0, rising ? 'rgba(60,230,176,.5)' : 'rgba(255,107,107,.5)');
  lg.addColorStop(1, lineCol);
  c.beginPath();
  pts.forEach(([x, y], i) => { if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  c.strokeStyle = lg; c.lineWidth = 2.2; c.lineJoin = 'round'; c.lineCap = 'round';
  c.shadowColor = lineCol; c.shadowBlur = 9; c.stroke(); c.shadowBlur = 0;
  // veri noktaları (kalabalıksa seyrek)
  const stepP = Math.max(1, Math.floor(n / 14));
  for (let i = 0; i < n; i++) {
    if (i % stepP && i !== n - 1) continue;
    const [x, y] = pts[i];
    c.beginPath(); c.arc(x, y, i === n - 1 ? 3.4 : 2.1, 0, Math.PI * 2);
    c.fillStyle = i === n - 1 ? '#ffd24a' : 'rgba(255,255,255,.72)';
    c.fill();
  }
  // en düşük / en yüksek değer etiketleri
  c.font = "700 9px 'Segoe UI',system-ui,sans-serif";
  c.fillStyle = 'rgba(207,226,245,.7)';
  c.textAlign = 'left';  c.fillText(fmt(mx) + ' ₺', padL + 2, Math.max(padT - 4, yOf(mx) - 4));
  c.textAlign = 'right'; c.fillText(fmt(mn) + ' ₺', padL + gw, Math.min(hh - padB + 11, yOf(mn) + 11));
  // son fiyat kesikli çizgisi
  const yLast = pts[n - 1][1];
  c.strokeStyle = 'rgba(255,210,74,.5)'; c.setLineDash([4, 4]); c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(padL, yLast); c.lineTo(padL + gw, yLast); c.stroke();
  c.setLineDash([]);
  // zaman ekseni
  c.fillStyle = 'rgba(207,226,245,.5)';
  c.textAlign = 'left';  c.fillText('geçmiş', padL, hh - 4);
  c.textAlign = 'right'; c.fillText('şimdi', padL + gw, hh - 4);
}
// Büyük grafik: seçili malın fiyat geçmişi — çizgi grafiği
function renderBorsaChart(I) {
  const cv = $('borsaChart'); if (!cv || !I) return;
  const g = GOODS.find(x => x.key === harborSelGood);
  const st = g ? ensureMarket(I).goods[g.key] : null;
  const sel = $('borsaSel');
  const low = $('borsaLow'), high = $('borsaHigh');
  if (!g || !st) {
    if (sel) sel.innerHTML = '<span class="bs-n">Mal seçilmedi</span>';
    if (low) low.textContent = '—';
    if (high) high.textContent = '—';
    return;
  }
  const hist = Array.isArray(st.hist) && st.hist.length ? st.hist : [harborPrice(I, g, st)];
  const price = harborPrice(I, g, st);
  const d = st.delta || 0;
  if (sel) sel.innerHTML = `<span class="bs-dot" style="color:${d > 0 ? '#3ce6b0' : d < 0 ? '#ff6b6b' : '#9fb2c4'}"></span>`
    + `<span class="bs-n">${esc(g.icon + ' ' + g.name)}</span>`
    + `<span class="bs-p">${fmt(price)} ₺</span>`;
  const mn = Math.min(...hist), mx = Math.max(...hist);
  if (low) low.textContent = 'En düşük ' + fmt(mn) + ' ₺';
  if (high) high.textContent = 'En yüksek ' + fmt(mx) + ' ₺';
  // çizgi grafiği (liman paneli ile ana menü Borsa ekranı aynı çizimi paylaşır)
  drawPriceChart(cv, hist);
}

/* ---- BORSA İŞLEM PANELİ: envanterdeki malı piyasa fiyatından sat ---- */
function borsaInvCount(t, name) {
  let n = 0;
  for (const it of inv) if (it.t === t && it.name === name) n++;
  return n;
}
function renderBorsaTrade(I) {
  const box = $('borsaTrade'); if (!box || !I) return;
  const g = GOODS.find(x => x.key === harborSelGood);
  const st = g ? ensureMarket(I).goods[g.key] : null;
  box.innerHTML = '';
  if (!g || !st) {
    box.innerHTML = '<div class="bt-off">Bu limanda işlem yapılabilen mal yok.</div>';
    return;
  }
  const price = harborPrice(I, g, st);
  const have = borsaInvCount(g.t, g.name);
  let sum = 0;
  for (const it of inv) if (it.t === g.t && it.name === g.name) sum += harborItemPrice(I, it);
  const avg = have ? Math.round(sum / have) : 0;
  const n = have ? clamp(borsaQty | 0, 1, have) : 1;
  borsaQty = n;
  const title = document.createElement('div');
  title.className = 'bt-title';
  title.innerHTML = `<span>İşlem · ${esc(g.icon + ' ' + g.name)}</span><span>Stok ${st.stock}/${st.cap}</span>`;
  box.appendChild(title);
  const r1 = document.createElement('div');
  r1.className = 'bt-row';
  r1.innerHTML = `<span>Piyasa fiyatı</span><b>${fmt(price)} ₺</b>`;
  box.appendChild(r1);
  const r2 = document.createElement('div');
  r2.className = 'bt-row';
  r2.innerHTML = `<span>Envanterin</span><b class="bt-green">${have} adet</b>`;
  box.appendChild(r2);
  if (!have) {
    const off = document.createElement('div');
    off.className = 'bt-off';
    off.textContent = 'Bu maldan envanterinde yok. Balık tutarak veya hazine açarak topladıklarını buradan satabilirsin.';
    box.appendChild(off);
    return;
  }
  const qty = document.createElement('div');
  qty.className = 'hb-qty';
  qty.innerHTML = `<button type="button" data-bq="-1" ${n <= 1 ? 'disabled' : ''}>−</button>
    <div class="q-val">${n}<small>adet</small></div>
    <button type="button" data-bq="1" ${n >= have ? 'disabled' : ''}>+</button>
    <button type="button" class="q-all" data-bq="all">Tümü</button>`;
  box.appendChild(qty);
  const total = document.createElement('div');
  total.className = 'bt-row';
  total.style.cssText = 'padding-top:8px;border-top:1px solid rgba(255,255,255,.1)';
  total.innerHTML = `<span>Toplam kazanç</span><b class="bt-green">${fmt(avg * n)} ₺</b>`;
  box.appendChild(total);
  const acts = document.createElement('div');
  acts.className = 'bt-actions';
  const sell = document.createElement('button');
  sell.type = 'button'; sell.className = 'bt-sell';
  sell.textContent = `💰 ${n} Adet Sat`;
  sell.addEventListener('click', () => harborSellCount(g.t, g.name, n));
  acts.appendChild(sell);
  box.appendChild(acts);
  qty.querySelectorAll('[data-bq]').forEach(b => b.addEventListener('click', () => {
    const q = b.dataset.bq;
    if (q === 'all') borsaQty = have;
    else borsaQty = clamp((borsaQty | 0) + (+q), 1, have);
    renderBorsa(I);
  }));
}

function renderHarbor() {
  const I = harborIsland; if (!I) return;
  const root = $('harbor');
  if (root) root.dataset.screen = harborScreen;
  const isRepair = harborScreen === 'repair';
  const isBorsa = harborScreen === 'borsa';
  const main = $('harborMain'), subView = $('harborRepairView');
  if (main) main.classList.toggle('active', !isRepair && !isBorsa);
  if (subView) subView.classList.toggle('active', isRepair);
  // Navigasyon durumları
  document.querySelectorAll('#harbor [data-hview]').forEach(b => {
    const on = b.dataset.hview === harborScreen;
    b.classList.toggle('active', on);
    if (b.dataset.hview === 'borsa') b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const back = $('harborBack');
  if (back) back.style.display = harborScreen === 'home' ? 'none' : '';
  // Başlıklar
  const titles = { home: '🧭 Liman', sell: '🎒 Satış', cargo: '📦 Kargo', borsa: '📈 Borsa', repair: '🔧 Onarım', workshop: '🔥 Atölye' };
  const subTitle = $('harborSubTitle');
  if (subTitle) subTitle.textContent = titles[harborScreen] || '🧭 Liman';
  const reg = regionAt(I.x, I.z);
  $('harborTitle').textContent = '⚓ ' + (I.harborName || I.name || 'Liman');
  $('harborSub').textContent = reg.name + ' · ' + reg.desc;
  // Üst bilgi kartları
  const h = ensureMarket(I);
  let sum = 0, cnt = 0;
  for (const g of GOODS) { const st = h.goods[g.key]; if (st) { sum += st.ratio; cnt++; } }
  const avg = cnt ? sum / cnt : 1;
  const mood = avg > 1.1 ? 'Yüksek' : avg < 0.92 ? 'Düşük' : 'Normal';
  const moodCol = avg > 1.1 ? '#ff8c7a' : avg < 0.92 ? '#3ce6b0' : '#ffd24a';
  const hs = $('harborStats');
  if (hs) hs.innerHTML =
    `<div class="hstat"><span class="k">Kasa</span><span class="v ${money < 0 ? 'red' : ''}" style="${money < 0 ? 'color:#ff5a5a' : ''}">${sandbox ? '∞' : fmt(money) + ' ₺'}</span></div>` +
    `<div class="hstat"><span class="k">Gövde</span><span class="v ${harborHullPct() > 0.55 ? 'green' : ''}">${Math.ceil(ship.hull)} / ${ship.hullMax}</span></div>` +
    `<div class="hstat"><span class="k">İtibar</span><span class="v" style="color:#ffd24a">Lv ${harborRepLevel(I.harborId)}</span></div>` +
    `<div class="hstat"><span class="k">Piyasa</span><span class="v" style="color:${moodCol}">${mood}</span></div>`;
  // Hasar overlay'i yalnız onarım ekranında görünür
  const dmg = $('harborDmg');
  if (dmg && !isRepair) { dmg.classList.remove('on', 'crit'); dmg.innerHTML = ''; }
  // İçerik
  const body = $('harborBody');
  if (body && !isRepair && !isBorsa) {
    const scroll = body.scrollTop;
    body.innerHTML = '';
    if (harborScreen === 'home') renderHarborHome(body, I);
    else if (harborScreen === 'cargo') renderHarborCargo(body, I);
    else if (harborScreen === 'workshop') renderHarborWorkshop(body, I);
    else renderHarborSell(body, I);
    body.scrollTop = scroll;
  }
  if (isRepair) {
    const rb = $('harborRepairBody');
    if (rb) { rb.innerHTML = ''; renderHarborRepair(rb, I); }
  }
  // 3D vitrin + aksiyon rayı
  if (harborScreen === 'home') {
    previewFitK = 1.16;
    if (stageModelKey !== 'ship-home') showHarborShipPreview('ship-home');
    syncHarborHomeStage(I);
  } else if (isRepair) {
    previewFitK = 1.16;
    if (stageModelKey !== 'ship-repair') showHarborShipPreview('ship-repair');
    syncHarborRepairStage();
  } else if (harborScreen === 'cargo') {
    syncHarborCargoStage(I);
  } else if (harborScreen === 'sell') {
    previewFitK = 1.0;
    syncHarborStage(I);
  } else if (isBorsa) {
    previewFitK = 1.2;
    if (stageModelKey !== 'ship-borsa') showHarborShipPreview('ship-borsa');
    const rail = $('harborStageSell'); if (rail) rail.innerHTML = '';
    renderBorsa(I);
  } else if (harborScreen === 'workshop') {
    previewFitK = 1.15;
    if (stageModelKey !== 'ws-anvil') { stageModelKey = 'ws-anvil'; showPreview(buildAnvilModel()); }
    syncHarborWorkshopStage(I);
  }
  syncWorkshopBadge();
}
/* ---- LİMAN ANA EKRANI: hızlı durum özeti ---- */
function renderHarborHome(body, I) {
  const list = inv.filter(x => x.t === 'fish' || x.t === 'ore' || x.t === 'ingot');
  const types = new Set(list.map(x => x.t + '|' + x.name)).size;
  const sellValue = list.reduce((s, x) => s + harborItemPrice(I, x), 0);
  const here = cargo.filter(c => c.toId === I.harborId);
  const jobs = ensureCargoJobs(I);
  const cap = cargoCap();
  const pct = harborHullPct();
  const hullCol = pct > 0.55 ? '#3ce6b0' : pct > 0.25 ? '#ffd24a' : '#ff6b6b';
  const cost = harborRepairCost();
  const wrap = document.createElement('div');
  wrap.className = 'hb-cards';
  wrap.innerHTML = `
    <div class="hb-sum">
      <div class="hb-sumcard"><div class="s-k">Satışa Hazır</div><div class="s-v">${list.length}</div>
        <div class="s-d">${types} çeşit · ${fmt(sellValue)} ₺ değer</div></div>
      <div class="hb-sumcard"><div class="s-k">Kargo</div><div class="s-v">${cargo.length} / ${cap}</div>
        <div class="s-d">${here.length ? here.length + ' paket bu limanda teslim edilebilir' : (jobs.list.length ? jobs.list.length + ' ilan mevcut' : 'İlan yok')}</div></div>
      <div class="hb-sumcard"><div class="s-k">Gövde</div><div class="s-v" style="color:${hullCol}">${Math.round(pct * 100)}%</div>
        <div class="s-d">${cost > 0 ? 'Onarım ' + fmt(cost) + ' ₺' : 'Gövde sağlam'}</div></div>
      <div class="hb-sumcard"><div class="s-k">Liman İtibarı</div><div class="s-v" style="color:#ffd24a">Lv ${harborRepLevel(I.harborId)}</div>
        <div class="s-d">${harborRepCount(I.harborId)} teslimat</div></div>
    </div>
    <div class="hb-hintrow">💡 <span>Yukarıdaki model <b>kendi ekseninde otomatik döner</b>. Aşağıdaki menüden satış, kargo, borsa ve onarım ekranlarına geç.</span></div>`;
  // Günlük sözleşmeler ve acil işler kaldırıldı (istek üzerine).
  body.appendChild(wrap);
}
/* ---- v5: limanda günlük sözleşmeler + acil iş kartları ---- */
function buildContractsBlock(I) {
  const box = document.createElement('div'); box.className = 'hb-contracts';
  const head = document.createElement('div'); head.className = 'hb-sec';
  head.textContent = '📜 Günlük Sözleşmeler';
  box.appendChild(head);
  if (contracts) {
    const p = contractProg();
    const rem = Math.max(0, Math.ceil(contracts.deadline - gameHours()));
    const card = document.createElement('div'); card.className = 'hb-contract active';
    card.innerHTML = '<div class="hc-top"><b>' + esc(contracts.title) + '</b>'
      + '<span class="hc-re">' + fmt(contracts.reward) + ' ₺</span></div>'
      + '<div class="hc-desc">' + esc(contracts.desc) + ' · kalan ' + rem + ' sa</div>'
      + '<div class="hc-bar"><i style="width:' + Math.min(100, p / contracts.need * 100).toFixed(0) + '%"></i></div>'
      + '<div class="hc-foot"><span>' + p + ' / ' + contracts.need + '</span>'
      + '<button type="button" class="qa-drop">Bırak</button></div>';
    const drop = card.querySelector('.qa-drop');
    if (drop) drop.addEventListener('click', abandonContract);
    box.appendChild(card);
  } else {
    const list = document.createElement('div'); list.className = 'hb-contract-list';
    contractOffers(I).forEach(o => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'hb-contract';
      btn.innerHTML = '<div class="hc-top"><b>' + esc(o.title) + '</b>'
        + '<span class="hc-re">' + fmt(o.reward) + ' ₺</span></div>'
        + '<div class="hc-desc">' + esc(o.desc) + '</div>'
        + '<div class="hc-foot"><span>+' + o.rep + ' itibar · +' + o.xp + ' XP</span><span class="hc-take">Al ▸</span></div>';
      btn.addEventListener('click', () => acceptContract(o));
      list.appendChild(btn);
    });
    box.appendChild(list);
  }
  return box;
}
function buildEventBlock(I) {
  const e = harborEvent;
  const box = document.createElement('div'); box.className = 'hb-event';
  const rem = Math.max(0, Math.ceil(e.deadline - gameHours()));
  box.innerHTML = '<div class="he-top"><span>⚡ ' + esc(e.title) + '</span><span class="he-t">' + rem + ' sa</span></div>'
    + '<div class="he-desc">' + esc(e.desc) + ' · ödül ' + fmt(e.reward) + ' ₺</div>';
  if (e.kind === 'supply') {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mini-btn';
    b.textContent = '🐟 Balıkları Teslim Et';
    b.addEventListener('click', () => claimHarborEvent(I));
    box.appendChild(b);
  } else {
    const cur = e.kind === 'deliver' ? (cargoDelivered | 0) - (e.base | 0) : (stats.treasure | 0) - (e.base | 0);
    const n = document.createElement('div'); n.className = 'he-note';
    n.textContent = Math.min(e.need, Math.max(0, cur)) + ' / ' + e.need + ' tamamlandı';
    box.appendChild(n);
  }
  return box;
}
function syncHarborHomeStage(I) {
  const nameEl = $('harborStageName'), tagEl = $('harborStageTag'), rail = $('harborStageSell');
  const sname = (ship.model && ship.model.name) || 'Gemin';
  if (nameEl) nameEl.textContent = '🚢 ' + sname;
  if (tagEl) tagEl.textContent = 'Liman · 3D gemi vitrini';
  if (rail) rail.innerHTML = '';
}
// Sağdaki 3D vitrin + adet seçici + satış butonu
function syncHarborStage(I) {
  const nameEl = $('harborStageName'), tagEl = $('harborStageTag'), rail = $('harborStageSell');
  if (!rail) return;
  const list = inv.filter(x => x.t === 'fish' || x.t === 'ore' || x.t === 'ingot');
  // seçim geçersizse ilk öğeyi seç
  if (!harborSel || !list.some(x => x.t === harborSel.t && x.name === harborSel.name)) {
    harborSel = list.length ? { t: list[0].t, name: list[0].name } : null;
    harborSellQty = 1;
    stageModelKey = null;   // model yeniden kurulsun
  }
  if (!harborSel) {
    if (nameEl) nameEl.textContent = '🎒 Envanter boş';
    if (tagEl) tagEl.textContent = 'Balık tut veya maden kaz';
    previewFitK = 1.16;
    if (stageModelKey !== 'ship-sell-empty') showHarborShipPreview('ship-sell-empty');
    rail.innerHTML = '<div class="hb-actioncard"><div class="hb-act-k">Satış</div>'
      + '<div class="hb-act-d">Satmak için envanterinde balık ya da maden olmalı.<br>Balıkçılık yap, maden kaz ya da hazine sandığı aç.</div></div>';
    return;
  }
  const items = list.filter(x => x.t === harborSel.t && x.name === harborSel.name);
  const it = items[0];
  const unit = harborItemPrice(I, it);
  const good = GOOD_BY_NAME.get(harborSel.t + '|' + harborSel.name);
  const st = good ? ensureMarket(I).goods[good.key] : null;
  const tr = st ? marketTrend(st) : { cls:'flat', txt:'— piyasa dışı' };
  const n = clamp(harborSellQty | 0, 1, items.length);
  harborSellQty = n;
  const tot = unit * n;
  const type = harborSel.t, name = harborSel.name;
  if (nameEl) nameEl.textContent = name;
  if (tagEl) tagEl.textContent = (type === 'fish' ? '🐟 Balık' : type === 'ingot' ? '🔥 Külçe' : '⛏️ Maden') + ' · 3D vitrin';
  // 3D model
  const selKey = 'item:' + type + ':' + name;
  if (stageModelKey !== selKey) {
    stageModelKey = selKey;
    if (type === 'fish') {
      const f = FISH.find(x => x.name === name);
      if (f) showPreview(buildFishModel(f));
    } else if (type === 'ingot') {
      const dd = INGOT_BY_NAME.get(name);
      if (dd) showPreview(buildIngotModel(dd));
    } else {
      const o = ORES.find(x => x.name === name);
      if (o) showPreview(buildOreModel(o));
    }
  }
  rail.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'hb-actioncard';
  card.innerHTML = `<div class="hb-act-k">Birim fiyat</div>
    <div class="hb-act-v">${fmt(unit)} ₺</div>
    <div class="hb-act-d">Elinde <b>${items.length} adet</b> · Piyasa <span class="${tr.cls}" style="font-weight:900">${tr.txt}</span></div>
    <div class="hb-qty">
      <button type="button" data-q="-1" ${n <= 1 ? 'disabled' : ''}>−</button>
      <div class="q-val">${n}<small>adet</small></div>
      <button type="button" data-q="1" ${n >= items.length ? 'disabled' : ''}>+</button>
      <button type="button" class="q-all" data-q="all">Tümü</button>
    </div>
    <div class="hb-total"><span>Toplam Kazanç</span><b>${fmt(tot)} ₺</b></div>`;
  rail.appendChild(card);
  card.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => {
    const q = b.dataset.q;
    if (q === 'all') harborSellQty = items.length;
    else harborSellQty = clamp((harborSellQty | 0) + (+q), 1, items.length);
    renderHarbor();
  }));
  const sellBtn = document.createElement('button');
  sellBtn.type = 'button'; sellBtn.className = 'stage-sell';
  sellBtn.innerHTML = `<span>💰 ${n} Adet Sat</span><span class="pr">${fmt(tot)} ₺</span>`;
  sellBtn.addEventListener('click', () => harborSellCount(type, name, n));
  rail.appendChild(sellBtn);
  // Birden fazla çeşit varsa tek tıkla tüm envanteri sat
  if (new Set(list.map(x => x.t + '|' + x.name)).size > 1) {
    const allTot = list.reduce((s2, x) => s2 + harborItemPrice(I, x), 0);
    const allBtn = document.createElement('button');
    allBtn.type = 'button'; allBtn.className = 'stage-sell-all';
    allBtn.innerHTML = `Tüm envanteri sat · <b>${fmt(allTot)} ₺</b>`;
    allBtn.addEventListener('click', harborSellAll);
    rail.appendChild(allBtn);
  }
  const hint = document.createElement('div'); hint.className = 'stage-hint';
  hint.textContent = 'Fiyatlar limanın borsasına göre değişir · eşyayı yukarıda sürükleyip inceleyebilirsin';
  rail.appendChild(hint);
}
let stageModelKey = null;
function renderHarborSell(body, I) {
  const list = inv.filter(x => x.t === 'fish' || x.t === 'ore' || x.t === 'ingot');
  const wrap = document.createElement('div');
  wrap.className = 'hb-cards';
  if (!list.length) {
    wrap.innerHTML = `<div class="hb-empty">
      <div class="e-ico">🎒</div>
      <div class="e-t">Envanter boş</div>
      <div class="e-d">Satacak balık veya maden yok. Balık tut, hazine sandığı aç ya da dalış yap — topladıkların burada listelenir.</div>
      <button class="e-btn" type="button">📦 Kargo ilanlarına bak</button></div>`;
    body.appendChild(wrap);
    const btn = wrap.querySelector('.e-btn');
    if (btn) btn.addEventListener('click', () => setHarborScreen('cargo'));
    return;
  }
  const groups = new Map();
  for (const it of list) {
    const k = it.t + '|' + it.name;
    let g = groups.get(k);
    if (!g) groups.set(k, g = { t: it.t, name: it.name, items: [] });
    g.items.push(it);
  }
  // balıklar ve madenler ayrı bölümlerde
  const sections = [
    { t:'fish', label:'🐟 Balıklar' },
    { t:'ore',  label:'⛏️ Madenler' },
    { t:'ingot', label:'🔥 Külçeler' }
  ];
  for (const sec of sections) {
    const rows = [...groups.values()].filter(g => g.t === sec.t);
    if (!rows.length) continue;
    const hd = document.createElement('div'); hd.className = 'hb-sec'; hd.textContent = sec.label;
    wrap.appendChild(hd);
    for (const g of rows) {
      const unit = harborItemPrice(I, g.items[0]);
      const good = GOOD_BY_NAME.get(g.t + '|' + g.name);
      const st = good ? ensureMarket(I).goods[good.key] : null;
      const d = st ? (st.delta || 0) : 0;
      const active = harborSel && harborSel.t === g.t && harborSel.name === g.name;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'hb-prod' + (active ? ' active' : '');
      card.innerHTML = `<img src="${invPhoto(g.t, g.name)}" alt="">
        <div class="p-main"><div class="p-name">${esc(g.name)}</div>
        <div class="p-sub">Birim ${fmt(unit)} ₺${st ? ' · Stok ' + st.stock : ''}</div></div>
        <div class="p-right"><div class="p-val">${fmt(unit * g.items.length)} ₺</div>
        <div class="p-tr ${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}">${d > 0 ? '▲ +' + fmt(d) : d < 0 ? '▼ ' + fmt(d) : '— sabit'}</div>
        <span class="p-qty">×${g.items.length}</span></div>`;
      card.addEventListener('click', () => {
        if (!(harborSel && harborSel.t === g.t && harborSel.name === g.name)) harborSellQty = 1;
        harborSel = { t: g.t, name: g.name };
        const gk = g.t === 'fish' ? 'f|' + g.name : 'o|' + g.name;
        if (GOOD_BY_NAME.has(gk)) harborSelGood = gk;
        stageModelKey = null;
        renderHarbor();
      });
      wrap.appendChild(card);
    }
  }
  body.appendChild(wrap);
}
function renderHarborRepair(body, I) {
  const pct = harborHullPct(), cost = harborRepairCost();
  const cls = pct > 0.55 ? '' : pct > 0.25 ? 'warn' : 'bad';
  const wrap = document.createElement('div'); wrap.className = 'hb-repair';
  wrap.innerHTML = `<div class="r-head"><div class="r-title">🔧 Tersane — Gövde Onarımı</div>
      <div class="r-pct ${cls}">${(pct * 100).toFixed(0)}%</div></div>
    <div class="r-bar"><div class="r-fill ${cls}" style="width:${(pct * 100).toFixed(1)}%"></div></div>
    <div class="r-line"><span>Gövde dayanıklılığı</span><b>${Math.ceil(ship.hull)} / ${ship.hullMax}</b></div>
    <div class="r-line"><span>Tam onarım bedeli</span><b>${fmt(cost)} ₺</b></div>
    <div class="r-line"><span>Gövde yükseltmesi</span><b style="font-size:13px">${(12 * (upg.hull || 0))}% hasar azaltma</b></div>
    <div class="r-note">Gemi yukarıdaki 3D vitrinde görünür. Onarım mevcut gemi dayanıklılığı sistemini kullanır; düşük gövde hızı da düşürür.</div>`;
  body.appendChild(wrap);
}
// Liman butonları — her biri kendi ekranını açar
document.querySelectorAll('#harbor [data-hview]').forEach(b => b.addEventListener('click', () => {
  setHarborScreen(b.dataset.hview);
}));
{ const hb = $('harborBack'); if (hb) hb.addEventListener('click', () => setHarborScreen('home')); }
{ const hc = $('harborClose'); if (hc) hc.addEventListener('click', closeHarbor); }

/* ---- LİMAN 3D VİTRİNİ: elle döndürme / yakınlaştırma KALDIRILDI — gemi/mal modelleri otomatik döner ---- */
{
  // (sürükle-döndür ve tekerlek zoom dinleyicileri kaldırıldı)
}

function buildOreModel(o) {
  if (!o) o = ORES[0];                       // bilinmeyen isim → jenerik maden (çökme yok)
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color:o.col, roughness:0.2, metalness:0.78, emissive:new THREE.Color(o.col).multiplyScalar(0.16) });
  const shine = new THREE.MeshStandardMaterial({ color:new THREE.Color(o.col).lerp(new THREE.Color(0xffffff), 0.55), roughness:0.12, metalness:0.9 });
  // Tüm madenler doğal CEVHER (kristal küme) olarak çizilir — döküm külçe görseli YOK.
  {
    const rock = withTexture(M(0x46464e, 0.92, 0.05), 'rock', 1, 1);
    const base = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32,0), rock);
    base.scale.set(1,0.5,1); base.position.y = 0.06; g.add(base);
    const hs = [[0,0.78,0,0.17],[0.24,0.56,0.13,0.125],[-0.22,0.5,-0.15,0.115],[0.05,0.42,-0.24,0.095]];
    hs.forEach(([x,hgt,z,r]) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, hgt, 6), mat);
      c.position.set(x, 0.16 + hgt/2, z); c.rotation.z = -x*0.55; c.rotation.x = z*0.55; g.add(c);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(r*0.55, 0), shine);
      tip.position.set(x + (-x*0.55)*(hgt/2), 0.16 + hgt*0.98, z + (z*0.55)*(hgt/2)); g.add(tip);
    });
  }
  return g;
}
// Sandık rengini özel hazineler için tonlar: yeşil=olta, kırmızı=kürek, cyan=gemi
function tintGroup(g, tint) {
  const hex = tint === 'green' ? 0x3ad07a : tint === 'red' ? 0xd83b3b : tint === 'cyan' ? 0x39c6ff : 0;
  if (!hex) return g;
  const tc = new THREE.Color(hex);
  g.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const arr = Array.isArray(o.material) ? o.material : [o.material];
    const cl = arr.map(mm => {
      if (!mm || !mm.isMeshStandardMaterial) return mm;
      const m = mm.clone();
      if (m.color) m.color.lerp(tc, 0.55);
      if (m.emissive) m.emissive.lerp(tc, 0.5);
      return m;
    });
    o.material = Array.isArray(o.material) ? cl : cl[0];
  });
  return g;
}
function buildOpenableChest(q, tint) {
  const c = treasureDecor(detailedChest(), clamp(q | 0, 0, 3));
  if (tint) tintGroup(c.g, tint);                              // özel hazineler: mitik sandığın renkli hâli
  return c;
}

/* Gemi hazinesi artık NORMAL hazine altyapısını kullanır (ayrı model/animasyon YOK). */
// Korsan kalyonunu bul (gemi hazinesinden ÇIKMAZ)
function pirateGalleonIdx() {
  for (let i = 0; i < builders.length; i++) {
    const nm = String((getModel(i) && getModel(i).name) || '').toLowerCase();
    if (nm.indexOf('korsan') >= 0 || nm.indexOf('pirate') >= 0) return i;
  }
  return -1;
}
function eligibleShipTreasureIdxs() {
  const ex = pirateGalleonIdx();
  const out = [];
  for (let i = 1; i < builders.length; i++) { if (i === ex) continue; out.push(i); }   // 0 = ücretsiz başlangıç gemisi (hariç)
  return out;
}
/* Fiyata göre nadirlik: fiyat arttıkça olasılık azalır; en pahalı öğe ≈ %0.1 (Kraliyet İncisi dahil).
   Rastgele değil, ağırlıklı olasılık. */
function _ratioForTopProb(m, topProb) {
  if (m <= 1) return 1;
  const target = 1 / Math.max(1e-6, topProb);
  let lo = 1.0000001, hi = 4000;
  for (let it = 0; it < 90; it++) {
    const mid = (lo + hi) / 2;
    let s;
    if (mid <= 1.0000001) s = m; else s = (Math.pow(mid, m) - 1) / (mid - 1);
    if (!isFinite(s) || s < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
function weightedPickByPrice(list, topProb) {         // list: [{ price, ... }]
  if (!list || !list.length) return null;
  const sorted = list.slice().sort((a, b) => a.price - b.price);   // ucuz → pahalı
  const m = sorted.length;
  if (m === 1) return sorted[0];
  const R = _ratioForTopProb(m, topProb || 0.001);                // en pahalı ≈ %0.1
  const w = new Array(m); let total = 0;
  for (let i = 0; i < m; i++) { w[i] = Math.pow(R, m - 1 - i); total += w[i]; }   // ucuz daha olası
  let r = Math.random() * total;
  for (let i = 0; i < m; i++) { r -= w[i]; if (r <= 0) return sorted[i]; }
  return sorted[0];
}
// Gemi Hazinesi ikon/önizleme gemisi: ortanca (Kraliyet İncisi gibi pahalı uç DEĞİL)
function shipTreasureIconIdx() {
  const ids = eligibleShipTreasureIdxs().slice().sort((a, b) => shipPrice(a) - shipPrice(b));
  if (!ids.length) return 1;
  return ids[Math.floor(ids.length / 2)];
}
function rollShipTreasure() {
  const ids = eligibleShipTreasureIdxs();
  if (!ids.length) return 0;
  const p = weightedPickByPrice(ids.map(i => ({ idx:i, price: shipPrice(i) })));
  return p ? p.idx : ids[0];
}
/* Özel hazineler = normal hazine sandığı; içinden türüne göre gemi / olta / kürek çıkar.
   Olta = mitik sandığın YEŞİL hâli, Kürek = KIRMIZI hâli, Gemi = cyan hâli. Hepsi aynı GUI/altyapı. */
function makeShipTreasureChest()  { return { t:'treasure', name:'Gemi Hazinesi',  value:0, q:3, ship:true,   tint:'cyan'  }; }
function makeRodTreasureChest()   { return { t:'treasure', name:'Olta Hazinesi',  value:0, q:3, rod:true,    tint:'green' }; }
function makePaddleTreasureChest(){ return { t:'treasure', name:'Kürek Hazinesi', value:0, q:3, paddle:true, tint:'red'   }; }
function makeShipReward() {
  const idx = rollShipTreasure();
  return { t:'ship', name: (getModel(idx) && getModel(idx).name) || 'Gemi', shipIdx: idx, value:0, col:0xffcc33, r:3 };
}
function makeRodReward() {
  const list = []; for (let i = 1; i < RODS.length; i++) list.push({ idx:i, price: RODS[i].price || 0 });
  const p = weightedPickByPrice(list); const i = p ? p.idx : (RODS.length > 1 ? RODS.length - 1 : 0);
  return { t:'rod', name: RODS[i].name, rodIdx: i, value:0, r:3 };
}
function makePaddleReward() {
  const list = []; for (let i = 1; i < PADDLES.length; i++) list.push({ idx:i, price: PADDLES[i].price || 0 });
  const p = weightedPickByPrice(list); const i = p ? p.idx : (PADDLES.length > 1 ? PADDLES.length - 1 : 0);
  return { t:'paddle', name: PADDLES[i].name, paddleIdx: i, value:0, r:3 };
}
function grantShipTreasure(idx) {
  idx = clamp(idx | 0, 0, builders.length - 1);
  if (owned.has(idx)) {
    const comp = Math.round(shipPrice(idx) * 0.5) || 5000;
    money += comp;                                          // zaten sahipse yarım fiyat iade
    toast('🚢 Gemi Hazinesi: Zaten sahip olduğun gemi çıktı → +' + fmt(comp) + ' ₺ iade', 'success', 'hazine');
  } else {
    owned.add(idx);
    toast('🎉 Gemi Hazinesi! Yeni gemin: ' + ((getModel(idx) && getModel(idx).name) || 'Gemi'), 'success', 'hazine');
    try { selectShip(idx); } catch (_) {}
  }
  try { refreshShipCards(); } catch (_) {}
}
function grantRodTreasure(i) {
  i = clamp(i | 0, 0, RODS.length - 1);
  if (ownedR[i]) {
    const comp = Math.round((RODS[i].price || 2000) * 0.5) || 500; money += comp;
    toast('🎣 Olta Hazinesi: Zaten sahip olduğun ' + RODS[i].name + ' çıktı → +' + fmt(comp) + ' ₺ iade', 'success', 'hazine');
  } else {
    ownedR[i] = true; rodDur[i] = RODS[i].dur;
    toast('🎣 Olta Hazinesi! Yeni oltan: ' + RODS[i].name, 'success', 'hazine');
  }
  try { updateActionBar(); } catch (_) {}
}
function grantPaddleTreasure(i) {
  i = clamp(i | 0, 0, PADDLES.length - 1);
  if (ownedP[i]) {
    const comp = Math.round((PADDLES[i].price || 2000) * 0.5) || 500; money += comp;
    toast('🏓 Kürek Hazinesi: Zaten sahip olduğun ' + PADDLES[i].name + ' çıktı → +' + fmt(comp) + ' ₺ iade', 'success', 'hazine');
  } else {
    ownedP[i] = true;
    toast('🏓 Kürek Hazinesi! Yeni küreğin: ' + PADDLES[i].name, 'success', 'hazine');
  }
  try { updateActionBar(); } catch (_) {}
}
/* Hazine açma ekranının SOL-ORTA listesi: çıkabilecek ödüller + şansları */
function renderChestDrops(q, kind) {
  const el = $('csDrops'); if (!el) return;
  el.innerHTML = '';
  const qq = clamp(q | 0, 0, 3);
  const head = document.createElement('div'); head.className = 'cd-head';
  if (kind) {                                               // Özel hazine: yalnızca kendi ödülü (%100)
    head.textContent = '🎲 Olası Ödüller · ' + ({ ship: 'Gemi Hazinesi', rod: 'Olta Hazinesi', paddle: 'Kürek Hazinesi' }[kind] || 'Hazine');
    el.appendChild(head);
    const row = document.createElement('div'); row.className = 'cd-row cd-ship';
    const ico = document.createElement('span'); ico.className = 'cd-ico';
    ico.textContent = kind === 'rod' ? '🎣' : kind === 'paddle' ? '🏓' : '🚢';
    const nm = document.createElement('span'); nm.className = 'cd-n';
    nm.textContent = kind === 'rod' ? 'Rastgele Olta' : kind === 'paddle' ? 'Rastgele Kürek' : 'Rastgele Gemi';
    const pp = document.createElement('span'); pp.className = 'cd-p'; pp.textContent = '%100';
    row.append(ico, nm, pp); el.appendChild(row);
    el.classList.add('open');
    return;
  }
  const w = ORE_W[qq] || ORE_W[0];
  let sum = 0; for (const x of w) sum += x; if (!(sum > 0)) sum = 1;
  const ingotP = (qq === 2 ? 0.05 : 0);
  const rows = [];
  if (qq >= 3) {
    // MİTİK: sadece KÜLÇE + %5 Gemi / %5 Olta / %5 Kürek hazinesi (cevher görseli YOK)
    const sp = 0.15;
    rows.push({ t: 'treasure', name: 'Gemi Hazinesi',  p: 0.05, q: 3 });
    rows.push({ t: 'treasure', name: 'Olta Hazinesi',  p: 0.05, q: 3 });
    rows.push({ t: 'treasure', name: 'Kürek Hazinesi', p: 0.05, q: 3 });
    for (let i = 0; i < ORES.length; i++) rows.push({ t: 'ingot', name: ingotNameFor(ORES[i].name), p: (w[i] / sum) * (1 - sp) });
  } else {
    const oreP = Math.max(0, 1 - ingotP);
    for (let i = 0; i < ORES.length; i++) rows.push({ t: 'ore', name: ORES[i].name, p: (w[i] / sum) * oreP });
    if (ingotP > 0) rows.push({ t: 'ingot', name: 'Külçe (rastgele maden)', p: ingotP });
  }
  rows.sort((a, b) => b.p - a.p);
  const shown = rows.filter(r => r.p >= 0.004);
  head.textContent = '🎲 Olası Ödüller · ' + (TREASURE_R[qq] || '');
  el.appendChild(head);
  for (const r of shown) {
    const row = document.createElement('div'); row.className = 'cd-row' + (r.t === 'treasure' ? ' cd-ship' : '');
    const img = document.createElement('img'); img.alt = ''; img.src = invPhoto(r.t, r.name, r.q);
    const nm = document.createElement('span'); nm.className = 'cd-n'; nm.textContent = r.name;
    const pp = document.createElement('span'); pp.className = 'cd-p';
    const pct = r.p * 100;
    pp.textContent = (pct >= 10 ? Math.round(pct) : pct.toFixed(1)) + '%';
    row.append(img, nm, pp); el.appendChild(row);
  }
  el.classList.add('open');
}

/* ---- HAZİNE AÇMA CUTSCENE (ödül kaydırma bandı) ---- */
let cutscene = null, cutsceneLid = null;
// Sandık kalitesine göre maden ağırlıkları (Sıradan → Mistik): yüksek kalite daha iyi maden verir
// DİKKAT: her satır ORES ile AYNI uzunlukta olmalı (yeni maden eklerken ağırlık da ekle)
const ORE_W = [
  [26, 16, 9,  3,  0.8, 0.3, 22, 20, 2.5, 0.8, 0.2, 16, 12,  8,   0.3, 0.2],
  [16, 16, 13, 5.5,2,   1,   14, 14, 15,  3,   0.8, 12,  9,  8,   1.2, 1  ],
  [7,  12, 16, 11, 5.5, 3.3, 6,  6,  20,  13,  3,   8,   6,  7,   5,   4  ],
  [2.5,5.5,11, 13, 10,  9,   2,  2,  16,  18,  12,  4,   3,  3.5, 8,   7  ]
];
function pickOre(q) {
  const w = ORE_W[clamp(q|0, 0, 3)];
  let sum = 0; for (const x of w) sum += x;
  let r = Math.random()*sum;
  for (let i = 0; i < ORES.length; i++) { r -= w[i]; if (r <= 0) return ORES[i]; }
  return ORES[0];
}
function makeReelCard(o) {
  const d = document.createElement('div'); d.className = 'cs-item';
  d.innerHTML = `<img src="${invPhoto(o.t || 'ore', o.name, o.q)}" alt=""><div class="cs-n">${esc(o.name)}</div>`
    + `<div class="cs-rbar" style="background:${REEL_COL[o.r]}">${RARITY[o.r]}</div>`;
  return d;
}
// Reel dolgu kartı: mitikte külçe, özel hazinelerde kendi türü (cevher görseli çıkmaz)
function makeFillerObj() {
  const f = (cutscene && cutscene.filler) || 'ore';
  if (f === 'ingot') { const d = INGOT_DEFS[(Math.random() * INGOT_DEFS.length) | 0]; return { t:'ingot', name:d.name, r:3 }; }
  if (f === 'ship') { const ids = eligibleShipTreasureIdxs(); const p = weightedPickByPrice(ids.map(i => ({ idx:i, price: shipPrice(i) }))); const si = p ? p.idx : (ids[0] || 1); return { t:'ship', name:(getModel(si) && getModel(si).name) || 'Gemi', r:3 }; }
  if (f === 'rod') { const list = []; for (let i = 1; i < RODS.length; i++) list.push({ idx:i, price: RODS[i].price || 0 }); const p = weightedPickByPrice(list); const i = p ? p.idx : 1; return { t:'rod', name: RODS[i].name, r:3 }; }
  if (f === 'paddle') { const list = []; for (let i = 1; i < PADDLES.length; i++) list.push({ idx:i, price: PADDLES[i].price || 0 }); const p = weightedPickByPrice(list); const i = p ? p.idx : 1; return { t:'paddle', name: PADDLES[i].name, r:3 }; }
  return ORES[(Math.random() * ORES.length) | 0];
}
// Ödül bandını kaydırır; kazanan kartı tam ortadaki çizgiye getirir
const REEL_SPIN_MS = 3600;                        // yavaş dönüş → "az kaldı" heyecanı
let reelTickIds = [];
function clearReelTicks() { reelTickIds.forEach(clearInterval); reelTickIds = []; }
function spinReel(ore, onDone) {
  const strip = $('csReelStrip'), wrap = $('csReel');
  clearReelTicks();
  strip.innerHTML = '';
  const fastMode = !!(cutscene && cutscene.fast);       // ⚡ Hızlandır açıksa kısa dönüş
  const ms = fastMode ? 650 : REEL_SPIN_MS;
  const N = 52, winI = 44;
  for (let i = 0; i < N; i++) strip.appendChild(makeReelCard(i === winI ? ore : makeFillerObj()));
  $('csReelPanel').classList.add('open');
  wrap.classList.add('spinning');
  strip.style.transition = 'none'; strip.style.transform = 'translateX(0px)';
  requestAnimationFrame(() => {
    const card = strip.children[winI];
    if (!card) { wrap.classList.remove('spinning'); onDone(); return; }
    const step = card.offsetWidth + 10;                 // kart genişliği + boşluk (CSS ile uyumlu)
    const target = winI*step + card.offsetWidth/2 - wrap.clientWidth/2 + rnd(-26, 26);
    void strip.offsetWidth;                             // reflow → geçiş tetiklensin
    strip.style.transition = 'transform ' + (ms/1000) + 's cubic-bezier(.07,.66,.13,1.016)';
    strip.style.transform = 'translateX(' + (-target) + 'px)';
    // tık sesleri: yavaş başlar, sona yakın hızlanır
    const slow = setInterval(reelTick, fastMode ? 55 : 130); reelTickIds.push(slow);
    setTimeout(() => {
      clearInterval(slow);
      const fastTick = setInterval(reelTick, fastMode ? 40 : 62); reelTickIds.push(fastTick);
      setTimeout(() => clearInterval(fastTick), fastMode ? 220 : 900);
    }, Math.max(0, ms - (fastMode ? 220 : 900)));
    setTimeout(() => {
      clearReelTicks(); wrap.classList.remove('spinning');
      card.classList.add('win'); onDone();
    }, ms + 130);
  });
}
// Sırayla her ödül için bandı çevirir; bitince cutscene tamamlanır
function spinNextReel() {
  const cs = cutscene; if (!cs || cs.done || cs.reeling) return;
  if (GamePass.has('rollskip')) { skipChestCutsceneRolls(); return; }   // GamePass: çevirme animasyonu atlanır
  if (cs.idx >= cs.queue.length) return;
  cs.reeling = true;
  const ore = cs.queue[cs.idx];
  const remain = cs.queue.length - cs.idx;
  const rh = $('csReelHead'); if (rh) rh.textContent = '🎰 Ödül Kaydırma Bandı · Kalan çevirme: ' + remain;
  $('csSub').textContent = '🎰 Ödüller kayıyor... (' + (cs.idx+1) + '/' + cs.queue.length + ')';
  spinReel(ore, () => {
    if (!cutscene) return;
    cs.idx++; cs.reeling = false;
    if (cs.idx >= cs.queue.length) finishChestCutscene();
  });
}
function startChestCutscene(chestObj) {
  if (cutscene || !chestObj) return;
  const isBarrel = chestObj.t === 'barrel';
  const kind = chestObj.ship ? 'ship' : chestObj.rod ? 'rod' : chestObj.paddle ? 'paddle' : '';
  const q = clamp(chestObj.q || 0, 0, 3);
  const n = kind ? 1 : (isBarrel ? 1 : (q >= 3 ? 3 : clamp(2 + q, 2, 5)));
  const reward = kind === 'ship' ? makeShipReward() : kind === 'rod' ? makeRodReward() : kind === 'paddle' ? makePaddleReward() : null;
  cutscene = { obj:chestObj, q, barrel:isBarrel, kind, t:0, idx:0, reeling:false, done:false,
               filler: kind || (q >= 3 ? 'ingot' : 'ore'),
               queue: kind ? [reward] : Array.from({ length:n }, () => pickChestReward(q)) };
  if (isBarrel) { cutsceneLid = null; showPreview(makeBarrel()); }
  else { const chest = buildOpenableChest(q, chestObj.tint); cutsceneLid = chest.lid; showPreview(chest.g); }
  ORES.forEach(o => invPhoto('ore', o.name));           // band görsellerini önceden hazırla
  INGOT_DEFS.forEach(dd => invPhoto('ingot', dd.name));
  $('csTitle').textContent = kind === 'ship' ? '🚢 Gemi Hazinesi Açılıyor...' : kind === 'rod' ? '🎣 Olta Hazinesi Açılıyor...' : kind === 'paddle' ? '🏓 Kürek Hazinesi Açılıyor...' : (isBarrel ? '🛢️ Varil Açılıyor...' : '📦 Hazine Açılıyor...');
  $('csSub').textContent = isBarrel ? 'Kapağı açıyoruz...' : 'Sandığın kilidi kırılıyor...';
  $('csRewards').innerHTML = '';
  $('csDone').style.display = 'none';
  $('csReelStrip').innerHTML = '';
  $('csReelPanel').classList.remove('open');
  $('cutscene').classList.add('open');
  $('cutscene').classList.remove('chest-open');
  setFastBtn(n > 3);                                  // 3'ten fazla çevirme → ⚡ Hızlandır
  document.body.classList.add('in-cutscene');         // sandık/fıçı açılışı: diğer tüm GUI'ler gizlenir
  renderChestDrops(q, kind);
  const rh0 = $('csReelHead'); if (rh0) rh0.textContent = '🎰 Ödül Kaydırma Bandı · Kalan çevirme: ' + n;
  beep();
}
function setFastBtn(on) {
  if (GamePass.has('rollskip')) on = false;   // GamePass: ⚡ yerine açılış otomatik atlanır
  const b = $('csFast'); if (b) b.style.display = on ? 'inline-block' : 'none';
}
/* GamePass "Hazine Roll Atlaması": çevirme animasyonunu atlar, ödülleri AYNEN verir.
   Ödül kuyruğu startChestCutscene sırasında zaten hesaplanmıştır → miktar/tür değişmez,
   ekstra çevirme veya ekstra ödül eklenmez. */
function skipChestCutsceneRolls() {
  const cs = cutscene; if (!cs || cs.done) return;
  clearReelTicks();
  const rp = $('csReelPanel'); if (rp) rp.classList.remove('open');
  const rw = $('csReel'); if (rw) rw.classList.remove('spinning');
  const rs = $('csReelStrip'); if (rs) rs.innerHTML = '';
  cs.reeling = false;
  finishChestCutscene();
}
/* Birden çok hazineyi tek seferde açar: tüm sandıkların çevirme sayısı toplanır */
function startChestCutsceneAll() {
  if (cutscene) return;
  const chests = inv.filter(x => x.t === 'treasure');
  if (chests.length < 2) return;
  const queue = []; let total = 0, bestQ = 0; const kinds = [];
  for (const c of chests) {
    const q = clamp(c.q || 0, 0, 3); if (q > bestQ) bestQ = q;
    const k = c.ship ? 'ship' : c.rod ? 'rod' : c.paddle ? 'paddle' : '';
    kinds.push(k);
    if (k) { queue.push(k === 'ship' ? makeShipReward() : k === 'rod' ? makeRodReward() : makePaddleReward()); total += 1; continue; }
    const n = (q >= 3 ? 3 : clamp(2 + q, 2, 5));
    for (let i = 0; i < n; i++) queue.push(pickChestReward(q));
    total += n;
  }
  const allSpecialSame = kinds.every(k => k && k === kinds[0]);
  const fillerKind = allSpecialSame ? kinds[0] : (bestQ >= 3 ? 'ingot' : 'ore');
  cutscene = { objs: chests.slice(), obj: null, q: bestQ, barrel: false, multi: true,
               t: 0, idx: 0, reeling: false, done: false, queue, total, filler: fillerKind, kind: allSpecialSame ? kinds[0] : '' };
  const chest = buildOpenableChest(bestQ); cutsceneLid = chest.lid; showPreview(chest.g);
  ORES.forEach(o => invPhoto('ore', o.name));
  INGOT_DEFS.forEach(dd => invPhoto('ingot', dd.name));
  $('csTitle').textContent = '📦 ' + chests.length + ' Hazine Açılıyor...';
  $('csSub').textContent = '📦 ' + chests.length + ' sandık · Toplam ' + total + ' çevirme';
  $('csRewards').innerHTML = '';
  $('csDone').style.display = 'none';
  $('csReelStrip').innerHTML = '';
  $('csReelPanel').classList.remove('open');
  $('cutscene').classList.add('open');
  $('cutscene').classList.remove('chest-open');
  renderChestDrops(bestQ, allSpecialSame ? kinds[0] : '');
  const rh = $('csReelHead'); if (rh) rh.textContent = '🎰 Ödül Kaydırma Bandı · Kalan çevirme: ' + total;
  setFastBtn(total > 3);
  document.body.classList.add('in-cutscene');         // sandık/fıçı açılışı: diğer tüm GUI'ler gizlenir
  beep();
}
function finishChestCutscene() {
  if (!cutscene || cutscene.done) return;
  const cs = cutscene; cs.done = true;
  const objs = cs.objs ? cs.objs.slice() : (cs.obj ? [cs.obj] : []);
  let removed = 0;
  for (const o of objs) { const i = inv.indexOf(o); if (i >= 0) { inv.splice(i, 1); removed++; } }
  if (removed > 0) {
    for (const o of cs.queue) {
      if (o.t === 'ship') {
        grantShipTreasure(o.shipIdx);
      } else if (o.t === 'rod') {
        grantRodTreasure(o.rodIdx);
      } else if (o.t === 'paddle') {
        grantPaddleTreasure(o.paddleIdx);
      } else if (o.t === 'treasure') {
        inv.push({ t:'treasure', name:o.name || 'Gemi Hazinesi', value:0, q:o.q || 3, ship:!!o.ship, rod:!!o.rod, paddle:!!o.paddle, tint:o.tint || null });
      } else if (o.t === 'ingot') {
        inv.push({ t:'ingot', name:o.name, value:o.value });
        ingotSeen[o.name] = (ingotSeen[o.name] | 0) + 1;
      } else {
        inv.push({ t:'ore', name:o.name, value:o.value });
        oreSeen[o.name] = (oreSeen[o.name] | 0) + 1;
      }
    }
  }
  if (!cs.barrel && removed > 0) stats.chest = (stats.chest || 0) + removed;   // varil sandık sayılmaz
  const oreN = removed > 0 ? cs.queue.filter(o => o.t === 'ore').length : 0;
  const ingotN = removed > 0 ? cs.queue.filter(o => o.t === 'ingot').length : 0;
  stats.ore = (stats.ore || 0) + oreN;
  stats.ingot = (stats.ingot || 0) + ingotN;
  addSideXp((cs.barrel ? 6 : 14) + (removed > 0 ? cs.queue.length * 3 : 0));   // sandık/varil XP (görev dışı)
  checkAchievements();
  updateMoney(); saveGame();
  setFastBtn(false);
  $('csTitle').textContent = cs.barrel ? '🛢️ Varil Açıldı!' : '✨ Hazine Açıldı!';
  $('csSub').textContent = cs.multi
    ? cs.objs.length + ' sandık · toplam ' + cs.queue.length + ' çevirme tamamlandı'
    : 'İçinden çıkanlar envanterine eklendi';
  $('csRewards').innerHTML = cs.queue.map(o => {
    const photo = invPhoto(o.t || 'ore', o.name, o.q);
    const kind = o.t === 'ingot' ? ' <span class="cs-kind">🔥 Külçe</span>'
      : o.t === 'ship' ? ' <span class="cs-kind">🚢 Gemi</span>'
      : o.t === 'rod' ? ' <span class="cs-kind">🎣 Olta</span>'
      : o.t === 'paddle' ? ' <span class="cs-kind">🏓 Kürek</span>'
      : o.t === 'treasure' ? ' <span class="cs-kind">📦 Sandık</span>' : '';
    const val = (o.t === 'ship' || o.t === 'rod' || o.t === 'paddle')
      ? '<b>Yeni ödülün! <span class="avg">Artık sahipsın</span></b>'
      : o.t === 'treasure' ? '<b>Envanterde aç <span class="avg">' + esc(o.name || 'Hazine') + '</span></b>'
      : `<b>${fmt(o.value)} ₺ <span class="avg">${o.t === 'ingot' ? 'Külçe' : 'Ortalama'}</span></b>`;
    return `<div class="cs-ore"><img class="cs-dot" src="${photo}" alt="">${o.name}${kind}${val}</div>`;
  }).join('');
  $('csDone').style.display = 'inline-block';
}
function closeChestCutscene() {
  if (!cutscene) return;
  cutscene = null; cutsceneLid = null;
  { const cd0 = $('csDrops'); if (cd0) { cd0.classList.remove('open'); cd0.innerHTML = ''; } }
  clearReelTicks();
  $('cutscene').classList.remove('open');
  $('cutscene').classList.remove('chest-open');
  $('csReelPanel').classList.remove('open');
  $('csReel').classList.remove('spinning');
  $('csReelStrip').innerHTML = '';
  setFastBtn(false);
  document.body.classList.remove('in-cutscene');
  const rh1 = $('csReelHead'); if (rh1) rh1.textContent = '🎰 Ödül Kaydırma Bandı';
  clearPreview();
  if (curSub === 'Envanter') openSub('Envanter', true);
}
function buildRodModel(i) {
  return detailedRod(i);
}
function buildPaddleModel(i) {
  const g = new THREE.Group();
  const col = PADDLES[i].col;
  const headMat = withTexture(new THREE.MeshStandardMaterial({ color:col, roughness:0.28, metalness:0.8, emissive:new THREE.Color(col).multiplyScalar(0.14) }), 'metal', 2, 2);
  const edgeMat = new THREE.MeshStandardMaterial({ color:new THREE.Color(col).lerp(new THREE.Color(0xffffff),0.5), roughness:0.18, metalness:0.9 });
  const shaftMat = (i === 0) ? withTexture(M(0x9a6a34, 0.8, 0.05), 'plank', 1, 3) : withTexture(M(0x5e656d, 0.42, 0.6), 'metal', 2, 2);
  const gripMat  = withTexture((i === 0) ? M(0x6b4a24, 0.85, 0.05) : M(0x2a2f36, 0.6, 0.4), 'leather', 1, 3);
  const rod = new THREE.Group(); rod.rotation.z = 0.13; g.add(rod);

  // --- sap (hafif konik) ---
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 2.35, 14), shaftMat);
  shaft.position.y = 1.08; rod.add(shaft);
  // sap üzerindeki ahşap/metal bantlar
  for (let k = 0; k < 3; k++) rod.add(mcyl(0.055, 0.055, 0.05, i === 0 ? M(0x5a3c14,0.85) : M(0x8a9099,0.35,0.8), 0, 0.55 + k*0.72, 0, 14));

  // --- bağlantı halkası (ferrule) ---
  rod.add(mcyl(0.08, 0.095, 0.26, edgeMat, 0, 0.06, 0, 14));

  // --- kürek bıçağı: gerçek spade silüeti (ExtrudeGeometry) ---
  const s = new THREE.Shape();
  const w = 0.30, H = 0.52;
  s.moveTo(-w, H);
  s.lineTo(w, H);
  s.bezierCurveTo(w*1.03, H*0.15, w*0.6, -H*0.5, 0, -H*1.2);
  s.bezierCurveTo(-w*0.6, -H*0.5, -w*1.03, H*0.15, -w, H);
  const bg = new THREE.ExtrudeGeometry(s, { depth:0.075, bevelEnabled:true, bevelThickness:0.02, bevelSize:0.022, bevelSegments:2, curveSegments:16 });
  bg.translate(0, 0, -0.0375);
  const blade = new THREE.Mesh(bg, headMat);
  blade.position.y = -0.52;
  rod.add(blade);

  // --- üst tutamaç (T tipi) ---
  rod.add(mcyl(0.042, 0.05, 0.2, gripMat, 0, 2.33, 0, 12));
  const bar = mcyl(0.05, 0.05, 0.46, gripMat, 0, 2.48, 0, 14);
  bar.rotation.z = Math.PI/2; rod.add(bar);
  [-0.21, 0.21].forEach(x => rod.add(msph(0.055, gripMat, x, 2.48, 0)));

  // --- değerli taş aksan (Altın ve üstü) ---
  if (i >= 2) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshStandardMaterial({ color:col, emissive:col, emissiveIntensity:1.0, roughness:0.08, metalness:0.6 }));
    gem.position.set(0, 2.18, 0.06); rod.add(gem);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 18), edgeMat);
    ring.position.y = 2.18; rod.add(ring);
  }
  return g;
}
/* ---- YÜKSELTME 3D PARÇALARI (hem gemide hem mağaza önizlemesinde kullanılır) ---- */
// Pervane kanadı: +X yönünde uzanan, burulmalı (hatveli) gerçek kanat profili
function propBladeGeo(len, w, th) {
  const s = new THREE.Shape();
  s.moveTo(0, -w * 0.5);
  s.bezierCurveTo(len * 0.34, -w * 0.66, len * 0.74, -w * 0.44, len, -w * 0.07);
  s.bezierCurveTo(len * 1.02, w * 0.0, len * 0.86, w * 0.12, len * 0.72, w * 0.24);
  s.bezierCurveTo(len * 0.42, w * 0.54, len * 0.16, w * 0.58, 0, w * 0.5);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: true, bevelSize: th * 0.3, bevelThickness: th * 0.3, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, -th / 2);
  return g;
}
// Pervane ünitesi: şaft ekseni Z (updateShip prop.rotation.z ile döndürür)
function buildPropUnit(r, blades, matHub) {
  const p = new THREE.Group();
  const bladeMat = M(0xd8a24a, 0.26, 0.95), hubMat = withTexture(matHub || M(0x9aa2aa, 0.3, 0.9), 'metal', 2, 2);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.34, r * 0.5, 16), hubMat);
  hub.rotation.x = Math.PI / 2; p.add(hub);
  const spin = new THREE.Mesh(new THREE.ConeGeometry(r * 0.28, r * 0.6, 16), hubMat);
  spin.rotation.x = -Math.PI / 2; spin.position.z = r * 0.5; p.add(spin);
  for (let i = 0; i < blades; i++) {
    const hold = new THREE.Group();
    const b = new THREE.Mesh(propBladeGeo(r * 0.98, r * 0.58, r * 0.085), bladeMat);
    b.rotation.x = 0.52;                              // hatve
    hold.add(b); hold.rotation.z = i / blades * Math.PI * 2;
    p.add(hold);
  }
  return p;
}
// Radar anteni: dönen bar + çanak (updateShip prop.userData.axisY ile Y ekseninde döner)
function buildRadarUnit(scale) {
  const k = scale || 1;
  const steel = withTexture(M(0xb6c0c8, 0.3, 0.85), 'metal', 2, 2), dark = M(0x2b333c, 0.45, 0.5), brass = M(0xc9a24a, 0.3, 0.9);
  const m = new THREE.Group();
  m.add(mcyl(0.1 * k, 0.14 * k, 0.9 * k, steel, 0, 0.45 * k, 0, 10));       // direk
  m.add(mcyl(0.26 * k, 0.3 * k, 0.1 * k, brass, 0, 0.02 * k, 0, 16));        // taban
  const sw = new THREE.Group(); sw.userData.axisY = true; sw.position.y = 0.95 * k;
  sw.add(mcyl(0.05 * k, 0.05 * k, 0.34 * k, steel, 0, -0.17 * k, 0, 8));     // döner mil
  const bar = mbox(1.5 * k, 0.14 * k, 0.2 * k, steel, 0, 0.05 * k, 0);
  sw.add(bar);
  sw.add(mbox(0.5 * k, 0.1 * k, 0.16 * k, dark, 0.5 * k, 0.16 * k, 0));
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.3 * k, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), steel);
  dish.scale.set(1, 0.55, 1); dish.rotation.x = -0.5; dish.position.set(-0.45 * k, 0.16 * k, 0);
  sw.add(dish);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.05 * k, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x8affc0, emissive: 0x20ff70, emissiveIntensity: 2.2, roughness: 0.2 }));
  led.position.set(0.05 * k, 0.28 * k, 0); sw.add(led);
  m.add(sw);
  m.userData.spin = sw;
  return m;
}
// Gövde zırh plakası: yan kaplama + perçin + altın kuşak (0..1 arası z dişi)
function buildHullPlate(L, y, pH, B2, seg, sd, matPlate, matRivet, matTrim) {
  const grp = new THREE.Group();
  const pl = mbox(0.16, pH, seg * 0.88, matPlate, sd * B2, y, 0);
  pl.rotation.z = sd * -0.12;                      // gövde eğimini takip eder
  grp.add(pl);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++)
    grp.add(msph(0.035, matRivet, sd * (B2 + 0.055), y + (r - 1) * pH * 0.3, -seg * 0.22 + c * seg * 0.44));
  grp.add(mbox(0.19, 0.07, seg * 0.92, matTrim, sd * (B2 + 0.015), y + pH * 0.5, 0));
  return grp;
}
function buildUpgModel(k) {
  const g = new THREE.Group();
  const steel = M(0x8a9099,0.28,0.92), dark = M(0x222a31,0.4,0.5), hull = M(0x2c3e50,0.4,0.55),
        brass = M(0xc9a24a,0.3,0.9), wood = M(0xb9803a,0.4,0.6);
  if (k === 'crane') return buildItemModel('crane');          // Kargo Vinci
  if (k === 'fishmaster') return buildItemModel('goldhook');  // Balıkçı Ustası
  if (k === 'salvage') return buildItemModel('tmap');          // Hazine Ustası
  if (k === 'brake') { // Fren sistemi: disk + kaliper + pedal
    const discMat = withTexture(M(0x9aa3ab, 0.32, 0.9), 'metal', 2, 2);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 28), discMat);
    disc.position.y = 0.62; disc.rotation.x = Math.PI / 2; g.add(disc);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 16), M(0x2a2f36, 0.45, 0.7));
    hub.position.y = 0.62; hub.rotation.x = Math.PI / 2; g.add(hub);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2, hx = Math.cos(a) * 0.34, hz = Math.sin(a) * 0.34;
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), dark);
      hole.position.set(hx, 0.62, hz); hole.rotation.x = Math.PI / 2; g.add(hole);
    }
    g.add(mbox(0.22, 0.5, 0.32, M(0xff5d3a, 0.4, 0.4), 0.52, 0.64, 0));   // kaliper
    g.add(mbox(0.12, 0.5, 0.12, steel, -0.5, 0.32, 0));                   // pedal kolu
    g.add(mbox(0.36, 0.12, 0.2, dark, -0.5, 0.08, 0.05));                 // pedal
    return g;
  }
  if (k === 'auto') { // otopilot kontrol ünitesi: konsol + ekran + dümen çarkı + anten
    g.add(mbox(0.9, 0.5, 0.66, dark, 0, -0.1, 0));
    g.add(mbox(0.8, 0.34, 0.06, hull, 0, 0.02, 0.34));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x0c2a3a, emissive: 0x123a4f, emissiveIntensity: 0.9, roughness: 0.3 }));
    scr.position.set(0, 0.06, 0.372); g.add(scr);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 20), brass);
    wheel.position.set(0.58, 0.12, 0.02); wheel.rotation.y = Math.PI / 2; g.add(wheel);
    g.add(mcyl(0.03, 0.03, 0.3, steel, 0.48, 0.12, 0.02, 8));
    g.add(mcyl(0.02, 0.02, 0.5, steel, -0.35, 0.45, -0.12, 6));
    g.add(msph(0.05, brass, -0.35, 0.72, -0.12));
    // ekran çerçevesi + göstergeler + anten çanağı
    g.add(mbox(0.58, 0.32, 0.02, brass, 0, 0.06, 0.362));
    [-0.2, 0, 0.2].forEach((x, i) => g.add(mcyl(0.045, 0.045, 0.02,
      i === 1 ? new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x18c6f5, emissiveIntensity: 1.4, roughness: 0.2 }) : M(0x2a3038, 0.4, 0.6),
      x, -0.08, 0.374, 12)));
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M(0x9aa4ad, 0.3, 0.85));
    dish.position.set(-0.35, 0.82, -0.12); dish.rotation.x = Math.PI * 0.5; g.add(dish);
    return g;
  }
  if (k === 'engine') { // dıştan takma motor
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42,20,14,0,Math.PI*2,0,Math.PI*0.6), hull);
    cap.position.y = 0.5; cap.scale.set(1,1.1,1.28); g.add(cap);
    g.add(mbox(0.64,0.4,0.9, hull, 0,0.3,0));
    g.add(mbox(0.68,0.07,0.94, brass, 0,-0.05,0));                     // altın bant
    g.add(mbox(0.4,0.3,0.5, dark, 0,0.72,0.06));                       // hava girişi
    const ex = mcyl(0.06,0.06,0.36, steel, 0,0.2,-0.5,10); ex.rotation.x = Math.PI/2; g.add(ex);
    g.add(mbox(0.24,0.92,0.32, dark, 0,-0.5,0.05));                    // şaft gövdesi
    const low = mcyl(0.12,0.12,0.52, steel, 0,-0.98,0.05,14); low.rotation.x = Math.PI/2; g.add(low);
    const skeg = new THREE.Mesh(new THREE.ConeGeometry(0.1,0.36,4), steel); skeg.rotation.x = Math.PI; skeg.position.set(0,-1.18,-0.06); g.add(skeg);
    for (let i = 0; i < 3; i++) { const a = i/3*6.283; const b = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.32,0.1), wood); b.position.set(Math.cos(a)*0.15, -0.98+Math.sin(a)*0.15, -0.28); b.rotation.z = a; g.add(b); }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8), brass); nose.position.set(0,-0.98,-0.36); g.add(nose);
  } else if (k === 'prop') { // kıç tahrik: şaft + strut + alt omurga + dümen + bronz pervane + kort lülesi
    const R = 0.7;
    const shaft = mcyl(0.05, 0.06, 1.4, steel, 0, 0, -0.45, 12); shaft.rotation.x = Math.PI/2; g.add(shaft);
    const couple = mcyl(0.13, 0.13, 0.16, dark, 0, 0, -1.12, 14); couple.rotation.x = Math.PI/2; g.add(couple);
    g.add(mbox(0.1, 0.72, 0.22, dark, 0, 0.42, -0.2));                  // şaft askısı (strut)
    g.add(mbox(0.44, 0.12, 0.62, dark, 0, 0.84, -0.2));                 // gövde bağlantı plakası
    g.add(msph(0.05, brass, -0.18, 0.84, -0.44), msph(0.05, brass, 0.18, 0.84, -0.44));
    const skeg = mbox(0.1, 0.46, 0.8, dark, 0, -0.3, -0.05); skeg.rotation.x = -0.1; g.add(skeg);
    g.add(mbox(0.1, 0.26, 0.4, dark, 0, -0.55, 0.1));
    g.add(mbox(0.08, 0.86, 0.48, steel, 0, 0.0, 0.5));                  // dümen
    g.add(mcyl(0.085, 0.085, 0.86, steel, 0, 0.0, 0.28, 10));           // dümen ön kenarı
    g.add(mcyl(0.05, 0.05, 0.46, steel, 0, 0.52, 0.5, 8));              // dümen mili
    const prop = buildPropUnit(R, 5); prop.position.set(0, 0, 0.06); g.add(prop);
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(R*1.16, R*1.1, 0.2, 22, 1, true), steel);
    noz.rotation.x = Math.PI/2; noz.position.z = 0.16; g.add(noz);
    g.add(new THREE.Mesh(new THREE.TorusGeometry(R*1.16, 0.028, 8, 26), brass).translateZ(0.26));
  } else if (k === 'radar') { // radar direği: montaj platformu + direk + dönen bar/çanak anten
    const unit = buildRadarUnit(1.15); unit.position.y = 0.02; g.add(unit);
    g.add(mbox(1.0, 0.12, 0.82, steel, 0, -0.05, 0));                    // montaj platformu
    g.add(mcyl(0.22, 0.3, 0.12, dark, 0, 0.02, 0, 16));
    for (let i = 0; i < 4; i++) { const a = i/4*6.283; g.add(msph(0.04, brass, Math.cos(a)*0.42, 0.05, Math.sin(a)*0.42)); }
  } else if (k === 'lucky') { // şans tılsımı — altın anahtarlı yeşil taş
    g.add(mcyl(0.3,0.34,0.16, dark, 0,-0.5,0,18));                     // taban
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0),
      new THREE.MeshStandardMaterial({ color:0x2ecc71, emissive:0x1fae5c, emissiveIntensity:0.8, roughness:0.15, metalness:0.4 }));
    stone.position.y = 0.05; g.add(stone);
    const key = new THREE.Group(); key.position.set(0.5, 0.1, 0); key.rotation.z = 0.4;
    key.add(new THREE.Mesh(new THREE.TorusGeometry(0.11,0.028,8,18), brass));
    key.add(mcyl(0.03,0.03,0.34, brass, 0,-0.24,0,8));
    g.add(key);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36,0.02,8,24), brass);
    ring.position.y = -0.42; g.add(ring);
  } else if (k === 'hull') { // gövde güçlendirme — kesit + perçinli zırh plakaları + altın kuşak
    const plate = withTexture(M(0x8d99a6,0.32,0.85), 'metal', 2, 2), rivet = M(0x5b6570,0.4,0.9), trim = M(0xc9a24a,0.35,0.6), keel = M(0x3a444e,0.4,0.7);
    // gövde kesiti (aşağı bakan yarım halka = "U" kesit)
    const sect = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.15, 10, 30, Math.PI), plate);
    sect.rotation.z = Math.PI; sect.position.y = 0.45; g.add(sect);
    g.add(mbox(0.24, 0.16, 1.3, keel, 0, -0.4, 0));                        // omurga
    [-1, 1].forEach(sd => g.add(buildHullPlate(0, 0.1, 0.62, 0.86, 1.25, sd, plate, rivet, trim)));
    [-0.5, 0.5].forEach(z => g.add(mbox(1.8, 0.1, 0.1, trim, 0, 0.52, z)));  // güverte bağlantı bantları
    g.add(mbox(0.9, 0.5, 0.08, keel, 0, 0.55, 0));
    g.add(mcyl(0.075, 0.075, 1.05, brass, 0.92, 0.1, 0, 10));               // yan destek
    // ekstra zırh detayları: perçinler, su hattı kuşağı, baş/kıç takviyeleri
    [-1, 1].forEach(sd => {
      for (let i = 0; i < 3; i++) g.add(msph(0.032, rivet, sd * 0.93, 0.3 + i * 0.14, -0.6 + i * 0.6));
      g.add(mbox(0.06, 0.12, 2.1, trim, sd * 0.99, 0.02, 0));
    });
    g.add(mbox(0.56, 0.46, 0.14, plate, 0, 0.34, 1.12));
    g.add(mbox(0.56, 0.46, 0.14, plate, 0, 0.34, -1.12));
    g.add(mbox(0.08, 0.4, 2.3, keel, 0, -0.66, 0));
  } else { // turbo — güç ünitesi
    g.add(mbox(0.8,0.56,0.6, hull, 0,0,0));
    g.add(mbox(0.86,0.08,0.66, brass, 0,0.32,0));
    g.add(mbox(0.86,0.08,0.66, brass, 0,-0.32,0));
    g.add(mcyl(0.15,0.21,0.5, steel, 0,0.55,0,16));                    // türbin
    for (let i = 0; i < 4; i++) { const a = i/4*6.283; const b = new THREE.Mesh(new THREE.BoxGeometry(0.05,0.22,0.06), steel); b.position.set(Math.cos(a)*0.16, 0.56, Math.sin(a)*0.16); b.rotation.y = a; g.add(b); }
    for (let s = -1; s <= 1; s += 2) g.add(mbox(0.12,0.6,0.14, steel, s*0.46, 0, -0.08));
    g.add(mbox(0.5,0.34,0.04, dark, 0, 0, 0.31));                      // ön ızgara
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8), new THREE.MeshStandardMaterial({ color:0x66ffa0, emissive:0x20ff70, emissiveIntensity:2.4, roughness:0.2 }));
    led.position.set(0.3,0.2,0.31); g.add(led);
  }
  return g;
}
function buildItemModel(id) {
  const g = new THREE.Group();
  const brass = M(0xc9a24a,0.28,0.92), dark = M(0x2f3640,0.4,0.35), metal = withTexture(M(0x39424b,0.45,0.7), 'metal', 2, 2);
  const glassClear = new THREE.MeshStandardMaterial({ color:0xbfe6ff, transparent:true, opacity:0.24, roughness:0.05, metalness:0.25 });
  const glassWarm = new THREE.MeshStandardMaterial({ color:0xfff2cc, transparent:true, opacity:0.45, emissive:0xffcc66, emissiveIntensity:0.85, roughness:0.15 });
  const paperM = withTexture(M(0xe6d7ac,0.85), 'paper', 1, 1), ink = M(0x6a4a2a,0.9), landM = M(0x6f8a4a,0.9), woodM = withTexture(M(0x8a5a2b,0.7,0.1), 'plank', 1, 2);
  // --- yeni eşya modelleri (kendi dalları) ---
  if (id === 'crane') {
    g.add(mbox(0.9, 0.5, 0.7, metal, 0, -0.45, 0));
    g.add(mcyl(0.09, 0.09, 1.0, brass, 0, 0.15, 0, 10));
    const arm = mbox(1.5, 0.12, 0.16, brass, 0.45, 0.62, 0); arm.rotation.z = 0.28; g.add(arm);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 16), brass); ring.position.set(1.1, 0.5, 0); g.add(ring);
    g.add(mcyl(0.02, 0.02, 0.6, dark, 1.1, 0.2, 0, 6));
    g.add(mbox(0.22, 0.14, 0.22, dark, 1.1, -0.12, 0));
    return g;
  }
  if (id === 'lantern') {
    g.add(mcyl(0.36,0.42,0.12, metal, 0,-0.52,0,20));                              // taban
    g.add(mcyl(0.30,0.36,0.1,  metal, 0,-0.42,0,20));
    g.add(mcyl(0.30,0.30,0.66, glassWarm, 0,0.02,0,20));                           // cam gövde
    g.add(mcyl(0.16,0.30,0.14, metal, 0,0.5,0,20));                                // üst kapak
    g.add(mcyl(0.10,0.10,0.2,  metal, 0,0.64,0,14));                               // baca
    for (let i = 0; i < 4; i++) { const a = i/4*6.283+0.4; g.add(mbox(0.022,0.68,0.022, metal, Math.sin(a)*0.3, 0.02, Math.cos(a)*0.3)); }
    const rT = new THREE.Mesh(new THREE.TorusGeometry(0.30,0.03,8,24), metal); rT.rotation.x = Math.PI/2; rT.position.y = 0.35; g.add(rT);
    const rB = new THREE.Mesh(new THREE.TorusGeometry(0.30,0.03,8,24), metal); rB.rotation.x = Math.PI/2; rB.position.y = -0.31; g.add(rB);
    // alev
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.14,14,10), new THREE.MeshStandardMaterial({ color:0xfff0b0, emissive:0xffb347, emissiveIntensity:2.8, roughness:0.2 }));
    fl.scale.set(1,1.5,1); g.add(fl);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8), new THREE.MeshBasicMaterial({ color:0xfff6d0 })));
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.11,0.02,8,18), metal); hook.position.y = 0.82; g.add(hook);
  } else if (id === 'map') {
    g.add(mbox(3,0.04,2.1, paperM, 0,0,0));
    [-1.5,1.5].forEach(x => { const r = mcyl(0.07,0.07,2.12, woodM, x,0.03,0,12); r.rotation.x = Math.PI/2; g.add(r); });  // rulolar
    [[-0.8,0.5,0.6,0.36],[0.25,0.15,0.8,0.5],[-0.3,-0.5,1.0,0.28]].forEach(([x,z,w,d]) => g.add(mbox(w,0.02,d, landM, x,0.035,z)));
    g.add(mbox(3,0.02,0.05, ink, 0,0.05,0));
    g.add(line([[-0.9,0.06,0.6],[0.0,0.06,0.1],[0.9,0.06,-0.6]], 0x9c2b1e));       // rota kesikli çizgi
    const xm = M(0xd83020,0.6);                                                    // X işareti
    const xa = mbox(0.18,0.02,0.05, xm, 1.0,0.05,-0.62); xa.rotation.y = 0.7;  g.add(xa);
    const xb = mbox(0.18,0.02,0.05, xm, 1.0,0.05,-0.62); xb.rotation.y = -0.7; g.add(xb);
    g.add(msph(0.06, brass, 0.9, 0.06, 0.6));
  } else if (id === 'bait') {
    const barrel = withTexture(M(0xa8742c,0.6,0.15), 'plank', 1, 3), hoop = withTexture(M(0x8a6a3a,0.4,0.65), 'metal', 2, 2);
    g.add(mcyl(0.36,0.30,0.28, barrel, 0,-0.28,0,24));                             // fıçı (bombeli)
    g.add(mcyl(0.42,0.42,0.34, barrel, 0,0.03,0,24));
    g.add(mcyl(0.30,0.36,0.28, barrel, 0,0.34,0,24));
    [-0.4,-0.14,0.14,0.4].forEach(y => g.add(mcyl(0.43,0.43,0.05, hoop, 0,y,0,24)));
    g.add(mcyl(0.30,0.34,0.06, M(0xd9c58a,0.8), 0,0.5,0,20));                      // kapak
    for (let i = 0; i < 8; i++) {                                                  // solucanlar
      const a = rnd(0,6.28), r = rnd(0.03,0.24);
      const w = msph(0.045, M(0xd98a8a,0.7), Math.cos(a)*r, 0.54+rnd(0,0.08), Math.sin(a)*r);
      w.scale.set(1,0.7,1.7); w.rotation.y = rnd(0,6.28); g.add(w);
    }
  } else if (id === 'tmap') {
    // Hazine haritası — eski parşömen, kırmızı X işareti
    g.add(mbox(2.3,0.04,1.55, paperM, 0,0,0));
    g.add(mbox(2.12,0.02,1.36, M(0xd8c79a,0.88), 0,0.03,0));                 // iç ton
    [[-0.55,0.3,0.62,0.4],[0.45,-0.22,0.55,0.3],[-0.2,-0.42,0.4,0.22]].forEach(([x,z,w,d]) => g.add(mbox(w,0.02,d, landM, x,0.05,z)));
    g.add(mbox(2.3,0.02,0.06, ink, 0,0.055,0));
    // kıvrık kenarlar
    for (const sd of [-1,1]) {
      const curl = mcyl(0.07,0.07,1.58, M(0xcdb98a,0.85), sd*1.14, 0.02, 0, 10);
      curl.rotation.x = Math.PI/2; g.add(curl);
    }
    // kırmızı X işareti
    const xm = M(0xc0271a,0.5);
    const xa = mbox(0.62,0.03,0.09, xm, 0.55,0.07,-0.32); xa.rotation.y = 0.72; g.add(xa);
    const xb = mbox(0.62,0.03,0.09, xm, 0.55,0.07,-0.32); xb.rotation.y = -0.72; g.add(xb);
    // rota çizgisi + pusula gülü
    g.add(line([[-0.95,0.07,-0.2],[-0.3,0.07,0.15],[0.28,0.07,0.32]], 0x8a3a26));
    const rose = new THREE.Mesh(new THREE.TorusGeometry(0.17,0.025,8,18), ink);
    rose.rotation.x = Math.PI/2; rose.position.set(-0.78,0.07,0.42); g.add(rose);
    const needle = new THREE.Mesh(new THREE.ConeGeometry(0.06,0.26,4), xm);
    needle.rotation.x = Math.PI/2; needle.position.set(-0.78,0.08,0.42); g.add(needle);
    // rulo çubukları
    [-1.18,1.18].forEach(x => { const r = mcyl(0.075,0.075,1.62, woodM, x,0.04,0,12); r.rotation.x = Math.PI/2; g.add(r); });
  } else if (id === 'fanus') {
    // Cam fanus — su, çakıl ve içinde iki balık
    const glassM = new THREE.MeshStandardMaterial({ color:0xbfe6ff, transparent:true, opacity:0.16, roughness:0.04, metalness:0.15, depthWrite:false });
    const waterM = new THREE.MeshStandardMaterial({ color:0x2f9fd8, transparent:true, opacity:0.34, roughness:0.12, metalness:0.1 });
    const rim = M(0x9aa4ad, 0.35, 0.8), sand = M(0xc9b184, 0.9, 0.02);
    g.add(mcyl(0.92, 1.0, 0.22, rim, 0, -0.78, 0, 32));                   // taban
    g.add(mcyl(0.9, 0.9, 0.16, sand, 0, -0.62, 0, 32));                   // çakıl
    g.add(mcyl(0.86, 0.86, 0.72, waterM, 0, -0.18, 0, 32));               // su
    const glass = mcyl(0.88, 0.9, 1.5, glassM, 0, -0.05, 0, 32); g.add(glass); // cam
    g.add(mcyl(0.93, 0.86, 0.16, rim, 0, 0.74, 0, 32));                   // üst bilezik
    const lid = msph(0.9, glassM, 0, 0.78, 0); lid.scale.set(1, 0.28, 1); g.add(lid);
    // balıklar
    [[0.26, 0.12, 0.5], [-0.3, -0.1, -0.55]].forEach(([x, y, rot]) => {
      const fm = buildFishModel(FISH[2]); fm.scale.setScalar(0.5); fm.position.set(x, y, 0.05); fm.rotation.y = rot; g.add(fm);
    });
    for (let i = 0; i < 7; i++) g.add(msph(0.035, new THREE.MeshStandardMaterial({ color:0xdff4ff, transparent:true, opacity:0.6 }), rnd(-0.6, 0.6), rnd(-0.3, 0.55), rnd(-0.2, 0.2)));
  } else if (id === 'binoculars') {
    const bodyM = M(0x1e2a33,0.4,0.5), band = M(0x2f3a44,0.5,0.3),
          lens = new THREE.MeshStandardMaterial({ color:0x8fd0ff, roughness:0.05, metalness:0.7 });
    [-0.32,0.32].forEach(x => {
      g.add(mcyl(0.22,0.26,1.3, bodyM, x, 0, 0, 20).rotateX(Math.PI/2));
      g.add(mcyl(0.24,0.24,0.16, band, x, 0, 0.62, 20).rotateX(Math.PI/2));
      g.add(mcyl(0.2,0.2,0.06, lens, x, 0, 0.72, 20).rotateX(Math.PI/2));
    });
    g.add(mbox(0.5,0.16,0.3, bodyM, 0, 0, 0));                        // köprü
    g.add(mcyl(0.04,0.04,0.4, band, 0, 0.12, -0.1, 8).rotateZ(Math.PI/2));   // odak tekeri
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.5,0.03,8,24,Math.PI), band); strap.rotation.x = Math.PI/2; strap.position.y = -0.4; g.add(strap);
  } else if (id === 'sonar') {
    const caseM = M(0x2b3742,0.5,0.4), steel = M(0x9aa4ad,0.3,0.8),
          screen = new THREE.MeshStandardMaterial({ color:0x0a2a1a, emissive:0x1dff88, emissiveIntensity:0.9, roughness:0.3 });
    g.add(mbox(1.8,1.3,1.0, caseM, 0, 0, 0));
    g.add(mbox(1.6,1.2,0.05, M(0x141c24,0.4), 0, 0.02, 0.51));
    g.add(mcyl(0.42,0.42,0.06, screen, -0.3, 0.15, 0.54, 28).rotateX(Math.PI/2));       // radar ekranı
    g.add(mbox(0.4,0.02,0.03, new THREE.MeshBasicMaterial({ color:0x9dffcf }), -0.3, 0.15, 0.58));   // süpürme çizgisi
    for (let i = 0; i < 3; i++) g.add(mcyl(0.08,0.08,0.08, steel, 0.45, -0.2+i*0.28, 0.54, 12).rotateX(Math.PI/2));
    g.add(mcyl(0.03,0.03,0.6, steel, 0.7, 0.7, -0.2, 6));               // anten
    g.add(msph(0.42, steel, 0, -0.95, 0));                             // sonar domen
  } else if (id === 'goldhook') {
    const gold = M(0xe8b64a,0.25,0.95), goldDark = M(0xb98a2a,0.3,0.9);
    g.add(mcyl(0.05,0.05,1.4, gold, 0, 0.2, 0, 10));                    // sap
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13,0.03,8,20), gold); ring.position.y = 1.05; g.add(ring);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.5,0.06,10,28,Math.PI*1.35), gold);
    hook.rotation.z = -0.5; hook.position.set(0.0, -0.35, 0); g.add(hook);
    const barb = new THREE.Mesh(new THREE.ConeGeometry(0.09,0.24,6), goldDark); barb.position.set(0.42, -0.42, 0); barb.rotation.z = 1.1; g.add(barb);
  } else if (id === 'anchor') {
    const steel = M(0x7a8590,0.35,0.85), dark = M(0x4a545e,0.4,0.8);
    g.add(mcyl(0.06,0.06,1.5, steel, 0, 0.2, 0, 10));                   // beden
    const top = new THREE.Mesh(new THREE.TorusGeometry(0.16,0.035,8,20), dark); top.position.y = 1.05; g.add(top);
    g.add(mbox(0.9,0.09,0.09, dark, 0, 0.72, 0));                       // istralya (stock)
    [-1,1].forEach(sd => { const arm = new THREE.Mesh(new THREE.TorusGeometry(0.42,0.07,8,20,Math.PI*0.95), steel); arm.rotation.z = sd > 0 ? 0.05 : Math.PI - 0.05; arm.position.set(0,-0.55,0); g.add(arm); });
    [-1,1].forEach(sd => { const fl = new THREE.Mesh(new THREE.ConeGeometry(0.12,0.3,4), steel); fl.position.set(sd*0.42,-0.62,0); fl.rotation.z = sd*0.4; g.add(fl); });
  } else if (id === 'cargocrane') {
    const yellow = M(0xd9a01a,0.5,0.3), dark = M(0x2b3036,0.5,0.4), steel = M(0x9aa4ad,0.35,0.7),
          ropeH = withTexture(M(0x8a6a3a,0.85),'rope',3,3);
    g.add(mbox(1.2,0.3,1.2, dark, 0, -0.9, 0));                        // taban
    g.add(mcyl(0.14,0.18,2.2, yellow, 0, 0.1, 0, 10));                  // direk
    const boom = mbox(0.14,0.14,2.6, yellow, 0, 1.15, 0.9); boom.rotation.x = -0.5; g.add(boom);   // bom
    g.add(mbox(0.9,0.08,0.08, yellow, 0, 0.9, -0.3));                   // karşı ağırlık kolu
    g.add(mcyl(0.02,0.02,1.2, ropeH, 0, 0.35, 1.7, 6));                 // halat
    g.add(mbox(0.24,0.3,0.24, steel, 0, -0.35, 1.7));                   // kanca bloğu
    const hk = new THREE.Mesh(new THREE.TorusGeometry(0.1,0.025,8,16,Math.PI*1.3), steel); hk.position.set(0,-0.6,1.7); g.add(hk);
  } else if (id === 'speedtrim') {
    const can = M(0x16d0ff,0.4,0.3), metal = M(0x9aa4ad,0.35,0.7), woodB = withTexture(M(0x8a5a2b,0.7),'plank',1,1), red = M(0xe23b2e,0.5);
    g.add(mcyl(0.55,0.55,1.0, can, 0, -0.05, 0, 24));                    // boya kutusu
    g.add(mcyl(0.57,0.57,0.06, metal, 0, 0.48, 0, 24));                  // kapak halkası
    g.add(mcyl(0.5,0.5,0.05, red, 0, 0.52, 0, 24));                      // açık boya
    g.add(mcyl(0.06,0.06,0.5, metal, 0.34, 0.75, 0.1, 8));               // fırça sapı
    g.add(mbox(0.18,0.3,0.08, woodB, 0.34, 0.98, 0.1));                  // fırça
    g.add(mbox(0.18,0.12,0.3, red, 0.34, 1.16, 0.1));                    // kıl uç
    g.add(mbox(1.4,0.04,0.3, can, 0.2, -0.62, 0));                       // gövde şeridi örneği
  } else if (id === 'plating') {
    const plate = withTexture(M(0x8d99a6,0.35,0.8),'metal',2,2), rivet = M(0x5b6570,0.4,0.9), trim = M(0xc9a24a,0.3,0.6);
    for (let i = 0; i < 3; i++) { const pl = mbox(1.8,0.32,0.9, plate, 0, -0.5+i*0.36, i*0.06); pl.rotation.y = i*0.18; g.add(pl); }
    for (let i = 0; i < 3; i++) for (const k of [-1,1]) for (const z of [-1,1]) g.add(msph(0.05, rivet, k*0.75, -0.5+i*0.36, z*0.32+i*0.06));
    g.add(mbox(2.0,0.08,0.14, trim, 0, 0.35, 0));                        // altın kuşak
  } else if (id === 'merchantseal') {
    const brassS = M(0xc9a24a,0.3,0.9), wax = M(0xa01d1d,0.6), ribbon = M(0x1f6fd0,0.6);
    g.add(mcyl(0.5,0.5,0.3, brassS, 0, -0.2, 0, 24));                    // mühür tabanı
    g.add(mcyl(0.3,0.36,0.5, brassS, 0, 0.25, 0, 20));                   // sap
    g.add(msph(0.16, brassS, 0, 0.6, 0));                               // topuz
    const w = msph(0.42, wax, 0, -0.55, 0); w.scale.set(1,0.4,1); g.add(w);   // mum damgası
    g.add(mbox(0.16,0.04,0.7, ribbon, -0.25, -0.62, 0.2));               // kurdele kuyrukları
    g.add(mbox(0.16,0.04,0.7, ribbon, 0.25, -0.62, 0.2));
    g.add(line([[-0.3,-0.6,0.5],[0,-0.62,0.2]],0x1f6fd0));
  } else if (id === 'repairkit') {
    const boxM = M(0xc0392b,0.5,0.2), steel = M(0x9aa4ad,0.35,0.8), woodH = withTexture(M(0x6b4423,0.8),'plank',1,1), brassK = M(0xc9a24a,0.3,0.9);
    g.add(mbox(1.7,0.9,1.0, boxM, 0, 0, 0));                            // alet çantası
    g.add(mbox(1.8,0.12,1.05, steel, 0, 0.45, 0));                      // kapak kenarı
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.28,0.05,8,20,Math.PI), steel); handle.position.set(0,0.55,0); g.add(handle);
    for (const k of [-1,1]) g.add(mbox(0.12,0.16,0.05, brassK, k*0.5, 0.15, 0.52));   // kilitler
    const wr = mbox(0.12,0.5,0.06, steel, -0.4, 0.72, 0); wr.rotation.z = 0.5; g.add(wr);        // İngiliz anahtarı
    const wj = new THREE.Mesh(new THREE.TorusGeometry(0.1,0.035,8,16), steel); wj.position.set(-0.55,0.95,0); g.add(wj);
    g.add(mcyl(0.04,0.04,0.5, woodH, 0.4, 0.7, 0, 8), mbox(0.26,0.14,0.14, steel, 0.4, 0.95, 0));   // çekiç
  } else if (id === 'bilgepump') {
    const brassP = M(0xc9a24a,0.3,0.9), steelP = M(0x9aa4ad,0.35,0.8), darkP = M(0x2b3036,0.5,0.4), hose = withTexture(M(0x2f6d4a,0.7),'rope',2,2);
    g.add(mcyl(0.3,0.38,1.3, brassP, 0, 0, 0, 18));                      // pompa gövdesi
    g.add(mcyl(0.4,0.4,0.12, darkP, 0, 0.66, 0, 18));                    // üst kapak
    g.add(mbox(0.6,0.1,0.1, steelP, 0, 0.68, 0));                        // kol yatağı
    const lever = mbox(0.1,0.1,0.9, steelP, 0, 0.72, 0.45); lever.rotation.x = -0.4; g.add(lever);
    g.add(msph(0.09, darkP, 0, 0.55, 0.9));                             // kol topuzu
    g.add(mcyl(0.09,0.09,0.3, steelP, 0, -0.75, 0, 12));                 // taban ayağı
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.3,0.05,8,20,Math.PI*1.2), hose); h.position.set(0.3,0.1,0); h.rotation.y = Math.PI/2; g.add(h);
  } else { // bilinmeyen eşya için sade ahşap sandık (güvenli yedek)
    const wood = M(0x8a5a2b, 0.62, 0.12), hoop = M(0x9aa4ad, 0.4, 0.7);
    g.add(mbox(1.2, 0.9, 0.9, wood, 0, 0, 0), mbox(1.24, 0.12, 0.94, hoop, 0, 0.3, 0), mbox(1.24, 0.12, 0.94, hoop, 0, -0.3, 0));
    g.add(mbox(0.16, 1.0, 0.96, hoop, 0, 0, 0));
  }
  return g;
}

/* ---- action bar ---- */
function updateActionBar() {
  const kinds = menuSel ? menuSel.kind : null;
  $('buyBtn').style.display = kinds && ['ship','rod','paddle','upg','item','worker','ingotworker','sprayer','furnace'].includes(kinds) ? 'block' : 'none';
  if (!menuSel) return;
  const b = $('buyBtn');
  if (kinds === 'ship') {
    const pr = shipPrice(menuSel.i);
    if (!Prestige.shipUnlocked(menuSel.i)) { b.disabled = true; b.textContent = Prestige.lockText(Prestige.shipReq(menuSel.i)); }
    else if (owned.has(menuSel.i)) { b.disabled = true; b.textContent = '✔ Bu gemiye sahipsin'; }
    else { b.disabled = false; b.textContent = '🛒 Satın Al — ' + fmt(pr) + ' ₺'; }
  } else if (kinds === 'rod') {
    const i = menuSel.i, r = RODS[i];
    if (!ownedR[i]) { b.disabled = false; b.textContent = '🛒 Satın Al — ' + fmt(r.price) + ' ₺'; }
    else if (rodDur[i] <= 0) { b.disabled = false; b.textContent = '🔧 Tamir — ' + fmt(Math.max(100, r.price >> 1)) + ' ₺'; }
    else if (curRodIdx() === i) { b.disabled = true; b.textContent = '✔ Aktif olta'; }
    else { b.disabled = true; b.textContent = '✔ Sahipsin'; }
  } else if (kinds === 'paddle') {
    const i = menuSel.i, p = PADDLES[i];
    if (!ownedP[i]) { b.disabled = false; b.textContent = '🛒 Satın Al — ' + fmt(p.price) + ' ₺'; }
    else if (curPaddleIdx() === i) { b.disabled = true; b.textContent = '✔ Kullanımda'; }
    else { b.disabled = true; b.textContent = '✔ Sahipsin'; }
  } else if (kinds === 'sprayer') {
    const i = clamp(menuSel.i | 0, 0, SPRAYERS.length - 1), s = SPRAYERS[i];
    if (ownedSprayers[i]) { b.disabled = true; b.textContent = (curSprayIdx() === i ? '✔ Kullanımda' : '✔ Sahipsin'); }
    else { b.disabled = false; b.textContent = '🧴 Satın Al — ' + fmt(s.price) + ' ₺'; }
  } else if (kinds === 'furnace') {
    const i = clamp(menuSel.i | 0, 0, FURNACES.length - 1), f = FURNACES[i];
    if (ownedFurnaces[i]) { b.disabled = true; b.textContent = (curFurnaceIdx() === i ? '✔ Kullanımda' : '✔ Sahipsin'); }
    else { b.disabled = false; b.textContent = '🔥 Satın Al — ' + fmt(f.price) + ' ₺'; }
  } else if (kinds === 'upg') {
    const u = UPGRADES[menuSel.k], lv = upg[menuSel.k];
    if (lv >= u.max) { b.disabled = true; b.textContent = 'MAX ✔'; }
    else if (!Prestige.upgradeUnlocked(menuSel.k, lv + 1)) { b.disabled = true; b.textContent = Prestige.lockText(Prestige.upgradeReq(menuSel.k, lv + 1)); }
    else { b.disabled = false; b.textContent = '🔧 Yükselt — ' + fmt(u.prices[lv]) + ' ₺'; }
  } else if (kinds === 'item') {
    if (menuSel.id === 'bait') { b.disabled = false; b.textContent = '🪱 Satın Al +10 — ' + fmt(200) + ' ₺'; }
    else if (menuSel.id === 'tmap') { b.disabled = money < 1800; b.textContent = '🗺️ Satın Al — ' + fmt(1800) + ' ₺'; }
    else if (menuSel.id === 'fanus') {
      if (fanus.owned) { b.disabled = false; b.textContent = '🐠 Fanusu Aç'; }
      else { b.disabled = money < 2600; b.textContent = '🛒 Satın Al — ' + fmt(2600) + ' ₺'; }
    }
    else if (items[menuSel.id]) { b.disabled = true; b.textContent = '✔ Sahipsin'; }
    else {
      const itD = ITEMS.find(x => x.id === menuSel.id);
      if (itD && itD.id === 'sonar' && (upg.radar | 0) < 1) { b.disabled = true; b.textContent = '🔒 Radar yükseltmesi gerekli'; }
      else { b.disabled = false; b.textContent = '🛒 Satın Al — ' + fmt(itD.price) + ' ₺'; }
    }
  } else if (kinds === 'worker') {
    const t = WORKER_TIERS[clamp(menuSel.tier | 0, 0, WORKER_TIERS.length - 1)];
    if (workers.length >= WORKER_MAX) { b.disabled = true; b.textContent = '✔ Kapasite dolu (' + WORKER_MAX + '/' + WORKER_MAX + ')'; }
    else if (!Prestige.workerUnlocked(t.tier)) { b.disabled = true; b.textContent = Prestige.lockText(Prestige.workerReq(t.tier)); }
    else if (money < t.price) { b.disabled = true; b.textContent = '👷 İşe Al — ' + fmt(t.price) + ' ₺ (para yok)'; }
    else { b.disabled = false; b.textContent = '👷 İşe Al — ' + fmt(t.price) + ' ₺'; }
  } else if (kinds === 'ingotworker') {
    const t = INGOT_TIERS[clamp(menuSel.tier | 0, 0, INGOT_TIERS.length - 1)];
    if (ingotWorkers.length >= INGOT_MAX) { b.disabled = true; b.textContent = '✔ Kapasite dolu (' + INGOT_MAX + '/' + INGOT_MAX + ')'; }
    else if (!Prestige.ingotWorkerUnlocked(t.tier)) { b.disabled = true; b.textContent = Prestige.lockText(Prestige.ingotWorkerReq(t.tier)); }
    else if (money < t.price) { b.disabled = true; b.textContent = '🔥 İşe Al — ' + fmt(t.price) + ' ₺ (para yok)'; }
    else { b.disabled = false; b.textContent = '🔥 İşe Al — ' + fmt(t.price) + ' ₺'; }
  }
}

function refreshShipCards() {
  document.querySelectorAll('.ship-card').forEach(c => {
    const i = +c.dataset.i;
    const sel = (menuSel && menuSel.kind === 'ship' && menuSel.i === i) || (!menuSel && ship.idx === i);
    c.classList.toggle('sel', sel);
    const pr = c.querySelector('.ship-card-price');
    if (pr) pr.textContent = !Prestige.shipUnlocked(i) ? Prestige.lockText(Prestige.shipReq(i)) :
      (owned.has(i) ? '✔ Sahipsin' :
      (shipPrice(i) ? shipPrice(i).toLocaleString('tr-TR') + ' ₺' : 'Başlangıç gemisi'));
  });
}
/* ---- BALIK DEFTERİ (D8) — "Balıklar" ve "Madenler" sekmeleri ----
   Her tür 3D fotoğraflı kart olarak listelenir. Yakalanmayan/keşfedilmeyen
   türler kilitli (❔) görünür. Karta basınca model sağdaki 3D sahnede döner. */
let fishBookTab = 'fish';
function fbTab(key, ico, label, got, total) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'fb-tab' + (fishBookTab === key ? ' sel' : '');
  b.innerHTML = '<span>' + (ico ? ico + ' ' : '') + label + '</span><span class="fb-tab-n">' + got + ' / ' + total + '</span>';
  b.addEventListener('click', () => {
    if (fishBookTab === key) return;
    fishBookTab = key; clearPreview();
    renderFishBook($('subBody'));
  });
  return b;
}
function fbCard(opts) {
  const { n, name, rar, col, val, key, build } = opts;
  const card = document.createElement('div');
  card.className = 'fb-card' + (n > 0 ? '' : ' locked');
  const imgWrap = document.createElement('div'); imgWrap.className = 'fb-img';
  if (n > 0) {
    const img = document.createElement('img'); img.alt = ''; imgWrap.appendChild(img);
    lazyPhoto(img, key, build);
  } else {
    imgWrap.innerHTML = '<span class="fb-lock">❔</span>';
  }
  const nm = document.createElement('div'); nm.className = 'fb-name';
  nm.textContent = n > 0 ? name : '???';
  const rr = document.createElement('div'); rr.className = 'fb-rar';
  rr.style.color = n > 0 ? col : 'rgba(169,198,221,.6)';
  rr.textContent = n > 0 ? rar : 'keşfedilmedi';
  const foot = document.createElement('div'); foot.className = 'fb-foot';
  foot.innerHTML = '<span>' + (n > 0 ? '×' + n : '—') + '</span><b>' + (n > 0 ? fmt(Math.round(val)) + ' ₺' : '') + '</b>';
  card.append(imgWrap, nm, rr, foot);
  if (n > 0) card.addEventListener('click', () => { try { showPreview(build()); } catch (_) {} });
  return card;
}
function renderFishBook(body) {
  body.innerHTML = '';
  const gotF = FISH.filter(f => (caught[f.name] | 0) > 0).length;
  const gotO = ORES.filter(o => (oreSeen[o.name] | 0) > 0).length;
  const wrap = document.createElement('div'); wrap.className = 'fb-wrap';
  const head = document.createElement('div'); head.className = 'fb-head';
  head.innerHTML = '<span class="fb-title">Balık Defteri</span>'
    + '<span class="fb-progress">Balıklar ' + gotF + '/' + FISH.length + ' · Madenler ' + gotO + '/' + ORES.length + '</span>';
  const tabs = document.createElement('div'); tabs.className = 'fb-tabs';
  tabs.append(fbTab('fish', '', 'Balıklar', gotF, FISH.length),
              fbTab('ore', '', 'Madenler', gotO, ORES.length));
  const grid = document.createElement('div'); grid.className = 'fb-grid';
  if (fishBookTab === 'fish') {
    for (const f of FISH) {
      const n = caught[f.name] | 0;
      grid.appendChild(fbCard({
        n, name: f.name, rar: RARITY[f.r], col: REEL_COL[clamp(f.r, 0, 3)],
        val: f.value * FISH_VALUE_MUL, key: 'fish:' + f.name, build: () => buildFishModel(f)
      }));
    }
  } else {
    for (const o of ORES) {
      const n = oreSeen[o.name] | 0;
      grid.appendChild(fbCard({
        n, name: o.name, rar: RARITY[o.r], col: REEL_COL[clamp(o.r, 0, 3)],
        val: o.value, key: 'ore:' + o.name, build: () => buildOreModel(o)
      }));
    }
  }
  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = fishBookTab === 'fish'
    ? 'Balık tutarak defterini doldur. Karta bas → balığın 3D modeli sağda döner.'
    : 'Hazine sandıkları ve varillerden çıkan madenler burada birikir. Karta bas → 3D önizleme.';
  wrap.append(head, tabs, grid, note);
  body.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}
/* ---- ALT EKRAN BAŞLIK İKONLARI (emoji yerine çizgi ikonlar) ---- */
const SUB_ICONS = {
  'Gemi Mağazası':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 15.5h15.6L17.4 20H6.6l-2.4-4.5Z"/><path d="M7.4 15.5V9.2L12 5.4l4.6 3.8v6.3"/><path d="M12 5.4V2.4"/></svg>',
  'Olta Mağazası':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 19.6 4.4"/><path d="M19.6 4.4v5"/><path d="M17.9 6.1a2.1 2.1 0 1 1 2.9 2.9"/><path d="M6.4 17.6l2 2"/></svg>',
  'Kürek Mağazası':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5 8 16"/><path d="M3 21l2-2"/><path d="M7.6 14.4 15 7a3.2 3.2 0 0 1 4.5 4.5l-7.4 7.4"/><path d="M13.4 8.6l4.5 4.5"/></svg>',
  'Fısfıs Mağazası':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 9h5v11h-5z"/><path d="M10 9V7h4v2"/><path d="M12 7V4"/><path d="M8 13H5.5"/><path d="M18 6h2.5M18 9h3"/></svg>',
  'Fırın Mağazası':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="M6 20V9.5L12 5l6 4.5V20"/><path d="M9.5 20v-5h5v5"/><path d="M12 9.4c1.2 0 1.9.8 1.9 1.8 0 1.2-1.9 2.1-1.9 3.4-1 0-1.9-.9-1.9-2s1.9-1.9 1.9-3.2Z"/></svg>',
  'Gemi Yükseltmeleri':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6.5a3.5 3.5 0 0 0-4.6 4.6l-6 6 1.9 1.9 6-6a3.5 3.5 0 0 0 4.6-4.6l-2 2-1.9-1.9 2-2Z"/></svg>',
  'İşçiler':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6.6" r="2.5"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/><path d="M8.4 13h7.2l.9 3.4H7.5L8.4 13Z"/></svg>',
  'Gemi İşçileri':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6.6" r="2.5"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/><path d="M8.4 13h7.2l.9 3.4H7.5L8.4 13Z"/></svg>',
  'Külçe İşçileri':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2c2 3.6 4.6 5 4.6 8.6a4.6 4.6 0 0 1-9.2 0c0-1.8.9-2.8 1.9-3.7 0 1.6.8 2.5 1.7 2.8-.9-2.8.8-5.3 1-7.7Z"/><path d="M5 20h14"/></svg>',
  'Eşyalar':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1.1 12H7.1L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  'GamePass':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8h17v2.6a1.6 1.6 0 0 0 0 3.2V17h-17v-3.2a1.6 1.6 0 0 0 0-3.2V8Z"/><path d="M14.4 8v9" stroke-dasharray="1.6 2"/></svg>',
  'Fanus':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 12.4a7.2 7.2 0 0 1 14.4 0v1.7a7.2 7.2 0 0 1-14.4 0v-1.7Z"/><path d="M4.8 14.2h14.4"/><path d="M9 5.4l1.2 2.7M15 5.4l-1.2 2.7"/></svg>',
  'Envanter':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 8h13l-1.2 12H6.7L5.5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/><path d="M9.4 12h5.2"/></svg>',
  'Görevler':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h9l3.2 3.2V20.5H6V3.5Z"/><path d="M15 3.5v3.4h3.2"/><path d="M9 11h6M9 14.6h4.2"/></svg>',
  'Dünyalar':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/><path d="M12 3.4c2.7 2.9 2.7 14.3 0 17.2M12 3.4c-2.7 2.9-2.7 14.3 0 17.2"/></svg>',
  'Ayarlar':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M12 2.8v2.4M12 18.8v2.4M4.5 4.5l1.7 1.7M17.8 17.8l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.5 19.5l1.7-1.7M17.8 6.2l1.7-1.7"/></svg>',
  'Balık Defteri':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h6.2a1.8 1.8 0 0 1 1.8 1.8V20a2.6 2.6 0 0 0-2.6-2.6H4V5Z"/><path d="M20 5h-6.2A1.8 1.8 0 0 0 12 6.8V20a2.6 2.6 0 0 1 2.6-2.6H20V5Z"/></svg>',
  'Kaptanlık':'<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.6 5.4 6 .7-4.4 4.1 1.2 5.9L12 16.2 6.6 19.1l1.2-5.9L3.4 9.1l6-.7L12 3Z"/></svg>',
};
function subIconFor(name){
  if (SUB_ICONS[name]) return SUB_ICONS[name];
  if (name && name.indexOf('Ayarlar: ') === 0) return SUB_ICONS['Ayarlar'];
  return '<svg class="sub-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 3v18M3 12h18"/></svg>';
}
/* ESC menüsü başlıklarında kullanılan mm-emblem SVG'si: ana menüdeki amblemin
   klonudur; gradyan id'leri her kullanımda benzersiz yapılır (çakışma olmasın). */
let _mmEmblemSeq = 0;
function mmEmblemMarkup() {
  const src = document.querySelector('#menuMain .mm-emblem');
  if (!src) return '';
  const id = 'mmEm' + (++_mmEmblemSeq) + '_';
  const c = src.cloneNode(true);
  c.querySelectorAll('[id]').forEach(el => { el.id = id + el.id; });
  return c.outerHTML.replace(/url\(#(mmGoldGrad|mmGoldGlow)\)/g, (m, g) => 'url(#' + id + g + ')');
}
/* ESC menüsü başlığı: mm-emblem (logo) + ikon + altın başlık metni */
function subTitleHTML(name, label) {
  return mmEmblemMarkup() + subIconFor(name) + '<span class="sub-name">' + label + '</span>';
}
function openSub(name, keepSel) {
  if (name === 'Dünya Oluştur') { openWorldCreate(); return; }   // menü ekranı değil, modal
  curSub = name;
  // Grafik ekranı dışına çıkınca kategori paneli sınıflarını/durumunu sıfırla
  const _gms = $('menuSub');
  if (_gms) _gms.classList.remove('gfx-settings', 'gfx-open');
  _gfxCat = null;
  if (!keepSel) { menuSel = null; clearPreview(); }
  const body = $('subBody');
  const label = name.indexOf('Ayarlar: ') === 0 ? name.slice(9) : name;   // Ayarlar alt ekranları
  $('subTitle').innerHTML = subTitleHTML(name, label);
  // geniş ekranlar (envanter / görev / dünya) için panel genişletilir
  const ms = $('menuSub');
  if (ms) ms.classList.toggle('wide', ['Gemi Mağazası','Eşyalar','GamePass','Envanter','Dünyalar','Ayarlar: Kontroller','Balık Defteri','İşçiler','Gemi İşçileri','Külçe İşçileri','Fısfıs Mağazası','Fırın Mağazası','Kaptanlık'].includes(name));
  body.innerHTML = '';
  if (name === 'Gemi Mağazası') renderShips(body);
  else if (name === 'Olta Mağazası') renderRods(body);
  else if (name === 'Kürek Mağazası') renderPaddles(body);
  else if (name === 'Fısfıs Mağazası') renderSprayers(body);
  else if (name === 'Fırın Mağazası') renderFurnaces(body);
  else if (name === 'Gemi Yükseltmeleri') renderUpg(body);
  else if (name === 'İşçiler') renderWorkerMenu(body);
  else if (name === 'Gemi İşçileri') renderWorkerCaptains(body);
  else if (name === 'Külçe İşçileri') renderIngotWorkers(body);
  else if (name === 'Eşyalar') renderItems(body);
  else if (name === 'GamePass') GamePass.renderShop(body);
  else if (name === 'Fanus') renderFanus(body);
  else if (name === 'Envanter') renderInventory(body);
  else if (name === 'Balık Defteri') renderFishBook(body);
  else if (name === 'Kaptanlık') renderCaptain(body);
  else if (name === 'Ayarlar') renderSettingsMenu(body);
  else if (name === 'Ayarlar: Grafikler') renderSettingsGfx(body);
  else if (name === 'Ayarlar: Atmosfer') renderSettingsAtmo(body);
  else if (name === 'Ayarlar: Kontroller') renderSettingsCtrl(body);
  else if (name === 'Ayarlar: Ses') renderSettingsAudio(body);
  else if (name === 'Ayarlar: Kurtarma') renderSettingsRescue(body);
  else if (name === 'Dünyalar') renderWorlds(body);
  else body.innerHTML = '<div class="shop-coming">🚧 Bu bölüm yakında!</div>';
  $('menu').classList.add('sub');
  refreshShipCards();
  updateActionBar();
}
function closeSub() {
  closeWorldCreate();
  $('menu').classList.remove('sub');
  const ms = $('menuSub'); if (ms) ms.classList.remove('wide', 'gfx-settings', 'gfx-open');
  _gfxCat = null;
  menuSel = null; curSub = null; clearPreview();
  updateActionBar();
}
$('buyBtn').addEventListener('click', () => {
  if (!menuSel) return;
  if (menuSel.kind === 'worker') { hireWorker(menuSel.tier); return; }
  if (menuSel.kind === 'ingotworker') { hireIngotWorker(menuSel.tier); return; }
  if (menuSel.kind === 'ship') {
    const i = menuSel.i, pr = shipPrice(i);
    if (SHIP_CAT[i] === 'war' && !isUnlocked('shop:war')) { toast('🔒 Savaş gemileri için Seviye 10 gerekli'); return; }
    if (!Prestige.shipUnlocked(i)) { toast('🔒 ' + models[i].name + ' — Prestij ' + Prestige.shipReq(i) + ' seviyesinde açılır', 'warn', 'sistem'); return; }
    if (owned.has(i)) return;
    if (money < pr) { moneyWarn(); return; }
    money -= pr; owned.add(i);
    toast('🛒 ' + models[i].name + ' satın alındı!');
    selectShip(i);
    refreshShipCards(); updateActionBar();
    updateMoney(); saveGame();
    startShipCutscene(i);          // sinematik: turuncu zemin + ortada dönen 3D gemi
  } else if (menuSel.kind === 'rod') {
    const i = menuSel.i, r = RODS[i];
    if (!ownedR[i]) {
      if (money < r.price) { moneyWarn(); return; }
      money -= r.price; ownedR[i] = true; rodDur[i] = r.dur;
      toast('🎣 ' + r.name + ' alındı!');
    } else if (rodDur[i] <= 0) {
      const c = Math.max(100, r.price >> 1);
      if (money < c) { moneyWarn(); return; }
      money -= c; rodDur[i] = r.dur;
      toast('🔧 ' + r.name + ' tamir edildi!');
    } else return;
    updateMoney(); saveGame(); updateActionBar();
    openSub('Olta Mağazası', true);
  } else if (menuSel.kind === 'paddle') {
    const i = menuSel.i, p = PADDLES[i];
    if (ownedP[i]) return;
    if (money < p.price) { moneyWarn(); return; }
    money -= p.price; ownedP[i] = true;
    stats.paddle = (stats.paddle || 0) + 1; checkAchievements();
    toast('⛏ ' + p.name + ' alındı!');
    updateMoney(); saveGame(); updateActionBar();
    openSub('Kürek Mağazası', true);
  } else if (menuSel.kind === 'sprayer') {
    const i = clamp(menuSel.i | 0, 0, SPRAYERS.length - 1);
    if (ownedSprayers[i]) return;
    const s = SPRAYERS[i];
    if (money < s.price) { moneyWarn(); return; }
    money -= s.price; ownedSprayers[i] = true;
    toast('🧴 ' + s.name + ' alındı! Temizlik alanı büyüdü');
    updateMoney(); saveGame(); updateActionBar();
    openSub('Fısfıs Mağazası', true);
  } else if (menuSel.kind === 'furnace') {
    const i = clamp(menuSel.i | 0, 0, FURNACES.length - 1);
    if (ownedFurnaces[i]) return;
    const f = FURNACES[i];
    if (money < f.price) { moneyWarn(); return; }
    money -= f.price; ownedFurnaces[i] = true;
    toast('🔥 ' + f.name + ' alındı! Isıtma hızı ×' + f.heat.toFixed(2));
    updateMoney(); saveGame(); updateActionBar();
    openSub('Fırın Mağazası', true);
  } else if (menuSel.kind === 'upg') {
    const u = UPGRADES[menuSel.k], lv = upg[menuSel.k];
    if (menuSel.k === 'turbo' && !isUnlocked('upg:turbo')) { toast('🔒 Turbo için Seviye 5 gerekli'); return; }
    if (!Prestige.upgradeUnlocked(menuSel.k, lv + 1)) { toast('🔒 ' + u.name + ' Lv' + (lv + 1) + ' — Prestij ' + Prestige.upgradeReq(menuSel.k, lv + 1) + ' seviyesinde açılır', 'warn', 'sistem'); return; }
    if (lv >= u.max) return;
    if (money < u.prices[lv]) { moneyWarn(); return; }
    money -= u.prices[lv]; upg[menuSel.k]++;
    applyUpgrades();
    toast('🔧 ' + u.name + ' Lv' + upg[menuSel.k] + '!');
    updateMoney(); saveGame(); updateActionBar();
    openSub('Gemi Yükseltmeleri', true);
  } else if (menuSel.kind === 'item') {
    const it = ITEMS.find(x => x.id === menuSel.id);
    if (!isUnlocked('item:' + it.id)) { toast(lockLabel('item:' + it.id) || '🔒 Kilitli'); return; }
    if (it.id === 'bait') {
      if (money < it.price) { moneyWarn(); return; }
      money -= it.price; bait += 10;
      toast('🪱 Yem stoku +10!');
    } else if (it.id === 'tmap') {
      if (money < it.price) { moneyWarn(); return; }
      if (!buyTreasureMap()) return;
      money -= it.price;
      toast('🗺️ Hazine haritası alındı! Haritadaki X işaretine git');
    } else if (it.id === 'fanus') {
      if (fanus.owned) { openSub('Fanus', true); return; }
      if (money < it.price) { moneyWarn(); return; }
      money -= it.price; fanus.owned = true; fanus.cap = Math.max(FANUS_START, fanus.cap);
      toast('🐠 Fanus alındı! Balıkları içine koyup yavru üretebilirsin');
    } else if (it.id === 'sonar' && (upg.radar | 0) < 1) {
      toast('📡 Sonar için önce Radar yükseltmesi gerekli');
      return;
    } else {
      if (items[it.id]) return;
      if (money < it.price) { moneyWarn(); return; }
      money -= it.price; items[it.id] = true;
      applyItems(); applyUpgrades();
      
      toast('🛍️ ' + it.name + ' alındı!');
    }
    updateMoney(); saveGame(); updateActionBar();
    openSub('Eşyalar', true);
  }
});

/* ============================================================
   GEMİ SATIN ALMA CUTSCENE — tüm oyun içi GUI gizli, turuncu
   zemin, EKRANIN ORTASINDA dönen 3D gemi; bitince sağ altta «İleri».
============================================================ */
let shipBuyCS = null, shipBuyTimer = 0;
function startShipCutscene(i) {
  if (shipBuyCS) return;
  const el = $('shipCutscene'); if (!el) return;
  shipBuyCS = { idx: i, ready: false };
  clearPreview();                                   // mağaza önizlemesi kapanır
  document.body.classList.add('in-cutscene');       // tüm oyun içi GUI'ler gizlenir
  const name = (getModel(i) && getModel(i).name) || (models[i] && models[i].name) || 'Gemi';
  const ttl = $('scTitle'); if (ttl) ttl.textContent = name + ' Gemisi Satın Alındı!';
  el.classList.remove('ready');
  el.classList.add('open');
  try { mountMiniViewer($('scStage'), cloneNoLights(getModel(i).group), { tour: true }); } catch (_) {}
  clearTimeout(shipBuyTimer);
  shipBuyTimer = setTimeout(() => {
    if (!shipBuyCS) return;
    shipBuyCS.ready = true; el.classList.add('ready');   // animasyon bitince «İleri» görünür
  }, 3200);
}
function closeShipCutscene() {
  if (!shipBuyCS) return;
  clearTimeout(shipBuyTimer);
  try { unmountMiniViewer($('scStage')); } catch (_) {}
  const el = $('shipCutscene'); if (el) el.classList.remove('open', 'ready');
  document.body.classList.remove('in-cutscene');
  shipBuyCS = null;
  if (menuOpen && curSub) { try { openSub(curSub, true); } catch (_) {} }   // mağazaya dön
}
{ const sn = $('scNext'); if (sn) sn.addEventListener('click', closeShipCutscene); }
addEventListener('beforeunload', flushSave);
addEventListener('pagehide', flushSave);       // mobil / sekme kapanırken de kayıt garanti olsun
addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });   // sekme arka plana atılınca kaydı garantile
addEventListener('resize', () => {
  const W = Math.max(2, innerWidth | 0), H = Math.max(2, innerHeight | 0);
  camera.aspect = W/H; camera.updateProjectionMatrix();
  previewCam.aspect = W/H; previewCam.updateProjectionMatrix();
  renderer.setSize(W, H); onFov(); resizeAtmosphere();
  fitBigMap();
  if (mapOpen) drawBigMap();
  if (harborOpen && harborIsland) renderBorsaChart(harborIsland);
});

/* ============================================================
   MENÜ 2.0 — GÖREV TAKİBİ / ÖDÜL EKRANI / DÜNYA MODALI
============================================================ */
let activeQuest = null, activeQuestBase = 0, pendingQuestReward = null, qtSig = '';

/* ============================================================
   (ESKİ GÜNEŞ / AY MERCEK PARLAMASI TAMAMEN KALDIRILDI)
   Ekranı kaplayan devasa halkalar, yatay beyaz şerit, aşırı parlamalar
   ve geometrik hayaletler artık YOKTUR. Yerine gerçek HDR post-processing
   zinciri gelir (bkz. "ATMOSFERİK IŞIKLANDIRMA" bölümü, EffectComposer).
============================================================ */

/* ---- mini 3D görüntüleyici: PAYLAŞILAN RENDERER HAVUZU (Phase 2) ----
   Önceden her mountMiniViewer çağrısı yeni bir THREE.WebGLRenderer (yeni WebGL bağlamı)
   oluşturup unmount'ta forceContextLoss() ile yok ediyordu. Bağlam kurmak pahalıdır ve
   tarayıcı başına bağlam sayısı sınırlıdır. Artık boştaki renderer'lar havuzda tutulur ve
   yeniden kullanılır:
     - gereksiz WebGL bağlamı kurma/yok etme maliyeti kalkar,
     - gereksiz forceContextLoss() çağrıları kaldırılır (bağlam havuza döner),
     - eşzamanlı bağlam sayısı sınırlı kalır (beklenen en fazla 3 aktif görüntüleyici).
   DİKKAT: Ana oyunla PAYLAŞILAN geometry/material'ler dispose EDİLMEZ; yalnız mini
   görüntüleyicinin KENDİ ürettiği (userData.miniOwned) kaynaklar serbest bırakılır. */
const miniViews = new Map();
const _miniPool = [];                 // boştaki { canvas, rt, sc, holder } durumları
const MINI_POOL_MAX = 3;
function _miniCreate() {
  const canvas = document.createElement('canvas');
  canvas.className = 'mini-cv';
  const rt = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  rt.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  rt.toneMapping = THREE.ACESFilmicToneMapping; rt.toneMappingExposure = 1.12;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xe8f2ff, 0x1c2b3a, 2.1));
  const sun = new THREE.DirectionalLight(0xfff3d8, 2.6); sun.position.set(4, 6, 5); sc.add(sun);
  const rim = new THREE.DirectionalLight(0x6fb8ff, 1.7); rim.position.set(-5, 2, -4); sc.add(rim);
  return { canvas, rt, sc, holder: null, obj: null };
}
function _miniAcquire() { return _miniPool.pop() || _miniCreate(); }
// Yalnız mini görüntüleyicinin KENDİ ürettiği (paylaşılmayan) kaynakları serbest bırakır.
function _miniDisposeOwned(obj) {
  if (!obj || !obj.userData || !obj.userData.miniOwned) return;   // paylaşılan kaynak korunur
  obj.traverse(o => {
    if (o.geometry && o.geometry.dispose) o.geometry.dispose();
    const mt = o.material;
    if (Array.isArray(mt)) mt.forEach(m => m && m.dispose && m.dispose());
    else if (mt && mt.dispose) mt.dispose();
  });
}
function _miniRelease(p) {
  if (!p) return;
  if (p.holder && p.obj) p.holder.remove(p.obj);   // modeli sahneden çıkar (sahne/ışıklar havuzda kalır)
  if (p.obj) _miniDisposeOwned(p.obj);
  p.obj = null;
  if (_miniPool.length < MINI_POOL_MAX) _miniPool.push(p);
}
function mountMiniViewer(host, obj, opts = {}) {
  if (!host || !obj) return null;
  unmountMiniViewer(host);
  const p = _miniAcquire();
  const canvas = p.canvas, rt = p.rt, sc = p.sc;
  host.innerHTML = '';
  host.appendChild(canvas);
  const box = new THREE.Box3().setFromObject(obj);
  const ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  obj.position.sub(ctr);
  let holder = p.holder;
  if (!holder) { holder = new THREE.Group(); p.holder = holder; }
  if (!holder.parent) sc.add(holder);
  holder.rotation.set(0, 0, 0); holder.position.set(0, 0, 0);   // havuzdan gelen state sıfırlanır
  holder.add(obj);
  const m = Math.max(size.x, size.y, size.z) || 1;
  // Yassı modeller (dünya haritası gibi) tepeden, dik modeller (gemi/eşya) hafif açıyla bakılır.
  const flat = size.y < Math.max(size.x, size.z) * 0.45;
  const cam = new THREE.PerspectiveCamera(36, 1, 0.01 + m * 0.01, 200 + m * 30);
  if (flat) cam.position.set(m * 0.06, m * 1.25, m * 1.5); else cam.position.set(0, m * 0.24, m * 2.15);
  cam.lookAt(0, 0, 0);
  // Tuval boyutu/ölçeği değişirse yeniden boyutlandır (görünür olduğunda çağrılır)
  const fit = () => {
    const w = Math.max(90, canvas.clientWidth || 320), h = Math.max(90, canvas.clientHeight || 260);
    const pw = Math.round(w * rt.getPixelRatio()), ph = Math.round(h * rt.getPixelRatio());
    if (canvas.width !== pw || canvas.height !== ph) rt.setSize(w, h, false);   // değişmediyse resize YOK
    const asp = w / h;
    if (Math.abs(cam.aspect - asp) > 0.002) { cam.aspect = asp; cam.updateProjectionMatrix(); }
  };
  p.obj = obj;
  const st = { host, canvas, rt, sc, cam, holder, pool: p, alive: true, t: 0, spd: opts.speed ?? 0.5,
    tour: !!opts.tour, R: m * 2.0, my: m };
  st.fit = fit;
  st.draw = () => {
    fit();
    if (st.tour) {
      // SİNEMATİK TUR: kamera geminin etrafında döner → arkadan/önden/yanlardan + yükselip alçalarak üstten/alttan görünüm.
      const yaw = st.t * 0.6;                                  // tüm yanları dolaşır
      const elev = 0.30 + 0.85 * Math.sin(st.t * 0.42);        // üst ve alt görünüm
      const ce = Math.cos(elev), se = Math.sin(elev);
      st.cam.position.set(st.R * ce * Math.sin(yaw), st.R * se + st.my * 0.04, st.R * ce * Math.cos(yaw));
      st.cam.lookAt(0, 0, 0);
    } else {
      holder.rotation.y = st.t * st.spd;
    }
    rt.render(sc, cam);
  };
  miniViews.set(host, st);
  st.draw();                        // yalnız ilk kare hemen çizilir
  return st;
}
function unmountMiniViewer(host) {
  const st = miniViews.get(host); if (!st) return;
  st.alive = false;
  miniViews.delete(host);
  try { st.canvas.remove(); } catch (e) {}
  try { _miniRelease(st.pool); } catch (e) {}   // renderer havuza döner (forceContextLoss YOK)
}
/* Mini görüntüleyiciler YALNIZ GÖRÜNÜRKEN çizilir: modal kapalı/gizliyken hiç render
   yapılmaz. Ayrı requestAnimationFrame döngüsü YOKTUR → boşa çizim olmaz. */
function renderMiniViews(dt) {
  if (!miniViews.size) return;
  for (const st of miniViews.values()) {
    const host = st.host;
    if (!st.alive || !host || host.offsetParent === null) continue;   // gizli → çizme
    st.t += dt;
    st.draw();                                  // dönüş / sinematik tur (draw içinde) — gizliyken çizilmez
  }
}
/* ---- 3D modeller: dünya küresi / para / başarım kupası ---- */
/* ---- DÜNYA ÖNİZLEME (gerçek oyun dünyası: tohumdan üretilen deniz + adalar) ----
   Eski küre modeli yerine oyunun kendi dünyası gösterilir: aynı genIslands/islandH
   fonksiyonları kullanılır → tohum değişince adaların yeri, boyu ve rengi değişir. */
function buildWorldModel(seed) {
  const g = new THREE.Group();
  const isl = genIslands(seed);
  let maxR = 1;
  for (const I of isl) maxR = Math.max(maxR, Math.hypot(I.x, I.z) + I.R);
  const world = new THREE.Group(); g.add(world);
  const HS = 4;                                    // dikey abartma: harita okunaklı olsun
  // deniz
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x18659c, roughness: 0.24, metalness: 0.3,
    emissive: 0x06263c, emissiveIntensity: 0.35, transparent: true, opacity: 0.94 });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(maxR * 1.06, 72), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.6; world.add(sea);
  // dalga halkaları (denizin dokusunu taklit eder)
  for (let i = 1; i <= 5; i++) {
    const rg = new THREE.Mesh(new THREE.RingGeometry(maxR * 0.16 * i, maxR * 0.16 * i + maxR * 0.012, 72),
      new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.07, side: THREE.DoubleSide }));
    rg.rotation.x = -Math.PI / 2; rg.position.y = -0.5; world.add(rg);
  }
  // adalar
  const grass = new THREE.Color(), c = new THREE.Color();
  const treePts = [];
  isl.forEach(I => {
    const bio = I.biome || BIOMES[0], prop = biomeProp(bio);
    const sand = new THREE.Color().fromArray(bio.sand), forest = new THREE.Color().fromArray(bio.forest), rock = new THREE.Color().fromArray(bio.rock);
    const gA = bio.grass;
    const seg = 24, size = I.R * 4;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i), lz = p.getZ(i), h = islandH(I, lx, lz);
      p.setY(i, h * HS);
      const n = fbm(lx * 0.1, lz * 0.1, I.seed);
      grass.setRGB(gA[0] + 0.08 * n, gA[1] + 0.12 * n, gA[2] + 0.06 * n);
      c.copy(sand).lerp(grass, smooth(0.9, 2.4, h))
        .lerp(forest, smooth(I.H * 0.35, I.H * 0.58, h) * 0.8)
        .lerp(rock, smooth(I.H * 0.7, I.H * 0.92, h));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    mesh.position.set(I.x, 0, I.z); world.add(mesh);
    // ağaç noktaları (haritada orman dokusu gibi görünür)
    const R2 = mulberry32((I.seed * 977 + 13) >>> 0);
    for (let t = 0; t < 30; t++) {
      const a = R2() * 6.283, r = (0.18 + R2() * 0.66) * I.R;
      const lx = Math.cos(a) * r, lz = Math.sin(a) * r, h = islandH(I, lx, lz);
      if (h > 0.5 && h < I.H * 0.82) treePts.push([I.x + lx, h * HS - 0.2, I.z + lz, 0.8 + R2() * 0.9, prop.tree]);
    }
    if (I.harbor) {                                  // liman işareti (sarı ışıklı iğne)
      const pinMat = new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xff9b1a, emissiveIntensity: 1.1, roughness: 0.4 });
      world.add(msph(I.R * 0.075, pinMat, I.x, I.H * HS * 0.34 + I.R * 0.14, I.z));
    }
    if (I.lighthouse) {                              // deniz feneri kulesi
      const h0 = I.H * HS * 0.34;
      world.add(mcyl(I.R * 0.045, I.R * 0.06, I.R * 0.5, M(0xf2f2f2, 0.6), I.x, h0 + I.R * 0.25, I.z, 8),
        msph(I.R * 0.055, new THREE.MeshStandardMaterial({ color: 0xfff0b0, emissive: 0xffb347, emissiveIntensity: 1.6 }), I.x, h0 + I.R * 0.55, I.z));
    }
  });
  // ağaçlar (tek instanced mesh)
  if (treePts.length) {
    const tg = new THREE.ConeGeometry(1.7, 5, 5); tg.translate(0, 2.5, 0);
    const trees = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), treePts.length);
    const d = new THREE.Object3D(), tc = new THREE.Color();
    treePts.forEach(([x, y, z, s, col], i) => {
      d.position.set(x, y, z); d.scale.set(s, s, s); d.rotation.y = (i * 1.7) % 6.283; d.updateMatrix(); trees.setMatrixAt(i, d.matrix);
      trees.setColorAt(i, tc.set(col === undefined ? 0x2f6b34 : col));
    });
    world.add(trees);
  }
  // dünya sınırı halkası
  const ring = new THREE.Mesh(new THREE.RingGeometry(maxR * 1.0, maxR * 1.045, 72),
    new THREE.MeshBasicMaterial({ color: 0x3ce6ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.4; world.add(ring);
  world.scale.setScalar(1.15 / maxR);                // mini görüntüleyici için normalize et
  return g;
}
// (Eski küre görünümü kaldırıldı: dünya önizlemesi artık buildWorldModel ile gerçek oyun haritası.)

function buildMoneyModel() {
  const g = new THREE.Group();
  const gold  = new THREE.MeshStandardMaterial({ color:0xffcf4a, roughness:0.24, metalness:0.98,
    emissive:0x3a2600, emissiveIntensity:0.35 });
  const gold2 = new THREE.MeshStandardMaterial({ color:0xd9a72c, roughness:0.36, metalness:0.95 });
  const coin = new THREE.CylinderGeometry(0.42, 0.42, 0.095, 26);
  const stack = (x, n, z) => {
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(coin, i % 2 ? gold2 : gold);
      c.position.set(x, 0.05 + i * 0.095, z);
      c.rotation.y = (i % 3) * 0.26;
      g.add(c);
    }
  };
  stack(-0.5, 5, -0.18); stack(0.0, 9, 0.16); stack(0.5, 4, -0.1);
  const top = 0.05 + 9 * 0.095;
  const billM  = new THREE.MeshStandardMaterial({ color:0x2f9e6e, roughness:0.72, metalness:0.05 });
  const billM2 = new THREE.MeshStandardMaterial({ color:0x257f59, roughness:0.72, metalness:0.05 });
  [[billM, 0.18], [billM2, -0.12]].forEach(([mat, rot], i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.03, 0.58), mat);
    b.position.set(0, top + i * 0.034, 0.16); b.rotation.y = rot; g.add(b);
  });
  g.userData.miniOwned = true;   // yalnız mini görüntüleyici kullanır → kapanışta kaynakları bırakılabilir
  return g;
}
/* (başarım kupası modeli kaldırıldı) */
/* ---- ikonlar & foto yardımcıları ---- */
const ITEM_ICO = { lantern:'🏮', map:'🗺️', bait:'🪱', fanus:'🐠', tmap:'🧭',
  sonar:'🔊', goldhook:'🪝', speedtrim:'🎨', plating:'🛡️', merchantseal:'🔖', repairkit:'🧰' };
function worldPhoto(w) {
  return getPhoto('wthumb:' + w.id + ':' + (w.seed >>> 0), () => buildWorldModel(w.seed));
}

/* ============================================================
   GÖREV SİSTEMİ — görevi oyuncu kendisi seçer
============================================================ */
const Q_COUNTER_KINDS = ['fish','treasure','chest','ore','sold','paddle',
  'deliver','tourney','shipCount','level','explore','fishSpecies'];
function questState(q) {
  switch (q.kind) {
    case 'fish': return stats.fish || 0;
    case 'treasure': return stats.treasure || 0;
    case 'chest': return stats.chest || 0;
    case 'ore': return stats.ore || 0;
    case 'sold': return stats.sold || 0;
    case 'paddle': return stats.paddle || 0;
    case 'itemBuy': return items[q.target] ? 1 : 0;                 // belirli eşyayı satın aldın mı
    case 'shipBuy': return owned.has(q.shipIdx) ? 1 : 0;            // belirli gemiyi aldın mı
    case 'fishFind': return ((caught[q.target] | 0) > 0) ? 1 : 0;   // belirli balığı buldun mu
    case 'oreFind': return ((oreSeen[q.target] | 0) > 0) ? 1 : 0;   // belirli madeni buldun mu
    case 'deliver': return cargoDelivered | 0;
    case 'tourney': return stats.tourneyWins | 0;
    case 'shipCount': return owned.size;
    case 'level': return level;
    case 'explore': return regionsSeen.size;
    case 'fishSpecies': return FISH.reduce((n, f) => n + (((caught[f.name] | 0) > 0) ? 1 : 0), 0);
    default: return 0;
  }
}
function questProg(q) {
  if (!q || activeQuest !== q.id) return 0;
  const cur = questState(q);
  if (Q_COUNTER_KINDS.includes(q.kind)) return Math.min(Math.max(0, cur - (activeQuestBase || 0)), q.need);
  return Math.min(cur, q.need);
}
function assignQuest(q) {
  if (!q) return;
  activeQuest = q.id;
  activeQuestBase = Q_COUNTER_KINDS.includes(q.kind) ? questState(q) : 0;
  updateQuestTrack(true);
  saveGame();
}
function pickQuest(id) { const q = QUESTS.find(x => x.id === id); if (q) assignQuest(q); }
function ensureActiveQuest() {
  const cur = QUESTS[questIdx];
  if (!cur) { if (activeQuest) { activeQuest = null; activeQuestBase = 0; updateQuestTrack(true); } return; }
  if (!activeQuest || !QUESTS.some(x => x.id === activeQuest)) assignQuest(cur);
}

function completeQuest(q) {
  if (!q || quests[q.id]) return;
  quests[q.id] = true;
  addXp(Math.round((q.xp || Math.max(20, Math.round((q.reward || 0) / 20))) * QUEST_XP_MUL));   // görev XP'si belirgin şekilde yüksek
  if (QUESTS[questIdx] && QUESTS[questIdx].id === q.id) questIdx++;   // zincirde ilerle
  if (activeQuest === q.id) { activeQuest = null; activeQuestBase = 0; }
  pendingQuestReward = { title: q.title, desc: q.desc, amount: q.reward };
  updateQuestTrack(true);
  saveGame();
  showQuestDone();
  if (curSub === 'Kaptanlık' && $('subBody')) renderCaptain($('subBody'));
}

function showQuestDone() {
  const el = $('questDone'), pr = pendingQuestReward;
  if (!el || !pr) return;
  const ti = $('qdTitle'); if (ti) ti.textContent = '🎉 Görev Tamamlandı!';
  const cl = $('qdClaim'); if (cl) cl.textContent = '🎁 Ödülü Al';
  $('qdQuest').textContent = pr.title;
  $('qdSub').textContent = pr.desc;
  $('qdReward').textContent = fmt(pr.received ? (pr.amount || 0) : prestigePreview(pr.amount || 0)) + ' ₺';
  el.classList.add('open');
  requestAnimationFrame(() => mountMiniViewer($('qdStage'), buildMoneyModel(), { speed: 0.45 }));
}
/* MP: başka bir kaptan para gönderdi → görev ödül ekranının BİREBİR aynısı.
   Üstte gönderenin adı, altta gönderilen miktar. Para zaten addMoney ile eklendi. */
function showMoneyReceived(fromName, amount) {
  const el = $('questDone'); if (!el) return;
  if (pendingQuestReward && !pendingQuestReward.received) {   // alınmamış görev ödülünü ezme
    if (typeof toast === 'function') toast('💰 ' + (fromName || 'Bir kaptan') + ' sana ' + fmt(amount || 0) + ' ₺ gönderdi');
    return;
  }
  pendingQuestReward = { title: fromName || 'Bir kaptan', desc: 'sana para gönderdi', amount: Math.max(0, amount || 0), received: true };
  const ti = $('qdTitle'); if (ti) ti.textContent = '💰 Para Geldi!';
  const cl = $('qdClaim'); if (cl) cl.textContent = '✔ Tamam';
  $('qdQuest').textContent = pendingQuestReward.title;
  $('qdSub').textContent = pendingQuestReward.desc;
  $('qdReward').textContent = fmt(pendingQuestReward.amount) + ' ₺';
  el.classList.add('open');
  requestAnimationFrame(() => mountMiniViewer($('qdStage'), buildMoneyModel(), { speed: 0.45 }));
}

function claimQuestReward() {
  const el = $('questDone'), pr = pendingQuestReward;
  if (pr) {
    const received = !!pr.received;                 // MP para ekranı: para zaten eklendi
    const gain = received ? 0 : prestigeGain(pr.amount || 0);
    if (!received) money += gain;
    pendingQuestReward = null;
    updateMoney(); saveGame();
    if (!received) toast('🎁 Görev ödülü alındı: +' + fmt(gain) + ' ₺');
  }
  if (el) el.classList.remove('open');
  unmountMiniViewer($('qdStage'));
  updateQuestTrack(true);
  if (curSub === 'Kaptanlık' && $('subBody')) renderCaptain($('subBody'));
}

function checkActiveQuest() {
  if (!started || !activeQuest) return;
  const q = QUESTS.find(x => x.id === activeQuest);
  if (!q) { activeQuest = null; updateQuestTrack(true); return; }
  if (questProg(q) >= q.need) completeQuest(q);
}

function updateQuestTrack(force) {
  const el = $('questTrack'); if (!el) return;
  const q = activeQuest ? QUESTS.find(x => x.id === activeQuest) : null;
  if (!q || quests[q.id]) {
    if (el.classList.contains('show')) { el.classList.remove('show'); el.innerHTML = ''; }
    qtSig = '';
    return;
  }
  const p = questProg(q), sig = q.id + '|' + p;
  el.classList.add('show');
  if (!force && sig === qtSig) return;
  qtSig = sig;
  el.innerHTML = '<div class="qt-row"><span class="qt-k">🎯 GÖREV</span>'
    + '<span class="qt-t">' + esc(q.title) + '</span><span class="qt-p">' + p + ' / ' + q.need + '</span></div>'
    + '<div class="qt-bar"><i style="width:' + (p / q.need * 100).toFixed(0) + '%"></i></div>'
    + '<div class="qt-d">' + esc(q.desc) + '</div>';
}

/* Ödül ekranı kapatılmadan sayfa kapanırsa ödül kaybolmasın: bekleyen ödül kasaya eklenir. */
function settlePendingQuestReward() {
  if (!pendingQuestReward) return;
  const rec = !!pendingQuestReward.received;          // MP para ekranı: para zaten kasada
  const amt = rec ? 0 : prestigeGain(pendingQuestReward.amount || 0);
  if (!rec) money += amt;
  pendingQuestReward = null;
  if (!rec) logNote('🎁 Bekleyen görev ödülü kasaya eklendi: +' + fmt(amt) + ' ₺');
  updateMoney(); saveGame();
}

/* ============================================================
   DÜNYA OLUŞTURMA MODALI (yeni dünya: isim + mod + seed)
============================================================ */
const wcState = { mode:'normal', previewSeed: 1 };
function newSeed() { return (((Math.random() * 0x7ffffffe) | 0) + 1) >>> 0; }
function wcSeedValue() {
  const raw = (($('wcSeed') && $('wcSeed').value) || '').trim();
  if (!raw) return 0;
  const n = parseInt(raw, 10);
  return (isFinite(n) && n !== 0) ? (n >>> 0) : 0;
}
/* ---- DÜNYA ÖNİZLEME CACHE + İSTEK YÖNETİMİ (Phase 2) ----
   Aynı tohum için daha önce üretilen önizleme yeniden kullanılır (pahalı geometri + renk
   hesabı tekrar yapılmaz). Sınırlı cache: en fazla WC_PREVIEW_CACHE adet tutulur, taşan en
   eski önizlemenin kendine ait kaynakları serbest bırakılır → bellek sınırsız büyümez.
   Kullanıcı çok hızlı tohum değiştirse bile (mevcut 380 ms debounce çağrıları birleştirir)
   yalnız EN SON tohum işlenir; eski sonuç yeniyi ezemez (senkron üretim + tek çağrı).
   Aynı tohum tekrar istenirse yeniden üretim yapılmaz (shown guard). */
const WC_PREVIEW_CACHE = 6;
const _wcPreview = new Map();     // seed → dünya modeli (grup)
let _wcShownSeed = 0;
function _wcEvictOldest() {
  if (_wcPreview.size <= WC_PREVIEW_CACHE) return;
  for (const [k, g] of _wcPreview) {                 // Map ekleme sırası → ilk = en eski
    if (k === _wcShownSeed) continue;                // ekranda olan önizleme silinmesin
    _wcPreview.delete(k);
    g.userData.miniOwned = true;                     // bu model yalnız mini viewer'a aitti
    _miniDisposeOwned(g);
    break;
  }
}
function refreshWcGlobe() {
  const host = $('wcGlobe'); if (!host) return;
  if (!wcState.previewSeed) wcState.previewSeed = newSeed();
  const seed = wcSeedValue() || wcState.previewSeed;
  if (seed === _wcShownSeed && miniViews.has(host)) return;   // aynı tohum → boşuna yeniden kurma
  let g = _wcPreview.get(seed);
  if (!g) {
    const _t = (SETTINGS.perfPanel === true) ? performance.now() : 0;
    g = buildWorldModel(seed);
    if (_t) PERF.worldGenMs = performance.now() - _t;       // teşhis: önizleme üretim süresi
    _wcPreview.set(seed, g);
  }
  _wcShownSeed = seed;
  g.position.set(0, 0, 0);                            // cache'ten gelen model normalize edilir
  mountMiniViewer(host, g, { speed: 0.32 });
  _wcEvictOldest();
}
function renderWcModes() {
  const box = $('wcModes'); if (!box) return;
  box.innerHTML = '';
  MODES.forEach(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wcm' + (wcState.mode === m.id ? ' sel' : '');
    b.innerHTML = '<span class="wcm-t">' + esc(m.t) + '</span>'
      + '<span class="wcm-d">' + esc(m.d) + '</span>'
      + '<span class="wcm-tag">' + esc(m.tag) + '</span>';
    b.addEventListener('click', () => { wcState.mode = m.id; renderWcModes(); });
    box.appendChild(b);
  });
}
function openWorldCreate() {
  if (mpWorldLocked()) { toast('🌐 Çok oyunculu dünyadasın — önce dünyadan ayrıl'); return; }
  const el = $('worldCreate'); if (!el) return;
  wcState.mode = 'normal';
  wcState.previewSeed = newSeed();
  const nm = $('wcName'), sd = $('wcSeed'), cnt = $('wcCount');
  if (nm) nm.value = '';
  if (sd) sd.value = '';
  if (cnt) cnt.textContent = (worlds.length + 1) + '. dünya';
  renderWcModes();
  el.classList.add('open');
  requestAnimationFrame(() => refreshWcGlobe());
  setTimeout(() => { try { nm && nm.focus(); } catch (e) {} }, 90);
}
function closeWorldCreate() {
  const el = $('worldCreate'); if (!el || !el.classList.contains('open')) return;
  el.classList.remove('open');
  unmountMiniViewer($('wcGlobe'));
}
function doCreateWorld() {
  const nm = (($('wcName') && $('wcName').value) || '').trim();
  const seed = wcSeedValue() || newSeed();
  closeWorldCreate();
  createWorld(nm || 'Yeni Dünya', wcState.mode, seed);
}
/* ---- modal düğmeleri ---- */
{
  const x = $('wcClose'), ok = $('wcCreate'), dice = $('wcSeedRnd'), si = $('wcSeed'), cl = $('qdClaim');
  if (x) x.addEventListener('click', closeWorldCreate);
  if (ok) ok.addEventListener('click', doCreateWorld);
  const oksh = $('wcCreateShare');
  if (oksh) oksh.addEventListener('click', () => { doCreateWorld(); MP.openPanel(); });
  if (cl) cl.addEventListener('click', claimQuestReward);
  if (dice) dice.addEventListener('click', () => {
    const s = newSeed();
    if (si) si.value = String(s);
    refreshWcGlobe();
  });
  if (si) {
    let tm = 0;
    si.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(refreshWcGlobe, 380); });
  }
}


/* ============================================================
   ANA DÖNGÜ
============================================================ */
let frameNo = 0;   // kare sayacı (seyrek güncellenen işler için: yelken normalleri vb.)
/* ============================================================
   PRESTİJ ENTEGRASYONU (script.js ↔ prestige.js)
   ------------------------------------------------------------
   Prestij modülü profil/migrasyon/arayüzü yönetir; oyun durumuna
   erişim ve gerçek sıfırlama buradaki köprülerle yapılır.
   ============================================================ */
/* Gereksinim değerlendirmesi için anlık oyun durumu */
function prestigeRunState() {
  let upgTotal = 0;
  for (const k in upg) upgTotal += Math.max(0, upg[k] | 0);
  return {
    active: !!activeWorld,
    money: sandbox ? moneyBS : Math.round(money),
    ownedCount: owned ? owned.size : 0,
    upgradeLevels: upgTotal,
    careerStage: career.stage | 0,
    level: level | 0,
    workers: workers.length,
    ingotWorkers: ingotWorkers.length,
    workshopOwned: !!(workshop && workshop.owned),
    cargoDelivered: cargoDelivered | 0
  };
}
/* Prestij sıfırlaması: TÜM normal ilerleme ve dünya kayıtları silinir.
   Ayarlar (acikdeniz_settings_v1), MP yapılandırması (acikdeniz_mp_v1) ve
   Prestij profili (acikdeniz_profile_v2) korunur. */
function prestigeResetProgress() {
  try { flushSave(); } catch (_) {}
  // MP odasındaysa güvenle ayrıl (sunucu yalnız anlık durum tutar; kalıcı ilerleme istemcide)
  try { if (MP && MP.isJoined && MP.isJoined()) MP.stopMP(); } catch (_) {}
  try { resetRun(); } catch (_) {}
  // resetRun kapsamı dışında kalan normal ilerleme alanları
  career = { stage: 0 };
  collSets = {};
  contracts = null;
  contractDone = {};
  harborEvent = null;
  // tüm dünya kayıt anahtarları (MP geçici dünyaları dahil) silinir
  try {
    const rm = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('acikdeniz_world_save_') === 0) rm.push(k);
    }
    for (const k of rm) localStorage.removeItem(k);
    localStorage.removeItem(LASTW_KEY);
    localStorage.removeItem(WORLDS_KEY);
    localStorage.removeItem(SAVE_KEY);
  } catch (_) {}
  worlds.length = 0;
  activeWorld = null;
  mpTempWorldId = null; mpPrevWorldId = null;
  money = 500; moneyKnown = null; moneyShown = 500;
  // temiz bir dünyayla yeni dönem başlar
  const w = newWorld('Yeni Dönem', 'normal');
  applyWorld(w);
  try { saveGame(); flushSave(); } catch (_) {}
  return true;
}
/* Prestij seviyesi verildiği an (ör. çökme sonrası devam): seviyeye bağlı içerikler */
function prestigeAfterApply() {
  try { applyItems(); applyUpgrades(); } catch (_) {}
  try { updateMoney(false); } catch (_) {}
}
/* Animasyon bitti (TAMAM): menü/ekran tazele */
function prestigeAfterDone() {
  try {
    if (!started) { started = false; menuOpen = true; document.body.classList.add('in-menu'); }
    if (curSub === 'Kaptanlık' && $('subBody')) renderCaptain($('subBody'));
    else if (curSub) openSub(curSub, true);
    updateMoney(false);
    updateMenuWorldTag();
    updateWorkerHud();
    syncMenuWorldButtons();
    const ms = $('menuStart'); if (ms && !everStarted) ms.textContent = 'Oyuna Başla';
  } catch (_) {}
  try { Prestige.refreshLive(); } catch (_) {}
}
/* ---- PRESTİJ: profil + tek seferlik kayıt geçişi (dünyalar yüklenmeden ÖNCE) ---- */
Prestige.init({
  storage: window.localStorage,
  getRunState: prestigeRunState,
  resetAllProgress: prestigeResetProgress,
  onPrestigeApplied: prestigeAfterApply,
  onPrestigeDone: prestigeAfterDone,
  gfxQuality: () => (SETTINGS && SETTINGS.quality) || 'high',
  shipName: i => (getModel(i) && getModel(i).name) || 'Gemi',
  toast: (m, t, c) => { try { toast(m, t, c); } catch (_) {} },
  sfxTick: () => { try { uiClick(); } catch (_) {} },
  sfxPrestige: () => { try { beep(); hornSound(); } catch (_) {} },
  uiClick: () => { try { uiClick(); } catch (_) {} }
});
/* ---- GAMEPASS: kalıcı sahiplik kaydı (prestij/dünya sıfırlamasından bağımsız) ---- */
GamePass.init({
  storage: window.localStorage,
  getPrestigeLevel: () => Prestige.level(),
  getMoney: () => Math.max(0, Math.round(money)),
  spendMoney: (amount) => {
    amount = Math.round(+amount || 0);
    if (amount <= 0 || money < amount) return false;
    money -= amount;
    updateMoney(); saveGame();
    try { flushSave(); } catch (_) {}      // harcama anında yaz (sandbox'ta collectSave gerçek kasayı/moneyBS'yi korur)
    return true;
  },
  moneyWarn: () => { try { moneyWarn(); } catch (_) {} },
  saveGame: () => { try { saveGame(); } catch (_) {} },
  toast: (m, t, c) => { try { toast(m, t, c); } catch (_) {} },
  uiClick: () => { try { uiClick(); } catch (_) {} },
  onBuy: (g) => { try { toast('🎫 ' + g.name + ' aktifleştirildi! (kalıcı)', 'success', 'sistem'); } catch (_) {} }
});
loadWorlds();
loadSettings();
initAutoProfile();   // ilk açılış: donanım/WebGL yeteneğine göre profil (kayıtlı ayar varsa atlanır)
applySettings();
migrateLegacy();
loadWorldSaves();
// Eski sürümlerde KONUKLARDA oluşan "(MP)" dünyalarını temizle (kurucunun dünyası kaydedilmesin)
{
  const before = worlds.length;
  for (let i = worlds.length - 1; i >= 0; i--) {
    const w = worlds[i];
    if (w && (/\s\(MP\)$/.test(w.name) || w.name === 'Çok Oyunculu Dünya')) {
      try {
        const oldKey = worldSaveKey(w.id), newKey = worldSaveKey('mpw' + (w.seed >>> 0));
        const raw = localStorage.getItem(oldKey);
        if (raw && !localStorage.getItem(newKey)) localStorage.setItem(newKey, raw);   // eski ilerlemeyi koru
        localStorage.removeItem(oldKey);
      } catch (_) {}
      worlds.splice(i, 1);
    }
  }
  if (worlds.length !== before) saveWorlds();
}
{ // son oynanan dünyayı (yoksa ilk dünyayı) yükle
  let lastId = null;
  try { lastId = localStorage.getItem(LASTW_KEY); } catch (e) {}
  const w = worlds.find(x => x.id === lastId) || worlds[0] || null;
  if (w) applyWorld(w);
  else {                                    // hiç dünya yok → varsayılan arka plan; ANA MENÜ gösterilir
    tod = rnd(7, 19);
    setWeather(WX_ORDER[(Math.random()*WX_ORDER.length)|0]);
    selectShip(0);
    updateMenuWorldTag();
  }
}
// Aktif görev takibi + bekleyen görev ödülü geri yüklenir
updateQuestTrack(true);
settlePendingQuestReward();
// Oyuna her girişte ANA MENÜ'den başlanır: oyun duraklatılmış, alt ekranlar kapalı.
started = false; menuOpen = true;
curSub = null; menuSel = null;
$('menu').classList.remove('hide', 'shop', 'sub');
document.body.classList.add('in-menu');
// ESC menüsü (Mağaza) başlığına mm-emblem logosu ekle (ana menüdeki amblemin klonu)
try { const _se = $('shopTitleEmblem'); if (_se && !_se.firstChild) _se.innerHTML = mmEmblemMarkup(); } catch (_) {}
// Ana menü sol alt sürüm notu — tek kaynak: GAME_VERSION (yukarıda)
{ const mv = $('menuVersion'); if (mv) { mv.textContent = 'v' + GAME_VERSION; mv.addEventListener('click', openVersionNotes); } }
if (everStarted) $('menuStart').textContent = 'Devam Et';
syncMenuWorldButtons();
updateWorkerHud();
onFov(); updateMoney(); applyItems();
updateMenuProfile();   // ana menü profil satırları (kaptan/prestij/dünya/son kayıt)
// Prestij: yarım kalan prestij işlemini tamamla / yeni dönem bildirimini göster
try { Prestige.afterBoot(); } catch (_) {}
/* ============================================================
   ÇOK OYUNCULU BAŞLATMA
   ------------------------------------------------------------
   multiplayer.js'e sahne, gemi durumu ve yardımcı fonksiyonları
   enjekte eder. Aynı odadaki herkesin aynı dünyada olması için
   "Oda dünyasını yükle" oda tohumunu yerel dünyaya uygular.
   ============================================================ */
function mpApplyRoomSeed(seed) {
  seed = (seed >>> 0) || 0;
  if (!seed) { toast('⚠️ Oda tohumu bilinmiyor'); return; }
  if (!activeWorld) { toast('🌍 Önce bir dünya oluştur'); return; }
  if (!menuOpen) pauseGame();                 // güvenli taraf: menüye dön
  activeWorld.seed = seed;
  generateWorld(seed);                         // adalar/hazineler/sürüler yeni tohuma göre kurulur
  pendingMapMarks = [];
  restoreMapMarks([]);
  // Gemiyi güvenli açık suya al (bir adanın kara parçasına denk gelmesin)
  ship.v = 0; ship.thr = 0;
  const sp = findSeaSpawn(0, 0, SPAWN_CLEAR);
  ship.x = sp.x; ship.z = sp.z;
  saveGame();
  toast('🌍 Dünya oda tohumuna göre kuruldu (seed ' + seed + ')');
}
/* Çok oyunculu dünyaya KATILINCA: aynı tohumlu YEREL dünya varsa onu kullan.
   Yoksa KALICI dünya oluşturmayız — geçici (kaydedilmeyen) MP dünyası açarız ki
   konuğun Dünyalar listesi kirlenmesin. Çıkışta geçici dünya silinir, önceki dünyaya dönülür. */
let mpTempWorldId = null, mpPrevWorldId = null;
function mpJoinWorld(seed, worldName) {
  seed = (seed >>> 0) || 0;
  const match = worlds.find(w => ((w.seed >>> 0) === seed));
  if (match) {
    mpTempWorldId = null;
    if (!activeWorld || activeWorld.id !== match.id) enterWorld(match.id, true);
    else if (!started) startGame();
    return;
  }
  mpPrevWorldId = activeWorld ? activeWorld.id : null;
  if (activeWorld) { try { flushSave(); } catch (_) {} }      // önceki dünyayı koru
  const tmpId = 'mpw' + seed;                                 // tohum bazlı SABİT MP kimliği → tekrar girişte aynı kayıt
  let saved = null;
  try { const raw = localStorage.getItem(worldSaveKey(tmpId)); if (raw) saved = JSON.parse(raw); } catch (_) {}
  const tmp = {
    id: tmpId, name: (worldName || 'Çok Oyunculu Dünya'), mode: 'normal', seed,
    created: Date.now(), save: saved, mp: true,
  };
  mpTempWorldId = tmpId;
  applyWorld(tmp);          // kayıt varsa loadFrom ile ilerleme geri gelir
  startGame();
}
function mpGuestCleanup() {
  if (mpTempWorldId) {
    try { flushSave(); } catch (_) {}          // MP ilerlemesini KAYDET (silme) → tekrar girince devam eder
    const prev = mpPrevWorldId ? worlds.find(w => w.id === mpPrevWorldId) : null;
    mpTempWorldId = null; mpPrevWorldId = null;
    if (prev) { applyWorld(prev); }
    else { activeWorld = null; try { localStorage.removeItem(LASTW_KEY); } catch (_) {} }
  }
  // Misafirde "Devam Et" kalksın (kurucunun dünyasına devam edilemesin)
  started = false; everStarted = false;
  try { pauseGame(); } catch (_) {}
  const st = $('menuStart'); if (st) st.textContent = 'Oyuna Başla';
}
/* ---- MP: dünya kilidi, senkron, para, hazine işaretleme ---- */
function mpIsJoined() { try { return MP.isJoined ? !!MP.isJoined() : false; } catch (_) { return false; } }
function mpIsGuest() { try { return !!(MP.isJoined && MP.isJoined() && MP.isHost && !MP.isHost()); } catch (_) { return false; } }
function mpWorldLocked() {
  try { return MP.isJoined ? MP.isJoined() : false; } catch (_) { return false; }
}
function mpSpawnAt(x, z) {
  // Çok oyunculu doğuş noktası da bir adanın içine düşmesin → güvenli açık denize al
  const sp = findSeaSpawn(+x || 0, +z || 0, SPAWN_CLEAR);
  ship.x = sp.x; ship.z = sp.z; ship.v = 0; ship.thr = 0;
}
function mpFreshStart() {
  resetRun();
  // resetRun gemiyi (0,0)'a koyar → adanın içine düşmesin diye açık denize al
  const sp = findSeaSpawn(ship.x, ship.z, SPAWN_CLEAR);
  ship.x = sp.x; ship.z = sp.z;
  everStarted = true;
  selectShip(0);
  if (ship.model) { ship.hullMax = hullMaxOf(ship.model); ship.hull = ship.hullMax; shipHull[ship.idx] = { hull: ship.hull }; }
  applyItems(); applyUpgrades();
  updateMoney(false);
  saveGame();
  toast('🌐 Bu MP dünyasında herkes sıfırdan başladı (eşit koşullar)');
}
function mpAddMoney(d) { d = Math.round(+d || 0); if (!d) return; money += d; updateMoney(); saveGame(); }
/* MP uyarı: ekranın üstünde 10 sn boyunca kocaman mesaj */
let _mpAlertTimer = 0;
function showMpAlert(fromName, msg, toName, targeted) {
  const el = $('mpAlertBanner'); if (!el) return;
  const toTxt = (targeted && toName) ? ' <span class="mab-to">→ ' + esc(toName) + '</span>' : '';
  el.innerHTML = '<div class="mab-from">📢 ' + esc(fromName || 'Kaptan') + toTxt + '</div><div class="mab-msg">' + esc(msg || '') + '</div>';
  el.classList.add('show');
  clearTimeout(_mpAlertTimer);
  _mpAlertTimer = setTimeout(() => el.classList.remove('show'), 10000);
}
function mpGetWorldState() {
  return {
    tod, day, wx: wxName,
    tgen: treasureGen >>> 0,      // hazine turu (her istemci aynı düzeni üretir)
    // Yalnız dünyanın kendi 64 hazinesi (harita sandıkları oyuncuya özeldir → senkron dışı)
    taken: treasures.map((t, i) => (t.got && i < TOTAL_TREASURE ? i : -1)).filter(i => i >= 0),
    barrels: barrels.map(b => ({ bid: b.bid, x: +b.x.toFixed(1), z: +b.z.toFixed(1) })),
  };
}
function mpMarkTreasureTaken(idx) {
  const tr = treasures[idx]; if (!tr || tr.got) return;
  tr.got = true; tr.g.visible = false; CULL.hide(tr.g);
}
/* MP: hazine sıfırlama (GamePass düğmesi veya "tüm hazineler toplandı" turu).
   Daha yeni tur numarası gelen her istemci aynı deterministik düzeni yeniden kurar. */
function mpApplyTreasureReset(gen) {
  if (typeof gen !== 'number' || !isFinite(gen) || gen <= 0) return;
  const g = gen >>> 0;
  if (g <= treasureGen) return;                 // eski/aynı tur → yok say
  resetAllTreasures(g);
  try { saveGame(); } catch (_) {}
}
function mpApplyWorldState(s) {
  if (!s) return;
  if (typeof s.wx === 'string' && WEATHER[s.wx] && s.wx !== wxName) setWeather(s.wx);
  if (typeof s.tod === 'number' && isFinite(s.tod) && Math.abs(tod - s.tod) > 0.3) tod = s.tod;
  if (typeof s.day === 'number' && s.day > 0 && s.day !== day) day = s.day | 0;
  // Host yeni bir hazine turu başlattıysa (sıfırlama) önce aynı düzeni kur
  if (typeof s.tgen === 'number' && isFinite(s.tgen) && (s.tgen >>> 0) !== treasureGen) {
    resetAllTreasures(s.tgen >>> 0);
  }
  if (Array.isArray(s.taken)) for (const i of s.taken) mpMarkTreasureTaken(i | 0);
  if (Array.isArray(s.barrels)) mpReconcileBarrels(s.barrels);
}
MP.init({
  scene, camera,
  toast,
  waveH,
  getTime: () => T,
  getLocal: () => ({ x: ship.x, z: ship.z, th: ship.th, v: ship.v, idx: ship.idx, hull: ship.hull, hullMax: ship.hullMax,
    money: sandbox ? 0 : (money | 0), tr: stats.treasure | 0, ft: tourney.my | 0 }),
  cloneShip: (i) => cloneShipModel(i),           // aktif grafik ayarına göre (GLB / prosedürel)
  animateShip: (group, dt, v) => { try { GLB.animateParts(group, dt, { v }); } catch (_) {} },   // eş gemi dinamik parçaları
  shipName: (i) => { try { const m = getModel(i); return m ? m.name : ''; } catch (e) { return ''; } },
  shipCount: () => builders.length,
  getSeed: () => activeWorld ? (activeWorld.seed >>> 0) : 0,
  getActiveWorld: () => activeWorld ? { id: activeWorld.id, name: activeWorld.name, seed: activeWorld.seed >>> 0 } : null,
  joinWorld: mpJoinWorld,
  getMoney: () => money,
  addMoney: mpAddMoney,
  showMoneyReceived: (from, amt) => { try { showMoneyReceived(from, amt); } catch (_) {} },
  showAlert: (from, msg, toName, targeted) => { try { showMpAlert(from, msg, toName, targeted); } catch (_) {} },
  hasGamePass: (id) => { try { return GamePass.has(id); } catch (_) { return false; } },
  applyWorldState: mpApplyWorldState,
  applyTreasureReset: mpApplyTreasureReset,
  setMirror: (v) => { mpMirror = !!v; },
  spawnBarrelAt: mpSpawnBarrelAt,
  removeBarrel: mpRemoveBarrel,
  getWorldState: mpGetWorldState,
  markTreasureTaken: mpMarkTreasureTaken,
  saveNow: () => { try { flushSave(); } catch (_) {} },
  kickToMenu: () => { try { pauseGame(); } catch (_) {} },
  freshStartMP: mpFreshStart,
  spawnAt: mpSpawnAt,
  mpGuestCleanup,
  playHorn: hornSound,
});

/* ============================================================
   ATMOSFERİK IŞIKLANDIRMA & POST-PROCESSING (GÜNEŞ / AY)
   ------------------------------------------------------------
   Eski DOM/CSS lens flare TAMAMEN kaldırıldı. Yerine gerçek bir HDR
   post-processing zinciri kurulur:
       RenderPass → Bloom → God Rays → Lens Flare → Output(ACES+sRGB)
   Sahne ARTIK DOĞRUSAL (linear HDR) bir hedefe çizilir; renk tonlaması
   yalnız OutputPass'te (tek sefer) uygulanır → temel görüntü bozulmaz,
   parlama/ışın/flare hesapları HDR'de yapılır. Her efekt grafik
   ayarlarından bağımsız açılıp kapatılabilir; kapalıyken ilgili pass
   render EDİLMEZ (GPU tasarrufu). Işık kaynakları (sunLight/moonLight/
   hemi) her durumda açık kalır → aydınlatma kaybolmaz.
============================================================ */
const ATMO_MAX_SAMPLES = 48;   // God rays radyal örnek üst sınırı (derleme zamanı)
const ATMO_GHOSTS = 6;         // Lens flare hayalet sayısı

/* ---- GOD RAYS / ATMOSFERİK SAÇILMA ----
   Sahne rengini ışık kaynağına doğru radyal örnekleyip parlak
   bölgeleri toplar → bulut aralarından süzülen yumuşak ışık huzmeleri
   ve güneş/ay çevresinde doğal saçılım oluşur (yapay düz çizgiler YOK). */
const GodRaysShader = {
  uniforms: {
    tDiffuse:   { value: null },
    uLight:     { value: new THREE.Vector2(0.5, 0.5) },
    uColor:     { value: new THREE.Color(1.0, 0.9, 0.75) },
    uIntensity: { value: 0.0 },
    uDecay:     { value: 0.94 },
    uDensity:   { value: 0.85 },
    uSamples:   { value: 36 },
    uAspect:    { value: 1.0 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec2 uLight;
    uniform vec3 uColor;
    uniform float uIntensity, uDecay, uDensity, uAspect;
    uniform int uSamples;
    #define MAXS ${ATMO_MAX_SAMPLES}
    void main(){
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      if(uIntensity <= 0.0015){ gl_FragColor = vec4(base,1.0); return; }
      vec2 delta = (uLight - vUv) * (uDensity / float(uSamples));
      vec2 cur = vUv; float illum = 0.0, w = 1.0, wsum = 0.0;
      for(int i=0;i<MAXS;i++){
        if(i >= uSamples) break;
        cur += delta;
        vec3 s = texture2D(tDiffuse, cur).rgb;
        float lum = max(dot(s, vec3(0.2126,0.7152,0.0722)) - 0.62, 0.0);
        illum += lum * w; wsum += w; w *= uDecay;
      }
      illum = illum / max(wsum, 1.0e-4);
      float base2 = dot(base, vec3(0.2126,0.7152,0.0722));
      float skyMask = smoothstep(0.05, 0.42, base2);
      vec3 shafts = uColor * illum * uIntensity * (0.28 + 0.72*skyMask);
      gl_FragColor = vec4(base + shafts, 1.0);
    }
  `
};

/* ---- LENS FLARE ----
   Kamera lensinden kaynaklanan ölçülü optik parlamalar: yumuşak çevresel
   glow + ince ANAMORFİK yatay hüzme + merkeze göre simetrik dairesel
   hayaletler + hafif KROMATİK ABERRASYON (radyal RGB ayrışması).
   Devasa halka / ekranı kaplayan şerit / geometrik şekil ÜRETİLMEZ. */
const LensFlareShader = {
  uniforms: {
    tDiffuse:    { value: null },
    uLight:      { value: new THREE.Vector2(0.5, 0.5) },
    uColor:      { value: new THREE.Color(1.0, 0.92, 0.8) },
    uIntensity:  { value: 0.0 },
    uAspect:     { value: 1.0 },
    uAberration: { value: 0.0016 },
    uGhost:      { value: 1.0 },
    uGlow:       { value: 1.0 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec2 uLight;
    uniform vec3 uColor;
    uniform float uIntensity, uAspect, uAberration, uGhost, uGlow;
    #define NG ${ATMO_GHOSTS}
    void main(){
      vec2 uv = vUv;
      // Efekt kapalıyken (ör. gece/ay) TAM geçiş: kromatik aberasyon DA uygulanmaz
      if(uIntensity <= 0.0015){ gl_FragColor = vec4(texture2D(tDiffuse, uv).rgb, 1.0); return; }
      vec2 dir = uv - 0.5;
      float r2 = dot(dir, dir);
      float ab = uAberration * (0.5 + r2*3.0);
      vec3 base;
      base.r = texture2D(tDiffuse, uv + dir*ab).r;
      base.g = texture2D(tDiffuse, uv).g;
      base.b = texture2D(tDiffuse, uv - dir*ab).b;
      vec2 L = uLight;
      vec2 d = uv - L;
      // OKLÜZYON: ışık bir nesneyle (gemi/gövde/ada) kapatıldıysa flare söner
      vec3 LUM = vec3(0.2126,0.7152,0.0722);
      float occ = dot(texture2D(tDiffuse, L).rgb, LUM);
      occ = max(occ, dot(texture2D(tDiffuse, L + vec2(0.013,0.0)).rgb, LUM));
      occ = max(occ, dot(texture2D(tDiffuse, L + vec2(0.0,0.013)).rgb, LUM));
      float occF = smoothstep(0.004, 0.05, occ);
      vec3 flare = vec3(0.0);
      // yumuşak çevresel glow (ışık çevresinde doğal aydınlanma)
      float glow = exp(-dot(d,d) * 78.0);
      flare += uColor * glow * uGlow * 0.45;
      // ince anamorphic yatay hüzme (ölçülü)
      float dy = d.y * uAspect;
      float streak = exp(-dy*dy*300.0) * exp(-d.x*d.x*3.0);
      flare += uColor * streak * 0.20;
      // merkeze göre simetrik hayaletler (cam dispersiyonu tonu)
      vec2 g = vec2(1.0) - L;
      for(int i=0;i<NG;i++){
        float t = 0.4 + float(i)*0.42;
        vec2 gp = mix(L, g, t);
        float gs = 0.010 + float(i)*0.006;
        float gg = smoothstep(gs, 0.0, distance(uv, gp));
        vec3 tint = 0.55 + 0.45*cos(vec3(0.0,2.094,4.188) + float(i)*1.35);
        flare += tint * gg * 0.085 * uGhost;
      }
      gl_FragColor = vec4(base + flare * uIntensity * occF, 1.0);
    }
  `
};

/* ---- POST-PROCESSING ZİNCİRİ KURULUMU ----
   Zinciri (yeniden) kurar. Herhangi bir nedenle başarısız olursa (ör. addon
   yüklenemedi) sessizce doğrudan render'a düşülür → oyun bozulmaz. */
/* ---- COLOR GRADING + VIGNETTE ----
   Kontrast/doygunluk/hafif sıcak ton + vignette + fırtına karartması.
   Linear HDR uzayında, OutputPass'ten ÖNCE çalışır → tonlama yalnız OUTPUT'ta bir kez. */
const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSat: { value: 1.06 }, uCon: { value: 1.0 }, uVig: { value: 0.26 },
    uWarm: { value: 0.010 }, uStorm: { value: 0.0 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse;
    uniform float uSat, uCon, uVig, uWarm, uStorm;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // Doğrusal (linear) uzayda GÜVENLİ: pivotlu kontrast yerine hafif doygunluk + sıcak ton.
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = mix(vec3(l), c, uSat);
      c.r += uWarm; c.b -= uWarm * 0.5;
      c *= (1.0 - uStorm * 0.08);
      vec2 d = vUv - 0.5;
      c *= (1.0 - uVig * dot(d, d) * 1.4);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`
};

function buildAtmosphere() {
  // Eski zincir varsa bırak (bellek sızıntısını önle; AA/renderer değişiminde çağrılır)
  if (atmo && atmo.composer) {
    try { atmo.composer.renderTarget1.dispose(); atmo.composer.renderTarget2.dispose(); } catch (e) {}
    for (const p of atmo.composer.passes) { if (p && p.dispose) { try { p.dispose(); } catch (e) {} } }
    // SSAO/SMAA ek hedef ve doku kaynaklarını da bırak (sızıntı yok)
    if (atmo.ssao) { try { atmo.ssao.ssaoRenderTarget && atmo.ssao.ssaoRenderTarget.dispose(); atmo.ssao.normalRenderTarget && atmo.ssao.normalRenderTarget.dispose(); atmo.ssao.blurRenderTarget && atmo.ssao.blurRenderTarget.dispose(); } catch (e) {} }
    if (atmo.smaa && atmo.smaa.dispose) { try { atmo.smaa.dispose(); } catch (e) {} }
  }
  atmo = null;
  try {
    const W = Math.max(2, innerWidth | 0), H = Math.max(2, innerHeight | 0);   // 0 boyut → "Framebuffer incomplete / zero size" hatasını önle
    const comp = new EffectComposer(renderer);
    comp.setPixelRatio(renderer.getPixelRatio());
    comp.setSize(W, H);
    comp.addPass(new RenderPass(scene, camera));
    // 0) AMBIENT OCCLUSION (SSAO) — temas bölgelerinde yumuşak gölge. Kaliteye göre açılır.
    let ssao = null;
    try {
      ssao = new SSAOPass(scene, camera, W, H, 24);
      ssao.output = 0;                 // Default: sahne rengi × AO (yumuşak çarpım)
      ssao.enabled = false;            // applyAtmosphereSettings açar
      comp.addPass(ssao);
    } catch (e) { ssao = null; console.warn('[atmosphere] SSAO kullanılamıyor:', e); }
    // 1) Bloom & Parlama — yalnız en parlak alanlar (HDR eşik) kontrollü taşar
    const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.32, 0.62, 0.85);
    comp.addPass(bloom);
    // 2) God rays (atmosferik ışınlar)
    const godrays = new ShaderPass(GodRaysShader);
    comp.addPass(godrays);
    // 3) Lens flare (anamorphic + hayaletler + kromatik aberasyon)
    const flare = new ShaderPass(LensFlareShader);
    comp.addPass(flare);
    // 4) Color grading + vignette (linear; OutputPass'ten önce)
    const grade = new ShaderPass(ColorGradeShader);
    comp.addPass(grade);
    // 5) SMAA — opsiyonel gelişmiş kenar yumuşatma (three resmi örneğindeki sıra)
    let smaa = null;
    try { smaa = new SMAAPass(W, H); smaa.enabled = false; comp.addPass(smaa); } catch (e) { smaa = null; }
    // 6) Çıkış: ACES tone mapping + sRGB (tek sefer — çift tonlama YOK)
    comp.addPass(new OutputPass());
    atmo = { composer: comp, bloom, godrays, flare, grade, ssao, smaa, ready: true };
  } catch (e) {
    console.warn('[atmosphere] post-processing devre dışı, doğrudan render kullanılacak:', e);
    atmo = null;
  }
}

/* ---- AYARLARI ZİNCİRE UYGULA ----
   applySettings() her değişiklikte çağırır. atmo henüz kurulmadıysa (yükleme
   sırasında) yalnız gökyüzü/su üniformları ayarlanır; zincir sonra kurulur. */
function applyAtmosphereSettings() {
  const sunMoon = SETTINGS.atmoSunMoon !== false;
  const advLight = SETTINGS.advLight !== false;
  const ocean   = advLight && SETTINGS.atmoOcean !== false && SETTINGS.seaRefl !== false;
  const q       = SETTINGS.atmoQuality || 'high';
  // Gökyüzü/su atmosferik saçılımı ve deniz yansıması (temel aydınlatma KORUNUR)
  U.uAtmo.value = sunMoon ? 1 : 0;
  U.uOceanRefl.value = ocean ? 1 : 0;
  // Deniz shader anahtarları (anında etki)
if (waterMat && waterMat.uniforms) {
    const wu = waterMat.uniforms;
    const adv = SETTINGS.advLight !== false;
    if (wu.uDetail)  wu.uDetail.value  = (SETTINGS.water === 'low' || !adv) ? 0 : 1;
    if (wu.uFoam)    wu.uFoam.value    = (SETTINGS.seaFoam    !== false) ? 1 : 0;
    if (wu.uShore)   wu.uShore.value   = (SETTINGS.seaShore   !== false) ? 1 : 0;
    if (wu.uCaustic) wu.uCaustic.value = (adv && SETTINGS.seaCaustic !== false) ? 1 : 0;
    if (wu.uWaveQ)   wu.uWaveQ.value   = SETTINGS.waveDetail === 'low' ? 0.0 : SETTINGS.waveDetail === 'mid' ? 0.6 : 1.0;
    if (wu.uWake)    wu.uWake.value    = (SETTINGS.seaWake !== false) ? 1 : 0;
    if (wu.uScatter) wu.uScatter.value = adv ? 1 : 0.4;
  }
  // Ultra "ışın izleme" yansımaları: ortam haritası + material(texture) tabanlı yoğunluk (anında)
  try { updateEnvReflection(); applyEnvIntensity(); } catch (_) {}
  atmoGodSamples = q === 'low' ? 14 : q === 'medium' ? 22 : q === 'ultra' ? 48 : 36;
  if (!atmo) return;
  atmo.bloom.enabled   = advLight && SETTINGS.atmoBloom !== false;
  atmo.bloom.strength  = q === 'low' ? 0.22 : q === 'medium' ? 0.28 : q === 'ultra' ? 0.40 : 0.32;
  atmo.bloom.radius    = q === 'low' ? 0.42 : 0.62;
  atmo.bloom.threshold = 0.85;
  atmo.godrays.enabled = advLight && SETTINGS.atmoGodRays   !== false;
  atmo.flare.enabled   = advLight && SETTINGS.atmoLensFlare !== false;
  if (atmo.godrays.material.uniforms) atmo.godrays.material.uniforms.uSamples.value = atmoGodSamples;
  // Color grading + vignette
  if (atmo.grade) {
    atmo.grade.enabled = SETTINGS.grade !== false;
    const gu = atmo.grade.material.uniforms;
    if (gu) { gu.uSat.value = 1.06; gu.uCon.value = 1.0; gu.uVig.value = 0.26; gu.uWarm.value = 0.010; }
  }
  // SSAO (contact ambient occlusion)
  if (atmo.ssao) {
    let lvl = advLight ? (SETTINGS.ao || 'off') : 'off';
    if (SETTINGS.contact === false && lvl !== 'off' && lvl !== 'low') lvl = 'low';   // contact kapalı → AO çok hafif
    const on = lvl !== 'off';
    atmo.ssao.enabled = on;
    if (on) {
      const R = lvl === 'ultra' ? 3.2 : lvl === 'high' ? 2.6 : lvl === 'medium' ? 2.0 : 1.4;
      atmo.ssao.kernelRadius = R;
      atmo.ssao.minDistance = 0.02;
      atmo.ssao.maxDistance = R;
    }
  }
  // SMAA
  if (atmo.smaa) atmo.smaa.enabled = SETTINGS.smaa !== false;
}

/* ---- HER KARE GÜNCELLEME ----
   Işık yönünü (gündüz güneş / gece ay) ekrana yansıtır, görünürlük/görüş
   faktörlerini hesaplar, pass üniformlarını besler ve göz adaptasyonuyla
   kamera pozlamasını yumuşakça uyarlar. Kameranın matrisleri animate()
   içinde zaten güncellenmiştir. */
const _atmoL = new THREE.Vector3(), _atmoFwd = new THREE.Vector3(), _atmoProj = new THREE.Vector3();
const _atmoWhite = new THREE.Color(1, 1, 1);   // gece ay ışığı rengi (beyaz)
let eyeAdapt = 1.0;
function updateAtmosphere(dt) {
  const sunUp = sunDir.y > 0.02;                        // gündüz güneş, gece ay (ay = -güneş)
  if (sunUp) _atmoL.copy(sunDir); else _atmoL.copy(sunDir).negate();
  const L = _atmoL;
  const horizonGate = smooth(-0.03, 0.12, L.y);
  const clearGate = (1 - cur.cloud*0.82) * (1 - cur.storm*0.9) * (1 - clamp((cur.fogD || 0) * 22, 0, 0.85));
  camera.getWorldDirection(_atmoFwd);
  const facing = L.x*_atmoFwd.x + L.y*_atmoFwd.y + L.z*_atmoFwd.z;
  _atmoProj.set(camera.position.x + L.x*2000, camera.position.y + L.y*2000, camera.position.z + L.z*2000).project(camera);
  const uvx = _atmoProj.x*0.5 + 0.5, uvy = _atmoProj.y*0.5 + 0.5;
  const onScreen = facing > 0 && _atmoProj.z < 1;
  const edgeF = clamp(1 - Math.max(Math.abs(uvx-0.5), Math.abs(uvy-0.5)) / 0.95, 0, 1);
  const aspect = innerWidth / Math.max(1, innerHeight);
  // God rays & lens flare YALNIZ GÜNEŞ İÇİN — gece/ay tarafında HİÇBİR ışıma/lens efekti yok
  const raysI = sunUp ? clamp(horizonGate * clearGate * (0.22 + 0.78*clamp(facing,0,1)) * edgeF, 0, 1) : 0;
  const flareI = (sunUp && onScreen) ? clamp(horizonGate * clearGate * smooth(0.02, 0.9, facing), 0, 1) : 0;
  if (atmo) {
    // Işık rengi: gündüz sıcak güneş tonu, gece BEYAZ ay ışığı
    const _lc = sunUp ? U.uSunColor.value : _atmoWhite;
    const gr = atmo.godrays.material.uniforms;
    gr.uLight.value.set(clamp(uvx,-0.15,1.15), clamp(uvy,-0.15,1.15));
    gr.uIntensity.value = raysI * (sunUp ? 1.0 : 0.55);
    gr.uSamples.value = atmoGodSamples;
    gr.uAspect.value = aspect;
    gr.uColor.value.copy(_lc);
    const fl = atmo.flare.material.uniforms;
    fl.uLight.value.set(uvx, uvy);
    fl.uIntensity.value = flareI;
    fl.uAspect.value = aspect;
    fl.uColor.value.copy(_lc);
    fl.uAberration.value = SETTINGS.atmoQuality === 'low' ? 0.0010 : 0.0016;
    fl.uGhost.value = SETTINGS.atmoQuality === 'low' ? 0.5 : 1.0;
    // Color grading: fırtına/yağmurda hafif dramatik karartma + sinematik vinyet
    if (atmo.grade) {
      const gu = atmo.grade.material.uniforms;
      if (gu) {
        gu.uStorm.value = clamp(cur.storm * 0.6 + cur.rain * 0.15, 0, 1);
        gu.uVig.value = 0.26;
        gu.uSat.value = 1.06;
        gu.uWarm.value = 0.010;
      }
    }
  }
  // GÖZ ADAPTASYONU — kamera pozlaması (karanlık→parlak geçişlerde yumuşak)
  if (SETTINGS.atmoEye !== false) {
    const envLum = 0.10 + 0.90*dayF;
    const sunLum = clamp(facing,0,1) * horizonGate * (sunUp ? (1 - cur.cloud*0.5)*1.25 : nightF*0.5);
    const lum = envLum + sunLum*1.1;
    // Referans: tam gündüz + ışığa bakmıyor → 1.0× (temel görüntü korunur).
    // Işığa bakınca hafif kısılır (kamera/göz), karanlıkta açılır → doğal uyum.
    const target = clamp(1.27 / (0.42 + lum*0.85), 0.72, 1.10);
    const rate = target < eyeAdapt ? 2.6 : 1.0;          // parlakta göz kısma, karanlıkta açma daha yavaş
    eyeAdapt += (target - eyeAdapt) * (1 - Math.exp(-dt*rate));
    renderer.toneMappingExposure = 1.05 * eyeAdapt;
  } else {
    eyeAdapt += (1 - eyeAdapt) * (1 - Math.exp(-dt*3.0));
    renderer.toneMappingExposure = 1.05;
  }
}

/* ---- RENDER / BOYUTLANDIRMA ----
   renderAtmosphere: HDR zincirini çizer (kurulmadıysa güvenli doğrudan render).
   resizeAtmosphere: pencere/pixel-ratio değişiminde zinciri yeniden boyutlar.
   rebuildAtmosphere: renderer yeniden kurulduğunda (AA) zinciri bağlar. */
function renderAtmosphere() {
  const cv = renderer && renderer.domElement;
  if (!cv || cv.width < 2 || cv.height < 2) return;   // 0 boyutlu tuval → çizim yok (framebuffer hatası önlenir)
  try {
    if (atmo && atmo.composer) { atmo.composer.render(); return; }
    renderer.render(scene, camera);
  } catch (e) {
    // Bir efekt (ör. SSAO) render sırasında hata verirse → oyunu bozmadan güvenli moda düş.
    console.warn('[atmosphere] render hatası — pahalı efektler kapatılıp yeniden denenecek:', e);
    let ok = false;
    try {
      if (atmo) {
        if (atmo.ssao) atmo.ssao.enabled = false;
        if (atmo.smaa) atmo.smaa.enabled = false;
        if (atmo.composer) { atmo.composer.render(); ok = true; }
      }
    } catch (e2) {}
    if (!ok) { try { atmo = null; renderer.render(scene, camera); } catch (_) {} }
  }
}
function resizeAtmosphere() {
  if (!atmo || !atmo.composer) return;
  const W = Math.max(2, innerWidth | 0), H = Math.max(2, innerHeight | 0);   // 0 boyutlu hedef = framebuffer hatası → en az 2px
  atmo.composer.setPixelRatio(renderer.getPixelRatio());
  atmo.composer.setSize(W, H);
}
function rebuildAtmosphere() {
  buildAtmosphere(); applyAtmosphereSettings();
  // Renderer yeniden kuruldu → çevre haritası/PMREM yeni renderer'a bağlanmalı (eski referans geçersiz).
  if (_envRT) { try { _envRT.dispose(); } catch (_) {} _envRT = null; }
  _pmrem = null; _envSunY = 99; _envCloud = -1;
  try { scene.environment = null; } catch (_) {}
}

/* ============================================================
   SİNEMATİK ÇAPRAZ GRAFİK GEÇİŞİ (diagonal wipe)
   ------------------------------------------------------------
   Grafik ayarı değişince ESKİ kare bir bitmap'e alınır, yeni ayarlar uygulanır ve
   ekranın sağ-üstünden sol-altına doğru parlak, yumuşak kenarlı çapraz bir "wipe"
   eski kareyi kaldırır → gerçek görüntü karşılaştırması (gradient değil).
   Geçiş boyunca kamera dondurulur ki eski/yeni hizalı kalsın. Maliyet düşüktür:
   yalnız değişim anında bir kez bitmap okunur; kaynaklar tekrar kullanılır.
   ============================================================ */
const GFXW = {
  el: null, ctx: null, snap: null, snapOK: false,
  active: false, lockCam: false, t: 0, dur: 1.3, _fresh: false, startMs: 0,
  pending: false, pendingApply: null, lastEnd: -10000, reduce: false
};
try { GFXW.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) {}
const _frPos = new THREE.Vector3(), _frQuat = new THREE.Quaternion(); let _frFov = 60;
function _gfxFreezePose() { try { _frPos.copy(camera.position); _frQuat.copy(camera.quaternion); _frFov = camera.fov; } catch (_) {} }
function _gfxApplyFrozenPose() {
  camera.position.copy(_frPos); camera.quaternion.copy(_frQuat);
  if (Math.abs(camera.fov - _frFov) > 1e-3) { camera.fov = _frFov; camera.updateProjectionMatrix(); onFov(); }
}
function _gfxWipeInit() {
  if (GFXW.el) return;
  const cv = document.createElement('canvas');
  cv.className = 'gfx-wipe';
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:49;display:none';
  document.body.appendChild(cv);
  GFXW.el = cv; GFXW.ctx = cv.getContext('2d');
  GFXW.snap = document.createElement('canvas');
}
// Geçerli kareyi (oyun sahnesi + önizleme katmanı, post-processing dahil) küçültülmüş
// bir 2D tuvale kopyalar. Aynı görevde render sonrası çağrıldığı için eski kare okunur.
function _gfxCaptureSnapshot() {
  try {
    const src = renderer.domElement, sw = src.width || 1, sh = src.height || 1;
    const scale = Math.min(1, 1600 / sw);
    const W = Math.max(2, Math.round(sw * scale)), H = Math.max(2, Math.round(sh * scale));
    GFXW.snap.width = W; GFXW.snap.height = H;
    const g = GFXW.snap.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.drawImage(src, 0, 0, W, H);
    GFXW.snapOK = true;
  } catch (_) { GFXW.snapOK = false; }
}
function _gfxWipeResize() {
  const cv = GFXW.el; if (!cv) return;
  let s = Math.min(window.devicePixelRatio || 1, 2);
  const maxPix = 2.6e6, need = innerWidth * innerHeight * s * s;
  if (need > maxPix) s = Math.sqrt(maxPix / Math.max(1, innerWidth * innerHeight));
  s = Math.max(0.75, Math.min(2, s));
  cv.width = Math.max(2, Math.round(innerWidth * s));
  cv.height = Math.max(2, Math.round(innerHeight * s));
}
function _gfxDrawWipe(e) {
  const cv = GFXW.el, ctx = GFXW.ctx; if (!cv || !ctx) return;
  const W = cv.width, H = cv.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (e >= 0.999) return;
  const c = 1 - 2 * e;                              // sınır: x/W - y/H = c  (sağ-üst → sol-alt)
  // 1) ESKİ görüntü — sınırın "eski" tarafında (alt-sol) kalan bölgeye kırpılarak çizilir
  let pts;
  if (c <= 0) pts = [[0, -H * c], [W * (1 + c), H], [0, H]];
  else pts = [[0, 0], [W * c, 0], [W, H * (1 - c)], [W, H], [0, H]];
  if (GFXW.snap && GFXW.snap.width > 1) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(clamp(pts[0][0], 0, W), clamp(pts[0][1], 0, H));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(clamp(pts[i][0], 0, W), clamp(pts[i][1], 0, H));
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(GFXW.snap, 0, 0, GFXW.snap.width, GFXW.snap.height, 0, 0, W, H);
    ctx.restore();
  }
  // 2) Sınır çizgisi uçları (ekran dışına uzatılır → köşelerde boşluk kalmaz)
  let ax, ay, bx, by;
  if (c <= 0) { ax = 0; ay = -H * c; bx = W * (1 + c); by = H; }
  else { ax = W * c; ay = 0; bx = W; by = H * (1 - c); }
  let dx = bx - ax, dy = by - ay; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const pad = Math.max(W, H);
  const A = [ax - dx * pad, ay - dy * pad], B = [bx + dx * pad, by + dy * pad];
  // 3) PARLAK, yumuşak kenarlı sınır (çok katmanlı glow → ışık parlaması + hafif motion blur)
  const lw = Math.max(2, Math.min(W, H) * 0.0045);
  ctx.lineCap = 'round';
  const segs = [
    { w: lw * 12, a: 0.05, col: 'rgba(150,220,255,' },
    { w: lw * 5.0, a: 0.13, col: 'rgba(170,232,255,' },
    { w: lw * 1.8, a: 0.50, col: 'rgba(215,246,255,' },
    { w: Math.max(1.5, lw * 0.6), a: 0.95, col: 'rgba(255,255,255,' }
  ];
  ctx.globalCompositeOperation = 'lighter';
  for (const sgm of segs) {
    ctx.strokeStyle = sgm.col + sgm.a + ')';
    ctx.lineWidth = sgm.w;
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
  }
  // 4) Hareket izleri: sınıra paralel, eski tarafa doğru solan ince çizgiler (motion blur hissi)
  const ox = -dy, oy = dx;
  const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  const sgn = ((mid[0] + ox * 4) / W - (mid[1] + oy * 4) / H < c) ? 1 : -1;
  ctx.strokeStyle = 'rgba(150,225,255,1)';
  for (let gI = 1; gI <= 4; gI++) {
    const off = gI * lw * 2.4;
    ctx.lineWidth = Math.max(1, lw * (0.9 - gI * 0.16));
    ctx.globalAlpha = 0.10 - gI * 0.018;
    ctx.beginPath();
    ctx.moveTo(A[0] + ox * sgn * off, A[1] + oy * sgn * off);
    ctx.lineTo(B[0] + ox * sgn * off, B[1] + oy * sgn * off);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
function _gfxWipeShow() { const cv = GFXW.el; if (!cv) return; cv.style.display = 'block'; _gfxWipeResize(); }
function _gfxWipeHide() {
  const cv = GFXW.el; if (!cv) return;
  if (GFXW.ctx) { GFXW.ctx.setTransform(1, 0, 0, 1, 0, 0); GFXW.ctx.clearRect(0, 0, cv.width, cv.height); }
  cv.style.display = 'none';
}
function updateGfxWipe(dt) {
  if (!GFXW.active) return;
  // GERÇEK süreye bağlı (duvar saati) → düşük FPS'te de ~1.3 sn sürer
  const elapsed = (performance.now() - GFXW.startMs) / 1000;
  const e = clamp(elapsed / GFXW.dur, 0, 1);
  const ee = (e < 0.5) ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;   // easeInOutQuad
  _gfxDrawWipe(ee);
  if (e >= 1) { GFXW.active = false; GFXW.lockCam = false; GFXW.lastEnd = performance.now(); _gfxWipeHide(); }
}
/* Grafik değişikliğini çapraz geçişle uygular. commit = cb + save + apply + redraw.
   Geçiş zaten sürüyorsa veya art arda hızlı tıklamada animasyonsuz anında uygular → üst üste binmez. */
function gfxWipeRequest(commit) {
  try {
    _gfxWipeInit();
    if (GFXW.reduce || GFXW.active || (performance.now() - GFXW.lastEnd < 240)) { commit(); return; }
    // Aynı karede ikinci bir seçim geldiyse öncekini ANINDA uygula (kaybolmasın), yenisini kuyruğa al.
    if (GFXW.pending && GFXW.pendingApply) { try { GFXW.pendingApply(); } catch (_) {} GFXW.pendingApply = null; GFXW.pending = false; }
    GFXW.pending = true; GFXW.pendingApply = commit;
  } catch (_) { try { commit(); } catch (__) {} }
}
/* animate() sonunda: ESKİ kareyi yakala → yeni ayarları uygula → wipe'ı başlat. */
function _processGfxPending() {
  if (!GFXW.pending || GFXW.active) return;
  GFXW.pending = false;
  const commit = GFXW.pendingApply; GFXW.pendingApply = null;
  _gfxCaptureSnapshot();          // bu kare tamamen eski ayarlarla render edildi
  _gfxFreezePose();
  let ok = true;
  try { if (commit) commit(); } catch (_) { ok = false; }
  if (!GFXW.snapOK || !ok) { GFXW.snapOK = false; if (GFXW.el) _gfxWipeHide(); return; }   // güvenli: animasyonsuz devam
  GFXW.active = true; GFXW.lockCam = true; GFXW.t = 0; GFXW._fresh = false; GFXW.startMs = performance.now();
  _gfxWipeShow();
  _gfxDrawWipe(0);
}

/* ============================================================
   ORTAM YANSIMALARI (PMREM) — metal/pürüzlü yüzeyler gökyüzünü yansıtır
   ------------------------------------------------------------
   Gökyüzü shader'ından bir çevre haritası (Environment Map) üretilir ve
   scene.environment'a atanır. Böylece gövde/metal parçalar çevrelerindeki
   gökyüzü+ufuk rengini gerçekçi biçimde yansıtır. Deniz/sky shader'ları
   ShaderMaterial olduğundan ETKİLENMEZ (çift yansıma olmaz).
   Yalnız ışık/hava anlamlı değişince yeniden üretilir (performans).
============================================================ */
/* (_envRT / _pmrem / _envSun … dosyanın başında erken tanımlandı) */
function ensureEnvScene() {
  if (_envScene) return _envScene;
  _envScene = new THREE.Scene();
  const m = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), skyMat);
  _envScene.add(m);
  // Parlak güneş diski → yansımalarda keskin "ışın" parlaması (ultra ışın izleme hissi)
  const sun = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff4d6 }));
  sun.position.set(0, 120, 0); sun.visible = false;
  _envScene.add(sun); _envSun = sun;
  return _envScene;
}
function updateEnvReflection() {
  const on = SETTINGS.envRefl !== false && SETTINGS.advLight !== false && SETTINGS.pbr !== false;
  if (!on) {
    if (scene.environment) scene.environment = null;
    if (_envRT) { try { _envRT.dispose(); } catch (_) {} _envRT = null; }
    return;
  }
  if (!_pmrem) { try { _pmrem = new THREE.PMREMGenerator(renderer); } catch (e) { return; } }
  const ultra = SETTINGS.ssr === 'ultra';
  const need = (_envRT === null) || Math.abs(sunDir.y - _envSunY) > 0.12 || Math.abs(cur.cloud - _envCloud) > 0.25 || _envUltra !== ultra;
  if (!need) return;
  try {
    const es = ensureEnvScene();
    if (_envSun) {                                        // güneş diskini gerçek yöne koy; yalnız ultra'da parlak
      _envSun.position.set(sunDir.x * 120, Math.max(-30, sunDir.y * 120), sunDir.z * 120);
      _envSun.visible = ultra;
    }
    const rt = _pmrem.fromScene(es, 0.0, 0.1, 400);
    if (_envRT) { try { _envRT.dispose(); } catch (_) {} }
    _envRT = rt; scene.environment = rt.texture;
    _envSunY = sunDir.y; _envCloud = cur.cloud; _envUltra = ultra;
    applyEnvIntensity();
  } catch (e) { scene.environment = null; }
}
/* Ultra "IŞIN İZLEME" yansımaları: her malzemenin metalness/roughness (texture) değerine
   göre çevre yansıması yoğunluğu → metalik + pürüzsüz yüzeyler ışığı daha çok geri yansıtır. */
function applyEnvIntensity() {
  const on = SETTINGS.envRefl !== false && SETTINGS.advLight !== false;
  const tier = SETTINGS.ssr || 'off';
  const ultra = on && tier === 'ultra';
  const base = !on ? 0 : (tier === 'ultra' ? 1.15 : tier === 'high' ? 0.72 : tier === 'low' ? 0.40 : 0);   // öğle vakti gemi/ada parlamasını azalt
  for (const e of MFX.wet) {
    const m = e.m; if (!m || !('envMapIntensity' in m)) continue;
    if (!on) { m.envMapIntensity = 0; continue; }
    if (ultra) {
      const metal = (typeof m.metalness === 'number') ? clamp(m.metalness, 0, 1) : 0;
      const rough = (typeof m.roughness === 'number') ? clamp(m.roughness, 0, 1) : 1;
      // Metal ↑ ve pürüzsüz ↑ yansıtır; ama MAT/bez (yelken), ahşap da belirgin yansısın (eski parlaklık)
      const sh = clamp(0.85 + 0.5 * metal - 0.15 * rough, 0.60, 1.15);
      m.envMapIntensity = clamp(base * sh, 0.25, 1.6);
    } else {
      m.envMapIntensity = base;
    }
  }
}
/* PBR durumunu (kalite/açık-kapalı) SAHNEDEKİ mevcut malzemelere uygular.
   refreshPBR, malzemenin hatırlanan türüyle haritaları yeniden üretir (Ultra'da geri gelir) veya kaldırır. */
function _refreshPBRScene() {
  try {
    const seen = new Set();
    const doMat = m => {
      if (!m || !m.isMeshStandardMaterial || seen.has(m)) return;
      seen.add(m); try { refreshPBR(m); } catch (_) {}
    };
    const roots = [];
    if (ship && ship.model && ship.model.group) roots.push(ship.model.group);
    for (let i = 0; i < islandObjs.length; i++) if (islandObjs[i].g) roots.push(islandObjs[i].g);
    if (previewGroup && previewGroup.visible) roots.push(previewGroup);
    for (const root of roots) root.traverse(o => {
      if (!o.isMesh || !o.material) return;
      if (Array.isArray(o.material)) o.material.forEach(doMat); else doMat(o.material);
    });
  } catch (_) {}
}

/* ============================================================
   DİNAMİK ISLAKLIK — hava durumu malzemelerin görünüşünü değiştirir
   Yağmurda ahşap/metal/taş yüzeylerin roughness'ı düşer (ıslak parlaklık);
   hava açılınca KONTROLLÜ biçimde eski hâline döner (ani geçiş yok).
============================================================ */
const MFX = { wet: [], t: 0 };
const WET = { w: 0, applied: -1 };
function refreshMaterialFX() {
  MFX.wet.length = 0;
  const seen = new Set();
  const push = m => {
    if (!m || !m.isMeshStandardMaterial || seen.has(m)) return;
    seen.add(m);
    if (MFX.wet.length >= 800) return;
    MFX.wet.push({ m, r: m.roughness });
  };
  const roots = [];
  if (ship && ship.model && ship.model.group) roots.push(ship.model.group);
  for (let i = 0; i < islandObjs.length; i++) if (islandObjs[i].g) roots.push(islandObjs[i].g);
  for (const root of roots) root.traverse(o => { if (o.isMesh && o.material) { if (Array.isArray(o.material)) o.material.forEach(push); else push(o.material); } });
  applyEnvIntensity();
}
function updateWetness(dt) {
  MFX.t += dt;
  if (MFX.t > 6 || (MFX.wet.length === 0 && MFX.t > 0.5)) { MFX.t = 0; refreshMaterialFX(); }
  if (SETTINGS.wetFX === false) return;
  const target = clamp(cur.rain * 0.85 + cur.storm * 0.45 + cur.cloud * 0.12, 0, 1);
  WET.w += (target - WET.w) * (1 - Math.exp(-dt * 0.5));
  if (Math.abs(WET.w - WET.applied) < 0.01) return;
  WET.applied = WET.w;
  const w = WET.w;
  for (const e of MFX.wet) {
    const rr = e.r * (1 - 0.45 * w);       // ıslandıkça pürüzlülük azalır → parlak, ıslak görünüm
    if (Math.abs(e.m.roughness - rr) > 0.002) e.m.roughness = rr;
  }
}

// İlk kurulum: SETTINGS artık yüklendi (loadSettings), zinciri kur ve ayarları uygula.
buildAtmosphere();
applyAtmosphereSettings();

let lastUpd = -1;   // son simüle edilen karenin zaman damgası (performance.now, ms)
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  if (document.hidden) { lastUpd = now; return; }     // sekme arkada → simülasyon/render durur
  /* Kare hızı sınırı (Ayarlar → Grafik → FPS Sınırı). dt HER ZAMAN gerçek geçen süredir;
     kare atlamak simülasyon hızını değiştirmez, yalnız gereksiz kareleri eler. */
  const fpsCap = SETTINGS.fpsCap | 0;
  const stepMs = fpsCap > 0 ? 1000 / fpsCap : 0;
  if (lastUpd < 0) lastUpd = now - 16.7;              // ilk kare: 60 Hz varsayımı
  const elapsed = now - lastUpd;
  // Tolerans adımın %6'sı: 60 Hz ekranda (jitter) kare atlanmaz, yüksek cap'ler de saygı görür.
  if (stepMs && elapsed < stepMs - stepMs * 0.06) return;
  const dt = Math.min(elapsed / 1000, 0.05);
  lastUpd = now;
  frameNo++;
  T += dt; U.uTime.value = T;
  _commitPixelRatio();                                 // bekleyen çözünürlük değişimini RENDER ÖNCESİ uygula (siyah kare yok)
  if (renderer.info) renderer.info.reset();            // bu karenin GPU sayaçlarını sıfırla
  const _cpu0 = performance.now();                     // CPU ana-thread süresi ölçümü başlar
  const _perfOn = SETTINGS.perfPanel === true;         // granular ölçümler yalnız panel açıkken
  updateMoneyAnim(dt);                                // kasa sayacı (menüde de akar)
  // Ana menü profil satırları (kaptan/prestij/dünya/son kayıt) — 3 Hz, ucuz
  if (menuOpen) { mmProfT += dt; if (mmProfT >= 0.34) { mmProfT = 0; updateMenuProfile(); } }
  if (SETTINGS.fps) updateFPS(dt);
  updateEnvironment(dt);
  updateShip(dt);
  MP.update(dt);                                     // çok oyunculu: kendi durumunu gönder + eş gemileri çiz
  if (_perfOn) { const _t = performance.now(); updateWorkers(dt); PERF.workerMs = performance.now() - _t; }
  else updateWorkers(dt);
  updateIngotWorkers(dt);                             // atölye: külçe işçileri üretimi
  updateTourneyBots(dt);                              // turnuva bot kaptanları balık tutar (menü/Liderlik açıkken de sürer)
  if (boardRowsEl) { boardLiveT += dt; if (boardLiveT >= 1) { boardLiveT = 0; paintBoardRows(); } }   // Liderlik tablosu canlı yenilenir
  const paused = menuOpen && !autopilot;              // oto seyirde menüdeyken de simülasyon sürer
  // GamePass "Nitro": menü/liman/oyun dışı veya turbo bitince mavi ekran efekti anında kalksın
  if (document.body.classList.contains('nitro-on') && (paused || harborOpen || boostT <= 0)) document.body.classList.remove('nitro-on');
  // Menü / liman / mini oyun / harita açılınca imleç kilidi bırakılır (tıklanabilir arayüz)
  if (document.pointerLockElement && (menuOpen || harborOpen || miniG || digG || mapOpen || cutscene || castG.active || sharkG || krakenActive)) {
    try { document.exitPointerLock(); } catch (_) {}
  }
  if (menuOpen || miniG || digG || sharkG || harborOpen || krakenActive) updateMenuCamera(dt);
  else updateCamera(dt);
  // Kamera mod geçiş köprüsü (oyun ↔ menü): yumuşak harman, ani sıçrama yok.
  if (CAMBLEND.active && !GFXW.lockCam) _applyCamBlend(dt);
  // Grafik geçişi sürerken kamera dondurulur → eski/yeni kare birebir hizalı (gerçek karşılaştırma).
  if (GFXW.active && GFXW.lockCam) _gfxApplyFrozenPose();
water.position.set(camera.position.x, 0, camera.position.z);
  /* OKYANUS ↔ GEMİ: gemi izi (Kelvin V), rüzgâr yönü ve gövde ölçüsü su shader'ına beslenir. */
  {
    const wu = waterMat.uniforms;
    wu.uShip.value.set(ship.x, ship.z, ship.th, Math.abs(ship.v));
    const mL = (ship.model && ship.model.L) ? ship.model.L : 12;
    const mB = (ship.model && ship.model.B) ? ship.model.B : 5;
    wu.uShipDim.value.set(mL * 0.5, mB * 0.5);
    wu.uWind.value.set(Math.cos(windAng), Math.sin(windAng));
    wu.uWindStr.value = clamp(cur.wind / 26, 0, 1);
  }
  if (!paused) updateOceanEnv(dt);                    // dinamik okyanus yansıması (düşük frekans)
  sky.position.copy(camera.position);
  // güneş / ay ışık konumu
  // güneş / ay ışık konumu — GÖLGE TİTREMESİN diye güneş hedefi gölge-texel ızgarasına hizalanır (snap)
  {
    const sc = sunLight && sunLight.shadow ? sunLight.shadow.camera : null;
    const ms = sunLight && sunLight.shadow && sunLight.shadow.mapSize ? sunLight.shadow.mapSize.x : 2048;
    const texelW = sc ? (sc.right - sc.left) / Math.max(1, ms) : 0.1;
    const sx2 = Math.round(ship.x / texelW) * texelW, sz2 = Math.round(ship.z / texelW) * texelW;
    sunLight.position.set(sx2 + sunDir.x*120, sunDir.y*120, sz2 + sunDir.z*120);
    sunLight.target.position.set(sx2, 0, sz2);
    moonLight.position.set(ship.x-sunDir.x*120, -sunDir.y*120, ship.z-sunDir.z*120); moonLight.target.position.set(ship.x,0,ship.z);
    // Her karede tazele (2-karede-bir → gölge zıplayıp titriyordu). Texel-hizalama ile alt-texel kayma yok.
    if (sunLight && sunLight.shadow) sunLight.shadow.needsUpdate = true;
  }
  if (!paused) updateWake(dt);                        // menüde yeni iz/köpük doğmaz
  if (!paused) updateDamage(dt);                      // gövde hasarı: duman + kıvılcım
  if (!paused) updateIslandFx(dt);                    // volkan dumanı + şelale köpüğü
  if (!paused) updateEvents(dt,T);                    // yüzen varil + deniz feneri arızası
  if (lighthouseBeam && lighthouseBeam.visible) lighthouseBeam.rotation.y = T * 0.6;   // fener ışını döner (güneş gibi tarama)
  if (!paused) { wakePS.update(dt,T); sprayPS.update(dt,T); smokePS.update(dt,T); goldPS.update(dt,T); }
  /* GÖRÜNÜRLÜK (VOID): kamera matrisleri güncellenir ve kameranın görmediği
     TÜM dünya nesneleri (ada, hazine, yunus, martı…) tek geçişte gizlenir.
     Kamera arkasında kalan nesneler ne çizilir ne de animasyon hesabı yapar. */
  camera.updateMatrixWorld();
  CULL.update();
  try { if (GLB) GLB.update(dt); } catch (_) {}       // GLB: mesafe LOD + otomatik kalite yönetimi
  updateIslandLife(dt);                               // ada çevresi kuş/yengeç + mesafeye bağlı LOD
  if (!paused) updateTreasures(dt,T);
  for (const o of islandObjs) {
    // nokta ışıklar pahalı: yalnız gece, görünür ve gemiye yakın adalarda açık
    const lon = o.g.visible && nightF > 0.05 && Math.hypot(o.x - ship.x, o.z - ship.z) < o.R + 160;
    for (const l of o.lights) l.visible = lon;
  }
  if (!paused) {
    updateRain(dt);
    updateFishing(dt, T);
    if (castG.active) updateCastGame(dt);
    updateHunt(dt);
  } else if (rain.visible) rain.visible = false;      // menüde donuk yağmur çizgileri kalmasın
  updateFanus(dt);
  if (curSub === 'Fanus') {
    const ft = $('fanusNext');
    if (ft) {
      const rem = Math.max(0, Math.ceil(FANUS_CYCLE - fanus.t)) + ' sn';
      if (ft.textContent !== rem) ft.textContent = rem;   // her karede DOM yazımı yok
    }
  }
  if (miniG) updateMini(dt);
  if (digG) updateDig(dt);
  if (krakenActive) updateKraken(dt);                 // Kraken boss: giriş animasyonu + tur döngüsü + ibre çizimi
  // hazine açma cutscene'i (kapak animasyonu + büyüme efekti)
  if (cutscene) {
    cutscene.t += dt;
    if (cutsceneLid) {
      const t = clamp((cutscene.t - 0.45) / 0.9, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      const over = Math.sin(t * Math.PI) * 0.22;
      cutsceneLid.rotation.x = -(1.95 * e + over);
    }
    if (previewSpin) {
      const s = 0.72 + 0.28 * (1 - Math.pow(1 - clamp(cutscene.t / 0.7, 0, 1), 3));
      previewSpin.scale.setScalar(s);
    }
    const _csEl = $('cutscene');
    if (_csEl) _csEl.classList.toggle('chest-open', !cutscene.barrel && cutscene.t > 0.9);   // sandıktan sarı ışık
    if (!cutscene.done) {
      // GamePass "Hazine Roll Atlaması": ödül bandı animasyonunu atla (ödüller/çevirme sayısı değişmez)
      if (GamePass.has('rollskip') && cutscene.t > 0.22) skipChestCutsceneRolls();
      else if (!cutscene.reeling && cutscene.t > 1.15) spinNextReel();
    }
  }
  if (mapOpen) { mapT += dt; if (mapT > 0.4) { mapT = 0; drawBigMap(); } }
  if (repairJob) updateRepair(dt);                    // limanda süreli tamir + çekiç animasyonu
  if (rescueJob) updateRescue(dt);                    // kurtarma: limana götürme bekleme çubuğu
  if (sandbox) updateSandbox(dt);                     // sandbox: doğan modelleri canlı tut
  if (marketDirty) { marketDirty = false; if (harborOpen) renderHarbor(); }
  if (!paused) {                                     // menüde HUD/görev taraması yapılmaz
    if (_perfOn) { const _t = performance.now(); updateHUD(dt); PERF.hudMs = performance.now() - _t; }
    else updateHUD(dt);
    checkActiveQuest();
    updateQuestTrack();
    updateNavLine();
  }
  updateAtmosphere(dt);       // güneş/ay ışınları + lens flare + göz adaptasyonu (uniformlar)
  renderAtmosphere();         // HDR post-processing zinciri (yoksa güvenli doğrudan render)
  // 3D önizleme — AYRI sahne, tam ekran çizilir. Arka plan düzleminin sol kenarı
  // şeffaflaşarak menüye yumuşak geçiş yapar (keskin kesişme olmaz) ve model/platform
  // ekran kenarına kadar serbest kalır.
  if (previewGroup.visible && previewObj && (menuOpen || miniG || digG || cutscene || sharkG || harborOpen || krakenActive)) {
    const asp = innerWidth / innerHeight;
    if (Math.abs(previewCam.aspect - asp) > 0.001) { previewCam.aspect = asp; previewCam.updateProjectionMatrix(); }
    const bd = 200, bh = 2 * Math.tan(previewCam.fov * Math.PI / 360) * bd;
    previewBg.position.set(0, 0, -bd);
    previewBg.scale.set(bh * asp, bh, 1);
    // Menü (liman dışı) önizlemesi daima siyah-turuncu stüdyo arka planını kullansın
    if (menuOpen && !harborOpen && previewBg.userData.kind !== 'studio') setPreviewBg('studio');
    // Mini oyunlarda (balık/köpek balığı/kazma) ve sandık/varil açılışında stüdyo arka planı GİZLENİR
    // → canlı deniz görünür (cutscene'de sağ taraftaki turuncu arka plan olmasın).
    previewBg.visible = !(miniG || digG || sharkG || cutscene || krakenActive);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(previewScene, previewCam);
    renderer.autoClear = true;
  }
  if (_perfOn) { const _t = performance.now(); renderMiniViews(dt); PERF.miniMs = performance.now() - _t; }
  else renderMiniViews(dt);   // modal mini görüntüleyicileri yalnız görünürken çizilir
  /* GRAFİK GEÇİŞİ: kare tamamen (sahne + önizleme) render edildikten SONRA eski kare
     yakalanır, yeni ayarlar uygulanır ve çapraz wipe başlar. Sonra aktifse ilerlet. */
  _processGfxPending();
  updateGfxWipe(dt);
  // ----- KENDİ KENDİNİ OPTİMİZE EDEN KATMAN -----
  const _cpuMs = performance.now() - _cpu0;             // JS + render komut gönderim süresi
  DYN.cpuMs = _cpuMs;
  updateDynamicRes(dt);                                 // gerekirse çözünürlüğü kademeli ayarla
  perfFrame(dt, _cpuMs);                                // performans paneli (kapalıysa no-op)
}
/* ============================================================
   GLB ASSET ENTEGRASYONU + OTOMATİK KALİTE YÖNETİMİ
   ------------------------------------------------------------
   Merkezi AssetManager ile projeden yüklenen CC0 (Kenney) GLB
   modelleri ada/liman çevresine yerleştirir. Model yoksa/hatalıysa
   prosedürel sistem AYNEN çalışmaya devam eder (fallback).
   - Kalite: AUTO / LOW / MEDIUM / HIGH / ULTRA
   - Uzak adalarda ince detay katmanı gizlenir (mesafe LOD)
   - FPS sürekli düşerse gölge + detay + model katmanı kademeli azalır
   - Multiplayer: yalnız YEREL görsel; ağ protokolü değişmez
   ============================================================ */
GLB = {
  qualityMode: 'auto', tierIdx: 2, tier: 'high', decorEnabled: true, built: false,
  // Kategori anahtarları: kapalı kategori → prosedürel/güvenli fallback, oyun sistemi çalışır.
  // ships: "Eski Gemi Modellerini Kullan" ayarı kapalıyken (varsayılan) AÇIK → yeni GLB filo.
  cats: { ships: SETTINGS.legacyShipModels !== true, islands: true, ports: true, creatures: false, items: false, environment: true, npc: true },
  animQuality: 'high', farDetail: 'high', _animAcc: 0,
  am: null, group: null, islandItems: [], harborGroups: [], _cullItems: [],
  _warm: 0, _lowT: 0, _highT: 0, _cooldown: 0, _n: 0, _t: 0, _hidden: false,
  _ROLE_H: {
    'veg.palm': 7.5, 'veg.tree': 6.5, 'veg.pine': 7.5, 'veg.bush': 1.7,
    'veg.flower': 0.7, 'veg.cactus': 2.4, 'veg.grass': 0.9, 'veg.log': 0.9,
    'rock.cluster': 2.4, 'rock.beach': 1.4, 'rock.large': 3.2, 'rock.small': 1.2,
    'rock.tall': 4.2, 'rock.stone': 2.6
  },
  _ROLES: ['veg.palm', 'veg.tree', 'veg.pine', 'veg.bush', 'veg.flower', 'veg.cactus',
    'veg.grass', 'veg.log', 'rock.cluster', 'rock.beach', 'rock.large', 'rock.small', 'rock.tall',
    'port.barrel', 'port.crate', 'port.chest', 'port.bottle', 'port.flag', 'prop.pot', 'prop.sign',
    // genişletme paketi (city/cave/shop/survival/characters)
    'cave.entrance', 'port.building', 'port.container', 'port.industrial',
    'market.goods', 'market.cart', 'prop.workbench', 'prop.fishstand', 'npc.idle'],

  async boot() {
    this._ui();
    try {
      this.am = new AssetManager({ manifestUrl: 'assets/manifests/assets.json?v=8' });
      await this.am.init();
    } catch (e) {
      console.warn('[GLB] Manifest yüklenemedi → prosedürel fallback:', e.message);
      this._finishUI(true); return;
    }
    await this.am.preloadRoles(this._ROLES, { concurrency: 6, onProgress: (p) => this._progress(p) });
    this._finishUI(false);
    if (activeWorld) { try { this.decorateWorld(); } catch (e) { console.warn('[GLB] decorate:', e.message); } }
    // Gemi model sistemi: ayar yeni GLB filo modundaysa canlı gemiler senkronlanır
    // (oyuncu gemisi + işçi kaptanlar + MP). Modeller talep üzerine yüklenir.
    try { ShipModels.syncLive(); } catch (_) {}
  },

  _ui() {
    // Yükleme göstergesi artık tam ekran #loadingScreen'dedir (aşağıdaki LoadingScreen).
    // Eski alt köşe paneli kaldırıldı → ek DOM oluşturulmaz.
  },
  _progress(p) {
    // İlerleme doğrudan tam ekran yükleme katmanına aktarılır.
    try { if (window.__lsOnGlbProgress) window.__lsOnGlbProgress(p); } catch (_) {}
  },
  _finishUI(hardFail) {
    // Tam ekran yükleme katmanı, TÜM işler (GLB + fotoğraflar) bitince kapanır;
    // GLB alt adımı burada ek bir iş yapmaz.
    if (hardFail) { try { console.warn('[GLB] Yükleme başarısız — prosedürel modeller kullanılıyor'); } catch (_) {} }
  },

setQualityMode(v) {
    v = String(v || 'auto');
    this.qualityMode = (['auto', 'low', 'medium', 'high', 'ultra'].indexOf(v) >= 0) ? v : 'auto';
    if (this.qualityMode === 'auto') { this._warm = 0; this._lowT = 0; this._highT = 0; return; }
    this._setTierIdx(['low', 'medium', 'high', 'ultra'].indexOf(this.qualityMode));
  },
  setDecorEnabled(on) {
    this.decorEnabled = !!on;
    if (!on) this._clearDecor();
    else if (this.am && this.am.manifest) { try { this.decorateWorld(); } catch (_) {} }
  },
  setCat(key, on) {
    const supported = ['islands', 'ports', 'environment', 'npc'];
    if (supported.indexOf(key) < 0) {
      try { if (typeof toast === 'function') toast('⚠️ "' + key + '" için doğrulanmış GLB seti yok — prosedürel model korunuyor', 'info', 'sistem'); } catch (_) {}
      return;
    }
    this.cats[key] = !!on;
    if (this.am && this.am.manifest && this.decorEnabled) { try { this.decorateWorld(); } catch (_) {} }
  },
  /* Gemi model sistemi anahtarı (Ayarlar → 3D Modeller → "Eski Gemi Modellerini Kullan").
     true  → yeni GLB filo gövdeleri uygulanır; false → prosedürel modeller korunur. */
  setShipsEnabled(on) {
    const v = !!on;
    if (this.cats.ships === v) return;
    this.cats.ships = v;
    try { this.reapplyShips(); } catch (_) {}
  },
  setAnimQuality(v) { this.animQuality = (['low', 'medium', 'high'].indexOf(v) >= 0) ? v : 'high'; },
  setFarDetail(v) { this.farDetail = (['low', 'medium', 'high'].indexOf(v) >= 0) ? v : 'high'; this._applyDetailVis(); },
  _clearDecor() {
    if (this.am) { try { this.am.clearMixers(); } catch (_) {} }
    if (this.group) {
      scene.remove(this.group);
      this.group.traverse((o) => { if (o.isInstancedMesh && o.geometry) o.geometry.dispose(); });
    }
    this.group = null;
    this.islandItems.length = 0; this.harborGroups.length = 0;
    // DİKKAT: yalnız InstancedMesh'in KENDİ birleşik geometrisi serbest bırakılır.
    // Klon nesnelerin geometri/malzemesi AssetManager şablonuyla PAYLAŞILIR → dispose edilmez.
    for (const it of this._cullItems) { try { CULL.drop(it); } catch (_) {} }
    this._cullItems.length = 0;
    if (this.placements) this.placements.length = 0;
    this.built = false;
  },
  _applyShadowForTier(i) {
    if (!sunLight || !sunLight.shadow) return;
    const perf = SETTINGS.profile === 'performance' || SETTINGS.profile === 'integrated' || SETTINGS.quality === 'low';
    const want = perf ? 1024 : (i >= 3 ? 4096 : i >= 2 ? 2048 : 1024);
    try {
      if (sunLight.shadow.mapSize.x !== want) {
        sunLight.shadow.mapSize.set(want, want);
        if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
      }
    } catch (_) {}
  },
  _applyDetailVis() {
    const show = this.tierIdx >= 2;
    for (const it of this.islandItems) if (it.detail) it.detail.visible = show;
  },
  _pickVariant(role, seed) {
    const vs = this.am ? this.am.roleVariants(role) : [];
    if (!vs.length) return null;
    return vs[(seed >>> 0) % vs.length];
  },
  _setTierIdx(i) {
    this.tierIdx = clamp(i | 0, 0, 3);
    this.tier = ['low', 'medium', 'high', 'ultra'][this.tierIdx];
    this._applyDetailVis();
    this._applyShadowForTier(this.tierIdx);
  }
};

/* Ada + liman çevresini GLB modellerle süsler (var olan prosedürel sisteme EK).
   Model hazır değilse ilgili tür atlanır → oyun bozulmaz. */
GLB.decorateWorld = function () {
  if (this.group) this._clearDecor();          // eski dünyanın dekoru her koşulda temizlenir
  if (!this.am || !this.am.manifest || !this.decorEnabled) return;
  const group = new THREE.Group(); group.name = 'GLB_Decor';
  this.group = group; scene.add(group);
  try { scene.updateMatrixWorld(true); } catch (_) {}   // raycast/localToWorld için güncel matrisler
  this.placements = this.placements || []; this.placements.length = 0;
  const tierCounts = { low: 12, medium: 20, high: 34, ultra: 48 };   // ada başına daha fazla 3D (GLB) model
  const N = tierCounts[this.tier] || 14;
  const detailBuild = this.tierIdx >= 1;             // MEDIUM+ ince detay üretir (LOW: yalnız büyük objeler)

  for (const I of (this.cats.islands ? ISLANDS : [])) {
    const bio = I.biome || BIOMES[0];
    const veg = bio.veg || {};
    const terrain = I.terrainMesh || null;
    const shoreMax = I.shoreMax || I.R;
    const islGroupRef = I.islandGroup || null;
    // Yapı çakışması için: zeminden başka statik meshler (birleştirilmiş liman/depo/fener…)
    const obstacles = (islGroupRef && I.terrainMesh)
      ? islGroupRef.children.filter((c) => c.isMesh && !c.isInstancedMesh && c !== I.terrainMesh) : [];
    const hf0 = I.harborFrame || null;
    const irng = mulberry32(((I.seed * 2246822519) ^ 0x27d4eb2f) >>> 0);
    const mainT = {}, detT = {};
    const placed = [];                              // minimum aralık için yerel x,z
    let added = 0, guard = 0;
    while (added < N && guard < N * 12) {
      guard++;
      const ang = irng() * Math.PI * 2;
      const rf = 0.30 + irng() * 0.66;
      const sr = shoreR(I, ang);
      const r = sr * rf;
      const lx = Math.cos(ang) * r, lz = Math.sin(ang) * r;
      const h = islandH(I, lx, lz);
      if (!isFinite(h) || h < 0.7 || h > I.H * 0.90) continue;   // yalnız Kara, zirve dışı
      const hf = h / Math.max(I.H, 1);
      const zone = (r / Math.max(sr, 1e-3)) > 0.80 ? 'beach' : (hf > 0.55 ? 'highland' : 'inland');
      const role = this._pickRole(zone, veg, bio, irng, detailBuild);
      if (!role) continue;
      const cfg = this._placeCfg(role);
      if (cfg.detail && (!detailBuild || !this.cats.environment)) continue;
      // eğim (analitik) — çok dik yerde nesne havada kalmamalı
      const e = 1.5;
      const slope = (Math.abs(islandH(I, lx + e, lz) - h) + Math.abs(islandH(I, lx, lz + e) - h)) / e;
      if (slope > cfg.maxSlope) continue;
      // minimum aralık (çakışma engeli)
      let close = false;
      for (let k = 0; k < placed.length; k++) {
        const dx = placed[k].x - lx, dz = placed[k].z - lz;
        const md = Math.max(cfg.spacing, placed[k].s);
        if (dx * dx + dz * dz < md * md) { close = true; break; }
      }
      if (close) continue;
      // GERÇEK zemin: yukarıdan aşağı ışın (terrain mesh); yoksa analitik yükseklik
      const wx = I.x + lx, wz = I.z + lz;
      let gy = h, nrm = null;
      if (terrain) { const hit = this._rayGround(terrain, wx, wz, h + 90); if (hit) { gy = hit.y; nrm = hit.normal; } }
      if (!isFinite(gy) || gy < 0.6) continue;                     // su / deniz altı → yerleştirme
      // Liman yapılarından uzak dur (depo binası + iskele girişi) → bina içine ağaç düşmesin
      if (hf0) {
        const dwx = lx - hf0.whX, dwz = lz - hf0.whZ;
        if (dwx * dwx + dwz * dwz < 324) continue;                 // depo çevresi (~18 m, GLB liman yapıları için)
        const pbx = lx - hf0.ux * hf0.r0, pbz = lz - hf0.uz * hf0.r0;
        if (pbx * pbx + pbz * pbz < 144) continue;                 // iskele girişi (~12 m)
      }
      // Mevcut statik yapıyla (bina/iskele) çakışma: üstte bir mesh varsa yerleştirme
      if (obstacles.length) {
        let occ = null;
        for (const ob of obstacles) { occ = this._rayGround(ob, wx, wz, h + 90); if (occ) break; }
        if (occ && occ.y > gy + 0.8) continue;
      }
      if (nrm && cfg.upright && nrm.y < 0.55) continue;            // dik yamaçta dik nesne havada kalır
      let rotX = 0, rotZ = 0, rotY = irng() * 6.2832;
      if (cfg.align && nrm) {
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY));
        const eu = new THREE.Euler().setFromQuaternion(q, 'XYZ');
        rotX = eu.x; rotY = eu.y; rotZ = eu.z;
      }
      const sink = cfg.upright ? 0.18 : 0.10;
      const tr = { x: lx, y: gy - sink, z: lz, rotX, rotY, rotZ,
        scale: cfg.varMin + irng() * (cfg.varMax - cfg.varMin) };
      const isDetail = !!cfg.detail;
      const bag = isDetail ? detT : mainT;
      (bag[role] = bag[role] || []).push(tr);
      placed.push({ x: lx, z: lz, s: cfg.spacing });
      this.placements.push({ kind: 'island', role, islandId: I.seed, wx, wy: gy - sink, wz,
        groundY: gy, localR: r, shoreMax, lx, lz });
      added++;
    }

    const islGroup = new THREE.Group(); islGroup.position.set(I.x, 0, I.z);
    const mainG = new THREE.Group(), detG = new THREE.Group();
    islGroup.add(mainG, detG);
    this._buildRoleBucket(mainG, mainT, I.seed, false);
    this._buildRoleBucket(detG, detT, I.seed + 7, true);
    /* --- MAĞARA GİRİŞİ (kayalık/dağlık/volkanik/kızıl/buzul) — gerçek zemine oturur --- */
    if (this.cats.islands && (bio.id === 'rocky' || bio.id === 'mountain' || bio.id === 'volcanic' || bio.id === 'redrock' || bio.id === 'arctic')) {
      const caveKey = this._pickVariant('cave.entrance', (I.seed + 31) >>> 0);
      if (caveKey && this.am.template(caveKey)) {
        for (let t = 0; t < 24; t++) {
          const ang = irng() * 6.2832, rf = 0.50 + irng() * 0.30;
          const sr2 = shoreR(I, ang);
          const clx = Math.cos(ang) * sr2 * rf, clz = Math.sin(ang) * sr2 * rf;
          const ch = islandH(I, clx, clz);
          if (!isFinite(ch) || ch < 1.4 || ch > I.H * 0.80) continue;
          const e2 = 1.6;
          const cslope = (Math.abs(islandH(I, clx + e2, clz) - ch) + Math.abs(islandH(I, clx, clz + e2) - ch)) / e2;
          if (cslope > 1.8) continue;
          const cwx = I.x + clx, cwz = I.z + clz;
          let cgy = ch;
          if (terrain) { const hit = this._rayGround(terrain, cwx, cwz, ch + 90); if (hit) cgy = hit.y; }
          if (!isFinite(cgy) || cgy < 1.2) continue;
          if (obstacles.length) { let occ = null; for (const ob of obstacles) { occ = this._rayGround(ob, cwx, cwz, ch + 90); if (occ) break; } if (occ && occ.y > cgy + 0.8) continue; }
          if (hf0) { const dwx = clx - hf0.whX, dwz = clz - hf0.whZ; if (dwx * dwx + dwz * dwz < 324) continue; }
          const caveObj = this.am.instantiate(caveKey, { targetHeight: 5.5, rotationY: ang, x: clx, y: cgy - 0.5, z: clz });
          if (!caveObj) continue;
          mainG.add(caveObj);
          this.placements.push({ kind: 'island', role: 'cave.entrance', islandId: I.seed, wx: cwx,
            wy: cgy - 0.5, wz: cwz, groundY: cgy, localR: Math.hypot(clx, clz), shoreMax, lx: clx, lz: clz });
          break;
        }
      }
    }
    detG.visible = this.tierIdx >= 1;
    group.add(islGroup);
    try { CULL.add(islGroup, { cy: I.H * 0.4 + 3, r: shoreMax + 14, range: () => RENDER_DIST + I.R + 140, tag: 'glb-island' }); } catch (_) {}
    this._cullItems.push(islGroup);
    this.islandItems.push({ obj: islGroup, detail: detG, main: mainG, cx: I.x, cz: I.z });
  }

/* ---- LİMAN DEKORASYONU: gerçek iskele ayak izi + depo çevresi (yalnız liman adaları) ---- */
  // İskele üstü sabit slotlar (buildHarbor'un PROSEDÜREL varil sırası z=10..26 ile çakışmayacak
  // şekilde: giriş bölgesi z<7 ve iskele ucu platformu). z='end+N' → pierEndZ+N.
  const humanSlots = [
    { role: 'port.crate', x: -3.6, z: 2.2, ry: 0.4 },
    { role: 'port.barrel', x: 3.6, z: 2.2, ry: 1.1 },
    { role: 'prop.pot', x: -3.6, z: 5.2, ry: 2.0 },
    { role: 'port.crate', x: 3.6, z: 5.2, ry: 0.3 },
    { role: 'port.barrel', x: -5.0, z: 'end+1.6', ry: 0.7 },
    { role: 'port.crate', x: 5.0, z: 'end+1.6', ry: 1.4 },
    { role: 'port.chest', x: -5.0, z: 'end+6.2', ry: 0.2 },
    { role: 'port.barrel', x: 5.0, z: 'end+6.2', ry: 2.2 },
    { role: 'port.flag', x: 5.0, z: 'end-1.4', ry: 0.0 },
    // genişletme paketi — tezgâh/balık standı önce, sonra pazar (±; LOW'da da önemli olanlar gelir)
    { role: 'prop.workbench', x: -3.0, z: 6.6, ry: 0.6 },
    { role: 'prop.fishstand', x: 3.4, z: 7.4, ry: -0.6 },
    { role: 'market.goods', x: -6.0, z: 'end+8.2', ry: 0.5 },
    { role: 'market.goods', x: 6.0, z: 'end+8.2', ry: 2.3 },
    { role: 'market.cart', x: -3.2, z: 'end+8.2', ry: 1.0 }
  ];
  const maxHarbor = ({ low: 7, medium: 12, high: 15, ultra: 18 })[this.tier] || 12;

  for (const I of (this.cats.ports ? harborIslands : [])) {
    const frame = I.harborFrame, hg = I.harborGroup, islGroup = I.islandGroup;
    if (!frame || !hg) continue;
    try { hg.updateMatrixWorld(true); } catch (_) {}
    const deckTop = frame.deckY + 0.27;
    const hsub = new THREE.Group(); hsub.position.set(I.x, 0, I.z); group.add(hsub);
    const used = []; let count = 0;
    const placeHuman = (lxLocal, y, lzLocal, role, ry) => {
      const key = this._pickVariant(role, (I.seed + Math.round(Math.abs(lxLocal) * 13 + Math.abs(lzLocal) * 7)) >>> 0);
      if (!key) return false;
      const obj = this.am.instantiate(key, { targetHeight: this._HUMAN_H[role] || 1.0,
        rotationY: hg.rotation.y + (ry || 0), x: lxLocal, y, z: lzLocal });
      if (!obj) return false;
      hsub.add(obj); return true;
    };
    // 1) İskele üstü — ayak izi + gerçek güverte raycast doğrulaması
    for (const s of humanSlots) {
      if (count >= maxHarbor) break;
      const z = typeof s.z === 'string' ? frame.pierEndZ + parseFloat(s.z.slice(4)) : s.z;
      if (!this._inDeck(s.x, z, frame)) continue;
      const wp = hg.localToWorld(new THREE.Vector3(s.x, deckTop, z));
      let okDeck = true;
      if (islGroup) {
        const hit = this._rayGround(islGroup, wp.x, wp.z, deckTop + 6);
        okDeck = !!(hit && hit.y > frame.deckY - 0.15 && hit.y < frame.deckY + 0.80);
      }
      if (!okDeck) continue;
      let tooClose = false;
      for (const u of used) { const dx = wp.x - u.x, dz = wp.z - u.z; if (dx * dx + dz * dz < 1.0) { tooClose = true; break; } }
      if (tooClose) continue;
      if (!placeHuman(wp.x - I.x, deckTop, wp.z - I.z, s.role, s.ry)) continue;
      used.push({ x: wp.x, z: wp.z }); count++;
      this.placements.push({ kind: 'deck', role: s.role, islandId: I.seed, wx: wp.x, wy: deckTop,
        wz: wp.z, groundY: deckTop, localR: 0, shoreMax: Infinity, inDeck: true });
    }
    // 2) Depo çevresi — liman adasının KARASI üzerinde (gerçek zemin raycast)
    if (frame.whH > 0.6) {
      // Depo çevresi: YANLAR + ARKA (ön yüzde prosedürel kasa sırası var → çakışma olmaz)
      const ring = [[-9.6, 1.0, 'port.barrel', 0.3], [9.6, 1.0, 'port.crate', 1.1],
        [-9.6, -2.0, 'port.crate', 0.8], [9.6, -2.0, 'port.barrel', 2.0],
        [0, -7.8, 'prop.pot', 0.0], [-8.8, 6.4, 'port.chest', 1.6]];
      const ux = frame.ux, uz = frame.uz;
      for (const [ox, oz, role, ry] of ring) {
        if (count >= maxHarbor + 4) break;
        const ilx = ux * frame.inR + ox * uz + oz * ux;
        const ilz = uz * frame.inR - ox * ux + oz * uz;
        const h = islandH(I, ilx, ilz);
        if (!isFinite(h) || h < 0.6) continue;
        const e = 1.4;
        const slope = (Math.abs(islandH(I, ilx + e, ilz) - h) + Math.abs(islandH(I, ilx, ilz + e) - h)) / e;
        if (slope > 1.6) continue;
        const wx = I.x + ilx, wz = I.z + ilz;
        let gy = h;
        if (I.terrainMesh) { const hit = this._rayGround(I.terrainMesh, wx, wz, h + 60); if (hit) gy = hit.y; }
        if (!isFinite(gy) || gy < 0.6) continue;
        if (!placeHuman(ilx, gy, ilz, role, ry)) continue;
        count++;
        this.placements.push({ kind: 'land', role, islandId: I.seed, wx, wy: gy, wz, groundY: gy,
          localR: Math.hypot(ilx, ilz), shoreMax: (I.shoreMax || I.R), lx: ilx, lz: ilz });
      }
    }
    /* --- GENİŞLETME: konteyner / su kulesi / sanayi binası (gerçek kara, raycast) --- */
    if (this.cats.ports) {
      const ux = frame.ux, uz = frame.uz;
      const placeLandAt = (ox, oz, role, ry) => {
        const ilx = ux * frame.inR + ox * uz + oz * ux;
        const ilz = uz * frame.inR - ox * ux + oz * uz;
        const h = islandH(I, ilx, ilz);
        if (!isFinite(h) || h < 0.6) return false;
        const e = 1.4;
        const sl = (Math.abs(islandH(I, ilx + e, ilz) - h) + Math.abs(islandH(I, ilx, ilz + e) - h)) / e;
        if (sl > 1.8) return false;
        const wx = I.x + ilx, wz = I.z + ilz;
        let gy = h;
        if (I.terrainMesh) { const hit = this._rayGround(I.terrainMesh, wx, wz, h + 80); if (hit) gy = hit.y; }
        if (!isFinite(gy) || gy < 0.6) return false;
        const key = this._pickVariant(role, (I.seed + Math.round(Math.abs(ox) * 17 + Math.abs(oz) * 11)) >>> 0);
        if (!key || !this.am.template(key)) return false;
        const obj = this.am.instantiate(key, { targetHeight: this._HUMAN_H[role] || 1.5,
          rotationY: Math.atan2(ux, uz) + (ry || 0), x: ilx, y: gy, z: ilz });
        if (!obj) return false;
        hsub.add(obj); count++;
        this.placements.push({ kind: 'land', role, islandId: I.seed, wx, wy: gy, wz, groundY: gy,
          localR: Math.hypot(ilx, ilz), shoreMax: (I.shoreMax || I.R), lx: ilx, lz: ilz });
        return true;
      };
      placeLandAt(14, 0, 'port.container', 0.2);
      placeLandAt(14, 4, 'port.container', 1.4);
      placeLandAt(0, -12, 'port.container', 0.8);
      placeLandAt(-14, -5, 'port.industrial', 0.0);
      // Sanayi/liman binası: depo çevresinde BOŞ kara ara (ağaç/yapı üstüne koyma)
      const bkey = this._pickVariant('port.building', ((I.seed * 7 + 13) >>> 0));
      if (bkey && this.am.template(bkey)) {
        for (let k = 0; k < 16; k++) {
          const a2 = (k / 16) * 6.2832 + (I.seed % 97) * 0.017;
          const ox = Math.cos(a2) * 15, oz = Math.sin(a2) * 15;
          if (Math.abs(ox) < 9.5 && Math.abs(oz) < 6.5) continue;          // depo ayak izi
          // sabit konteyner/su kulesi noktalarıyla çakışma
          let nearFixed = false;
          for (const fx of [[14, 0], [14, 4], [0, -12], [-14, -5]]) {
            const ddx = ox - fx[0], ddz = oz - fx[1];
            if (ddx * ddx + ddz * ddz < 36) { nearFixed = true; break; }
          }
          if (nearFixed) continue;
          const ilx = ux * frame.inR + ox * uz + oz * ux;
          const ilz = uz * frame.inR - ox * ux + oz * uz;
          const lr = Math.hypot(ilx, ilz);
          const pbx = ilx - ux * frame.r0, pbz = ilz - uz * frame.r0;
          if (pbx * pbx + pbz * pbz < 144) continue;                       // iskele çevresi
          if (lr > (I.shoreMax || I.R) * 0.95) continue;
          const h = islandH(I, ilx, ilz);
          if (!isFinite(h) || h < 1.0) continue;
          const e = 1.5;
          const sl = (Math.abs(islandH(I, ilx + e, ilz) - h) + Math.abs(islandH(I, ilx, ilz + e) - h)) / e;
          if (sl > 1.3) continue;
          const wx = I.x + ilx, wz = I.z + ilz;
          let gy = h;
          if (islGroup) {
            const hit = this._rayGround(islGroup, wx, wz, h + 140);
            if (!hit) continue;
            if (hit.object !== I.terrainMesh && hit.y > h + 1.0) continue; // ağaç/yapı → atla
            gy = hit.y;
          }
          if (!isFinite(gy) || gy < 1.0) continue;
          const obj = this.am.instantiate(bkey, { targetHeight: 8.0, rotationY: Math.atan2(ux, uz), x: ilx, y: gy, z: ilz });
          if (!obj) continue;
          hsub.add(obj); count++;
          this.placements.push({ kind: 'land', role: 'port.building', islandId: I.seed, wx, wy: gy, wz,
            groundY: gy, localR: lr, shoreMax: (I.shoreMax || I.R), lx: ilx, lz: ilz });
          break;
        }
      }
    }
    /* --- GENİŞLETME: animasyonlu NPC (güverte, AnimationMixer) --- */
    if (this.cats.npc) {
      for (const spot of [[0.9, 12.5], [-0.9, 24]]) {
        const nx = spot[0], nz = spot[1];
        if (!this._inDeck(nx, nz, frame)) continue;
        const wp = hg.localToWorld(new THREE.Vector3(nx, deckTop, nz));
        let ok = true;
        if (islGroup) { const hit = this._rayGround(islGroup, wp.x, wp.z, deckTop + 6); ok = !!(hit && hit.y > frame.deckY - 0.15 && hit.y < frame.deckY + 0.8); }
        if (!ok) continue;
        let tooClose = false;
        for (const u of used) { const dx = wp.x - u.x, dz = wp.z - u.z; if (dx * dx + dz * dz < 1.44) { tooClose = true; break; } }
        if (tooClose) continue;
        const key = this._pickVariant('npc.idle', (I.seed + Math.round(nz)) >>> 0);
        if (!key || !this.am.template(key)) continue;
        const obj = this.am.instantiate(key, { targetHeight: 1.8, rotationY: hg.rotation.y + 2.6,
          x: wp.x - I.x, y: deckTop, z: wp.z - I.z, animate: true });
        if (!obj) continue;
        hsub.add(obj); used.push({ x: wp.x, z: wp.z }); count++;
        this.placements.push({ kind: 'deck', role: 'npc.idle', islandId: I.seed, wx: wp.x, wy: deckTop,
          wz: wp.z, groundY: deckTop, localR: 0, shoreMax: Infinity, inDeck: true });
      }
    }
    try { CULL.add(hsub, { cy: 4, r: (I.shoreMax || I.R) + 40, range: () => RENDER_DIST + 160, tag: 'glb-harbor' }); } catch (_) {}
    this._cullItems.push(hsub);
    this.harborGroups.push(hsub);
  }
  this.built = true;
};

/* ---- YERLEŞİM YARDIMCILARI ---- */
GLB._rc = new THREE.Raycaster();
/* Yukarıdan aşağı ışın → gerçek yüzey yüksekliği + normali. Nesne yoksa null. */
GLB._rayGround = function (obj, wx, wz, fromY) {
  if (!obj) return null;
  try { obj.updateWorldMatrix(true, true); } catch (_) {}
  this._rc.ray.origin.set(wx, fromY, wz);
  this._rc.ray.direction.set(0, -1, 0);
  this._rc.near = 0; this._rc.far = Math.abs(fromY) + 500;
  let hits; try { hits = this._rc.intersectObject(obj, true); } catch (_) { return null; }
  for (const h of hits) {
    if (!h.point) continue;
    const n = new THREE.Vector3(0, 1, 0);
    if (h.face && h.face.normal) n.copy(h.face.normal).transformDirection(h.object.matrixWorld).normalize();
    return { y: h.point.y, normal: n, object: h.object };
  }
  return null;
};
/* İskele güverte ayak izi (buildHarbor geometrisiyle birebir). */
GLB._inDeck = function (x, z, f) {
  if (!f) return false;
  const seg = Math.abs(x) <= 4.4 && z >= -6.4 && z <= f.pierEndZ + 2.4;
  const plat = Math.abs(x) <= 6.2 && z >= f.pierEndZ - 3.3 && z <= f.pierEndZ + 9.2;
  return seg || plat;
};
/* Rol başına yerleşim parametreleri: aralık (m), dik duruş, yüzeye hizalama, izin verilen eğim. */
GLB._CFG = {
  'veg.palm': { spacing: 3.6, upright: true, align: false, maxSlope: 1.1, detail: false, varMin: 0.85, varMax: 1.25 },
  'veg.tree': { spacing: 3.4, upright: true, align: false, maxSlope: 1.1, detail: false, varMin: 0.85, varMax: 1.20 },
  'veg.pine': { spacing: 3.4, upright: true, align: false, maxSlope: 1.1, detail: false, varMin: 0.85, varMax: 1.25 },
  'veg.cactus': { spacing: 2.2, upright: true, align: false, maxSlope: 1.0, detail: false, varMin: 0.80, varMax: 1.20 },
  'veg.log': { spacing: 2.0, upright: true, align: false, maxSlope: 1.6, detail: false, varMin: 0.80, varMax: 1.20 },
  'veg.bush': { spacing: 2.2, upright: true, align: false, maxSlope: 1.4, detail: true, varMin: 0.80, varMax: 1.30 },
  'veg.grass': { spacing: 1.4, upright: true, align: false, maxSlope: 1.8, detail: true, varMin: 0.80, varMax: 1.30 },
  'veg.flower': { spacing: 1.3, upright: true, align: false, maxSlope: 1.8, detail: true, varMin: 0.85, varMax: 1.25 },
  'rock.beach': { spacing: 2.0, upright: false, align: true, maxSlope: 2.0, detail: false, varMin: 0.70, varMax: 1.30 },
  'rock.small': { spacing: 1.6, upright: false, align: true, maxSlope: 2.2, detail: true, varMin: 0.70, varMax: 1.30 },
  'rock.cluster': { spacing: 2.6, upright: false, align: true, maxSlope: 2.2, detail: false, varMin: 0.80, varMax: 1.30 },
  'rock.large': { spacing: 3.2, upright: false, align: true, maxSlope: 2.4, detail: false, varMin: 0.80, varMax: 1.25 },
  'rock.tall': { spacing: 3.2, upright: false, align: true, maxSlope: 2.4, detail: false, varMin: 0.80, varMax: 1.20 }
};
GLB._HUMAN_H = { 'port.barrel': 1.15, 'port.crate': 1.0, 'port.chest': 0.75, 'port.bottle': 0.5,
  'prop.pot': 0.75, 'prop.sign': 1.3, 'port.flag': 2.4,
  // genişletme paketi
  'market.goods': 1.5, 'market.cart': 1.2, 'prop.workbench': 1.05, 'prop.fishstand': 1.5,
  'port.container': 2.6, 'port.industrial': 9.0, 'port.building': 8.0, 'npc.idle': 1.8, 'npc.walk': 1.8 };
GLB._placeCfg = function (role) {
  return this._CFG[role] || { spacing: 2.0, upright: true, align: false, maxSlope: 1.4, detail: false, varMin: 0.8, varMax: 1.2 };
};
/* Bölge + biyoma göre yalnız YÜKLÜ rolleri seçer (model yoksa o rol atlanır). */
GLB._pickRole = function (zone, veg, bio, rng, detailBuild) {
  const picks = [];
  const has = (r) => this.am && this.am.roleVariants(r).some((k) => this.am.template(k));
  if (zone === 'beach') {
    if (has('rock.beach')) picks.push('rock.beach');
    if ((veg.palm || 0) > 0.5 && has('veg.palm')) picks.push('veg.palm');
    if (has('veg.log')) picks.push('veg.log');
    if (detailBuild && has('veg.grass')) picks.push('veg.grass');
  } else if (zone === 'highland') {
    if (has('rock.large')) picks.push('rock.large');
    if (has('rock.tall')) picks.push('rock.tall');
    if (has('rock.small')) picks.push('rock.small');
    if (detailBuild && has('veg.bush')) picks.push('veg.bush');
    if ((bio.id === 'redrock' || bio.id === 'volcanic') && has('veg.cactus')) picks.push('veg.cactus');
  } else {
    if ((veg.palm || 0) > 0.35 && has('veg.palm')) picks.push('veg.palm');
    if ((veg.pine || 0) > 0.35 && has('veg.pine')) picks.push('veg.pine');
    if ((veg.broad || 0) > 0.35 && has('veg.tree')) picks.push('veg.tree');
    if (((veg.shrub || 0) > 0.25 || (veg.fern || 0) > 0.30) && has('veg.bush')) picks.push('veg.bush');
    if (detailBuild && (veg.grass || 0) > 0.4 && has('veg.grass')) picks.push('veg.grass');
    if (detailBuild && has('veg.flower')) picks.push('veg.flower');
    if (has('rock.small')) picks.push('rock.small');
  }
  if (!picks.length) { if (has('veg.tree')) picks.push('veg.tree'); else if (has('rock.cluster')) picks.push('rock.cluster'); }
  if (!picks.length) return null;
  return picks[(rng() * picks.length) | 0];
};

/* Kare başına: mesafe LOD + otomatik performans yönetimi (yalnız AUTO modda). */
GLB.update = function (dt) {
  if (!this.built || !this.group || !(dt > 0)) return;
  // Animasyonlu GLB nesneler (NPC): kaliteye göre kare hızında güncellenir.
  if (this.am && this.am._mixers && this.am._mixers.length) {
    this._animAcc += dt;
    const hz = this.animQuality === 'low' ? 12 : this.animQuality === 'medium' ? 24 : 60;
    if (this._animAcc >= 1 / hz) { this.am.updateMixers(this._animAcc); this._animAcc = 0; }
  }
  const cp = camera.position;
  const farNear = this.farDetail === 'low' ? 360 : this.farDetail === 'high' ? 1000 : 620;
  const farHigh = this.farDetail === 'low' ? 520 : this.farDetail === 'high' ? 1400 : 950;
  for (const it of this.islandItems) {
    if (!it.obj || !it.obj.visible || !it.detail) continue;
    const dx = cp.x - it.cx, dz = cp.z - it.cz;
    const d = Math.sqrt(dx * dx + dz * dz);
    const show = this.tierIdx >= 1 && d < (this.tierIdx >= 2 ? farHigh : farNear);
    if (it.detail.visible !== show) it.detail.visible = show;
  }
  if (this.qualityMode !== 'auto') return;
  this._warm += dt;
  if (this._warm < 4) return;                       // açılış karışıklığını sayma
  this._n++; this._t += dt;
  if (this._t < 1.5) return;
  const fps = this._n / this._t; this._n = 0; this._t = 0;
  this._cooldown = Math.max(0, this._cooldown - 1.5);
  let calls = 0, tris = 0;
  try { const r = renderer.info.render || {}; calls = r.calls || 0; tris = r.triangles || 0; } catch (_) {}
  if (fps < 45) { this._lowT += 1.5; this._highT = 0; }
  else if (fps > 57 && calls < 900 && tris < 2.2e6) { this._highT += 1.5; this._lowT = 0; }
  else { this._highT = Math.max(0, this._highT - 0.75); this._lowT = Math.max(0, this._lowT - 0.75); }
  // Histerezis + bekleme: sürekli kalite değişimi (titreme) engellenir.
  if (this._lowT >= 3 && this._cooldown <= 0 && this.tierIdx > 0) {
    this._setTierIdx(this.tierIdx - 1); this._cooldown = 9; this._lowT = 0;
  } else if (this._highT >= 9 && this._cooldown <= 0 && this.tierIdx < 3) {
    this._setTierIdx(this.tierIdx + 1); this._cooldown = 14; this._highT = 0;
  }
};

/* ===== GEMİ GLB GÖVDE SİSTEMİ =====
   Görsel model fizik gövdesinden BAĞIMSIZDIR: GLB yalnız statik gövde/üst yapıyı taşır.
   Yelken/bayrak/radar/pervane/yükseltmeler prosedürel kalır → animasyon + upgrade korunur.
   GLB hazır değilse prosedürel model aynen görünür (güvenli fallback). */
GLB._hullState = new WeakMap();
GLB._shipKey = function (idx) {
  if (!this.am || !this.am.manifest) return null;
  const rid = 'ship.model.' + idx;
  const role = this.am.getRole(rid);
  if (role) return this.am.roleLodKey(rid, this.tier) || (role.variants && role.variants[0]) || null;
  const k = 'ship.glb.' + idx;
  return this.am.getModel(k) ? k : null;
};
GLB.applyHull = function (m, idx) {
  if (!m || !m.group || !this.am || !this.am.manifest) return;
  if (!this.cats.ships) { this.removeHull(m); return; }
  const key = this._shipKey(idx);
  if (!key || !this.am.template(key)) return;      // yüklenmedi → prosedürel fallback
  const role = this.am.getRole('ship.model.' + idx);
  const tpl = this.am.template(key);
  if (role && role.meta && role.meta.ext) { this._applyExternal(m, idx, key, tpl); return; }
  const st0 = this._hullState.get(m);
  if (st0 && st0.applied && st0.glb && st0.glb.parent === m.group) return;
  // Dinamik kökler (yelken/bayrak/prop/radar/yükseltme) GİZLENMEZ; geri kalan statik gövde gizlenir.
  const dyn = new Set();
  const mark = (o) => { if (o && o.traverse) o.traverse((c) => dyn.add(c)); };
  for (const arr of [m.sails, m.flags, m.props, m.baseProps]) if (arr) for (const o of arr) mark(o);
  mark(m.radar); mark(m.upgG); mark(m.spot);
  const hidden = [];
  m.group.traverse((o) => {
    if (!o.isMesh || dyn.has(o)) return;
    if (o.visible) { o.visible = false; hidden.push(o); }
  });
  const glb = this.am.instantiate(key, { raw: true });
  if (!glb) { for (const o of hidden) o.visible = true; return; }
  glb.name = 'GLB_HULL';
  glb.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  m.group.add(glb);
  const origDetail = m.gfxDetail;
  const glbDetail = glb.getObjectByName('Denizcilik detayları');
  if (glbDetail) { glbDetail.visible = (SETTINGS.modelDetail !== false); m.gfxDetail = glbDetail; }
  else if (origDetail) origDetail.visible = (SETTINGS.modelDetail !== false);
  this._hullState.set(m, { applied: true, glb, hidden, origDetail: origDetail || null });
};
GLB.removeHull = function (m) {
  const st = m ? this._hullState.get(m) : null;
  if (!st) return;
  if (st.hidden) for (const o of st.hidden) o.visible = true;
  if (st.glb && st.glb.parent) st.glb.parent.remove(st.glb);
  if (st.origDetail) { m.gfxDetail = st.origDetail; st.origDetail.visible = (SETTINGS.modelDetail !== false); }
  m.__extVisual = false;
  if (m.group) m.group.__glbDyn = null;
  this._hullState.set(m, {});
  if (this._extState) this._extState.set(m, {});
};
/* ===== DIŞ KAYNAK GLB: ölçek/yön/su hattı normalizasyonu =====
   En uzun yatay eksen → tekne boyu; dar uç (pruva) +Z'ye çevrilir (merkezî normalizasyon).
   Pivot: yatay merkez; su hattı: gövdenin %22'si batık. Fizik verisi (L/B/dY) DEĞİŞMEZ. */
GLB._extState = new WeakMap();
GLB._extNorm = function (tpl) {
  if (!tpl) return { yaw: 0, lengthExtent: 1, minY: 0, sizeY: 1, cx: 0, cz: 0 };
  if (tpl.__norm) return tpl.__norm;
  const size = tpl.size, center = tpl.center;
  const longX = size.x >= size.z;
  const halfLen = (longX ? size.x : size.z) / 2 || 1;
  let sumPos = 0, nPos = 0, sumNeg = 0, nNeg = 0;
  try {
    tpl.group.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    tpl.group.traverse((o) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position, mw = o.matrixWorld;
      const step = Math.max(1, Math.floor(p.count / 400));
      for (let i = 0; i < p.count; i += step) {
        v.fromBufferAttribute(p, i).applyMatrix4(mw);
        const lc = longX ? (v.x - center.x) : (v.z - center.z);
        const w = longX ? Math.abs(v.z - center.z) : Math.abs(v.x - center.x);
        if (lc > halfLen * 0.35) { sumPos += w; nPos++; }
        else if (lc < -halfLen * 0.35) { sumNeg += w; nNeg++; }
      }
    });
  } catch (_) {}
  const wPos = nPos ? sumPos / nPos : 1, wNeg = nNeg ? sumNeg / nNeg : 1;
  let yaw;
  if (longX) yaw = (wPos <= wNeg) ? -Math.PI / 2 : Math.PI / 2;   // dar uç +X'te → +Z
  else yaw = (wPos <= wNeg) ? 0 : Math.PI;                          // dar uç +Z'de → +Z
  const lengthExtent = Math.max(size.x, size.z) || 1;
  tpl.__norm = { yaw, longX, lengthExtent, sizeX: size.x || 1, sizeZ: size.z || 1,
    minY: tpl.box.min.y, sizeY: size.y || 1, cx: center.x, cz: center.z };
  return tpl.__norm;
};
GLB._applyExternal = function (m, idx, key, tpl) {
  if (!m || !m.group || !tpl) return;
  if (!this.cats.ships) { this.removeHull(m); return; }
  const st0 = this._extState.get(m);
  if (st0 && st0.applied && st0.glb && st0.glb.parent === m.group) return;
  const role = this.am.getRole('ship.model.' + idx);
  /* meta.unit: model OYUN ÖLÇEĞİNDE export edilmiş (1 birim = 1 m, pruva +Z,
     pivot su hattı merkezli) → ölçek/yön/su hattı normalizasyonu YAPILMAZ. */
  const unit = !!(role && role.meta && role.meta.unit);
  const norm = unit ? null : this._extNorm(tpl);
  // Hem boy (L) hem genişlik (B) hedefine oturt (plan düzleminde hafif ölçek farkı olabilir).
  const L = m.L || 12, B = m.B || 5;
  let sx = 1, sy = 1, sz = 1, yaw = 0;
  if (!unit) {
    if (norm.longX) { sx = L / norm.sizeX; sz = B / norm.sizeZ; }
    else { sx = B / norm.sizeX; sz = L / norm.sizeZ; }
    sy = (sx + sz) / 2;
    yaw = norm.yaw;
  }
  const holder = new THREE.Group();
  const clone = tpl.group.clone(true);
  if (!unit) {
    clone.position.x -= norm.cx; clone.position.z -= norm.cz;
    clone.position.y = -norm.minY - 0.22 * norm.sizeY;
  }
  holder.add(clone);
  holder.rotation.y = yaw;
  holder.scale.set(sx, sy, sz);
  holder.name = 'GLB_HULL';
  holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // Tüm prosedürel görsel meshleri gizle (upgrade parçaları ve ışıklar hariç)
  const dyn = new Set();
  const mark = (o) => { if (o && o.traverse) o.traverse((c) => dyn.add(c)); };
  mark(m.upgG); mark(m.spot);
  const hidden = [];
  m.group.traverse((o) => { if (!o.isMesh || dyn.has(o)) return; if (o.visible) { o.visible = false; hidden.push(o); } });
  m.group.add(holder);
  const origDetail = m.gfxDetail;
  m.gfxDetail = null;                       // dış modelde ayrı detay grubu yok
  m.__extVisual = true;
  m.group.__glbDyn = null;                  // dinamik parça önbelleği tazelenecek
  const st = { applied: true, glb: holder, hidden, origDetail: origDetail || null, ext: true };
  this._extState.set(m, st);
  this._hullState.set(m, st);
};
GLB.loadShip = function (idx, cb) {
  const done = () => { try { this.applyHull(getModel(idx | 0), idx | 0); } catch (_) {} if (cb) { try { cb(); } catch (_) {} } };
  if (!this.am || !this.am.manifest) { done(); return; }
  const key = this._shipKey(idx);
  if (!key) { done(); return; }
  if (this.am.template(key)) { done(); return; }
  Promise.resolve(this.am.loadKey(key)).then(done, done);
};
GLB.reapplyShips = function () {
  const dog = (m, idx) => { try { if (this.cats.ships) this.applyHull(m, idx); else this.removeHull(m); } catch (_) {} };
  try { if (typeof ship !== 'undefined' && ship && ship.model) dog(ship.model, ship.idx); } catch (_) {}
  try { if (typeof workers !== 'undefined') for (const w of workers) if (w.model) dog(w.model, w.shipIdx | 0); } catch (_) {}
};
GLB.getShipModel = function (idx) { try { return getModel(idx | 0); } catch (_) { return null; } };
GLB.loadAllShips = async function () {
  const n = (typeof builders !== 'undefined') ? builders.length : 23; const out = [];
  for (let i = 0; i < n; i++) {
    await new Promise((res) => this.loadShip(i, res));
    out.push({ i, ready: !!(this.am && this.am.template(this._shipKey(i))) });
  }
  return out;
};

/* ===== GLB DİNAMİK PARÇA ANİMASYONU =====
   Filoyu üreten `tools/fleet-forge.js`, hareket eden parçaları statik gövdeye
   karıştırmaz; her biri kendi pivotlu düğümünde export edilir:
     DYN_SAIL_*    yelkenler (seren/pivot üst kenar)  → rüzgâr/hızla salınım
     DYN_FLAG_*    bayraklar (direk tepesi pivot)     → dalgalanma
     DYN_WHEEL     dümen çarkı (göbek pivot)          → dümen açısıyla döner
     DYN_RUDDER*   dümen (hücum kenarı pivot)         → dümen açısıyla Y döner
     DYN_PADDLE_*  yan çark (göbek pivot)             → hıza göre X döner
     DYN_PROP_*    pervane (göbek pivot)              → hıza göre Z döner
   Düğümler model başına BİR kez toplanır (kök nesnede önbellek) → kare başına traverse yok. */
GLB._collectDyn = function (root) {
  let d = root.__glbDyn;
  if (d) return d;
  d = { sails: [], flags: [], wheels: [], rudders: [], paddles: [], props: [] };
  root.traverse((o) => {
    const n = o.name || '';
    if (n.indexOf('DYN_') !== 0) return;
    if (n.indexOf('DYN_SAIL') === 0) d.sails.push(o);
    else if (n.indexOf('DYN_FLAG') === 0) d.flags.push(o);
    else if (n === 'DYN_WHEEL') d.wheels.push(o);
    else if (n.indexOf('DYN_RUDDER') === 0) d.rudders.push(o);
    else if (n.indexOf('DYN_PADDLE') === 0) d.paddles.push(o);
    else if (n.indexOf('DYN_PROP') === 0) d.props.push(o);
  });
  for (let i = 0; i < d.sails.length; i++) {
    const u = d.sails[i].userData;
    u.dynPhY = (i * 1.73) % 6.283185307;   // salınım fazları (dt ile biriktirilir)
    u.dynPhX = (i * 2.61) % 6.283185307;
  }
  for (let i = 0; i < d.flags.length; i++) d.flags[i].userData.dynPhY = (i * 2.31) % 6.283185307;
  for (const p of d.paddles) p.userData.dynSpin = 0;
  for (const p of d.props) p.userData.dynSpin = 0;
  root.__glbDyn = d;
  return d;
};
/* Model nesnesi (m) veya doğrudan bir grup (MP/eş gemi klonu) verilebilir. */
GLB.animateParts = function (m, dt, opt) {
  const root = (m && m.isObject3D) ? m : (m && m.group);
  if (!root || !(dt > 0)) return;
  const d = this._collectDyn(root);
  if (!d.sails.length && !d.flags.length && !d.wheels.length && !d.rudders.length
    && !d.paddles.length && !d.props.length) return;
  opt = opt || {};
  const v = +opt.v || 0, spd = Math.abs(v);
  const rud = clamp(+opt.rud || 0, -1, 1);
  const wind = (typeof cur !== 'undefined' && cur && typeof cur.wind === 'number') ? cur.wind : 4;
  const TAU = 6.283185307;
  /* Yelkenler: rüzgâr + hız → gözle görülür ama abartısız salınım.
     Fazlar `dt` ile BİRİKTİRİLİR (T×frekans DEĞİL): rüzgâr/hız değiştiğinde
     faz sıçramaz → yelken titremez, akıcı salınır. */
  if (d.sails.length) {
    const amp = 0.018 + Math.min(0.05, spd * 0.004) + Math.min(0.03, wind * 0.004);
    const stepY = dt * (0.85 + wind * 0.05);
    const stepX = dt * (1.6 + spd * 0.08);
    for (const s of d.sails) {
      const u = s.userData;
      u.dynPhY = ((u.dynPhY || 0) + stepY) % TAU;
      u.dynPhX = ((u.dynPhX || 0) + stepX) % TAU;
      s.rotation.y = Math.sin(u.dynPhY) * amp;
      s.rotation.x = Math.sin(u.dynPhX) * amp * 0.45;
    }
  }
  // Bayraklar: rüzgârla dalgalanma (faz yine dt ile biriktirilir)
  if (d.flags.length) {
    const amp = 0.10 + Math.min(0.16, wind * 0.02);
    const step = dt * (2.1 + wind * 0.11);
    for (const f of d.flags) {
      const u = f.userData;
      u.dynPhY = ((u.dynPhY || 0) + step) % TAU;
      f.rotation.y = Math.sin(u.dynPhY) * amp;
    }
  }
  // Dümen çarkı + dümen: dümen açısıyla orantılı
  if (d.wheels.length) for (const w of d.wheels) w.rotation.z = -rud * 1.3;
  if (d.rudders.length) for (const r of d.rudders) r.rotation.y = -rud * 0.5;
  // Yan çarklar (buharlı vapur): tekne hızıyla döner (geri viteste ters)
  if (d.paddles.length) {
    const w = dt * (0.55 + spd * 0.55) * (v >= 0 ? 1 : -1);
    for (const p of d.paddles) { p.userData.dynSpin = (p.userData.dynSpin || 0) + w; p.rotation.x = p.userData.dynSpin; }
  }
  // Pervaneler: hızla artan devir
  if (d.props.length) {
    const w = dt * (3 + spd * 2.2) * (v >= 0 ? 1 : -1);
    for (const p of d.props) { p.userData.dynSpin = (p.userData.dynSpin || 0) + w; p.rotation.z = p.userData.dynSpin; }
  }
};

/* Eski model moduna geçilince GLB filo şablonlarını bellekten bırakır (dispose).
   Yeni moda dönülürse modeller talep üzerine yeniden yüklenir (AssetManager cache).
   Sahnedeki klonlar geometri/malzemeyi paylaştığından dispose ÖNCESİ tüm gemi
   gövdeleri kaldırılmış olmalıdır (ShipModels.setMode → syncLive → removeHull). */
GLB.freeShipAssets = function () {
  if (!this.am) return 0;
  let n = 0;
  try {
    for (let i = 0; i < 32; i++) {
      const k = 'fleet.ship.' + String(i).padStart(2, '0');
      if (this.am.template(k)) { this.am.dispose(k); n++; }
    }
  } catch (_) {}
  this._extState = new WeakMap();
  this._hullState = new WeakMap();
  return n;
};

/* Performans/tanılama: renderer sayaçları. */
GLB.getPerf = function () {
  try {
    const i = renderer.info;
    return { calls: i.render.calls || 0, triangles: i.render.triangles || 0,
      geometries: i.memory.geometries || 0, textures: i.memory.textures || 0,
      mixers: (this.am && this.am._mixers) ? this.am._mixers.length : 0 };
  } catch (_) { return null; }
};

/* Rol kabını (role → transform listesi) InstancedMesh'lere indirir (draw call ↓). */
GLB._buildRoleBucket = function (target, bag, seed, isDetail) {
  if (!this.am) return;
  for (const role of Object.keys(bag)) {
    const list = bag[role];
    if (!list || !list.length) continue;
    const key = this._pickVariant(role, (seed + role.length) >>> 0);
    if (!key) continue;
    const tpl = this.am.template(key);
    if (!tpl) continue;
    const targetH = this._ROLE_H[role] || 1.5;
    const baseScale = targetH / Math.max(tpl.size.y, 0.001);
    let meshes = [];
    try {
      meshes = this.am.buildInstances(key, list, { scale: baseScale, castShadow: !isDetail, receiveShadow: false });
    } catch (_) { meshes = []; }
    for (const m of meshes) target.add(m);
  }
};

/* Mevcut grafik profiline göre başlangıç tier'ı; sonra AUTO yönetir. */
GLB.tierIdx = SETTINGS.quality === 'low' ? 0 : SETTINGS.quality === 'mid' ? 1
  : (SETTINGS.profile === 'ultra' ? 3 : 2);
GLB.tier = ['low', 'medium', 'high', 'ultra'][GLB.tierIdx];
window.__glb = GLB;                 // programatik test/tanılama kancası
/* Tanılama: bir dünyayı programatik kurup GLB dekorasyonunu doğrular (yalnız test). */
window.__glbBuildWorld = (seed) => {
  try { generateWorld((seed >>> 0) || 20240607); } catch (e) { return { error: e.message }; }
  try { if (GLB && !GLB.built) GLB.decorateWorld(); } catch (e) { return { error: 'decor:' + e.message }; }
  return { islands: ISLANDS.length, harbors: harborIslands.length,
    decorItems: GLB ? GLB.islandItems.length : 0, harborGroups: GLB ? GLB.harborGroups.length : 0,
    built: !!(GLB && GLB.built) };
};
/* Yerleşim doğrulama: denizde / havada / ada dışında / çakışan dekorasyon var mı? */
window.__glbValidatePlacement = () => {
  const P = (window.__glb && window.__glb.placements) || [];
  const res = { total: P.length, sea: 0, floating: 0, outsideIsland: 0, overlaps: 0,
    harborOutside: 0, buildingOverlap: 0, pierOverlap: 0, byKind: {} };
  const byI = new Map();
  for (const p of P) {
    res.byKind[p.kind] = (res.byKind[p.kind] || 0) + 1;
    if (p.kind === 'island' || p.kind === 'land') {
      if (!(p.groundY > 0.3) || !(p.wy > 0.3)) res.sea++;
      if (p.localR > (p.shoreMax || 1e9) * 1.02) res.outsideIsland++;
      const I = ISLANDS.find((x) => x.seed === p.islandId);
      if (I && I.harborFrame && typeof p.lx === 'number') {
        const f = I.harborFrame;
        const ddx = p.lx - f.whX, ddz = p.lz - f.whZ;
        // depo binası yerel ayak izi (15 × 10) kutusu
        const ox = ddx * f.uz - ddz * f.ux, oz = ddx * f.ux + ddz * f.uz;
        if (Math.abs(ox) < 7.5 && Math.abs(oz) < 5) res.buildingOverlap++;
        const pdx = p.lx - f.ux * f.r0, pdz = p.lz - f.uz * f.r0;
        if (pdx * pdx + pdz * pdz < 64) res.pierOverlap++;
      }
    } else if (p.kind === 'deck') {
      if (!p.inDeck) res.harborOutside++;
      const I = ISLANDS.find((x) => x.seed === p.islandId);
      if (I && I.harborFrame) {
        const dc = Math.hypot(p.wx - I.x, p.wz - I.z);   // iskele, liman adasının halkasında olmalı
        if (dc < I.harborFrame.r0 * 0.4 || dc > I.harborFrame.dockR + 50) res.harborOutside++;
      }
    }
    if (Math.abs(p.wy - p.groundY) > 0.5) res.floating++;
    if (!byI.has(p.islandId)) byI.set(p.islandId, []);
    byI.get(p.islandId).push(p);
  }
  for (const arr of byI.values()) {
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const dx = arr[i].wx - arr[j].wx, dz = arr[i].wz - arr[j].wz;
      if (dx * dx + dz * dz < 0.64) res.overlaps++;
    }
  }
  return res;
};
/* Gemi GLB tanılama kancaları (test/rapor). */
window.__glbSelectShip = (i) => {
  try { owned.add(i | 0); selectShip(i | 0); try { applyUpgrades(); } catch (_) {} return true; }
  catch (e) { return 'ERR:' + e.message; }
};
function _countVisible(root) {
  let glbVisible = 0, glbMeshes = 0, procVisible = 0, procMeshes = 0, glbTris = 0, procTris = 0;
  const inGlb = (o) => { let p = o; while (p && p !== root) { if (p.name === 'GLB_HULL') return true; p = p.parent; } return false; };
  const isVis = (o) => { let v = o; while (v && v !== root) { if (v.visible === false) return false; v = v.parent; } return o.visible !== false; };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry; const tris = g ? (g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) / 3 : 0;
    if (inGlb(o)) { glbMeshes++; if (isVis(o)) { glbVisible++; glbTris += tris; } }
    else { procMeshes++; if (isVis(o)) { procVisible++; procTris += tris; } }
  });
  return { glbMeshes, glbVisible, procMeshes, procVisible, glbTris: Math.round(glbTris), procTris: Math.round(procTris) };
}
window.__glbShipScene = () => {
  const m = ship && ship.model; if (!m || !m.group) return { error: 'ship.model yok' };
  const g = m.group;
  const st = GLB._hullState.get(m) || {};
  const c = _countVisible(g);
  let bb = null, minY = null;
  try { const b = visibleBox(g); bb = b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)); minY = +b.min.y.toFixed(2); } catch (_) {}
  return { idx: ship.idx, name: m.name, extVisual: !!m.__extVisual, applied: !!st.applied,
    hasGlbChild: !!g.getObjectByName('GLB_HULL'), glbKey: GLB._shipKey(ship.idx),
    templateLoaded: !!(GLB.am && GLB.am.template(GLB._shipKey(ship.idx))),
    groupVisible: g.visible, groupPos: [+g.position.x.toFixed(2), +g.position.y.toFixed(2), +g.position.z.toFixed(2)],
    groupScale: [+g.scale.x.toFixed(2), +g.scale.y.toFixed(2), +g.scale.z.toFixed(2)],
    visibleBBox: bb, visibleMinY: minY, ...c };
};
window.__glbPhotoGate = () => ({
  manifestFleet: (typeof photoManifest !== 'undefined') ? photoManifest.__fleet : null,
  version: (typeof FLEET_PHOTO_VER !== 'undefined') ? FLEET_PHOTO_VER : null,
  shipPhotoDisabled: (typeof photoSrc === 'function') ? (photoSrc('ship0') === null) : null
});
window.__glbCloneCheck = (i) => {
  const m = GLB.getShipModel(i); if (!m) return null;
  const c = m.group.clone(true); return _countVisible(c);
};
window.__glbShipManifest = () => {
  const out = [], am = GLB.am;
  for (let i = 0; i < 23; i++) {
    const rid = 'ship.model.' + i;
    const role = am && am.getRole ? am.getRole(rid) : null;
    const key = role ? (role.variants && role.variants[0]) : null;
    const mm = (key && am.getModel) ? am.getModel(key) : null;
    out.push({ i, rid, has: !!role, key, file: mm ? mm.file : null, tris: mm ? mm.tris : null,
      meta: role ? role.meta : null });
  }
  return out;
};
window.__glbShipGeo = (i) => {
  const key = GLB._shipKey(i); const t = key ? GLB.am.template(key) : null;
  if (!t) return null;
  let tris = 0, meshes = 0; const mats = new Set();
  t.group.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m.uuid));
  });
  return { key, tris: Math.round(tris), meshes, materials: mats.size,
    size: [+t.size.x.toFixed(2), +t.size.y.toFixed(2), +t.size.z.toFixed(2)] };
};
window.__glbShipInfo = (i) => {
  const m = GLB.getShipModel(i); if (!m) return null;
  const st = GLB._hullState.get(m) || {};
  return { i, name: m.name, L: m.L, B: m.B, dY: m.dY,
    sails: (m.sails || []).length, flags: (m.flags || []).length, props: (m.props || []).length,
    hasGLB: !!m.group.getObjectByName('GLB_HULL'),
    hidden: st.hidden ? st.hidden.length : 0,
    detailOnGLB: !!(st.glb && m.gfxDetail && st.glb.getObjectByName('Denizcilik detayları') === m.gfxDetail),
    groupChildren: m.group.children.length };
};
/* ============================================================
   YÜKLEME EKRANI DENETLEYİCİSİ (tam ekran, dönen mm-emblem)
   ------------------------------------------------------------
   Oyunun TÜM varlıkları (3D modeller + detaylar, kart fotoğrafları,
   yazı tipleri) yüklenip son bir kare çizilene kadar #loadingScreen
   açık kalır. Amblem CSS ile 90°'lik adımlarla sürekli döner.
   ============================================================ */
const LoadingScreen = (() => {
  const root = document.getElementById('loadingScreen');
  const bar = document.getElementById('lsBar');
  const txt = document.getElementById('lsTxt');
  const state = { glb: 0, img: 0, imgTotal: 0, text: 'Yükleniyor…', done: false };
  function paint() {
    if (!root || state.done) return;
    const imgFrac = state.imgTotal ? (state.img / state.imgTotal) : 0;
    const frac = clamp(state.glb * 0.62 + imgFrac * 0.33 + 0.05, 0, 1);
    if (bar) bar.style.width = (frac * 100).toFixed(1) + '%';
    if (txt && state.text) txt.textContent = state.text;
  }
  function setText(t) { if (t) state.text = t; paint(); }
  function setGlb(p) {
    const total = Math.max(1, p.total || 1);
    state.glb = clamp((p.done || 0) / total, 0, 1);
    const short = String(p.key || '').replace(/^(pirate|nature)\./, '');
    state.text = '🧩 3D Modeller yükleniyor · ' + (p.done || 0) + ' / ' + (p.total || 0) + (short ? ' · ' + short : '');
    paint();
  }
  function setImg(done, total) {
    state.img = done; state.imgTotal = total || 0;
    state.text = '🖼️ Kart görselleri yükleniyor · ' + done + ' / ' + (total || 0);
    paint();
  }
  function finish() {
    if (state.done) return;
    state.done = true;
    if (bar) bar.style.width = '100%';
    if (txt) txt.textContent = 'Hazır!';
    const veil = document.getElementById('mmVeil');
    if (veil) veil.classList.add('go');
    if (root) {
      root.classList.add('done');
      root.style.pointerEvents = 'none';          // geçiş gecikse bile tıklamayı asla engellemez
      setTimeout(() => { try { root.remove(); } catch (_) {} }, 950);
    }
  }
  return { setText, setGlb, setImg, finish, isDone: () => state.done };
})();
window.__lsOnGlbProgress = (p) => { try { LoadingScreen.setGlb(p); } catch (_) {} };

/* Kart fotoğrafları: manifest + TÜM PNG'ler önden yüklenir (yükleme ekranı bitmeden). */
async function preloadCardPhotos() {
  try { await photoManifestPromise; } catch (_) {}
  /* Gemi PNG'lerinin iki seti var (yeni GLB / eski prosedürel); önden yüklemede
     yalnız aktif model moduna ait set yüklenir (boşa indirme olmaz). */
  const legacyMode = (typeof ShipModels !== 'undefined') && !ShipModels.useNew();
  const urls = [];
  for (const [k, v] of Object.entries(photoManifest)) {
    if (typeof v !== 'string' || !v) continue;
    if (/^shipLegacy\d+$/.test(k) && !legacyMode) continue;
    if (/^ship\d+$/.test(k) && legacyMode) continue;
    urls.push(v);
  }
  const total = urls.length;
  if (!total) { LoadingScreen.setImg(0, 0); return; }
  LoadingScreen.setImg(0, total);
  let idx = 0, done = 0;
  const CONC = 6;
  const worker = async () => {
    while (idx < urls.length) {
      const u = urls[idx++];
      await new Promise(res => { const im = new Image(); im.onload = im.onerror = () => res(); im.src = u; });
      done++;
      LoadingScreen.setImg(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONC, total) }, worker));
}

/* Açılış sırası: yazı tipleri → 3D modeller (+ detaylar / dekor) → kart fotoğrafları
   → son kareler → yükleme ekranı kapanır (mmVeil ışık geçişi başlar). */
(async () => {
  try {
    LoadingScreen.setText('🔤 Yazı tipleri hazırlanıyor…');
    if (document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);   // ağ gecikirse bekleme
    }
  } catch (_) {}
  try { LoadingScreen.setText('🧩 3D modeller hazırlanıyor…'); await GLB.boot(); }
  catch (e) { try { console.warn('[GLB] boot:', e && e.message); } catch (_) {} }
  try { await preloadCardPhotos(); } catch (_) {}
  try { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); } catch (_) {}
  LoadingScreen.finish();
})();
animate();
/* GamePass "Hazine Sıfırlama" düğmesi tıklaması */
{ const _trb = document.getElementById('treasureResetBtn');
  if (_trb) _trb.addEventListener('click', e => {
    e.preventDefault();
    try { treasureResetByGamePass(); } catch (err) { try { console.warn('[treasureReset]', err); } catch (_) {} }
  });
}
// Otomatik kayıt: oyun sırasında 60 sn'de bir. JSON.stringify ana iş parçacığını meşgul
// etmesin diye boşta (idle) zamanda çalışır → oyun akıcı kalır.
const onIdle = window.requestIdleCallback ? cb => requestIdleCallback(cb, { timeout: 2000 }) : cb => setTimeout(cb, 0);
setInterval(() => { if (started) onIdle(() => { if (started) saveGame(); }); }, 60000);

/* ============================================================
   ATÖLYE & KÜLÇE ÜRETİMİ — ARAYÜZ / 3D / MİNİGAME KATMANI
   (Veri modeli yukarıda, init öncesinde tanımlanır.)
   ============================================================ */
/* ---------- 3D: FISFIS MODELİ ---------- */
function buildSprayerModel(i) {
  const s = SPRAYERS[clamp(i | 0, 0, SPRAYERS.length - 1)];
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.34, metalness: 0.55,
    emissive: new THREE.Color(s.col).multiplyScalar(0.12) });
  const capMat = M(0x2b3038, 0.4, 0.8);
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.5 });
  g.add(mcyl(0.32, 0.36, 0.9, bodyMat, 0, 0.55, 0, 18));        // gövde
  g.add(mcyl(0.26, 0.30, 0.5, glass, 0, 0.45, 0, 18));          // sıvı
  g.add(mcyl(0.30, 0.30, 0.12, capMat, 0, 1.04, 0, 18));        // omuz
  g.add(mcyl(0.14, 0.16, 0.34, bodyMat, 0, 1.24, 0, 14));       // boyun
  const trig = mbox(0.10, 0.26, 0.14, capMat, 0.18, 1.15, 0.02); trig.rotation.z = -0.3; g.add(trig);
  const nozzle = mcyl(0.05, 0.07, 0.26, capMat, 0.34, 1.34, 0, 10); nozzle.rotation.z = -Math.PI / 2.4; g.add(nozzle);
  g.add(mbox(0.5, 0.28, 0.02, M(0xf2e6c8, 0.7), 0, 0.55, 0.34));   // etiket
  for (let k = 0; k <= (i | 0); k++) g.add(mcyl(0.37, 0.37, 0.03, M(s.col, 0.3, 0.7), 0, 0.30 + k * 0.16, 0, 18));
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return g;
}
/* ---------- MAĞAZA: FIRFIR/FISFIS SEÇİMİ ---------- */
function renderSprayers(body) {
  SPRAYERS.forEach((s, i) => {
    const own = !!ownedSprayers[i], active = curSprayIdx() === i;
    const div = document.createElement('div'); div.className = 'shop-row';
    if (menuSel && menuSel.kind === 'sprayer' && menuSel.i === i) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${s.name}${active ? ' <span class="shop-badge">★ kullanımda</span>' : ''}</div>
      <div class="s-sub">💧 Temizlik alanı %${Math.round(s.radius * 100)} · ${own ? 'Sahipsin' : fmt(s.price) + ' ₺'}</div>
      <div class="s-sub">${s.desc}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'sprayer' + i, () => buildSprayerModel(i));
    div.addEventListener('click', () => {
      menuSel = { kind:'sprayer', i };
      showPreview(buildSprayerModel(i));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    body.appendChild(div);
  });
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'Daha iyi fısfıs = cevher yıkamada daha büyük alanı tek hamlede temizler. En iyi sahip olduğun fısfıs otomatik kullanılır.';
  body.appendChild(note);
}
/* ---------- 3D: FIRIN MODELİ ---------- */
function buildFurnaceModel(i) {
  const f = FURNACES[clamp(i | 0, 0, FURNACES.length - 1)];
  const g = new THREE.Group();
  const body = withTexture(M(f.col, 0.92, 0.06), 'stone', 3, 3);
  const metal = withTexture(M(0x33383e, 0.5, 0.8), 'metal', 2, 2);
  const frame = M(0x1a1d22, 0.6, 0.6);
  g.add(mbox(1.5, 1.4, 1.3, body, 0, 0.7, 0));                     // gövde
  g.add(mbox(1.7, 0.22, 1.5, metal, 0, 1.5, 0));                   // üst kapak
  g.add(mcyl(0.24, 0.22, 0.5, metal, 0.45, 1.8, 0.2, 12));         // baca
  // ağız + ateş (fırın kalitesi arttıkça daha parlak)
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xff6a1e, emissive: 0xff5a12,
      emissiveIntensity: 1.2 + i * 0.28, roughness: 0.6 }));
  mouth.position.set(0, 0.7, 0.66); g.add(mouth);
  g.add(mbox(1.0, 0.08, 0.06, frame, 0, 0.94, 0.66));              // ağız çerçevesi
  g.add(mbox(1.0, 0.08, 0.06, frame, 0, 0.46, 0.66));
  g.add(mbox(0.08, 0.56, 0.06, frame, -0.46, 0.70, 0.66));
  g.add(mbox(0.08, 0.56, 0.06, frame, 0.46, 0.70, 0.66));
  for (let k = 0; k <= (i | 0); k++) g.add(mbox(1.54, 0.06, 1.34, metal, 0, 0.26 + k * 0.24, 0));
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return g;
}
/* ---------- MAĞAZA: FIRIN SEÇİMİ ---------- */
function renderFurnaces(body) {
  FURNACES.forEach((f, i) => {
    const own = !!ownedFurnaces[i], active = curFurnaceIdx() === i;
    const div = document.createElement('div'); div.className = 'shop-row';
    if (menuSel && menuSel.kind === 'furnace' && menuSel.i === i) div.classList.add('sel');
    div.innerHTML = `<img class="shop-photo" alt=""><div><div class="s-name">${f.name}${active ? ' <span class="shop-badge">★ kullanımda</span>' : ''}</div>
      <div class="s-sub">🔥 Isıtma hızı ×${f.heat.toFixed(2)} · ${own ? 'Sahipsin' : fmt(f.price) + ' ₺'}</div>
      <div class="s-sub">${f.desc}</div></div>`;
    lazyPhoto(div.querySelector('.shop-photo'), 'furnace' + i, () => buildFurnaceModel(i));
    div.addEventListener('click', () => {
      menuSel = { kind:'furnace', i };
      showPreview(buildFurnaceModel(i));
      body.querySelectorAll('.shop-row').forEach(x => x.classList.remove('sel'));
      div.classList.add('sel');
      updateActionBar();
    });
    body.appendChild(div);
  });
  const note = document.createElement('div'); note.className = 'shop-coming';
  note.textContent = 'Daha iyi fırın = atölyede külçe yaparken madeni ısıtma (eritme) süresi o kadar hızlı. En iyi sahip olduğun fırın otomatik kullanılır.';
  body.appendChild(note);
}

/* ---------- SANDIK ÖDÜLÜ: normal cevher / külçe seçimi ----------
   Mitik sandık (q=3): ödül KÜLÇE olarak verilir.
   Efsanevi sandık (q=2): %25 külçe, %75 normal cevher.                */
function pickChestReward(q) {
  // MİTİK (q>=3): %5 Gemi Hazinesi · %5 Olta Hazinesi · %5 Kürek Hazinesi; geri kalanı KÜLÇE
  if (q >= 3) {
    const r = Math.random();
    if (r < 0.05) return makeShipTreasureChest();
    if (r < 0.10) return makeRodTreasureChest();
    if (r < 0.15) return makePaddleTreasureChest();
  }
  const ore = pickOre(q);
  const def = ingotDefForOre(ore.name);
  // Mitik (q=3): her zaman külçe. Efsanevi (q=2): %5 külçe şansı.
  const ingotChance = q >= 3 ? 1 : (q === 2 ? 0.05 : 0);
  const isIngot = !!def && Math.random() < ingotChance;
  if (isIngot) return { t:'ingot', name:def.name, value:def.value, col:ore.col, r:ore.r, oreName:ore.name };
  return { t:'ore', name:ore.name, value:ore.value, col:ore.col, r:ore.r };
}

/* ---------- 3D: SAF KÜLÇE MODELİ ---------- */
function buildIngotModel(def) {
  const dd = (typeof def === 'string' ? INGOT_BY_NAME.get(def) : def) || INGOT_DEFS[0];
  const g = new THREE.Group();
  const base = new THREE.Color(dd.col);
  const metal = withTexture(new THREE.MeshStandardMaterial({
    color: base.getHex(), roughness: 0.22, metalness: 0.92,
    emissive: base.clone().multiplyScalar(0.14)
  }), 'metal', 2, 2);
  const shine = new THREE.MeshStandardMaterial({
    color: base.clone().lerp(new THREE.Color(0xffffff), 0.6).getHex(),
    roughness: 0.08, metalness: 0.98
  });
  const shape = new THREE.Shape();
  shape.moveTo(-0.58, 0); shape.lineTo(0.58, 0);
  shape.lineTo(0.46, 0.30); shape.lineTo(-0.46, 0.30); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.66, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.03, bevelSegments: 3 });
  geo.translate(0, -0.15, -0.33);
  geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, metal); body.castShadow = true; body.receiveShadow = true; g.add(body);
  const stamp = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.010, 8, 24), shine);
  stamp.rotation.x = -Math.PI / 2; stamp.position.y = 0.165; g.add(stamp);
  g.add(mbox(0.13, 0.012, 0.03, shine, 0, 0.165, 0));
  [-1, 1].forEach(s => g.add(mbox(0.02, 0.02, 0.66, shine, s * 0.50, 0.10, 0)));
  if (dd.r >= 2) {
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.5, 32),
      new THREE.MeshBasicMaterial({ color: base.getHex(), transparent: true, opacity: 0.28,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.17; g.add(halo); g.userData.halo = halo;
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
/* ---------- 3D: ÖRS + KÜLÇE (liman atölye vitrini) ---------- */
function buildAnvilModel() {
  const g = new THREE.Group();
  const iron = withTexture(M(0x3b4046, 0.5, 0.75), 'metal', 2, 2);
  const ironDark = M(0x24282d, 0.6, 0.6);
  const wood = withTexture(M(0x6a4a28, 0.85, 0.05), 'plank', 2, 2);
  g.add(mcyl(0.42, 0.46, 0.5, wood, 0, 0.25, 0, 16));                  // kütük
  g.add(mbox(0.9, 0.22, 0.42, iron, 0, 0.61, 0));                      // gövde
  g.add(mbox(0.55, 0.2, 0.3, ironDark, 0, 0.42, 0));                   // boyun
  g.add(mbox(1.06, 0.1, 0.46, iron, 0, 0.73, 0));                      // üst tabla
  const horn = mcyl(0.04, 0.14, 0.34, iron, 0.66, 0.73, 0, 12); horn.rotation.z = -Math.PI / 2; g.add(horn);
  g.add(mbox(0.2, 0.16, 0.34, iron, -0.6, 0.70, 0));                   // kıç köşe
  const hg = new THREE.Group();
  hg.add(mcyl(0.045, 0.055, 0.8, wood, 0, 0, 0, 8));
  hg.add(mbox(0.34, 0.16, 0.16, ironDark, 0, 0.44, 0));
  hg.position.set(-0.15, 0.55, 0.34); hg.rotation.z = 0.5; g.add(hg);   // çekiç
  const dd = INGOT_DEFS.find(d => d.r >= 2) || INGOT_DEFS[0];
  const ing = buildIngotModel(dd); ing.position.set(0.06, 0.82, 0); ing.scale.setScalar(0.62); g.add(ing);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/* ---------- 3D: KÜLÇE İŞÇİSİ (demirci figürü) ---------- */
function buildIngotWorkerModel(tier) {
  const t = INGOT_TIERS[clamp(tier | 0, 0, INGOT_TIERS.length - 1)];
  const g = new THREE.Group();
  const apron = M(t.coat, 0.7), trim = M(t.trim, 0.4, 0.5), skin = M(0xc9976b, 0.85),
        boot = M(0x17130f, 0.6), pants = M(0x2b2f36, 0.8), glove = M(0x5a3b22, 0.8), shirt = M(0x394450, 0.85);
  [-0.15, 0.15].forEach(x => {
    g.add(mcyl(0.10, 0.12, 0.66, pants, x, 0.35, 0, 8));
    g.add(mbox(0.25, 0.14, 0.42, boot, x, 0.07, 0.05));
  });
  g.add(mcyl(0.30, 0.34, 0.74, shirt, 0, 1.18, 0, 14));                 // gövde
  g.add(mbox(0.44, 0.6, 0.08, apron, 0, 1.05, 0.30));                   // önlük
  g.add(mbox(0.48, 0.12, 0.10, trim, 0, 1.34, 0.30));                   // askı
  g.add(mcyl(0.32, 0.33, 0.08, M(0x14181e, 0.6), 0, 0.86, 0, 14));      // kemer
  [-0.36, 0.36].forEach(x => {
    const arm = mcyl(0.09, 0.11, 0.66, shirt, x, 1.18, 0, 8);
    arm.rotation.z = x > 0 ? -0.12 : 0.12; g.add(arm);
    g.add(msph(0.10, glove, x * 1.05, 0.86, 0.04));
  });
  g.add(mcyl(0.10, 0.12, 0.12, skin, 0, 1.58, 0, 10));                  // boyun
  g.add(msph(0.21, skin, 0, 1.78, 0));                                   // kafa
  g.add(mbox(0.26, 0.12, 0.09, M(0x2f2419, 0.9), 0, 1.66, 0.16));       // sakal
  g.add(mbox(0.30, 0.07, 0.06, M(0x11161c, 0.4, 0.6), 0, 1.92, 0.17));  // gözlük
  [-0.08, 0.08].forEach(x => g.add(mbox(0.09, 0.06, 0.03, M(0x6fc7d8, 0.2, 0.4), x, 1.92, 0.20)));
  g.add(mcyl(0.22, 0.23, 0.12, M(t.trim, 0.6), 0, 1.98, 0, 16));        // kasket
  const hg = new THREE.Group();
  hg.add(mcyl(0.035, 0.04, 0.62, M(0x8a5a2b, 0.8), 0, 0, 0, 8));
  hg.add(mbox(0.28, 0.14, 0.14, M(0x2b3038, 0.5, 0.8), 0, 0.32, 0));
  hg.position.set(0.44, 0.9, 0.06); hg.rotation.z = 0.6; g.add(hg);     // çekiç
  if (t.tier >= 1) g.add(mbox(0.12, 0.12, 0.14, trim, 0.0, 1.10, -0.32));
  if (t.tier >= 2) {
    g.add(mcyl(0.02, 0.02, 0.2, M(0x9e2b25, 0.6), 0, 2.06, 0, 6));
    g.add(msph(0.06, M(0xc0392b, 0.5), 0, 2.16, 0));
    g.add(mbox(0.22, 0.08, 0.03, trim, 0, 1.30, 0.345));
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
/* ---------- KÜLÇE İŞÇİSİ: işe al / çıkar / görev ---------- */
let ingotSelTier = 0;
function ingotWorkerStatusText(w) {
  if (!w.onDuty) return 'görevde değil';
  if (w.cur) return w.cur.oreName + ' işleniyor…';
  if (w.pendingCount > 0) return 'teslimat bekliyor';
  return 'cevher bekliyor';
}
function hireIngotWorker(tierIdx) {
  if (!activeWorld) { toast('🌍 Külçe işçisi almak için önce bir dünya oluştur'); return; }
  const t = INGOT_TIERS[clamp(tierIdx | 0, 0, INGOT_TIERS.length - 1)];
  if (ingotWorkers.length >= INGOT_MAX) { toast('🔥 En fazla ' + INGOT_MAX + ' külçe işçisi alabilirsin'); return; }
  if (!Prestige.ingotWorkerUnlocked(t.tier)) { toast('🔒 ' + t.name + ' — Prestij ' + Prestige.ingotWorkerReq(t.tier) + ' seviyesinde açılır', 'warn', 'sistem'); return; }
  if (money < t.price) { moneyWarn(); return; }
  money -= t.price;
  const w = {
    id: ingotSeq++, tier: t.tier,
    name: INGOT_NAMES[(ingotWorkers.length + Math.floor(rnd(0, INGOT_NAMES.length))) % INGOT_NAMES.length],
    onDuty: false, cur: null, processed: 0, earned: 0,
    pending: {}, pendingCount: 0, pendingValue: 0
  };
  ingotWorkers.push(w);
  updateMoney(); saveGame();
  toast('🔥 ' + w.name + ' işe alındı! 💼 ' + fmt(t.salary) + ' ₺/gün · atölyede göreve al');
  if (curSub === 'Külçe İşçileri') renderIngotWorkers($('subBody'));
  if (WS.open) renderWorkshopIngotPanel();
}
function fireIngotWorker(id) {
  const i = ingotWorkers.findIndex(w => w.id === id);
  if (i < 0) return;
  const w = ingotWorkers[i];
  if (w.cur) giveBackOre(w.cur.oreName);      // yarıda kalan cevheri iade et
  ingotWorkers.splice(i, 1);
  saveGame();
  toast('👋 ' + w.name + ' işten çıkarıldı');
  if (curSub === 'Külçe İşçileri') renderIngotWorkers($('subBody'));
  if (WS.open) renderWorkshopIngotPanel();
}
function setIngotWorkerDuty(id, on) {
  const w = ingotWorkers.find(x => x.id === id);
  if (!w) return;
  w.onDuty = !!on;
  if (!on && w.cur) { giveBackOre(w.cur.oreName); w.cur = null; }   // görevden çıkınca cevher iade
  saveGame();
  toast((on ? '🔥 ' : '🛑 ') + w.name + (on ? ' göreve alındı' : ' görevden çıkarıldı'));
  if (WS.open) renderWorkshopIngotPanel();
  if (curSub === 'Külçe İşçileri') renderIngotWorkers($('subBody'));
}
function setShipWorkerDuty(id, on) {
  const w = workers.find(x => x.id === id);
  if (!w) return;
  if (on) {
    w.rest = false;
    if (w.state !== 'sailing') { w.state = 'loading'; w.t = 1.2; w.job = null; w.toId = null; }
    toast('🚢 ' + w.name + ' göreve alındı');
  } else {
    w.rest = true;
    if (w.state === 'sailing') { w.state = 'loading'; w.t = 0; w.job = null; w.toId = null; }
    toast('🛑 ' + w.name + ' görevden çıkarıldı');
  }
  saveGame(); updateWorkerHud();
  if (WS.open) renderWorkshopShipPanel();
}
/* Envanterdeki cevheri geri ekler (işçi iptal/iade) */
function giveBackOre(oreName) {
  const def = ORES.find(o => o.name === oreName);
  if (def) inv.push({ t:'ore', name:def.name, value:def.value });
}
/* ---------- MAĞAZA: "İşçiler" seçim ekranı (2 seçenekli) ---------- */
function renderWorkerMenu(body) {
  menuSel = null; clearPreview();
  const wrap = document.createElement('div'); wrap.className = 'invx';
  const head = document.createElement('div'); head.className = 'invx-head';
  head.innerHTML = '<span class="invx-title">👷 İşçiler</span>'
    + '<span class="invx-money">🚢 ' + workers.length + ' gemi · 🔥 ' + ingotWorkers.length + ' külçe</span>';
  wrap.appendChild(head);
  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = 'İki tür işçi vardır: gemi işçileri limanlar arası kargo taşır, külçe işçileri atölyede cevheri saf külçeye çevirir.';
  wrap.appendChild(note);
  const choices = document.createElement('div');
  choices.style.display = 'flex'; choices.style.flexDirection = 'column'; choices.style.gap = '8px';
  const mk = (ico, title, sub, onClick) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'menu-btn';
    b.textContent = ico + ' ' + title;
    b.addEventListener('click', onClick);
    choices.appendChild(b);
    const d = document.createElement('div'); d.className = 'q-hint';
    d.style.margin = '-4px 0 4px'; d.textContent = sub;
    choices.appendChild(d);
  };
  mk('🚢', 'Gemi İşçileri', 'Limanlar arası kargo taşıyan kaptan işçiler — satın al, göreve koy.',
    () => openSub('Gemi İşçileri'));
  mk('🔥', 'Külçe İşçileri', 'Atölyede cevheri saf külçeye çeviren dökümcüler — satın al, atölyede göreve koy.',
    () => openSub('Külçe İşçileri'));
  wrap.appendChild(choices);
  body.innerHTML = '';
  body.appendChild(wrap);
  const bb = $('buyBtn'); if (bb) bb.style.display = 'none';
  updateActionBar();
}

/* ---------- MAĞAZA: Külçe İşçileri istatistik paneli ---------- */
function showIngotWorkerStats(tier) {
  const el = $('shipStats'); if (!el) return;
  const t = INGOT_TIERS[clamp(tier | 0, 0, INGOT_TIERS.length - 1)];
  const pct = (v, m) => (clamp(v / m, 0, 1) * 100).toFixed(0) + '%';
  const rows = [
    ['İşleme Hızı', pct(8 - t.speed, 8), t.speed.toFixed(1) + ' sn / cevher'],
    ['Günlük Maaş', pct(t.salary, 2600), fmt(t.salary) + ' ₺/gün'],
    ['Verim', pct((t.quality - 1) * 10, 1.5), '×' + t.quality.toFixed(2) + ' kalite'],
    ['Külçe Değeri', '100%', 'cevher fiyatının ×6']
  ].map(([k, w, txt]) => '<div class="ss-row"><div class="ss-k">' + k + '</div>'
    + '<div class="ss-bar"><i style="width:' + w + '"></i></div>'
    + '<div class="ss-v">' + txt + '</div></div>').join('');
  const hired = ingotWorkers.filter(w => w.tier === t.tier).length;
  const lockReq = Prestige.ingotWorkerUnlocked(t.tier) ? 0 : Prestige.ingotWorkerReq(t.tier);
  el.innerHTML = '<div class="ss-head"><span class="ss-name">🔥 ' + esc(t.name) + '</span>'
    + '<span class="ss-price">' + (lockReq ? Prestige.lockText(lockReq) : fmt(t.price) + ' ₺') + '</span></div>'
    + '<div class="ss-desc">Atölyede envanterdeki cevherleri saf külçeye çevirir · günlük maaş</div>'
    + rows
    + '<div class="ss-foot">' + (hired ? 'Alınan: ×' + hired : 'Henüz alınmadı')
    + ' · Toplam maaş: ' + fmt(ingotSalaryTotal()) + ' ₺/gün</div>';
  el.classList.add('show');
}
function renderIngotWorkers(body) {
  if (!body) body = $('subBody');
  clearPreview();
  const wrap = document.createElement('div'); wrap.className = 'invx';
  const head = document.createElement('div'); head.className = 'invx-head';
  head.innerHTML = '<span class="invx-title">🔥 Külçe İşçileri</span>'
    + '<span class="invx-money">' + ingotWorkers.length + ' / ' + INGOT_MAX + ' · 💼 ' + fmt(ingotSalaryTotal()) + ' ₺/gün</span>';
  wrap.appendChild(head);
  const note = document.createElement('div'); note.className = 'q-hint';
  note.textContent = 'Dökümcü satın al; atölyede envanterindeki cevheri saf külçeye çevirsin. Külçe satışı cevherin tam 6 katıdır. Maaş her gece 00:00\'da ödenir.';
  wrap.appendChild(note);
  const list = document.createElement('div'); list.className = 'invx-sec';
  INGOT_TIERS.forEach(t => {
    const hired = ingotWorkers.filter(w => w.tier === t.tier).length;
    const lockReq = Prestige.ingotWorkerUnlocked(t.tier) ? 0 : Prestige.ingotWorkerReq(t.tier);
    const card = document.createElement('button'); card.type = 'button';
    card.className = 'wcap' + (ingotSelTier === t.tier ? ' sel' : '') + (lockReq ? ' prestige-locked' : '');
    const img = document.createElement('img'); img.alt = '';
    lazyPhoto(img, 'ingotworker' + t.tier, () => buildIngotWorkerModel(t.tier));
    const info = document.createElement('div'); info.className = 'wcap-info';
    info.innerHTML = '<div class="wcap-name">' + esc(t.name) + (hired ? ' <span class="whired">×' + hired + ' alındı</span>' : '') + '</div>'
      + '<div class="wcap-meta">işleme ' + t.speed.toFixed(1) + ' sn/cevher · 💼 ' + fmt(t.salary) + ' ₺/gün</div>'
      + (lockReq ? '<span class="pr-lock-flag">' + Prestige.lockText(lockReq) + '</span>' : '')
      + '<div class="wcap-price">' + (lockReq ? Prestige.lockText(lockReq) : fmt(t.price) + ' ₺') + '</div>';
    card.append(img, info);
    card.addEventListener('click', () => {
      if (lockReq) toast('🔒 ' + t.name + ' — Prestij ' + lockReq + ' seviyesinde açılır', 'info', 'sistem');
      ingotSelTier = t.tier;
      menuSel = { kind:'ingotworker', tier:t.tier };
      showPreview(buildIngotWorkerModel(t.tier));
      showIngotWorkerStats(t.tier);
      body.querySelectorAll('.wcap').forEach(x => x.classList.remove('sel'));
      card.classList.add('sel');
      updateActionBar();
    });
    list.appendChild(card);
  });
  wrap.appendChild(list);
  const hh = document.createElement('div'); hh.className = 'invx-sech';
  hh.innerHTML = '<span>Alınan Külçe İşçileri</span><span class="invx-secn">' + ingotWorkers.length + ' / ' + INGOT_MAX + '</span>';
  wrap.appendChild(hh);
  if (!ingotWorkers.length) {
    const e = document.createElement('div'); e.className = 'invx-empty';
    e.textContent = 'Henüz külçe işçisi yok. Yukarıdan bir dökümcü seç ve "İşe Al"a bas.';
    wrap.appendChild(e);
  } else {
    ingotWorkers.forEach(w => {
      const row = document.createElement('div'); row.className = 'worker-row';
      const t = INGOT_TIERS[w.tier] || INGOT_TIERS[0];
      row.innerHTML = '<span class="wr-name">' + esc(w.name) + '</span>'
        + '<span class="wr-st">' + esc(t.name) + ' · ' + esc(ingotWorkerStatusText(w)) + ' · ' + w.processed + ' cevher</span>'
        + '<span class="wr-earn">+' + fmt(w.earned) + ' ₺</span>';
      const fb = document.createElement('button'); fb.type = 'button'; fb.className = 'wr-fire'; fb.textContent = 'İşten Çıkar';
      fb.addEventListener('click', ev => { ev.stopPropagation(); fireIngotWorker(w.id); });
      row.appendChild(fb);
      wrap.appendChild(row);
    });
  }
  const foot = document.createElement('div'); foot.className = 'q-hint';
  foot.textContent = 'İşçileri atölyeden göreve alıp çıkarabilirsin. Üretilen külçeler teslimat olarak limandaki atölyeden alınır.';
  wrap.appendChild(foot);
  body.innerHTML = ''; body.appendChild(wrap);
  menuSel = { kind:'ingotworker', tier:ingotSelTier };
  showIngotWorkerStats(ingotSelTier);
  showPreview(buildIngotWorkerModel(ingotSelTier));
  updateActionBar();
}
/* ---------- KÜLÇE ÜRETİMİ (külçe işçileri otomatik çalışır) ---------- */
function pickOreForWorker() {
  let best = null, bv = -1;
  for (const it of inv) {
    if (it.t !== 'ore') continue;
    const dd = ingotDefForOre(it.name); if (!dd) continue;
    const o = ORES.find(x => x.name === it.name);
    const v = o ? o.value : 0;
    if (v > bv) { bv = v; best = it.name; }
  }
  return best;
}
function pushIngotDelivery(w) {
  if (!w.pendingCount) return;
  const ingots = [];
  for (const k in w.pending) {
    const c = w.pending[k] | 0; if (c <= 0) continue;
    const dd = ingotDefByName(k); if (!dd) continue;
    ingots.push({ name:k, count:c, value:dd.value });
  }
  w.pending = {}; w.pendingCount = 0; w.pendingValue = 0;
  if (!ingots.length) return;
  const total = ingots.reduce((s, x) => s + x.value * x.count, 0);
  ingotDeliveries.push({ id: ingotDeliverySeq++, workerId: w.id, workerName: w.name, ingots, total, created: Date.now() });
  // Mevcut gemi işçisi teslimat bildiriminin AYNI arayüzü kullanılır.
  showWorkerPop(w.name + ' · +' + fmt(total) + ' ₺', 'Külçe teslimatı hazır → Liman / Atölye');
  toast('🔥 ' + w.name + ': külçe teslimatı hazır! Limandaki atölyeden al.', 'success', 'kargo');
  beep(); saveGame();
}
function updateIngotWorkers(dt) {
  if (!ingotWorkers.length || !started) return;    // menüde/duraklatınca üretim durur
  let changed = false, uiDirty = false;
  for (const w of ingotWorkers) {
    if (!w.onDuty) continue;
    if (w.cur) {
      w.cur.t += dt;
      if (w.cur.t >= w.cur.dur) {
        const def = ingotDefForOre(w.cur.oreName);
        if (def) {
          w.pending[def.name] = (w.pending[def.name] | 0) + 1;
          w.pendingCount++; w.pendingValue += def.value;
          w.processed++; w.earned += def.value;
          addSideXp(1);
        }
        w.cur = null; changed = true; uiDirty = true;
      }
    } else {
      const oreName = pickOreForWorker();
      if (!oreName) {
        if (w.pendingCount > 0) { pushIngotDelivery(w); changed = true; uiDirty = true; }
        continue;
      }
      const idx = inv.findIndex(x => x.t === 'ore' && x.name === oreName);
      if (idx < 0) continue;
      inv.splice(idx, 1);                            // cevher üretim başında rezerve edilir
      const tt = INGOT_TIERS[w.tier] || INGOT_TIERS[0];
      w.cur = { oreName, t: 0, dur: tt.speed };
      changed = true; uiDirty = true;
    }
  }
  if (changed) saveGame();
  if (uiDirty && WS.open) renderWorkshopIngotPanel();
}
/* ---------- TESLİMAT: limanda atölyeden teslim al ---------- */
function ingotDeliveryCount() { return ingotDeliveries.length; }
function claimIngotDelivery(id) {
  const i = ingotDeliveries.findIndex(d => d.id === id);
  if (i < 0) return;                                  // aynı teslimat iki kez alınamaz
  const dv = ingotDeliveries.splice(i, 1)[0];
  let n = 0, val = 0;
  for (const x of dv.ingots) {
    const dd = ingotDefByName(x.name); if (!dd) continue;
    for (let k = 0; k < x.count; k++) { inv.push({ t:'ingot', name:x.name, value:dd.value }); n++; val += dd.value; }
    ingotSeen[x.name] = (ingotSeen[x.name] | 0) + x.count;
  }
  saveGame();
  if (harborOpen && harborScreen === 'workshop') renderHarbor();
  if (WS.open) renderWorkshopIngotPanel();
  if (n) { toast('🔥 ' + n + ' külçe teslim alındı (+' + fmt(val) + ' ₺ değer)', 'success', 'para'); beep(); }
}
function claimAllIngotDeliveries() {
  while (ingotDeliveries.length) claimIngotDelivery(ingotDeliveries[0].id);
}
/* Liman nav "Atölye" rozeti: bekleyen teslimat sayısı */
function syncWorkshopBadge() {
  const b = $('hbWorkshopBadge'); if (!b) return;
  const n = ingotDeliveries.length;
  b.hidden = n <= 0;
  if (n > 0) b.textContent = String(n);
}
/* ---------- LİMAN: ATÖLYE EKRANI (satın alma / teslimat) ---------- */
function buyWorkshop() {
  if (workshop.owned) { openWorkshop(); return; }
  if (!Prestige.workshopUnlocked()) { toast('🔒 Atölye — Prestij 2 seviyesinde açılır', 'warn', 'sistem'); return; }
  if (money < WORKSHOP_PRICE) { moneyWarn(); return; }
  money -= WORKSHOP_PRICE;
  workshop.owned = true;
  updateMoney(); saveGame();
  toast('🔥 Atölye satın alındı! Artık külçe işleyebilirsin.', 'success', 'para');
  beep();
  if (harborOpen) renderHarbor();
}
function renderHarborWorkshop(body, I) {
  const wrap = document.createElement('div'); wrap.className = 'hb-cards';
  if (!workshop.owned) {
    wrap.innerHTML = `<div class="hb-sum">
        <div class="hb-sumcard"><div class="s-k">Atölye</div><div class="s-v" style="color:#ff9a4d">Kilitli</div><div class="s-d">Külçe işleme tesisi</div></div>
        <div class="hb-sumcard"><div class="s-k">Fiyat</div><div class="s-v" style="color:#ffd24a">${Prestige.workshopUnlocked() ? fmt(WORKSHOP_PRICE) + ' ₺' : Prestige.lockText(2)}</div><div class="s-d">${Prestige.workshopUnlocked() ? 'Kasa: ' + (sandbox ? '∞' : fmt(money) + ' ₺') : 'Prestij 2 seviyesinde açılır'}</div></div>
        <div class="hb-sumcard"><div class="s-k">Kazanç</div><div class="s-v">×3</div><div class="s-d">külçe = cevherin tam 3 katı</div></div>
        <div class="hb-sumcard"><div class="s-k">Külçe İşçisi</div><div class="s-v">${ingotWorkers.length} / ${INGOT_MAX}</div><div class="s-d">dökümcü çalıştır</div></div>
      </div>
      <div class="hb-hintrow">💡 <span>Atölyeyi satın alınca cevherleri <b>kendin</b> işleyebilir (yıka → erit → presle) ve <b>külçe işçisi</b> çalıştırabilirsin. Külçe satışı cevherin 3 katıdır.</span></div>`;
    body.appendChild(wrap);
    return;
  }
  const oreN = inv.filter(x => x.t === 'ore').length;
  const ingN = inv.filter(x => x.t === 'ingot').length;
  const dN = ingotDeliveries.length;
  wrap.innerHTML = `<div class="hb-sum">
      <div class="hb-sumcard"><div class="s-k">Atölye</div><div class="s-v" style="color:#3ce6b0">Açık</div><div class="s-d">külçe işleme tesisi</div></div>
      <div class="hb-sumcard"><div class="s-k">Cevher</div><div class="s-v">${oreN}</div><div class="s-d">işlenmeyi bekliyor</div></div>
      <div class="hb-sumcard"><div class="s-k">Külçe</div><div class="s-v" style="color:#ff9a4d">${ingN}</div><div class="s-d">envanterde satışa hazır</div></div>
      <div class="hb-sumcard"><div class="s-k">Teslimat</div><div class="s-v" style="color:${dN ? '#7ef0b0' : '#a9c6dd'}">${dN}</div><div class="s-d">${dN ? 'teslim alınmayı bekliyor' : 'bekleyen teslimat yok'}</div></div>
    </div>`;
  body.appendChild(wrap);
  const sec = document.createElement('div'); sec.className = 'hb-sec';
  sec.textContent = '📥 Külçe İşçisi Teslimatları';
  body.appendChild(sec);
  if (!dN) {
    const e = document.createElement('div'); e.className = 'hb-empty';
    e.innerHTML = '<div class="e-ico">🔥</div><div class="e-t">Bekleyen teslimat yok</div>'
      + '<div class="e-d">Külçe işçileri envanterindeki cevherleri işleyip bitirince teslimat oluşur.</div>';
    body.appendChild(e);
  } else {
    const list = document.createElement('div'); list.className = 'hb-cards';
    ingotDeliveries.forEach(dv => {
      const el = document.createElement('div'); el.className = 'ws-deliv';
      el.innerHTML = '<div class="ws-deliv-h"><span>🔥 ' + esc(dv.workerName) + '</span><span class="dv-tot">' + fmt(dv.total) + ' ₺</span></div>'
        + '<div class="ws-deliv-items">' + dv.ingots.map(x => '<span class="ws-deliv-chip">' + esc(x.name) + ' ×' + x.count + '</span>').join('') + '</div>'
        + '<button class="ws-deliv-btn" type="button">📥 Teslim Al</button>';
      el.querySelector('.ws-deliv-btn').addEventListener('click', () => claimIngotDelivery(dv.id));
      list.appendChild(el);
    });
    body.appendChild(list);
  }
  const hint = document.createElement('div'); hint.className = 'hb-hintrow';
  hint.innerHTML = '💡 <span>Külçeleri <b>Satış</b> sekmesinden satabilirsin. Külçe fiyatı, ait olduğu cevherin tam <b>3 katıdır</b>.</span>';
  body.appendChild(hint);
}
function syncHarborWorkshopStage(I) {
  const nameEl = $('harborStageName'), tagEl = $('harborStageTag'), rail = $('harborStageSell');
  if (nameEl) nameEl.textContent = '🔥 Atölye';
  if (tagEl) tagEl.textContent = workshop.owned ? 'Külçe işleme tesisi · aktif' : 'Atölye · kilitli';
  if (!rail) return;
  rail.innerHTML = '';
  const card = document.createElement('div'); card.className = 'hb-actioncard';
  if (!workshop.owned) {
    const wsLocked = !Prestige.workshopUnlocked();
    card.innerHTML = '<div class="hb-act-k">Atölye Fiyatı</div>'
      + '<div class="hb-act-v">' + (wsLocked ? Prestige.lockText(2) : fmt(WORKSHOP_PRICE) + ' ₺') + '</div>'
      + '<div class="hb-act-d">' + (wsLocked ? 'Atölye Prestij 2 seviyesinde açılır' : 'Kasa: <b>' + (sandbox ? '∞' : fmt(money) + ' ₺') + '</b> · külçe işleme tesisini satın al') + '</div>';
    rail.appendChild(card);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'stage-sell';
    b.innerHTML = wsLocked ? '<span>🔒 Atölye Kilitli</span><span class="pr">Prestij 2</span>'
      : '<span>🛒 Atölye Satın Al</span><span class="pr">' + fmt(WORKSHOP_PRICE) + ' ₺</span>';
    b.disabled = wsLocked || (!sandbox && money < WORKSHOP_PRICE);
    b.addEventListener('click', buyWorkshop);
    rail.appendChild(b);
    return;
  }
  card.innerHTML = '<div class="hb-act-k">Atölye Durumu</div>'
    + '<div class="hb-act-v" style="color:#3ce6b0">Hazır</div>'
    + '<div class="hb-act-d">' + ingotWorkers.length + ' külçe işçisi · ' + ingotDeliveries.length + ' bekleyen teslimat</div>';
  rail.appendChild(card);
  const b = document.createElement('button'); b.type = 'button'; b.className = 'stage-sell';
  b.innerHTML = '<span>⚒️ Atölyeye Gir</span>';
  b.addEventListener('click', openWorkshop);
  rail.appendChild(b);
  if (ingotDeliveries.length) {
    const ball = document.createElement('button'); ball.type = 'button'; ball.className = 'stage-sell-all';
    const tot = ingotDeliveries.reduce((s, d) => s + d.total, 0);
    ball.innerHTML = '📥 Tüm teslimatları al · <b>' + fmt(tot) + ' ₺</b>';
    ball.addEventListener('click', claimAllIngotDeliveries);
    rail.appendChild(ball);
  }
  const hint = document.createElement('div'); hint.className = 'stage-hint';
  hint.textContent = 'Atölyede işçileri yönet, kendin külçe yap ve teslimatları al.';
  rail.appendChild(hint);
}
/* ---------- ATÖLYE KATMANI: durum + aç/kapa + sekmeler ---------- */
const WS = {
  open:false, tab:'ship', mode:'room', pickOpen:false,
  rt:null, canvas:null, cur:null, last:0, raf:0, inited:false,
  room:null, scenes:{}, game:null
};
function openWorkshop() {
  if (!workshop.owned) { toast('🔥 Önce atölyeyi satın al'); return; }
  const el = $('workshop'); if (!el || WS.open) return;
  WS.open = true; WS.tab = 'ship';
  el.classList.add('open'); el.classList.remove('ws-game');
  el.setAttribute('data-mode', 'room'); el.setAttribute('aria-hidden', 'false');
  document.body.classList.add('workshop-open');
  wsInit();
  wsSetMode('room');
  refreshWorkshopUI();
  wsLoopStart();
  saveGame();
}
function closeWorkshop() {
  const el = $('workshop'); if (!el || !WS.open) return;
  wsExitGame(true);                    // aktif minigame varsa iptal + iade
  WS.open = false;
  el.classList.remove('open', 'ws-game'); el.setAttribute('data-mode', 'room');
  el.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('workshop-open');
  const pick = $('wsPick'); if (pick) pick.classList.remove('open'); WS.pickOpen = false;
  wsLoopStop();
  if (harborOpen) renderHarbor();
  saveGame();
}
function refreshWorkshopUI() {
  const sub = $('wsSub'); if (sub) sub.textContent = 'Külçe İşleme Tesisi';
  const moneyEl = $('wsMoney');
  if (moneyEl) {
    moneyEl.textContent = sandbox ? '∞' : fmt(Math.round(money));
    if (moneyEl.parentElement) moneyEl.parentElement.classList.toggle('neg', !sandbox && money < 0);
  }
  const foot = $('wsLeftFoot');
  if (foot) foot.innerHTML = 'Günlük toplam maaş <b>' + fmt(workerSalaryTotal() + ingotSalaryTotal()) + ' ₺</b>'
    + (money < 0 ? ' · <b style="color:#ff8a8a">Kasa ekside!</b>' : '')
    + '<br>Maaşlar gece 00:00\'da ödenir · Külçe = cevherin ×3';
  renderWorkshopShipPanel();
  renderWorkshopIngotPanel();
  updateWorkshopTabs();
}
function updateWorkshopTabs() {
  document.querySelectorAll('#workshop .ws-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.wstab === WS.tab));
  const ship = $('wsPanelShip'), ing = $('wsPanelIngot');
  if (ship) ship.hidden = WS.tab !== 'ship';
  if (ing) ing.hidden = WS.tab !== 'ingot';
}
function setWorkshopTab(tab) {
  WS.tab = (tab === 'ingot' ? 'ingot' : 'ship');
  updateWorkshopTabs();
}
/* ---------- ATÖLYE: Gemi İşçileri paneli ---------- */
function renderWorkshopShipPanel() {
  const el = $('wsPanelShip'); if (!el) return;
  if (!workers.length) {
    el.innerHTML = '<div class="ws-empty"><div class="e-ico">🚢</div>Henüz gemi işçin yok.'
      + '<br>Mağaza → <b>İşçiler</b> → Gemi İşçileri</div>';
    return;
  }
  let html = '<div class="ws-sec-h"><span>Gemi İşçileri</span><span>' + workers.length + ' / ' + WORKER_MAX + '</span></div>';
  workers.forEach(w => {
    const tier = WORKER_TIERS[w.tier] || WORKER_TIERS[0];
    const onDuty = !w.rest;
    const status = onDuty ? workerStatusText(w) : 'görevde değil';
    html += '<div class="wsw-card">'
      + '<div class="wsw-top"><img class="wsw-img" data-wphoto="' + tier.tier + '" alt="">'
      + '<div class="wsw-info"><div class="wsw-name">' + esc(w.name) + '</div>'
      + '<div class="wsw-role">' + esc(tier.name) + ' · ' + esc(getModel(tier.shipIdx).name) + '</div>'
      + '<div class="wsw-st"><span class="wsw-dot ' + (onDuty ? 'sailing' : 'rest') + '"></span>' + esc(status) + '</div></div></div>'
      + '<div class="wsw-stats"><div>Kazanç <b class="val-pos">+' + fmt(w.earned) + ' ₺</b></div>'
      + '<div>Teslimat <b>' + w.deliveries + '</b></div>'
      + '<div>Maaş <b>' + fmt(tier.salary) + ' ₺/gün</b></div>'
      + '<div>Durum <b>' + (onDuty ? 'Aktif' : 'Beklemede') + '</b></div></div>'
      + '<div class="wsw-actions">' + (onDuty
          ? '<button class="wsw-btn stop" data-wact="off" data-wid="' + w.id + '">🛑 Görevden Çıkar</button>'
          : '<button class="wsw-btn go" data-wact="on" data-wid="' + w.id + '">▶ Göreve Koy</button>')
      + '</div></div>';
  });
  el.innerHTML = html;
  el.querySelectorAll('[data-wphoto]').forEach(img =>
    lazyPhoto(img, 'captain' + img.dataset.wphoto, () => buildCaptainModel(+img.dataset.wphoto)));
  el.querySelectorAll('[data-wact]').forEach(b =>
    b.addEventListener('click', () => setShipWorkerDuty(+b.dataset.wid, b.dataset.wact === 'on')));
}
/* ---------- ATÖLYE: Külçe İşçileri paneli ---------- */
function renderWorkshopIngotPanel() {
  const el = $('wsPanelIngot'); if (!el) return;
  const oreN = inv.filter(x => x.t === 'ore').length;
  let html = '<button class="ws-make" id="wsMakeBtn"' + (oreN ? '' : ' disabled') + '>'
    + '<span class="m-ico">⚒️</span><span class="m-txt"><span class="m-title">Kendin Külçe Yap</span>'
    + '<span class="m-sub">' + (oreN ? oreN + ' cevher hazır · yıka → erit → presle' : 'Envanterinde cevher yok') + '</span></span></button>';

  if (ingotDeliveries.length) {
    html += '<div class="ws-sec-h"><span>Teslim Alınacak Külçeler</span><span>' + ingotDeliveries.length + ' teslimat</span></div>';
    ingotDeliveries.forEach(dv => {
      html += '<div class="ws-deliv"><div class="ws-deliv-h"><span>🔥 ' + esc(dv.workerName) + '</span>'
        + '<span class="dv-tot">' + fmt(dv.total) + ' ₺</span></div>'
        + '<div class="ws-deliv-items">' + dv.ingots.map(x => '<span class="ws-deliv-chip">' + esc(x.name) + ' ×' + x.count + '</span>').join('') + '</div>'
        + '<button class="ws-deliv-btn" data-wclaim="' + dv.id + '">📥 Teslim Al</button></div>';
    });
  }

  html += '<div class="ws-sec-h"><span>Külçe İşçileri</span><span>' + ingotWorkers.length + ' / ' + INGOT_MAX + '</span></div>';
  if (!ingotWorkers.length) {
    html += '<div class="ws-empty"><div class="e-ico">🔥</div>Henüz külçe işçin yok.'
      + '<br>Mağaza → <b>İşçiler</b> → Külçe İşçileri</div>';
  } else {
    ingotWorkers.forEach(w => {
      const t = INGOT_TIERS[w.tier] || INGOT_TIERS[0];
      const dotCls = !w.onDuty ? 'rest' : (w.cur ? 'working' : 'sailing');
      html += '<div class="wsw-card"><div class="wsw-top"><img class="wsw-img" data-ipho="' + w.tier + '" alt="">'
        + '<div class="wsw-info"><div class="wsw-name">' + esc(w.name) + '</div>'
        + '<div class="wsw-role">' + esc(t.name) + '</div>'
        + '<div class="wsw-st"><span class="wsw-dot ' + dotCls + '"></span>' + esc(ingotWorkerStatusText(w)) + '</div></div></div>'
        + '<div class="wsw-stats"><div>İşlenen cevher <b>' + w.processed + '</b></div>'
        + '<div>Kazandırdığı <b class="val-pos">+' + fmt(w.earned) + ' ₺</b></div>'
        + '<div>Maaş <b>' + fmt(t.salary) + ' ₺/gün</b></div>'
        + '<div>Bekleyen külçe <b>' + w.pendingCount + '</b></div></div>'
        + '<div class="wsw-actions">' + (w.onDuty
            ? '<button class="wsw-btn stop" data-iact="off" data-wid="' + w.id + '">🛑 Görevden Çıkar</button>'
            : '<button class="wsw-btn go" data-iact="on" data-wid="' + w.id + '">▶ Göreve Koy</button>')
        + '</div></div>';
    });
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-ipho]').forEach(img =>
    lazyPhoto(img, 'ingotworker' + img.dataset.ipho, () => buildIngotWorkerModel(+img.dataset.ipho)));
  const mk = $('wsMakeBtn'); if (mk) mk.addEventListener('click', openOrePicker);
  el.querySelectorAll('[data-iact]').forEach(b =>
    b.addEventListener('click', () => setIngotWorkerDuty(+b.dataset.wid, b.dataset.iact === 'on')));
  el.querySelectorAll('[data-wclaim]').forEach(b =>
    b.addEventListener('click', () => claimIngotDelivery(+b.dataset.wclaim)));
}
/* ---------- 3D MOTOR: renderer, döngü, sahne yönetimi ---------- */
function wsInit() {
  if (WS.inited) return;
  WS.canvas = $('wsCanvas');
  const rt = new THREE.WebGLRenderer({ canvas: WS.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  rt.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
  rt.toneMapping = THREE.ACESFilmicToneMapping; rt.toneMappingExposure = 1.12;
  rt.shadowMap.enabled = true; rt.shadowMap.type = THREE.PCFSoftShadowMap;
  WS.rt = rt;
  WS.room = wsBuildRoom();
  WS.scenes.room = WS.room;
  WS.inited = true;
  wsResize();
}
function wsResize() {
  const rt = WS.rt, canvas = WS.canvas; if (!rt || !canvas) return;
  const w = Math.max(2, canvas.clientWidth || innerWidth), h = Math.max(2, canvas.clientHeight || innerHeight);
  const pr = rt.getPixelRatio();
  if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) rt.setSize(w, h, false);
  const a = w / h;
  for (const k in WS.scenes) {
    const sc = WS.scenes[k];
    if (sc && sc.cam && Math.abs(sc.cam.aspect - a) > 0.002) { sc.cam.aspect = a; sc.cam.updateProjectionMatrix(); }
  }
}
function wsSetMode(mode) {
  WS.mode = mode;
  const el = $('workshop'); if (el) el.setAttribute('data-mode', mode);
  WS.cur = WS.scenes[mode] || WS.room;
}
function wsLoopStart() {
  if (WS.raf) return;
  WS.last = performance.now();
  const step = (now) => {
    WS.raf = requestAnimationFrame(step);
    if (!WS.open) return;
    const dt = Math.min(0.05, Math.max(0, (now - WS.last) / 1000)); WS.last = now;
    wsFrame(dt);
  };
  WS.raf = requestAnimationFrame(step);
}
function wsLoopStop() { if (WS.raf) cancelAnimationFrame(WS.raf); WS.raf = 0; }
function wsFrame(dt) {
  if (!WS.rt) return;
  wsResize();
  if (WS.game && WS.game.update) WS.game.update(dt);
  const sc = WS.cur;
  if (!sc) return;
  if (sc.tick) sc.tick(dt);
  WS.rt.render(sc.scene, sc.cam);
}
/* Sahne kaynağını (geometri + doku) bellekten düşürür — sızıntı olmasın */
function wsDisposeScene(name) {
  const sc = WS.scenes[name];
  if (!sc || name === 'room') return;
  try {
    sc.scene.traverse(o => {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) m.dispose();   // NOT: dokular paylaşımlı olabilir → dispose EDİLMEZ
    });
  } catch (_) {}
  delete WS.scenes[name];
  if (WS.cur === sc) WS.cur = WS.room;
}
/* ---------- 3D: ATÖLYE ODASI ---------- */
function wsBuildRoom() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x06111c);
  scene.fog = new THREE.FogExp2(0x06111c, 0.021);
  const cam = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 240);
  cam.position.set(8.5, 5.6, 15.5); cam.lookAt(0, 2.4, -2);

  scene.add(new THREE.HemisphereLight(0x6fa8d8, 0x08131f, 0.55));
  scene.add(new THREE.AmbientLight(0xffffff, 0.10));
  const key = new THREE.DirectionalLight(0xbfd4ff, 0.35); key.position.set(-9, 13, 7); scene.add(key);

  // ZEMİN (metal plakalar) + DUVARLAR
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(50, 36), withTexture(M(0x1b2634, 0.82, 0.62), 'metal', 7, 5));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(50, 25, 0x3a6a8a, 0x22415a);
  grid.position.y = 0.01; grid.material.opacity = 0.35; grid.material.transparent = true; scene.add(grid);
  const wallMat = withTexture(M(0x1b2c3e, 0.96, 0.05), 'plaster', 9, 5);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(50, 18), wallMat); back.position.set(0, 9, -18); back.receiveShadow = true; scene.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(36, 18), wallMat); left.rotation.y = Math.PI / 2; left.position.set(-25, 9, 0); left.receiveShadow = true; scene.add(left);
  const right = left.clone(); right.rotation.y = -Math.PI / 2; right.position.set(25, 9, 0); right.receiveShadow = true; scene.add(right);

  const furnace = wsRoomFurnace();
  furnace.group.position.set(-10, 0, -11); scene.add(furnace.group);
  const props = wsRoomProps(); scene.add(props.group);

  const anvil = buildAnvilModel(); anvil.position.set(-1.2, 0, 0.5); anvil.scale.setScalar(1.7); scene.add(anvil);

  // Toz zerreleri
  const dg = new THREE.BufferGeometry(); const dp = [];
  for (let i = 0; i < 220; i++) dp.push(rnd(-20, 20), rnd(0.5, 12), rnd(-16, 12));
  dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xbfe4ff, size: 0.05, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(dust);

  const tick = (dt) => {
    const ang = 0.35 + Math.sin(T * 0.05) * 0.45;
    cam.position.set(Math.sin(ang) * 14 + 1.5, 5.4 + Math.sin(T * 0.7) * 0.16, Math.cos(ang) * 14 + 4);
    cam.lookAt(0, 2.3, -3);
    // ocak parıltısı
    const fl = 1.55 + Math.sin(T * 8.3) * 0.22 + Math.sin(T * 3.1) * 0.14;
    if (furnace.glow) furnace.glow.material.emissiveIntensity = fl;
    if (furnace.light) furnace.light.intensity = 26 + fl * 7;
    if (furnace.coals) furnace.coals.material.emissiveIntensity = 0.9 + fl * 0.25;
    if (furnace.embers) {
      const p = furnace.embers.geometry.attributes.position; const a = p.array;
      for (let i = 0; i < a.length; i += 3) {
        a[i + 1] += dt * (0.6 + (i % 7) * 0.12);
        a[i] += Math.sin(T * 1.3 + i) * dt * 0.35;
        if (a[i + 1] > 7) { a[i + 1] = 0.4; a[i] = rnd(-1.4, 1.4); a[i + 2] = rnd(-1.4, 1.4); }
      }
      p.needsUpdate = true;
    }
    dust.rotation.y += dt * 0.01;
    if (props.lamps) props.lamps.forEach((l, i) => { l.rotation.z = Math.sin(T * 0.9 + i) * 0.045; });
  };
  return { scene, cam, tick };
}
/* ---------- 3D: dev eritme ocağı (oda dekoru) ---------- */
function wsRoomFurnace() {
  const group = new THREE.Group();
  const stone = withTexture(M(0x4a423a, 0.95, 0.06), 'stone', 3, 3);
  const metal = withTexture(M(0x2b2f34, 0.55, 0.8), 'metal', 2, 2);
  group.add(mbox(6.2, 5.4, 4.6, stone, 0, 2.7, 0));                    // gövde
  group.add(mbox(3.6, 3.0, 0.5, metal, 0, 2.2, 2.32));                 // ağız çerçevesi
  group.add(mbox(3.0, 2.5, 0.2, M(0x0a0604, 1), 0, 2.2, 2.55));       // koyu iç
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 2.2),
    new THREE.MeshStandardMaterial({ color:0xff5a1e, emissive:0xff6a1e, emissiveIntensity:1.6, roughness:0.6 }));
  glow.position.set(0, 2.1, 2.62); group.add(glow);
  const coals = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8),
    new THREE.MeshStandardMaterial({ color:0x3a1206, emissive:0xff4a10, emissiveIntensity:1.0, roughness:0.9 }));
  coals.scale.set(1.5, 0.5, 0.8); coals.position.set(0, 1.05, 2.35); group.add(coals);
  group.add(mcyl(0.8, 0.95, 5.5, metal, 0, 7.6, 0, 14));               // baca
  group.add(mcyl(0.95, 0.95, 0.4, metal, 0, 10.3, 0, 14));
  group.add(mcyl(0.22, 0.22, 3.2, metal, 2.4, 1.3, 1.9, 10)).rotation; // boru (görsel)
  const pipe = mcyl(0.22, 0.22, 3.6, metal, 3.4, 1.6, 1.6, 10); pipe.rotation.z = Math.PI / 2; group.add(pipe);
  const light = new THREE.PointLight(0xff7a2e, 30, 28, 2.0); light.position.set(0, 2.7, 3.6); group.add(light);
  const eg = new THREE.BufferGeometry(); const ep = [];
  for (let i = 0; i < 70; i++) ep.push(rnd(-1.2, 1.2), rnd(0.5, 5), rnd(-0.6, 0.6));
  eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ color:0xffa040, size:0.12, transparent:true,
    opacity:0.9, blending:THREE.AdditiveBlending, depthWrite:false }));
  embers.position.set(0, 0, 2.45); group.add(embers);
  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, glow, coals, light, embers };
}
/* ---------- 3D: tezgah, aletler, lambalar, sandık/varil ---------- */
function wsRoomProps() {
  const group = new THREE.Group();
  const wood = withTexture(M(0x6a4a28, 0.85, 0.05), 'plank', 2, 2);
  const metal = withTexture(M(0x33383e, 0.5, 0.8), 'metal', 2, 2);
  const iron = M(0x24282d, 0.6, 0.6);
  const lamps = [];

  const bench = new THREE.Group(); bench.position.set(11, 0, 2.5);
  bench.add(mbox(7, 0.32, 2.7, wood, 0, 2.4, 0));
  [[-3.1, -1.05], [3.1, -1.05], [-3.1, 1.05], [3.1, 1.05]].forEach(([x, z]) => bench.add(mbox(0.3, 2.4, 0.3, metal, x, 1.2, z)));
  bench.add(mbox(0.95, 0.55, 0.65, metal, 2.4, 2.8, 0));                    // mengene
  bench.add(mcyl(0.07, 0.07, 2.4, metal, -1.8, 2.62, 0.2, 8).rotateZ(Math.PI / 2));
  bench.add(mbox(1.1, 0.12, 0.5, iron, 0.4, 2.56, 0.4));                    // metal levha
  group.add(bench);

  const rack = new THREE.Group(); rack.position.set(-3, 4.8, -17.4);
  rack.add(mbox(9.5, 0.22, 0.22, metal, 0, 0, 0));
  for (let i = 0; i < 6; i++) {
    const t = new THREE.Group(); t.position.x = -4 + i * 1.6;
    t.add(mcyl(0.05, 0.05, 1.1, wood, 0, -0.6, 0, 6));
    t.add(mbox(0.52, 0.22, 0.22, iron, 0, -1.15, 0));
    rack.add(t);
  }
  group.add(rack);

  [[-7, 6], [8, 5.5]].forEach(([x, z]) => {
    const lp = new THREE.Group(); lp.position.set(x, 0, z);
    lp.add(mcyl(0.03, 0.03, 4.2, iron, 0, 9, 0, 6));
    lp.add(mcyl(0.15, 0.55, 0.5, iron, 0, 6.6, 0, 12));
    lp.add(msph(0.16, new THREE.MeshStandardMaterial({ color:0xffc070, emissive:0xffa040, emissiveIntensity:2.4 }), 0, 6.45, 0));
    const pl = new THREE.PointLight(0xffb060, 18, 22, 2.0); pl.position.set(0, 6.15, 0); lp.add(pl);
    group.add(lp); lamps.push(lp);
  });

  // sandıklar
  const crateMat = withTexture(M(0x8a5f36, 0.88, 0.05), 'plank', 2, 2);
  [[-17, -7, 0.9], [-16, -7.1, 0.6], [16, -8, 1.0], [15.2, -7.6, 0.7]].forEach(([x, z, s]) => {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.scale.setScalar(s);
    c.add(mbox(1.4, 1.2, 1.4, crateMat, 0, 0.6, 0));
    c.add(mbox(1.44, 0.12, 1.44, iron, 0, 1.15, 0));
    c.add(mbox(1.44, 0.12, 1.44, iron, 0, 0.12, 0));
    group.add(c);
  });
  // variller
  [[17, -3], [-18, -2]].forEach(([x, z]) => {
    const b = new THREE.Group(); b.position.set(x, 0, z);
    b.add(mcyl(0.55, 0.55, 1.3, wood, 0, 0.65, 0, 14));
    b.add(mcyl(0.57, 0.57, 0.1, iron, 0, 0.35, 0, 14));
    b.add(mcyl(0.57, 0.57, 0.1, iron, 0, 0.95, 0, 14));
    group.add(b);
  });
  // arka duvar boruları
  for (let i = 0; i < 3; i++) {
    const p = mcyl(0.16, 0.16, 34, metal, 0, 9.5 + i * 0.7, -17.2, 10); p.rotation.z = Math.PI / 2; group.add(p);
  }
  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, lamps };
}
/* ---------- HUD YARDIMCILARI ---------- */
let wgWarnEl = null;
function wgSetSteps(active) {
  const el = $('wgSteps'); if (!el) return;
  const names = ['Yıkama', 'Eritme', 'Presleme'];
  el.innerHTML = names.map((n, i) => {
    const cls = i < active ? 'done' : (i === active ? 'cur' : '');
    return '<span class="wg-step ' + cls + '"><span class="n">' + (i < active ? '✓' : (i + 1)) + '</span>' + n + '</span>';
  }).join('');
}
function wgSetCenter(title, desc) {
  const el = $('wgCenter'); if (!el) return;
  el.innerHTML = '<div class="wg-title">' + title + '</div>' + (desc ? '<div class="wg-desc">' + desc + '</div>' : '');
}
function wgBottom(html) { const el = $('wgBottom'); if (el) el.innerHTML = html; return el; }
function wgWarn(msg) {
  const hud = $('wgHud'); if (!hud) return;
  if (!wgWarnEl) { wgWarnEl = document.createElement('div'); wgWarnEl.className = 'wg-warn'; hud.appendChild(wgWarnEl); }
  wgWarnEl.textContent = msg; wgWarnEl.classList.add('show');
  clearTimeout(wgWarnEl._t); wgWarnEl._t = setTimeout(() => wgWarnEl.classList.remove('show'), 1500);
}

/* ---------- CEVHER SEÇİM EKRANI ---------- */
function closeOrePicker() {
  const pick = $('wsPick'); if (pick) pick.classList.remove('open');
  WS.pickOpen = false;
}
function openOrePicker() {
  const pick = $('wsPick'), grid = $('wspGrid'); if (!pick || !grid) return;
  const cnt = new Map();
  for (const it of inv) { if (it.t !== 'ore') continue; cnt.set(it.name, (cnt.get(it.name) | 0) + 1); }
  const list = [];
  cnt.forEach((n, name) => { const o = ORES.find(x => x.name === name); if (o) list.push({ o, n }); });
  list.sort((a, b) => b.o.value - a.o.value);
  grid.innerHTML = '';
  if (!list.length) {
    const e = document.createElement('div'); e.className = 'ws-empty'; e.style.gridColumn = '1/-1';
    e.innerHTML = '<div class="e-ico">⛏️</div>İşlenecek cevher yok. Sandık aç ya da maden topla.';
    grid.appendChild(e);
  } else {
    for (const { o, n } of list) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'wsp-ore';
      b.innerHTML = '<span class="o-qty">×' + n + '</span><img src="' + invPhoto('ore', o.name) + '" alt="">'
        + '<div class="o-name">' + esc(o.name) + '</div>'
        + '<div class="o-meta"><span class="o-rare">' + RARITY[o.r] + '</span><span>' + fmt(o.value) + ' ₺</span></div>'
        + '<div class="o-meta"><span>Külçe</span><span style="color:#ffb35a">' + fmt(o.value * INGOT_MUL) + ' ₺</span></div>';
      b.addEventListener('click', () => { closeOrePicker(); startCraftOre(o.name); });
      grid.appendChild(b);
    }
  }
  pick.classList.add('open'); WS.pickOpen = true;
}

/* ---------- MİNİGAME GİRİŞ / ÇIKIŞ ---------- */
function wsEnterGameMode() {
  const el = $('workshop'); if (el) el.classList.add('ws-game');
  closeOrePicker();
  const drops = $('wgDrops'); if (drops) drops.innerHTML = '';
}
function wsExitGame(refund) {
  const g = WS.game;
  if (g) {
    if (refund && g.oreName && !g.completed) giveBackOre(g.oreName);   // iptal → cevher iade
    if (g.cleanup) { try { g.cleanup(); } catch (_) {} }
  }
  WS.game = null;
  ['wash', 'smelt', 'press', 'reward'].forEach(wsDisposeScene);
  const el = $('workshop'); if (el) el.classList.remove('ws-game');
  const drops = $('wgDrops'); if (drops) drops.innerHTML = '';
  const spray = $('wgSpray'); if (spray) spray.style.display = '';
  wsSetMode('room');
}
function startCraftOre(oreName) {
  if (!workshop.owned) return;
  const idx = inv.findIndex(x => x.t === 'ore' && x.name === oreName);
  if (idx < 0) { toast('⛏️ Bu cevher artık yok'); return; }
  const ore = ORES.find(x => x.name === oreName); if (!ore) return;
  inv.splice(idx, 1);                                  // cevher rezerve edilir (çift harcama yok)
  const def = ingotDefForOre(oreName) || { name: ingotNameFor(oreName), value: Math.round(ore.value * INGOT_MUL), col: ore.col, r: ore.r };
  WS.game = { oreName, ore, def, completed:false, quality:'normal', heatQuality:1, pressQuality:1, stage:0 };
  wsEnterGameMode();
  startWashStage();
}
/* ---------- MİNİGAME 1: CEVHER YIKAMA (gerçek yüzey temizleme) ---------- */
function wsBuildWash(g) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0d12);
  scene.fog = new THREE.FogExp2(0x0a0d12, 0.03);
  const cam = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 0.45, 5.5); cam.lookAt(0, 0, 0);
  scene.add(new THREE.HemisphereLight(0xbfe6ff, 0x0a0f14, 1.15));
  const key = new THREE.DirectionalLight(0xfff2dd, 2.4); key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x66aaff, 1.5); rim.position.set(-5, 2, -4); scene.add(rim);
  const cool = new THREE.PointLight(0x66c8ff, 14, 20, 2); cool.position.set(-2, 1.6, 3); scene.add(cool);

  const geo = new THREE.IcosahedronGeometry(1.55, 5);
  const pos = geo.attributes.position; const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = 1 + (Math.sin(v.x * 3.1 + v.y * 2.2) * 0.08 + Math.sin(v.z * 2.7 + v.y * 3.3) * 0.07 + Math.sin(v.x * 5.3 + v.z * 4.1) * 0.045);
    v.multiplyScalar(d); pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const D = 512, C = 128;
  const cv = document.createElement('canvas'); cv.width = D; cv.height = D; const dctx = cv.getContext('2d', { willReadFrequently: true });
  const cov = document.createElement('canvas'); cov.width = C; cov.height = C; const cctx = cov.getContext('2d', { willReadFrequently: true });
  const base = new THREE.Color(g.ore.col);
  const oreCss = '#' + base.getHexString();
  const litCss = '#' + base.clone().lerp(new THREE.Color(0xffffff), 0.55).getHexString();
  const cleanCss = '#' + base.clone().lerp(new THREE.Color(0xffffff), 0.2).getHexString();
  const wetCss = 'rgba(200,236,255,.34)';
  dctx.fillStyle = oreCss; dctx.fillRect(0, 0, D, D);
  for (let i = 0; i < 900; i++) { dctx.fillStyle = 'rgba(255,255,255,' + rnd(0.03, 0.16).toFixed(2) + ')'; dctx.fillRect(Math.random() * D, Math.random() * D, rnd(1, 3), rnd(1, 3)); }
  dctx.fillStyle = 'rgba(34,27,21,.5)'; dctx.fillRect(0, 0, D, D);
  for (let i = 0; i < 520; i++) {
    const x = Math.random() * D, y = Math.random() * D, r = rnd(D * 0.012, D * 0.07);
    const g2 = dctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g2.addColorStop(0, 'rgba(46,36,26,' + rnd(0.28, 0.72).toFixed(2) + ')');
    g2.addColorStop(1, 'rgba(46,36,26,0)');
    dctx.fillStyle = g2; dctx.beginPath(); dctx.arc(x, y, r, 0, Math.PI * 2); dctx.fill();
  }
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * D, y = Math.random() * D, r = rnd(D * 0.03, D * 0.10);
    dctx.fillStyle = 'rgba(24,19,15,' + rnd(0.2, 0.5).toFixed(2) + ')';
    dctx.beginPath(); dctx.ellipse(x, y, r, r * rnd(0.5, 1), rnd(0, 3), 0, Math.PI * 2); dctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0.76, emissive: base.clone().multiplyScalar(0.09) });
  const pivot = new THREE.Group(); scene.add(pivot);
  const ore = new THREE.Mesh(geo, mat); ore.castShadow = true; pivot.add(ore);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.3, 40), new THREE.MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0.5 }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = -2.05; scene.add(disc);

  let cleaned = 0, running = true, lastMeasure = 0;
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  const canvas = WS.canvas, drops = $('wgDrops'), spray = $('wgSpray');
  let drag = false, lastX = 0, lastY = 0;

  /* ---- 3D FISFIS (sprey) + su jeti + 3D damlalar ---- */
  const sprayer = buildSprayerModel(curSprayIdx());
  sprayer.scale.setScalar(0.8);
  sprayer.position.set(1.15, -0.95, 2.85);
  sprayer.rotation.set(0.0, -0.5, 0.25);
  scene.add(sprayer);
  const tip = new THREE.Vector3(1.32, 0.02, 2.7);
  const jetMat = new THREE.MeshBasicMaterial({ color: 0xcdeeff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.05, 1, 8, 1, true), jetMat);
  jet.visible = false; scene.add(jet);
  const mistMat = new THREE.MeshBasicMaterial({ color: 0xd6f2ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  const mist = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mistMat);
  mist.visible = false; scene.add(mist);
  const UP = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
  const ND = 96, dPos = new Float32Array(ND * 3), dVel = new Float32Array(ND * 3), dLife = new Float32Array(ND);
  for (let i = 0; i < ND; i++) dPos[i * 3 + 1] = -999;
  const dGeo = new THREE.BufferGeometry(); dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dPoints = new THREE.Points(dGeo, new THREE.PointsMaterial({ color: 0xbfe6ff, size: 0.05, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  dPoints.frustumCulled = false; scene.add(dPoints);
  let dHead = 0, lastSpray = 0;
  const sprayFx = {
    aim(p) {
      if (!p) { jet.visible = false; mist.visible = false; return; }
      _dir.copy(p).sub(tip);
      const len = _dir.length(); if (len < 0.02) return;
      const bm = Math.max(0.6, curSprayer().radius);
      jet.visible = true;
      jet.position.copy(tip).addScaledVector(_dir, 0.5);
      jet.scale.set(bm, len, bm);
      jet.quaternion.setFromUnitVectors(UP, _dir.clone().normalize());
      mist.visible = true; mist.position.copy(p);
      mist.scale.setScalar(0.55 * bm * (0.9 + Math.random() * 0.3));
      lastSpray = performance.now();
    },
    burst(p) {
      for (let k = 0; k < 3; k++) {
        const j = dHead; dHead = (dHead + 1) % ND;
        dPos[j * 3] = p.x + rnd(-0.08, 0.08);
        dPos[j * 3 + 1] = p.y + rnd(-0.08, 0.08);
        dPos[j * 3 + 2] = p.z + rnd(-0.08, 0.08);
        const a = Math.random() * 6.283, sp = rnd(0.4, 1.2);
        dVel[j * 3] = Math.cos(a) * sp; dVel[j * 3 + 1] = rnd(0.4, 1.1); dVel[j * 3 + 2] = Math.sin(a) * sp;
        dLife[j] = rnd(0.25, 0.5) + (curSprayer().radius - 1) * 0.06;
      }
      dGeo.attributes.position.needsUpdate = true;
    },
    update(dt) {
      let any = false;
      for (let i = 0; i < ND; i++) {
        if (dLife[i] > 0) {
          dLife[i] -= dt;
          dPos[i * 3] += dVel[i * 3] * dt;
          dPos[i * 3 + 1] += dVel[i * 3 + 1] * dt;
          dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
          dVel[i * 3 + 1] -= 4.5 * dt;
          if (dLife[i] <= 0) dPos[i * 3 + 1] = -999;
          any = true;
        }
      }
      if (any) dGeo.attributes.position.needsUpdate = true;
      if (performance.now() - lastSpray > 160) { jet.visible = false; mist.visible = false; }
    }
  };
  function measureClean() {
    let num = 0, den = 0;
    try {
      const data = cctx.getImageData(0, 0, C, C).data;
      for (let y = 0; y < C; y++) {
        const w = Math.sin(((y + 0.5) / C) * Math.PI);
        let rc = 0;
        for (let x = 0; x < C; x++) if (data[(y * C + x) * 4 + 3] > 10) rc++;
        num += w * rc; den += w * C;
      }
    } catch (_) { return cleaned; }
    return den > 0 ? num / den : 0;
  }
  function spawnDrop(cx, cy) {
    if (!drops) return;
    const d = document.createElement('div'); d.className = 'wg-drop';
    d.style.left = (cx + rnd(-12, 12)) + 'px'; d.style.top = (cy + rnd(-8, 6)) + 'px';
    drops.appendChild(d);
    while (drops.childElementCount > 44) drops.removeChild(drops.firstChild);
    setTimeout(() => { if (d.parentNode) d.remove(); }, 620);
  }
  function paint(uvx, uvy) {
    const bm = Math.max(0.6, curSprayer().radius);
    const x = uvx * D, y = (1 - uvy) * D, rad = D * 0.075 * bm;
    const grad = dctx.createRadialGradient(x - rad * 0.3, y - rad * 0.3, rad * 0.12, x, y, rad);
    grad.addColorStop(0, litCss); grad.addColorStop(0.62, cleanCss); grad.addColorStop(1, cleanCss);
    dctx.save(); dctx.fillStyle = grad;
    dctx.beginPath(); dctx.arc(x, y, rad, 0, Math.PI * 2); dctx.fill();
    dctx.fillStyle = wetCss; dctx.beginPath(); dctx.arc(x - rad * 0.2, y - rad * 0.25, rad * 0.4, 0, Math.PI * 2); dctx.fill();
    dctx.restore(); tex.needsUpdate = true;
    cctx.fillStyle = '#fff'; cctx.beginPath(); cctx.arc(uvx * C, (1 - uvy) * C, C * 0.064 * bm, 0, Math.PI * 2); cctx.fill();
  }
  function hitAt(e) {
    const r = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ndc, cam);
    const hits = ray.intersectObject(ore, false);
    return hits.length ? hits[0] : null;
  }
  function onMove(e) {
    if (!running) return;
    if (drag) {
      pivot.rotation.y += (e.clientX - lastX) * 0.011;
      pivot.rotation.x += (e.clientY - lastY) * 0.011;
      lastX = e.clientX; lastY = e.clientY; wsSpraySfx(); return;
    }
    const hit = hitAt(e);
    if (hit && hit.uv) { paint(hit.uv.x, hit.uv.y); sprayFx.aim(hit.point); sprayFx.burst(hit.point); wsSpraySfx(); }
    else sprayFx.aim(null);
  }
  function onDown(e) {
    if (!running) return;
    if (e.button === 2) { drag = true; lastX = e.clientX; lastY = e.clientY; e.preventDefault(); }
    else { const hit = hitAt(e); if (hit && hit.uv) { paint(hit.uv.x, hit.uv.y); sprayFx.aim(hit.point); sprayFx.burst(hit.point); wsSpraySfx(); } }
  }
  function onUp() { drag = false; }
  function onCtx(e) { e.preventDefault(); }
  function onLeave() { drag = false; }
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  canvas.addEventListener('contextmenu', onCtx);
  canvas.addEventListener('pointerleave', onLeave);

  return {
    scene, cam, get cleaned() { return cleaned; },
    spinBy(d) { pivot.rotation.y += d; },
    pitchBy(d) { pivot.rotation.x += d; },
    update(dt) {
      if (!running) return;
      dt = dt || 0.016;
      pivot.position.y = Math.sin(T * 1.2) * 0.03;
      sprayFx.update(dt);
      const now = performance.now();
      if (now - lastMeasure > 150) { lastMeasure = now; cleaned = Math.min(1, measureClean() / 0.97); }
    },
    cleanup() {
      running = false;
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('contextmenu', onCtx);
      canvas.removeEventListener('pointerleave', onLeave);
      if (drops) drops.innerHTML = '';
    }
  };
}
/* ---------- su püskürtme sesi (kısa gürültü patlaması) ---------- */
function wsSpraySfx() {
  if (!AC || muted) return;
  const now = performance.now();
  if (now - (wsSpraySfx._t || 0) < 120) return; wsSpraySfx._t = now;
  try {
    const s = AC.createBufferSource(); s.buffer = audio.brown;
    const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1600;
    const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.10, AC.currentTime + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + 0.14);
    s.connect(f).connect(g).connect(audio.uiBus || audio.master || AC.destination);
    s.start(0, Math.random() * 2); s.stop(AC.currentTime + 0.16);
  } catch (_) {}
}
/* ---------- AŞAMA 1 BAŞLAT ---------- */
function startWashStage() {
  const g = WS.game; if (!g) return;
  g.stage = 0; g.washDone = false;
  wgSetSteps(0);
  wgSetCenter('💧 Cevher Yıkama',
    'Fareyi <b>cevherin üzerinde</b> gezdirerek su püskürt. Kirli bölgeler temizlenir. Sağ tık sürükle veya ↺↻ / ↑↓ düğmeleriyle cevheri her yöne döndür — üst ve alt dahil tüm yüzeyi temizle.');
  wsDisposeScene('wash');
  const sc = wsBuildWash(g);
  WS.scenes.wash = sc;
  wsSetMode('wash');
  const drops = $('wgDrops'); if (drops) drops.innerHTML = '';
  const spray = $('wgSpray');
  if (spray) { spray.style.left = (innerWidth * 0.5) + 'px'; spray.style.top = (innerHeight * 0.5) + 'px'; }
  wgBottom(
    '<div class="wg-row"><span class="wg-k">Temizlik</span><span class="wg-vbig" id="wgCleanPct">0%</span>'
    + '<div class="wg-prog" id="wgCleanBar" style="flex:1;min-width:160px"><i id="wgCleanFill" style="width:0%"></i></div></div>'
    + '<div class="wg-row"><div class="wg-rot"><button id="wgRotL" type="button" title="Sola döndür (yatay)">↺</button><button id="wgRotR" type="button" title="Sağa döndür (yatay)">↻</button><button id="wgRotUp" type="button" title="Yukarı çevir">↑</button><button id="wgRotDown" type="button" title="Aşağı çevir">↓</button></div>'
    + '<span class="wg-vsub">🖱️ Gezdir = su · Sağ tık sürükle = serbest döndür (üst/alt dahil)</span>'
    + '<button id="wgWashNext" class="wg-btn green" type="button" disabled>Sonraki: Eritme →</button></div>'
  );
  const rotL = $('wgRotL'), rotR = $('wgRotR'), rotUp = $('wgRotUp'), rotDown = $('wgRotDown'), next = $('wgWashNext');
  if (rotL) rotL.addEventListener('click', () => sc.spinBy(-0.55));
  if (rotR) rotR.addEventListener('click', () => sc.spinBy(0.55));
  if (rotUp) rotUp.addEventListener('click', () => sc.pitchBy(0.55));
  if (rotDown) rotDown.addEventListener('click', () => sc.pitchBy(-0.55));
  if (next) next.addEventListener('click', () => { if (g.washDone && g.stage === 0) startSmeltStage(); });
  g.update = (dt) => {
    sc.update(dt || 0.016);
    const p = sc.cleaned;
    const pctEl = $('wgCleanPct'), fill = $('wgCleanFill'), bar = $('wgCleanBar');
    if (pctEl) { const t = Math.round(p * 100) + '%'; if (pctEl.textContent !== t) pctEl.textContent = t; }
    if (fill) fill.style.width = (p * 100) + '%';
    if (bar) bar.classList.toggle('ok', p >= 1);
    if (next) next.disabled = p < 1;
    if (p >= 1 && !g.washDone) {
      g.washDone = true;
      wgWarn('✨ Cevher tertemiz! “Sonraki”ye bas');
      beep();
    }
  };
  g.cleanup = () => { if (sc.cleanup) sc.cleanup(); };
}
/* ---------- MİNİGAME 2: ERİTME (fırın + pota + ısıtma) ---------- */
function wsBuildSmelt(g) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0705);
  scene.fog = new THREE.FogExp2(0x0a0705, 0.035);
  const cam = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 1.8, 6.6); cam.lookAt(0, 1.4, 0);
  scene.add(new THREE.HemisphereLight(0x6b5a4a, 0x120a06, 0.55));
  const key = new THREE.DirectionalLight(0xffd8a8, 0.85); key.position.set(3, 6, 5); scene.add(key);
  const metal = withTexture(M(0x2a2d31, 0.6, 0.8), 'metal', 3, 3);
  const brick = withTexture(M(0x4a332a, 0.95, 0.05), 'stone', 3, 3);
  scene.add(mbox(6.2, 0.4, 4, metal, 0, 0.2, 0));
  scene.add(mbox(4.6, 3.4, 1.6, brick, 0, 2.0, -1.25));
  scene.add(mbox(5.0, 0.5, 1.9, metal, 0, 3.7, -1.25));
  const mouthGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 2.0),
    new THREE.MeshStandardMaterial({ color: 0xff5a1e, emissive: 0xff5a1e, emissiveIntensity: 1.4, roughness: 0.6 }));
  mouthGlow.position.set(0, 1.5, 0.18); scene.add(mouthGlow);
  const lip = mcyl(1.0, 0.95, 0.18, metal, 0, 1.75, 0.55, 22); scene.add(lip);
  const potMat = new THREE.MeshStandardMaterial({ color: 0x2c2c30, roughness: 0.5, metalness: 0.7, emissive: 0x000000 });
  scene.add(mcyl(0.82, 0.68, 1.1, potMat, 0, 1.05, 0.55, 22));
  const oreCol = new THREE.Color(g.ore.col);
  const molten = new THREE.Mesh(new THREE.CircleGeometry(0.76, 26),
    new THREE.MeshStandardMaterial({ color: oreCol.clone().lerp(new THREE.Color(0xff7a1e), 0.6).getHex(),
      emissive: oreCol.clone().lerp(new THREE.Color(0xff6a10), 0.7).getHex(), emissiveIntensity: 0.4, roughness: 0.3, metalness: 0.6 }));
  molten.rotation.x = -Math.PI / 2; molten.position.set(0, 1.6, 0.55); scene.add(molten);
  const oreBit = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0),
    new THREE.MeshStandardMaterial({ color: oreCol.getHex(), roughness: 0.75, metalness: 0.3, emissive: oreCol.clone().multiplyScalar(0.15) }));
  oreBit.position.set(0, 1.35, 0.55); scene.add(oreBit);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a2e, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  const flames = new THREE.Group(); flames.position.set(0, 1.1, 0.55);
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, rnd(0.5, 0.95), 6), flameMat);
    c.position.set(rnd(-0.55, 0.55), rnd(0.25, 0.8), rnd(-0.35, 0.35)); flames.add(c);
  }
  scene.add(flames);
  const light = new THREE.PointLight(0xff7a2e, 18, 18, 2.0); light.position.set(0, 1.6, 1.8); scene.add(light);
  const eg = new THREE.BufferGeometry(); const ep = [];
  for (let i = 0; i < 80; i++) ep.push(rnd(-1.4, 1.4), rnd(1.0, 3.4), rnd(-0.4, 0.6));
  eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ color: 0xffb060, size: 0.07, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(embers);
  let heat = 0.2;
  return {
    scene, cam,
    setHeat(k) {
      heat = clamp(k, 0, 1);
      molten.material.emissiveIntensity = 0.4 + heat * 3.4;
      mouthGlow.material.emissiveIntensity = 0.8 + heat * 2.8;
      light.intensity = 12 + heat * 60;
      potMat.emissive.setRGB(heat * 0.55, heat * 0.18, 0);
      flames.scale.setScalar(0.7 + heat * 0.8);
      flames.visible = heat > 0.12;
      oreBit.visible = heat < 0.9;
    },
    tick(dt) {
      flames.rotation.y += dt * 0.6;
      const p = embers.geometry.attributes.position; const a = p.array;
      for (let i = 0; i < a.length; i += 3) {
        a[i + 1] += dt * (0.5 + heat * 1.6) * (0.6 + (i % 5) * 0.15);
        a[i] += Math.sin(T * 2 + i) * dt * 0.3;
        if (a[i + 1] > 4.2) { a[i + 1] = 1.0; a[i] = rnd(-1.3, 1.3); }
      }
      p.needsUpdate = true;
    }
  };
}
/* ---------- AŞAMA 2 BAŞLAT ---------- */
function startSmeltStage() {
  const g = WS.game; if (!g || g.stage !== 0) return;
  if (g.cleanup) { try { g.cleanup(); } catch (_) {} }
  wsDisposeScene('wash');
  g.stage = 1; g.smeltDone = false;
  wgSetSteps(1);
  wgSetCenter('🔥 Eritme', 'Fareyi <b>basılı tutarak</b> körüğü pompalayıp fırını ısıt. Sıcaklığı <b>850–1000°C</b> aralığında tut — bu aralıkta metal erir. Bırakınca fırın soğur.');
  const sc = wsBuildSmelt(g);
  WS.scenes.smelt = sc;
  wsSetMode('smelt');
  const TMIN = 850, TMAX = 1000, TSAFE = 1120, TABS = 1250;
  let temp = 20, heating = false, melt = 0, heatQ = 1, done = false, overAcc = 0, lastWarn = 0;
  sc.setHeat(temp / TABS);
  wgBottom(
    '<div class="wg-row"><span class="wg-k">Sıcaklık</span><span class="wg-vbig" id="wgTemp">20°C</span>'
    + '<span class="wg-vsub" id="wgTempHint">Hedef: 850–1000°C</span></div>'
    + '<div class="wg-gauge" id="wgGauge"><div class="zg" style="left:68%;width:12%"></div><div class="needle" id="wgNeedle" style="left:1.6%"></div></div>'
    + '<div class="wg-scale"><span>0°C</span><span>850</span><span>1000</span><span>1250°C</span></div>'
    + '<div class="wg-row"><span class="wg-k">Erime</span><div class="wg-prog hot" style="flex:1;min-width:150px"><i id="wgMeltFill" style="width:0%"></i></div>'
    + '<button id="wgSmeltNext" class="wg-btn green" type="button" disabled>Sonraki: Presleme →</button></div>'
    + '<div class="wg-hold"><kbd>Fare basılı tut</kbd> = ısıt · bırak = soğur</div>'
  );
  const canvas = WS.canvas;
  const onDown = (e) => { if (e.button === 2) return; heating = true; temp = Math.min(TABS, temp + 22); uiClick(); };
  const onUp = () => { heating = false; };
  const onLeave = () => { heating = false; };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  const next = $('wgSmeltNext');
  if (next) next.addEventListener('click', () => { if (g.smeltDone && g.stage === 1) startPressStage(); });

  g.update = (dt) => {
    if (!done) {
      if (heating) temp += 330 * dt; else temp -= 150 * dt;
      if (temp < 20) temp = 20;
      if (temp > TABS) temp = TABS;
      const inBand = temp >= TMIN && temp <= TMAX;
      if (inBand) melt += dt * curFurnace().heat / 6.5;   // daha iyi fırın = daha hızlı ısıtma/eritme
      else if (temp > TSAFE) {
        melt = Math.max(0, melt - dt * 0.25);
        overAcc += dt; heatQ = Math.max(0.62, heatQ - dt * 0.07);
        if (overAcc > 0.6) { overAcc = 0; wgWarn('🔥 AŞIRI ISINMA! Bırak, soğusun'); }
      } else overAcc = 0;
      melt = clamp(melt, 0, 1);
      g.heatQuality = heatQ;
      sc.setHeat(temp / TABS);
      const tempEl = $('wgTemp'), needle = $('wgNeedle'), meltFill = $('wgMeltFill'), hint = $('wgTempHint');
      if (tempEl) { const t = Math.round(temp) + '°C'; if (tempEl.textContent !== t) tempEl.textContent = t; }
      if (needle) needle.style.left = (temp / TABS * 100) + '%';
      if (meltFill) meltFill.style.width = (melt * 100) + '%';
      if (hint) {
        const txt = inBand ? '✔ İdeal sıcaklık — metal eriyor' : (temp > TSAFE ? '🔥 Çok sıcak! Bırak soğusun' : 'Hedef: 850–1000°C');
        if (hint.textContent !== txt) { hint.textContent = txt; hint.style.color = inBand ? '#7ef0b0' : (temp > TSAFE ? '#ff8a8a' : '#9fb2c0'); }
      }
      if (next) next.disabled = melt < 1;
      if (melt >= 1) {
        done = true; g.smeltDone = true;
        wgWarn('✨ Metal eridi! “Sonraki”ye bas'); beep();
      }
    }
  };
  g.cleanup = () => {
    canvas.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointerleave', onLeave);
  };
}
/* ---------- MİNİGAME 3: PRESLEME (3D pres + zamanlama) ---------- */
function wsBuildPress(g) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090b0e);
  scene.fog = new THREE.FogExp2(0x090b0e, 0.03);
  const cam = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 2.0, 7.6); cam.lookAt(0, 1.9, 0);
  scene.add(new THREE.HemisphereLight(0x8fa0b4, 0x0a0c10, 0.7));
  const key = new THREE.DirectionalLight(0xd8e6ff, 1.6); key.position.set(4, 7, 6); scene.add(key);
  const warm = new THREE.PointLight(0xff7a2e, 12, 16, 2); warm.position.set(0, 1.2, 1.8); scene.add(warm);
  const metal = withTexture(M(0x33383e, 0.5, 0.8), 'metal', 3, 3);
  const dark = M(0x1d2126, 0.6, 0.6);
  scene.add(mbox(6.5, 0.4, 4.2, dark, 0, 0.2, 0));
  scene.add(mbox(2.7, 0.9, 1.9, metal, 0, 0.85, 0));
  const oreCol = new THREE.Color(g.ore.col);
  const molTop = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.2),
    new THREE.MeshStandardMaterial({ color: oreCol.clone().lerp(new THREE.Color(0xff7a1e), 0.6).getHex(),
      emissive: oreCol.clone().lerp(new THREE.Color(0xff6a10), 0.7).getHex(), emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.7 }));
  molTop.rotation.x = -Math.PI / 2; molTop.position.set(0, 1.31, 0); scene.add(molTop);
  [-1.9, 1.9].forEach(x => scene.add(mcyl(0.28, 0.32, 6, metal, x, 3, 0, 14)));
  scene.add(mbox(4.6, 0.7, 1.4, metal, 0, 6, 0));
  const ram = new THREE.Group();
  ram.add(mcyl(0.42, 0.42, 1.6, dark, 0, 0.8, 0, 14));
  ram.add(mbox(2.4, 0.9, 1.5, metal, 0, 0, 0));
  ram.position.set(0, 4.6, 0); scene.add(ram);
  const ingot = buildIngotModel(g.def); ingot.position.set(0, 1.5, 0); ingot.scale.setScalar(0.9); ingot.visible = false; scene.add(ingot);
  const sg = new THREE.BufferGeometry(); const sp = [];
  for (let i = 0; i < 90; i++) sp.push(rnd(-1.6, 1.6), rnd(1.3, 1.6), rnd(-1, 1));
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffc060, size: 0.06, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(sparks);
  return {
    scene, cam,
    setRam(k) { ram.position.y = 4.6 - clamp(k, 0, 1) * 3.0; },
    reveal() { ingot.visible = true; molTop.visible = false; },
    sparksOn(v) { sparks.material.opacity = v; },
    tick(dt) {
      if (sparks.material.opacity > 0.01) {
        sparks.material.opacity = Math.max(0, sparks.material.opacity - dt * 1.6);
        const p = sparks.geometry.attributes.position; const a = p.array;
        for (let i = 0; i < a.length; i += 3) { a[i] += Math.sin(T * 3 + i) * dt * 1.4; a[i + 1] += dt * (0.5 + (i % 5) * 0.4); }
        p.needsUpdate = true;
      }
      if (ingot.visible) ingot.rotation.y += dt * 0.6;
    }
  };
}
/* ---------- AŞAMA 3 BAŞLAT (zamanlama) ---------- */
function startPressStage() {
  const g = WS.game; if (!g || g.stage !== 1) return;
  if (g.cleanup) { try { g.cleanup(); } catch (_) {} }
  wsDisposeScene('smelt');
  g.stage = 2; g.pressDone = false; g.pressQuality = 0.6;
  wgSetSteps(2);
  wgSetCenter('🔨 Presleme',
    'İlerleyen çubuğu <b>yeşil ideal alanda</b> durdur (butona bas / boşluk). Zamanlama ne kadar isabetliyse külçe o kadar kaliteli çıkar.');
  const sc = wsBuildPress(g);
  WS.scenes.press = sc;
  wsSetMode('press');
  let marker = 0, dir = 1, speed = 0.95, pressed = false, ramK = 0, revealed = false, done = false;
  const idealHalf = 0.08, coreHalf = 0.025;
  wgBottom(
    '<div class="wg-timing"><div class="ideal"></div><div class="core"></div><div class="knob" id="wgKnob"></div></div>'
    + '<div class="wg-row"><span class="wg-vsub" id="wgPressHint">Yeşil alanda PRESLE</span>'
    + '<button id="wgPressBtn" class="wg-btn" type="button">🔨 PRESLE</button></div>'
  );
  const knob = $('wgKnob'), btn = $('wgPressBtn'), hint = $('wgPressHint');
  const doPress = () => {
    if (pressed || !g) return;
    const d = Math.abs(marker - 0.5);
    // YEŞİL ALANI TUTTURAMADIYSA pres ÇALIŞMAZ → ibre baştan başlar, tekrar denenir.
    if (d > idealHalf) {
      if (hint) { hint.textContent = '❌ Iska — tekrar dene! (yeşil alanı yakala)'; hint.style.color = '#ff8a8a'; }
      if (knob) { knob.classList.add('miss'); setTimeout(() => knob.classList.remove('miss'), 220); }
      marker = 0; dir = 1;                         // yeni tur
      try { warnSfx(false); } catch (_) {}
      return;
    }
    // Yeşil alan tutturuldu → pres gerçekleşir (kalite isabete göre).
    pressed = true;
    let q = 0.82, label = 'İyi', col = '#7ef0b0';
    if (d <= coreHalf) { q = 1.0; label = 'MÜKEMMEL'; col = '#5ff0b4'; }
    g.pressQuality = q;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Presleniyor…'; }
    if (hint) { hint.textContent = 'İsabet: ' + label; hint.style.color = col; }
    if (knob) knob.classList.add('hit');
    beep();
  };
  if (btn) btn.addEventListener('click', doPress);
  const canvas = WS.canvas;
  const onCanvasDown = (e) => { if (e.button === 2) return; doPress(); };
  canvas.addEventListener('pointerdown', onCanvasDown);
  const onKey = (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); doPress(); } };
  window.addEventListener('keydown', onKey);

  g.update = (dt) => {
    if (!pressed) {
      marker += dir * speed * dt;
      if (marker > 1) { marker = 1; dir = -1; }
      else if (marker < 0) { marker = 0; dir = 1; }
      if (knob) knob.style.left = (marker * 100) + '%';
      return;
    }
    if (ramK < 1) {
      ramK = Math.min(1, ramK + dt * 2.6);
      sc.setRam(ramK);
      if (ramK >= 0.92 && !revealed) {
        revealed = true; sc.reveal(); sc.sparksOn(1);
        wgWarn('💥 Pres indi!'); beep();
      }
    } else if (!done) {
      done = true; g.pressDone = true;
      const el = $('wgBottom');
      if (el) {
        const row = document.createElement('div'); row.className = 'wg-row';
        const b = document.createElement('button'); b.className = 'wg-btn green'; b.type = 'button';
        b.textContent = '✨ Külçeyi Gör →'; b.addEventListener('click', startRewardStage);
        row.appendChild(b); el.appendChild(row);
      }
    }
  };
  g.cleanup = () => {
    canvas.removeEventListener('pointerdown', onCanvasDown);
    window.removeEventListener('keydown', onKey);
  };
}
/* ---------- MİNİGAME 4: ÖDÜL (3D külçe vitrini) ---------- */
function wsBuildReward(def) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0a0c);
  const cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 1.7, 5.6); cam.lookAt(0, 0.9, 0);
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x101014, 1.15));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(3, 6, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x66aaff, 1.6); rim.position.set(-4, 3, -3); scene.add(rim);
  const spot = new THREE.SpotLight(0xffe6b0, 70, 22, 0.6, 0.4, 1.2);
  spot.position.set(0, 6, 2); spot.target.position.set(0, 1, 0); scene.add(spot, spot.target);
  const metal = withTexture(M(0x2a2f36, 0.4, 0.85), 'metal', 2, 2);
  scene.add(mcyl(1.5, 1.7, 0.5, metal, 0, 0.25, 0, 32));
  scene.add(mcyl(1.3, 1.4, 0.3, M(0x1a1e23, 0.6, 0.6), 0, 0.55, 0, 32));
  const ing = buildIngotModel(def); ing.position.set(0, 1.05, 0); ing.scale.setScalar(1.6); scene.add(ing);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.32, 48),
    new THREE.MeshBasicMaterial({ color: def.col, transparent: true, opacity: 0.35, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.44; scene.add(ring);
  const pg = new THREE.BufferGeometry(); const pp = [];
  for (let i = 0; i < 120; i++) { const a = Math.random() * 6.283, r = rnd(0.2, 2.4); pp.push(Math.cos(a) * r, rnd(0.5, 3.2), Math.sin(a) * r); }
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
  const parts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffe0a0, size: 0.06, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(parts);
  return {
    scene, cam,
    rotate(dt) {
      ing.rotation.y += dt * 0.9;
      ing.position.y = 1.05 + Math.sin(T * 1.6) * 0.06;
      ring.scale.setScalar(1 + Math.sin(T * 2.4) * 0.05);
      parts.rotation.y += dt * 0.15;
    }
  };
}
function startRewardStage() {
  const g = WS.game; if (!g || g.stage !== 2) return;
  if (g.cleanup) { try { g.cleanup(); } catch (_) {} }
  wsDisposeScene('press');
  g.stage = 3;
  // Külçeyi TEK SEFER envantere ekle (completed = çift ekleme/iade koruması)
  if (!g.completed) {
    inv.push({ t:'ingot', name:g.def.name, value:g.def.value });
    ingotSeen[g.def.name] = (ingotSeen[g.def.name] | 0) + 1;
    stats.ingot = (stats.ingot || 0) + 1;
    g.completed = true;
    addSideXp(g.def.r >= 3 ? 12 : 8);
    saveGame();
  }
  const quality = (g.pressQuality || 1) * (g.heatQuality || 1);
  g.quality = quality;
  const sc = wsBuildReward(g.def); WS.scenes.reward = sc; wsSetMode('reward');
  wgSetSteps(3);
  wgSetCenter('✨ Külçe Döküldü!', 'Saf külçe envanterine eklendi. Limanda <b>×3</b> fiyata satabilirsin.');
  const qLabel = quality >= 0.95 ? 'Mükemmel' : quality >= 0.75 ? 'İyi' : 'Normal';
  const qCol = quality >= 0.95 ? '#5ff0b4' : quality >= 0.75 ? '#ffd24a' : '#9fb2c0';
  wgBottom('<div class="wg-reward"><div class="rw-ico">' + (g.def.r >= 3 ? '💎' : '🔥') + '</div>'
    + '<div class="rw-name">' + esc(g.def.name) + '</div>'
    + '<div class="rw-val">' + fmt(g.def.value) + ' ₺ <span style="color:#9fb2c0;font-size:13px">· cevherin ×3</span></div>'
    + '<div class="rw-tag" style="background:' + qCol + '">' + qLabel + ' kalite</div>'
    + '<button id="wgFinish" class="wg-btn green" type="button">✔ Envantere Eklendi · Atölyeye Dön</button></div>');
  const b = $('wgFinish'); if (b) b.addEventListener('click', wsFinishCraft);
  g.update = (dt) => sc.rotate(dt);
  g.cleanup = null;
  beep(); setTimeout(() => { if (WS.game === g) beep(); }, 140);
}
function wsFinishCraft() {
  const g = WS.game;
  if (g && !g.completed && g.def) {         // güvenlik ağı: külçe eklenmemişse ekle
    inv.push({ t:'ingot', name:g.def.name, value:g.def.value });
    g.completed = true;
  }
  wsExitGame(false);
  if (WS.open) { WS.tab = 'ingot'; refreshWorkshopUI(); }
  saveGame();
}
/* ---------- ATÖLYE: olay bağlantıları ---------- */
function abortMinigame() {
  wsExitGame(true);                       // iptal → cevher iade (külçe tamamlanmadıysa)
  if (WS.open) { WS.tab = 'ingot'; refreshWorkshopUI(); }
}
{
  const el = $('workshop');
  if (el) {
    el.querySelectorAll('.ws-tab').forEach(b =>
      b.addEventListener('click', () => setWorkshopTab(b.dataset.wstab)));
    const x = $('wsClose'); if (x) x.addEventListener('click', closeWorkshop);
    const gx = $('wgClose'); if (gx) gx.addEventListener('click', abortMinigame);
    const px = $('wspClose'); if (px) px.addEventListener('click', closeOrePicker);
    // Modal dışına tıklayınca cevher seçimini kapat
    const pick = $('wsPick');
    if (pick) pick.addEventListener('click', (e) => { if (e.target === pick) closeOrePicker(); });
  }
  addEventListener('resize', () => { if (WS.open) wsResize(); });
}
/* ============================================================
   ATÖLYE & KÜLÇE ÜRETİMİ — bitiş
   Veri modeli: init öncesi tanımlı (loadFrom/resetRun uyumlu).
   3D atölye: wsBuildRoom · Minigame: wsBuildWash/Smelt/Press/Reward
   ============================================================ */
