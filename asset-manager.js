/* ============================================================================
   AÇIK DENİZ — ASSET MANAGER (GLB/GLTF)
   ----------------------------------------------------------------------------
   Merkezi 3D model yükleyici. Üçüncü taraf çalışma-zamanı sunucusuna ihtiyaç
   duymaz: tüm modeller projenin KENDİ assets/ dizininden gelir.

   • GLTFLoader ile .glb / .gltf (gömülü dokular otomatik çözülür)
   • Önbellek: aynı model bir kez yüklenir, klonlar geometriyi paylaşır
   • İlerleme takibi (onProgress): toplam / yüklenen / bekleyen / hatalı
   • Hata yakalama: başarısızsa null döner, konsola loglar → prosedürel fallback
   • LOD çözümü: istenen kalite yoksa en yakın mevcut detaya iner
   • Pivot/ölçek normalizasyonu (model tabanı y=0, yatay merkez 0)
   • Çok örnekli nesneler için InstancedMesh üretimi (draw call ↓)
   • dispose()/disposeAll(): geometri + materyal + doku serbest bırakır
   ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const TIER_ORDER = ['low', 'medium', 'high', 'ultra'];

export class AssetManager {
  constructor(opts = {}) {
    this.manifestUrl = opts.manifestUrl || 'assets/manifests/assets.json';
    this.baseUrl = opts.baseUrl || '';
    this.loader = new GLTFLoader();
    this.manifest = null;
    this.cache = new Map();          // key -> { status, promise, template, error }
    this._listeners = [];
    this._version = 0;               // her yükleme sonrası artar (re-decorate için)
    this._mixers = [];               // aktif AnimationMixer'lar (animasyonlu NPC'ler)
    this.stats = { total: 0, ready: 0, loading: 0, failed: 0, failedList: [] };
  }

  /* ---------- MANİFEST ---------- */
  async init() {
    // ÖNEMLİ: force-cache ESKİ manifesti döndürebiliyor (silinen dosyalara işaret → sessiz fallback).
// no-cache → her açılışta doğrula; manifestUrl sürüm sorgusu ile ayrıca kırılır.
const res = await fetch(this.manifestUrl, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Manifest yüklenemedi (' + res.status + '): ' + this.manifestUrl);
    this.manifest = await res.json();
    return this;
  }
  getModel(key) { return this.manifest && this.manifest.models ? this.manifest.models[key] : null; }
  getRole(roleId) { return this.manifest && this.manifest.roles ? this.manifest.roles[roleId] : null; }

  /* Kalite katmanına göre en yakın mevcut LOD anahtarı. */
  roleLodKey(roleId, tier) {
    const r = this.getRole(roleId);
    if (!r || !r.lods) return null;
    if (r.lods[tier] && this.getModel(r.lods[tier])) return r.lods[tier];
    const want = TIER_ORDER.indexOf(tier);
    const order = [];
    for (let i = want; i >= 0; i--) order.push(TIER_ORDER[i]);
    for (let i = want + 1; i < TIER_ORDER.length; i++) order.push(TIER_ORDER[i]);
    for (const t of order) if (r.lods[t] && this.getModel(r.lods[t])) return r.lods[t];
    return (r.variants && r.variants[0]) || null;
  }
  roleVariants(roleId) {
    const r = this.getRole(roleId);
    if (!r) return [];
    const vs = (r.variants || []).slice();
    if (vs.length) return vs;
    const base = this.roleLodKey(roleId, 'high');
    return base ? [base] : [];
  }

  onProgress(fn) { if (typeof fn === 'function') this._listeners.push(fn); return () => { const i = this._listeners.indexOf(fn); if (i >= 0) this._listeners.splice(i, 1); }; }
  _emit() {
    let ready = 0, loading = 0, failed = 0; const fl = [];
    for (const [key, e] of this.cache) {
      if (e.status === 'ready') ready++;
      else if (e.status === 'loading' || e.status === 'idle') loading++;
      else if (e.status === 'error') { failed++; fl.push(key); }
    }
    this.stats.ready = ready; this.stats.loading = loading;
    this.stats.failed = failed; this.stats.failedList = fl;
    const snap = { total: this.stats.total, ready, loading, failed, failedList: fl.slice() };
    for (const fn of this._listeners) { try { fn(snap); } catch (_) {} }
  }

  _prepareTemplate(gltf) {
    const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
    if (!root) throw new Error('GLTF sahne içermiyor');
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const center = new THREE.Vector3(); box.getCenter(center);
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) { if (m && m.map) m.map.anisotropy = 4; }   // authored side (doubleSided) korunur
      }
    });
    let skinned = false;
    root.traverse((o) => { if (o.isSkinnedMesh) skinned = true; });
    return { group: root, box, size, center, baseY: box.min.y,
      sizeMax: Math.max(size.x, size.y, size.z) || 1,
      skinned, animations: (gltf.animations || []).slice() };
  }

/* ---------- HAM YÜKLEME ---------- */
  loadKey(key) {
    if (this.cache.has(key)) return this.cache.get(key).promise;
    const model = this.getModel(key);
    const entry = { status: 'idle', promise: null, template: null, error: null };
    this.cache.set(key, entry);
    this.stats.total = Math.max(this.stats.total, this.cache.size);
    if (!model || !model.file) {
      entry.status = 'error'; entry.error = 'manifest kaydı yok';
      entry.promise = Promise.resolve(null);
      console.warn('[AssetManager] "' + key + '" manifestte bulunamadı');
      this._emit();
      return entry.promise;
    }
    const url = new URL(this.baseUrl + model.file, document.baseURI).href;
    entry.status = 'loading';
    entry.promise = new Promise((resolve) => {
      this.loader.load(url, (gltf) => {
        try {
          entry.template = this._prepareTemplate(gltf);
          entry.template.key = key;
          entry.status = 'ready';
          this._version++;
        } catch (e) {
          entry.status = 'error'; entry.error = e.message;
          console.warn('[AssetManager] "' + key + '" hazırlanamadı: ' + e.message);
        }
        this._emit(); resolve(entry.template);
      }, undefined, (err) => {
        entry.status = 'error';
        entry.error = (err && (err.message || err.type)) || 'ağ hatası';
        console.warn('[AssetManager] "' + key + '" yüklenemedi (' + model.file + '): ' + entry.error);
        this._emit(); resolve(null);          // çağıran prosedürel modele düşer
      });
    });
    this._emit();
    return entry.promise;
  }

  /* ---------- TOPLU YÜKLEME ---------- */
  async preload(keys, opts = {}) {
    const unique = [...new Set(keys)].filter((k) => this.getModel(k));
    const total = unique.length;
    this.stats.total = Math.max(this.stats.total, this.cache.size + total);
    let done = 0; const failed = [];
    const conc = Math.max(1, opts.concurrency || 6);
    let idx = 0;
    const report = (key, ok) => {
      done++;
      if (!ok) failed.push(key);
      if (opts.onProgress) { try { opts.onProgress({ done, total, key, ok, failed: failed.slice() }); } catch (_) {} }
    };
    const worker = async () => {
      while (idx < unique.length) {
        const key = unique[idx++];
        const res = await this.loadKey(key);
        report(key, !!res);
      }
    };
    await Promise.all(Array.from({ length: Math.min(conc, total || 1) }, worker));
    this._emit();
    return { total, failed };
  }

  async preloadRoles(roleIds, opts = {}) {
    const keys = [];
    for (const id of roleIds) for (const k of this.roleVariants(id)) keys.push(k);
    return this.preload(keys, opts);
  }

/* ---------- ÇALIŞMA ZAMANI ERİŞİM ---------- */
  template(key) { const e = this.cache.get(key); return e && e.status === 'ready' ? e.template : null; }
  ready(key) { return !!this.template(key); }

  /* Rol + LOD + varyant → { key, template } veya null (fallback). */
  resolve(roleId, tier, variantIndex = 0) {
    const loaded = this.roleVariants(roleId).filter((k) => this.template(k));
    if (!loaded.length) return null;
    const base = this.roleLodKey(roleId, tier);
    let key;
    if (loaded.length === 1) key = loaded[0];
    else if (base && this.template(base) && variantIndex < 0) key = base;
    else key = loaded[Math.abs(variantIndex) % loaded.length];
    return { key, template: this.template(key) };
  }

  /* Tek bir model klonu üretir; pivot tabanı y=0, yatay merkez 0.
     opts: { scale, targetSize, rotationY, position:{x,y,z}, x,y,z } */
  instantiate(key, opts = {}) {
    const t = this.template(key);
    if (!t) return null;
    const holder = new THREE.Group();
    // İskeletli modeller SkeletonUtils.clone ile kopyalanmalı (aksi halde kemikler paylaşılır).
    const clone = t.skinned ? skeletonClone(t.group) : t.group.clone(true);
    // raw: pivot normalizasyonu YAPILMAZ (gemi gövdeleri oyun koordinatında export edildi).
    if (!opts.raw) {
      clone.position.x -= t.center.x;
      clone.position.y -= t.baseY;
      clone.position.z -= t.center.z;
    }
    holder.add(clone);
    let s = opts.raw ? 1 : (opts.scale || 1);
    if (!opts.raw && opts.targetSize && t.sizeMax) s = opts.targetSize / t.sizeMax;
    if (!opts.raw && opts.targetHeight && t.size.y) s = opts.targetHeight / t.size.y;
    holder.scale.setScalar(s);
    if (opts.rotationY) holder.rotation.y = opts.rotationY;
    if (opts.position) holder.position.copy(opts.position);
    else holder.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
    if (opts.castShadow === false) holder.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    if (opts.receiveShadow === false) holder.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
    holder.userData.assetKey = key;
    holder.userData.dims = { x: t.size.x * s, y: t.size.y * s, z: t.size.z * s };
    // Animasyonlu klon (ör. NPC): mixer klonun kökünde çalışır.
    if (opts.animate && t.animations && t.animations.length) {
      try {
        const mixer = new THREE.AnimationMixer(clone);
        const clip = t.animations.find((a) => /idle|walk|swim/i.test(a.name || '')) || t.animations[0];
        mixer.clipAction(clip).play();
        this._mixers.push({ mixer, speed: opts.animSpeed || 1 });
        holder.userData.mixer = mixer; holder.userData.clip = clip.name || '';
      } catch (_) {}
    }
    return holder;
  }

  /* Tek bir rol için rastgele/örnek klonu. */
  instantiateRole(roleId, tier, opts = {}) {
    const r = this.resolve(roleId, tier, opts.variant != null ? opts.variant : 0);
    if (!r) return null;
    return this.instantiate(r.key, opts);
  }

  hasAnimation(key) { const t = this.template(key); return !!(t && t.animations && t.animations.length); }
  updateMixers(dt) { for (const m of this._mixers) { try { m.mixer.update(dt * (m.speed || 1)); } catch (_) {} } }
  clearMixers() { for (const m of this._mixers) { try { m.mixer.stopAllAction(); } catch (_) {} } this._mixers.length = 0; }

/* ---------- INSTANCED MESH ÜRETİMİ (draw call ↓) ----------
     transforms: [{ x,y,z, rotX?,rotY?,rotZ?, scale?, sx?,sy?,sz? }]
     Aynı geometriyi tek InstancedMesh'te çizer; materyal başına 1 mesh. */
  buildInstances(key, transforms, opts = {}) {
    const t = this.template(key);
    if (!t || !transforms || !transforms.length) return [];
    const buckets = new Map();
    t.group.updateMatrixWorld(true);
    const offset = new THREE.Matrix4().makeTranslation(-t.center.x, -t.baseY, -t.center.z);
    t.group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      let g;
      try { g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); } catch (_) { return; }
      const keep = ['position'];
      if (g.attributes.normal) keep.push('normal'); else { g.computeVertexNormals(); keep.push('normal'); }
      if (g.attributes.uv) keep.push('uv');
      for (const name of Object.keys(g.attributes)) if (keep.indexOf(name) < 0) g.deleteAttribute(name);
      if (!g.attributes.uv) { const n = g.attributes.position.count; g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); }
      o.updateWorldMatrix(true, false);
      const m = new THREE.Matrix4().multiplyMatrices(offset, o.matrixWorld);
      g.applyMatrix4(m);
      const mat = Array.isArray(o.material) ? (o.material[0] || new THREE.MeshStandardMaterial())
        : (o.material || new THREE.MeshStandardMaterial());
      const b = buckets.get(mat.uuid) || { material: mat, geoms: [] };
      b.geoms.push(g); buckets.set(mat.uuid, b);
    });
    const out = [], count = transforms.length;
    for (const { material, geoms } of buckets.values()) {
      let merged = null;
      try { merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false); } catch (_) { merged = null; }
      if (!merged) { console.warn('[AssetManager] birleştirme başarısız: ' + key); continue; }
      const im = new THREE.InstancedMesh(merged, material, count);
      im.castShadow = opts.castShadow !== false;
      im.receiveShadow = opts.receiveShadow !== false;
      im.frustumCulled = true;
      if (im.instanceMatrix.setUsage) im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(),
        pos = new THREE.Vector3(), scl = new THREE.Vector3(), e = new THREE.Euler();
      for (let i = 0; i < count; i++) {
        const tr = transforms[i];
        const s = (tr.scale != null ? tr.scale : 1) * (opts.scale || 1);
        pos.set(tr.x || 0, tr.y || 0, tr.z || 0);
        e.set(tr.rotX || 0, tr.rotY || 0, tr.rotZ || 0);
        q.setFromEuler(e);
        scl.set(s * (tr.sx || 1), s * (tr.sy || 1), s * (tr.sz || 1));
        mtx.compose(pos, q, scl);
        im.setMatrixAt(i, mtx);
      }
      im.instanceMatrix.needsUpdate = true;
      if (typeof im.computeBoundingSphere === 'function') im.computeBoundingSphere();
      out.push(im);
    }
    return out;
  }

  /* ---------- TEMİZLİK ---------- */
  dispose(key) {
    const e = this.cache.get(key);
    if (!e || !e.template) { this.cache.delete(key); return; }
    const mats = new Set();
    e.template.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry) o.geometry.dispose();
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of arr) if (m) mats.add(m);
    });
    for (const m of mats) {
      for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture && v.dispose) v.dispose(); }
      if (m.dispose) m.dispose();
    }
    this.cache.delete(key);
    this._emit();
  }
  disposeUnused(activeKeys) {
    const keep = activeKeys instanceof Set ? activeKeys : new Set(activeKeys || []);
    for (const [key, e] of [...this.cache.entries()]) {
      if (e.status === 'ready' && !keep.has(key)) this.dispose(key);
    }
  }
  disposeAll() { this.clearMixers(); for (const key of [...this.cache.keys()]) this.dispose(key); }

  getStats() {
    return {
      manifestModels: this.manifest ? Object.keys(this.manifest.models).length : 0,
      manifestRoles: this.manifest ? Object.keys(this.manifest.roles).length : 0,
      cache: this.cache.size, ready: this.stats.ready, loading: this.stats.loading,
      failed: this.stats.failed, failedList: this.stats.failedList.slice(),
      version: this._version
    };
  }
}