/* ============================================================
   AÇIK DENİZ — PRESTİJ SİSTEMİ (modül)
   ------------------------------------------------------------
   - Kayıt sürümü (saveVersion 2): eski ilerleme kayıtları yeni
     Prestij sistemine geçişte BİR KEZ sıfırlanır (yedek alınır,
     ayarlar korunur, yarıda kalırsa kaldığı yerden tamamlanır).
   - Prestij seviyesi / puanı / kalıcı para çarpanı profil kaydında
     tutulur (acikdeniz_profile_v2) → dünya kayıtları sıfırlansa da korunur.
   - İçerik kilitleri (gemi / yükseltme / işçi / atölye) Prestij
     seviyesine bağlıdır; açılan içerik kalıcı olarak kaydedilir.
   - Arayüz: Kaptanlık → Prestij sekmesi, karşılama bildirimi ve
     4 aşamalı prestij animasyonu.

   script.js bu modülü `Prestige.init({ ...deps })` ile başlatır
   (multiplayer.js ile aynı bağımlılık enjeksiyonu deseni).
   ============================================================ */

/* ---- KALICI ANAHTARLAR (script.js'teki kayıt anahtarlarıyla aynı) ---- */
const PROFILE_KEY = 'acikdeniz_profile_v2';
const SAVE_VERSION = 2;
const BACKUP_PREFIX = 'acikdeniz_backup_v2_';
const WORLD_SAVE_PREFIX = 'acikdeniz_world_save_';
const WORLDS_KEY = 'acikdeniz_worlds_v1';
const LEGACY_SAVE_KEY = 'acikdeniz_save_v1';
const LASTW_KEY = 'acikdeniz_lastworld_v1';

/* ---- PRESTİJ EKONOMİSİ ---- */
const MAX_PRESTIGE = 10;
const MUL_TABLE = [1.0, 1.2, 1.3, 1.4, 1.5, 1.6];   // seviye 0..5
const MUL_CAP = 1.85;                                // seviye 6+ için üst sınır

/* ---- İÇERİK KİLİTLERİ (Prestij seviyesine göre) ----
   Gemi indeksleri fleet-models.js SHIP_BUILDERS sırasıyla aynıdır.
   P0 (varsayılan): 0,1,2,3,6,7,15,16  → başlangıç gemileri
   P1: 4,5,8,10,14,20                  → gelişmiş gemiler
   P2: 9,11,12,21                      → ağır / savaş gemileri
   P3: 13,17,18                        → büyük gemiler
   P4: 19                              → Mega Yat
   P5: 22                              → Kraliyet İncisi (efsanevi) */
const SHIP_PRESTIGE = {
  4: 1, 5: 1, 8: 1, 10: 1, 14: 1, 20: 1,
  9: 2, 11: 2, 12: 2, 21: 2,
  13: 3, 17: 3, 18: 3,
  19: 4,
  22: 5
};
const WORKER_PRESTIGE = [0, 1, 2, 3];        // Çırak / Tecrübeli / Usta / Sürat
const INGOT_PRESTIGE = [0, 2, 3];            // Çırak / Usta / Baş Dökümcü
const WORKER_NAMES = ['Çırak Kaptan', 'Tecrübeli Kaptan', 'Usta Kaptan', 'Sürat Kaptanı'];
const INGOT_NAMES = ['Çırak Külçeci', 'Usta Külçeci', 'Baş Dökümcü'];
const UPGRADE_PRESTIGE_ONLY = { auto: 1, salvage: 1 };   // bu yükseltmeler P1'de açılır
const UPGRADE_LV3_PRESTIGE = 2;                           // 3. kademe (max) P2'de açılır
const WORKSHOP_PRESTIGE = 2;                              // Atölye P2'de açılır

/* ---- GEREKSİNİM TABLOSU ----
   Her satır, o seviyeden BİR SONRAKİ prestije geçiş şartlarıdır.
   (earned = bu dönemde kazanılan toplam para) */
const REQ_TABLE = [
  { earned: 50000,   ships: 2,  upgrades: 4,  career: 1, level: 5 },      // para gereksinimleri %50 azaltıldı
  { earned: 175000,  ships: 4,  upgrades: 10, career: 2, level: 10 },
  { earned: 375000,  ships: 7,  upgrades: 16, career: 3, level: 14, workers: 2 },
  { earned: 750000,  ships: 10, upgrades: 22, career: 4, level: 20, workers: 3 },
  { earned: 1500000, ships: 14, upgrades: 28, career: 5, level: 28, workshop: true }
];

/* ---- SIFIRLAMA LİSTESİ (animasyon Aşama 1) ---- */
const RESET_ITEMS = [
  { ico: '🎒', name: 'Envanter' },
  { ico: '💰', name: 'Para' },
  { ico: '🚢', name: 'Gemiler' },
  { ico: '🔧', name: 'Gemi yükseltmeleri' },
  { ico: '👷', name: 'İşçiler' },
  { ico: '📈', name: 'Normal ilerleme' }
];

/* ============================================================
   DURUM
   ============================================================ */
let deps = null;
let profile = null;
let _saveTimer = 0, _dirty = false;
let _ui = null;          // Kaptanlık → Prestij ekranı DOM referansları
let _anim = null;        // aktif prestij animasyonu
let _noticeBound = false;

const fmt = n => Math.round(+n || 0).toLocaleString('tr-TR');
const clampInt = (v, a, b) => { v = Math.floor(+v || 0); return Math.min(b, Math.max(a, v)); };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---- localStorage yardımcıları ---- */
function LS() { return (deps && deps.storage) || (typeof localStorage !== 'undefined' ? localStorage : null); }
function lsGet(k) { const s = LS(); try { return s ? s.getItem(k) : null; } catch (_) { return null; } }
function lsSet(k, v) { const s = LS(); try { if (!s) return false; s.setItem(k, v); return true; } catch (_) { return false; } }
function lsRemove(k) { const s = LS(); try { if (s) s.removeItem(k); } catch (_) {} }
function lsKeys() {
  const s = LS(), out = [];
  try { if (s) for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k) out.push(k); } } catch (_) {}
  return out;
}
/* ============================================================
   PROFİL (kalıcı Prestij verisi)
   ============================================================ */
function blankPR() {
  return { level: 0, points: 0, runEarned: 0, lifetimeEarned: 0, count: 0, unlocked: {}, pending: null, shop: {} };
}
function normalizePR(src) {
  const pr = Object.assign({}, blankPR(), (src && typeof src === 'object') ? src : {});
  pr.level = clampInt(pr.level, 0, MAX_PRESTIGE);
  pr.points = Math.max(0, Math.floor(+pr.points || 0));
  pr.runEarned = Math.max(0, Math.floor(+pr.runEarned || 0));
  pr.lifetimeEarned = Math.max(0, Math.floor(+pr.lifetimeEarned || 0));
  pr.count = Math.max(0, pr.count | 0);
  pr.unlocked = (pr.unlocked && typeof pr.unlocked === 'object') ? pr.unlocked : {};
  pr.shop = (pr.shop && typeof pr.shop === 'object') ? pr.shop : {};
  pr.pending = (pr.pending && typeof pr.pending === 'object' && (pr.pending.to | 0) > 0) ? pr.pending : null;
  return pr;
}
function defaultProfile() {
  return {
    v: 1,
    saveVersion: SAVE_VERSION,
    migration: { done: true, migrated: false, backupKey: null, at: 0 },
    notice: { version: 2, pending: false, ack: true },
    prestige: blankPR(),            // ESKİ global prestij (tek sefer yeni dünya bazlı yapıya tohum olur)
    worlds: {},                    // dünya id → prestij durumu (her dünya kendi seviye/puanına sahip)
    legacySeedUsed: false
  };
}
function normalizeProfile(p) {
  const d = defaultProfile();
  const out = Object.assign({}, d, (p && typeof p === 'object') ? p : {});
  out.migration = Object.assign({}, d.migration, (p && p.migration) || {});
  out.notice = Object.assign({}, d.notice, (p && p.notice) || {});
  out.prestige = normalizePR(p && p.prestige);
  out.worlds = {};
  if (p && p.worlds && typeof p.worlds === 'object') {
    for (const k of Object.keys(p.worlds)) out.worlds[k] = normalizePR(p.worlds[k]);
  }
  out.legacySeedUsed = !!(p && p.legacySeedUsed);
  out.saveVersion = Math.max(SAVE_VERSION, out.saveVersion | 0);
  return out;
}
function saveProfileNow() {
  _dirty = false;
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = 0; }
  if (!profile) return false;
  return lsSet(PROFILE_KEY, JSON.stringify(profile));
}
function scheduleSave() {
  _dirty = true;
  if (_saveTimer) return;
  _saveTimer = setTimeout(() => { _saveTimer = 0; if (_dirty) saveProfileNow(); }, 1200);
}
function flush() { if (_dirty) saveProfileNow(); }

/* ============================================================
   DÜNYA BAZLI PRESTİJ + MP ORTAK PRESTİJ DURUMU
   ------------------------------------------------------------
   - Her dünya kendi Prestij seviyesi/puanını taşır (profile.worlds[worldId]).
   - Eski global profile.prestige ilk açılan dünyaya bir kez tohumlanır.
   - MP'de sunucudan gelen ortak seviye/puan/katkılar _mp içinde tutulur.
   ============================================================ */
let _worldId = null;     // aktif dünya kimliği
let _mp = null;          // MP ortak prestij anlık görüntüsü
let _mpAsked = false;    // bu istemci prestij onayı başlattı mı
function worldPKey(id) { return String(id == null ? '__default__' : id); }
function ensureWorldPR(id) {
  if (!profile) return blankPR();
  if (!profile.worlds || typeof profile.worlds !== 'object') profile.worlds = {};
  const k = worldPKey(id);
  if (!profile.worlds[k]) {
    let seed = null;
    const isRealWorld = (id != null && String(id) !== '__default__');
    // Eski global prestij → ilk gerçek dünyaya tek seferlik taşınır
    if (!profile.legacySeedUsed && isRealWorld) {
      profile.legacySeedUsed = true;
      const lp = profile.prestige;
      if (lp && (lp.level > 0 || lp.points > 0 || lp.lifetimeEarned > 0 || lp.runEarned > 0 ||
                 (lp.unlocked && Object.keys(lp.unlocked).length) || lp.pending)) {
        seed = normalizePR(lp);
      }
    }
    profile.worlds[k] = seed || blankPR();
    if (seed || isRealWorld) saveProfileNow();
  }
  return profile.worlds[k];
}
function currentPR() { return ensureWorldPR(_worldId); }
function setWorld(id) {
  _worldId = (id == null ? null : String(id));
  if (!profile) return;
  const pr = ensureWorldPR(_worldId);
  unlockUpTo(pr.level);
  refreshLive();
}
function mpActive() { return !!(deps && deps.isMp && deps.isMp() && _mp); }
function mpPlayers() {
  if (!mpActive() || !_mp || !Array.isArray(_mp.players) || !_mp.players.length) return null;
  return _mp.players;
}
/* Sunucudan gelen ortak prestij anlık görüntüsünü uygular. */
function applyMpShared(m) {
  if (!m || typeof m !== 'object' || !profile) return;
  _mp = {
    level: clampInt(m.level, 0, MAX_PRESTIGE),
    points: Math.max(0, Math.floor(+m.points || 0)),
    count: Math.max(0, m.count | 0),
    period: Math.max(0, (m.period !== undefined ? m.period : m.count) | 0),
    earnedTotal: Math.max(0, Math.floor(+m.earnedTotal || 0)),
    players: Array.isArray(m.players) ? m.players.map(p => ({
      id: String(p.id == null ? '' : p.id), name: String(p.name || 'Kaptan'),
      earned: Math.max(0, Math.floor(+p.earned || 0)),
      owned: Math.max(0, p.owned | 0), upg: Math.max(0, p.upg | 0),
      career: Math.max(0, p.career | 0), level: Math.max(0, p.level | 0),
      workers: Math.max(0, p.workers | 0), ingotWorkers: Math.max(0, p.ingotWorkers | 0),
      workshop: p.workshop ? 1 : 0
    })) : []
  };
  const pr = currentPR();
  let changed = false;
  if (pr.level !== _mp.level) { pr.level = _mp.level; changed = true; }
  if (pr.points !== _mp.points) { pr.points = _mp.points; changed = true; }
  if (changed) {
    // MP'de kilitler HERKESTE AYNI: yalnız ortak seviyenin açtığı içerikler açık kalır
    pr.unlocked = {};
    unlockUpTo(pr.level);
    saveProfileNow();
    try { if (deps && deps.onMpSharedChange) deps.onMpSharedChange(); } catch (_) {}
  }
  refreshLive();
}
function clearMp() {
  _mp = null; _mpAsked = false;
  try { if (deps && deps.onMpAskClose) deps.onMpAskClose(); } catch (_) {}
  refreshLive();
}
function resetMpAsk() { _mpAsked = false; refreshLive(); }
function runEarned() { return profile ? (currentPR().runEarned | 0) : 0; }
function mpPeriod() { return _mp ? (_mp.period | 0) : 0; }
function resetEarned() {
  if (!profile) return;
  const pr = currentPR();
  pr.runEarned = 0;
  saveProfileNow();
  refreshLive();
}
/* MP: tüm kaptanlar kabul etti → sunucunun verdiği ortak seviye/puan uygulanır,
   lokal ilerleme sıfırlanır ve prestij animasyonu herkeste oynatılır. */
function applyMpPrestigeGo(m) {
  if (!m || !profile) return false;
  _mpAsked = false;
  const from = clampInt(m.from, 0, MAX_PRESTIGE - 1);
  const to = clampInt(m.to, 0, MAX_PRESTIGE);
  const gained = Math.max(0, Math.floor(+m.gained || 0));
  const pointsTotal = Math.max(0, Math.floor(+m.points || 0));
  if (_mp) {
    if (m.period !== undefined) { _mp.period = Math.max(0, m.period | 0); _mp.count = Math.max(0, m.period | 0); }
    _mp.level = to; _mp.points = pointsTotal; _mp.earnedTotal = 0;
    if (Array.isArray(_mp.players)) for (const p of _mp.players) p.earned = 0;
  }
  const pr = currentPR();
  pr.level = to; pr.points = pointsTotal; pr.runEarned = 0;
  pr.count = (pr.count | 0) + 1; pr.pending = null;
  pr.unlocked = {};
  unlockUpTo(to);
  saveProfileNow();
  const tx = { id: m.voteId || ('prmp' + Date.now()), from, to, points: gained, at: Date.now(), stage: 'reset', mp: true };
  stopLive();
  if (typeof document !== 'undefined' && animRoot()) openOverlay(tx, 1);
  else { try { if (deps && deps.onPrestigeApplied) deps.onPrestigeApplied(tx); } catch (_) {} try { if (deps && deps.onPrestigeDone) deps.onPrestigeDone(tx); } catch (_) {} }
  return true;
}

/* ============================================================
   FAZ 1 — TEK SEFERLİK KAYIT DÖNEMİ GEÇİŞİ (saveVersion 2)
   ------------------------------------------------------------
   Akış (yarıda kesilse bile güvenli):
     1) profil yazılır: saveVersion 2 + migration.done=false (niyet)
     2) tüm eski acikdeniz_* kayıtları yedek anahtarına kopyalanır
     3) ilerleme anahtarları silinir (ayarlar / MP yapılandırması korunur)
     4) migration.done=true + notice.pending (eski oyuncuysa)
   Herhangi bir adımda kesilirse bir sonraki açılışta 2-4 tekrarlanır
   (silme işlemi idempotenttir; yedek silinmez).
   ============================================================ */
function hasLegacyProgress() {
  return lsKeys().some(k => k === WORLDS_KEY || k === LEGACY_SAVE_KEY || k.indexOf(WORLD_SAVE_PREFIX) === 0);
}
function makeBackup() {
  const snap = {};
  for (const k of lsKeys()) {
    if (k === PROFILE_KEY || k.indexOf(BACKUP_PREFIX) === 0) continue;
    try { snap[k] = lsGet(k); } catch (_) {}
  }
  const payload = JSON.stringify({ v: SAVE_VERSION, at: Date.now(), keys: snap });
  const key = BACKUP_PREFIX + Date.now().toString(36);
  if (!lsSet(key, payload)) return null;
  // yazımı doğrula (bozuk/yarım yedekle silme yapılmaz)
  try { if (lsGet(key) !== payload) { lsRemove(key); return null; } } catch (_) { return null; }
  return key;
}
function clearProgressKeys() {
  lsRemove(WORLDS_KEY);
  lsRemove(LEGACY_SAVE_KEY);
  lsRemove(LASTW_KEY);
  for (const k of lsKeys()) if (k.indexOf(WORLD_SAVE_PREFIX) === 0) lsRemove(k);
}
function finishMigration(migrated) {
  if (!profile.migration.backupKey) {
    const bk = makeBackup();
    if (!bk) { profile.migration.done = false; saveProfileNow(); return false; }  // yedek yok → silme yok
    profile.migration.backupKey = bk;
    profile.migration.migrated = !!migrated;
    saveProfileNow();
  }
  clearProgressKeys();
  profile.migration.done = true;
  profile.migration.migrated = !!profile.migration.migrated;
  profile.notice = { version: 2, pending: !!profile.migration.migrated, ack: !profile.migration.migrated };
  saveProfileNow();
  return true;
}
function migrateIfNeeded() {
  const raw = lsGet(PROFILE_KEY);
  let stored = null;
  try { stored = raw ? JSON.parse(raw) : null; } catch (_) { stored = null; }

  if (stored && (stored.saveVersion | 0) >= SAVE_VERSION) {
    profile = normalizeProfile(stored);
    if (profile.migration.done === false) finishMigration(profile.migration.migrated);   // yarıda kalan geçişi tamamla
    if (_worldId != null) backfillUnlocks();     // aktif dünya belli olunca (setWorld) kilitler zaten açılır
    return profile;
  }

  const hadOld = hasLegacyProgress();
  profile = normalizeProfile(stored && typeof stored === 'object' ? stored : null);
  profile.v = 1;
  profile.saveVersion = SAVE_VERSION;
  profile.migration = { done: false, migrated: hadOld, backupKey: null, at: Date.now() };
  profile.notice = { version: 2, pending: false, ack: true };
  profile.prestige = Object.assign(defaultProfile().prestige, profile.prestige, { pending: null, runEarned: 0 });
  saveProfileNow();                         // 1) niyet kaydı

  if (!hadOld) {                            // yeni oyuncu: sıfırlanacak eski veri yok
    profile.migration.done = true;
    saveProfileNow();
    return profile;
  }
  finishMigration(true);                    // 2-4) yedek + temizlik + tamam + bildirim
  return profile;
}
/* ============================================================
   PRESTİJ EKONOMİSİ
   ============================================================ */
function multiplierFor(level) {
  const lv = Math.max(0, Math.floor(+level || 0));
  let v;
  if (lv < MUL_TABLE.length) v = MUL_TABLE[lv];
  else v = Math.min(MUL_CAP, MUL_TABLE[MUL_TABLE.length - 1] + (lv - (MUL_TABLE.length - 1)) * 0.05);
  return Math.round(v * 100) / 100;          // kayan nokta artıklarını temizle (1.6500000000000001 → 1.65)
}
function moneyMul() { return multiplierFor(profile ? currentPR().level : 0); }
function mulLabel(m) { return '×' + (+m || 1).toFixed(2).replace(/0$/, ''); }
function pointsGain(nextLevel) { return 1 + Math.floor(Math.max(0, nextLevel | 0) / 4); }

/* Bir para kazancına çarpanı UYGULAR ve "bu dönem kazanılan" sayacına ekler.
   Aynı kazanç için yalnız bir kez çağrılmalıdır (tek gelir noktası). */
function gain(base) {
  base = Math.max(0, Math.round(+base || 0));
  if (!base || !profile) return base;
  const out = Math.max(1, Math.round(base * moneyMul()));
  recordEarn(out);
  return out;
}
function recordEarn(amount) {
  amount = Math.max(0, Math.round(+amount || 0));
  if (!amount || !profile) return;
  const pr = currentPR();
  pr.runEarned += amount;
  pr.lifetimeEarned += amount;
  scheduleSave();
  refreshLive();
}

/* ============================================================
   İÇERİK KİLİTLERİ
   ============================================================ */
function contentIdsForLevel(lv) {
  const ids = [];
  for (const k in SHIP_PRESTIGE) if (SHIP_PRESTIGE[k] === lv) ids.push('ship:' + k);
  WORKER_PRESTIGE.forEach((v, i) => { if (v === lv) ids.push('worker:' + i); });
  INGOT_PRESTIGE.forEach((v, i) => { if (v === lv) ids.push('ingot:' + i); });
  if (lv === 1) { ids.push('upg:auto', 'upg:salvage'); }
  if (lv === 2) { ids.push('upg:lv3', 'workshop'); }
  return ids;
}
function unlockUpTo(level) {
  if (!profile) return;
  const pr = currentPR();
  const u = pr.unlocked || (pr.unlocked = {});
  for (let lv = 1; lv <= (level | 0); lv++) for (const id of contentIdsForLevel(lv)) u[id] = true;
}
function backfillUnlocks() {
  if (!profile) return;
  const pr = currentPR();
  if (pr.level > 0) unlockUpTo(pr.level);
}
function isContentUnlocked(id, reqLevel) {
  if ((reqLevel | 0) <= 0) return true;
  if (!profile) return false;
  const pr = currentPR();
  if (pr.level >= (reqLevel | 0)) return true;
  return !!(pr.unlocked && pr.unlocked[id]);
}
function shipReq(i) { return SHIP_PRESTIGE[i | 0] | 0; }
function shipUnlocked(i) { const r = shipReq(i); return r <= 0 || isContentUnlocked('ship:' + (i | 0), r); }
function workerReq(t) { return WORKER_PRESTIGE[clampInt(t, 0, WORKER_PRESTIGE.length - 1)] | 0; }
function workerUnlocked(t) { const r = workerReq(t); return r <= 0 || isContentUnlocked('worker:' + clampInt(t, 0, WORKER_PRESTIGE.length - 1), r); }
function ingotWorkerReq(t) { return INGOT_PRESTIGE[clampInt(t, 0, INGOT_PRESTIGE.length - 1)] | 0; }
function ingotWorkerUnlocked(t) { const r = ingotWorkerReq(t); return r <= 0 || isContentUnlocked('ingot:' + clampInt(t, 0, INGOT_PRESTIGE.length - 1), r); }
function upgradeReq(key, targetLevel) {
  let r = 0;
  if (UPGRADE_PRESTIGE_ONLY[key]) r = Math.max(r, UPGRADE_PRESTIGE_ONLY[key]);
  if ((targetLevel | 0) >= 3) r = Math.max(r, UPGRADE_LV3_PRESTIGE);
  return r;
}
function upgradeUnlocked(key, targetLevel) {
  const r = upgradeReq(key, targetLevel);
  if (r <= 0) return true;
  const id = ((targetLevel | 0) >= 3 && r === UPGRADE_LV3_PRESTIGE) ? 'upg:lv3' : ('upg:' + key);
  return isContentUnlocked(id, r);
}
function workshopUnlocked() { return isContentUnlocked('workshop', WORKSHOP_PRESTIGE); }
function lockText(req) { return '🔒 Prestij ' + (req | 0) + ' gerekli'; }
/* ============================================================
   GEREKSİNİMLER & ÖDÜLLER
   ============================================================ */
function reqRow(level) {
  level = Math.max(0, level | 0);
  if (level < REQ_TABLE.length) return REQ_TABLE[level];
  const k = level - (REQ_TABLE.length - 1);                 // 5 → 1, 6 → 2 ...
  return {
    earned: REQ_TABLE[REQ_TABLE.length - 1].earned * Math.pow(2, k),
    ships: Math.min(23, 16 + (k - 1) * 2),
    upgrades: 33,
    career: 5,
    level: 40,
    workers: 3
  };
}
function requirementsFor(level) {
  const run = (deps && deps.getRunState && deps.getRunState()) || {};
  const row = reqRow(level);
  const pr = currentPR();
  const mp = mpActive();
  const players = mp ? mpPlayers() : null;
  // MP'de GEMİ / YÜKSELTME / KARİYER / SEVİYE / İŞÇİ / ATÖLYE şartları TOPLAM değil:
  // her kaptanın KENDİ durumu şartı karşılamalı → tüm oyuncuların MİNİMUMU kullanılır.
  const minStat = (key, localVal) => {
    if (!mp || !players || !players.length) return Math.max(0, Math.floor(+localVal || 0));
    let m = Infinity;
    for (const p of players) { const v = Math.max(0, Math.floor(+p[key] || 0)); if (v < m) m = v; }
    return isFinite(m) ? m : Math.max(0, Math.floor(+localVal || 0));
  };
  const earned = mp ? Math.max(0, Math.floor(+(_mp && _mp.earnedTotal) || 0)) : Math.max(0, pr.runEarned | 0);
  const out = [];
  const mk = (id, icon, title, desc, cur, need, unit) => {
    cur = Math.max(0, Math.floor(+cur || 0)); need = Math.max(1, Math.floor(+need || 1));
    out.push({ id, icon, title, desc, cur, need, unit, pct: Math.min(1, cur / need), done: cur >= need });
  };
  mk('earned', '💰', mp ? 'Toplam para kazanma (tüm kaptanlar)' : 'Toplam para kazanma',
    (mp ? 'Tüm kaptanlar birlikte ' : 'Bu dönemde ') + fmt(row.earned) + ' ₺ kazan', earned, row.earned, 'money');
  mk('ships', '🚢', 'Gemi filosu',
    (mp ? 'Her kaptanın ' + row.ships + ' gemisi olmalı' : row.ships + ' gemiye sahip ol'),
    mp ? minStat('owned', run.ownedCount) : (run.ownedCount | 0), row.ships, 'count');
  mk('upgrades', '🔧', 'Gemi yükseltmeleri',
    (mp ? 'Her kaptanın ' + row.upgrades + ' yükseltme seviyesi olmalı' : 'Toplam ' + row.upgrades + ' yükseltme seviyesi'),
    mp ? minStat('upg', run.upgradeLevels) : (run.upgradeLevels | 0), row.upgrades, 'count');
  mk('career', '🎖️', 'Kariyer',
    (mp ? 'Her kaptan kariyer ' + row.career + '. aşamayı tamamlamalı' : 'Kariyer ' + row.career + '. aşamayı tamamla'),
    mp ? minStat('career', run.careerStage) : (run.careerStage | 0), row.career, 'count');
  mk('level', '⭐', 'Kaptan seviyesi',
    (mp ? 'Her kaptan ' + row.level + '. seviyeye ulaşmalı' : 'Seviye ' + row.level + '\'e ulaş'),
    mp ? minStat('level', run.level) : (run.level | 0), row.level, 'count');
  if (row.workers) mk('workers', '👷', 'İşçi kaptanlar',
    (mp ? 'Her kaptanın ' + row.workers + ' işçi kaptanı olmalı' : row.workers + ' işçi kaptan çalıştır'),
    mp ? minStat('workers', run.workers) : (run.workers | 0), row.workers, 'count');
  if (row.workshop) mk('workshop', '🔥', 'Atölye',
    (mp ? 'Her kaptanın atölyesi olmalı' : 'Atölyeyi satın al'),
    mp ? minStat('workshop', run.workshopOwned ? 1 : 0) : (run.workshopOwned ? 1 : 0), 1, 'count');
  return out;
}
function shipNameOf(i) { try { return (deps && deps.shipName && deps.shipName(i)) || ('Gemi #' + i); } catch (_) { return 'Gemi #' + i; } }

function rewardsFor(nextLevel) {
  nextLevel = Math.max(1, nextLevel | 0);
  const out = [];
  out.push({ icon: '💸', name: 'Kalıcı para çarpanı ' + mulLabel(multiplierFor(nextLevel)),
    desc: 'Balıkçılık, ticaret, kargo, işçi ve görev gelirlerine kalıcı çarpan uygulanır' });
  const pts = pointsGain(nextLevel);
  out.push({ icon: '⭐', name: '+' + pts + ' Prestij Puanı',
    desc: 'Prestij puanları kalıcıdır — Prestij mağazasında kullanılabilir' });

  const ships = Object.keys(SHIP_PRESTIGE).filter(k => SHIP_PRESTIGE[k] === nextLevel).map(k => +k);
  if (ships.length) out.push({ icon: '🚢', name: ships.length + ' yeni gemi açılır',
    desc: ships.map(i => shipNameOf(i)).join(', ') });

  const wk = WORKER_PRESTIGE.map((v, i) => v === nextLevel ? i : -1).filter(i => i >= 0);
  const ig = INGOT_PRESTIGE.map((v, i) => v === nextLevel ? i : -1).filter(i => i >= 0);
  const workersTxt = wk.map(i => WORKER_NAMES[i]).concat(ig.map(i => INGOT_NAMES[i]));
  if (workersTxt.length) out.push({ icon: '👷', name: 'Yeni işçi kademesi',
    desc: workersTxt.join(', ') + ' işe alınabilir' });

  const extras = [];
  if (nextLevel === 1) extras.push({ icon: '🔧', name: 'Yeni yükseltmeler',
    desc: 'Otopilot Kontrol Ünitesi ve Hazine Ustası açılır' });
  if (nextLevel === 2) {
    extras.push({ icon: '🔧', name: 'Yükseltmelerde Lv3 kademesi',
      desc: 'Tüm gemi yükseltmeleri 3. seviyeye çıkabilir' });
    extras.push({ icon: '🏭', name: 'Atölye açılır',
      desc: 'Külçe üretim tesisi satın alınabilir' });
  }
  if (nextLevel === 5) extras.push({ icon: '👑', name: 'Efsanevi sınıf',
    desc: 'Kraliyet İncisi — filonun zirvesi' });
  if (nextLevel > 5) extras.push({ icon: '🏆', name: 'Prestij kademesi ' + nextLevel,
    desc: 'Yeni prestij kademesi ve daha yüksek kalıcı çarpan' });
  for (const e of extras) out.push(e);

  // Aşama 3 akıcı kalsın: en fazla 5 kart (fazlası tek kartta toplanır)
  if (out.length > 5) {
    const tail = out.splice(4);
    out.push({ icon: '🎁', name: 'Diğer açılanlar', desc: tail.map(r => r.name).join(' · ') });
  }
  return out;
}
/* ============================================================
   PRESTİJ DURUMU
   ============================================================ */
function level() { return profile ? currentPR().level : 0; }
function points() { return profile ? currentPR().points : 0; }
/* Prestij SEVİYESİNİ artırır (sandbox / test kancası). Yeni seviyeye kadar tüm içerik
   kilitlerini (gemi/yükseltme/işçi/atölye) kalıcı olarak açar; puanlara dokunmaz.
   Yarım kalan prestij işlemi (pending) varsa seviyeyi değiştirmez. Yeni seviyeyi döner. */
function addLevel(n) {
  n = Math.floor(+n || 0);
  if (!profile || n <= 0) return level();
  const pr = currentPR();
  if (pr.pending) return pr.level;                       // animasyon/yarım işlem sürerken dokunma
  const from = pr.level | 0;
  const to = Math.min(MAX_PRESTIGE, from + n);
  if (to <= from) return from;
  pr.level = to;
  unlockUpTo(to);
  saveProfileNow();
  try { if (deps && deps.onPrestigeApplied) deps.onPrestigeApplied({ sandbox: true, from, to, points: 0 }); } catch (_) {}
  refreshLive();
  return to;
}
function pendingTx() { const pr = profile ? currentPR() : null; return pr && pr.pending ? pr.pending : null; }
function canPrestige() {
  if (!profile || _anim) return false;
  const pr = currentPR();
  if (deps && deps.isMp && deps.isMp() && !_mp) return false;   // MP ortak verisi henüz gelmedi
  if (mpActive()) {
    if (_mpAsked) return false;
    if (pr.level >= MAX_PRESTIGE) return false;
    const reqs = requirementsFor(pr.level);
    return reqs.length > 0 && reqs.every(r => r.done);
  }
  if (pr.pending) return false;
  if (pr.level >= MAX_PRESTIGE) return false;
  const reqs = requirementsFor(pr.level);
  return reqs.length > 0 && reqs.every(r => r.done);
}
function isBusy() {
  if (_anim) return true;
  if (profile && currentPR().pending) return true;
  if (typeof document !== 'undefined') {
    const n = document.getElementById('prestigeNotice');
    if (n && n.classList.contains('open')) return true;
  }
  return false;
}

/* ============================================================
   FAZ 2 — BİLGİLENDİRME KUTUSU
   ============================================================ */
function showNotice() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('prestigeNotice'); if (!el) return;
  el.classList.add('open'); el.setAttribute('aria-hidden', 'false');
  if (!_noticeBound) {
    _noticeBound = true;
    const ok = document.getElementById('prNoticeOk');
    if (ok) ok.addEventListener('click', ackNotice);
  }
  const btn = document.getElementById('prNoticeOk'); if (btn) { try { btn.focus(); } catch (_) {} }
}
function hideNotice() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('prestigeNotice'); if (!el) return;
  el.classList.remove('open'); el.setAttribute('aria-hidden', 'true');
}
function ackNotice() {
  if (profile) {
    profile.notice.pending = false;
    profile.notice.ack = true;
    saveProfileNow();
  }
  hideNotice();
  try { if (deps && deps.uiClick) deps.uiClick(); } catch (_) {}
}

/* ============================================================
   FAZ 3 — PRESTİJ EKRANI (Kaptanlık → Prestij sekmesi)
   ============================================================ */
function stopLive() {
  if (_ui && _ui.timer) { clearInterval(_ui.timer); _ui.timer = 0; }
  _ui = null;
}
function reqValueText(r) {
  return r.unit === 'money'
    ? fmt(r.cur) + ' / ' + fmt(r.need) + ' ₺'
    : r.cur + ' / ' + r.need;
}
function buildEmblemSvg() {
  return '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M32 5.5 39 19.5l15.5 2.3-11.2 11 2.6 15.4L32 41.4 18.1 48.2l2.6-15.4-11.2-11L25 19.5 32 5.5Z"/>'
    + '<path d="M32 21v9"/><circle cx="32" cy="35" r="1.7"/></svg>';
}
function renderScreen(host) {
  stopLive();
  if (!host) return;
  host.innerHTML = '';
  if (!profile) return;
  const pr = currentPR();
  const lv = pr.level;
  const maxed = lv >= MAX_PRESTIGE;
  const curMul = multiplierFor(lv);
  const nextMul = multiplierFor(Math.min(MAX_PRESTIGE, lv + 1));

  const wrap = document.createElement('div');
  wrap.className = 'pr-wrap';

  /* ---- 1) ÜST BÖLÜM ---- */
  const hero = document.createElement('div');
  hero.className = 'pr-hero';
  hero.innerHTML =
    '<div class="pr-emblem" aria-hidden="true">' + buildEmblemSvg()
      + '<span class="pr-emblem-lv">' + lv + '</span></div>'
    + '<div class="pr-hero-meta">'
      + '<div class="pr-title">PRESTİJ SEVİYESİ <b class="pr-lv-num">' + lv + '</b>'
        + '<span class="pr-max">/ ' + MAX_PRESTIGE + '</span></div>'
      + '<div class="pr-stats">'
        + '<div class="pr-stat"><span>Toplam Prestij Puanı</span><b class="pr-pts">' + fmt(pr.points) + '</b></div>'
        + '<div class="pr-stat"><span>Sonraki Seviye</span><b class="pr-next">' + (maxed ? '—' : (lv + 1)) + '</b></div>'
        + '<div class="pr-stat"><span>Para Çarpanı</span><b class="pr-mul">' + mulLabel(curMul)
          + (maxed ? '' : ' <i>→ ' + mulLabel(nextMul) + '</i>') + '</b></div>'
        + '<div class="pr-stat"><span>' + (mpActive() ? 'Ortak Dönem Kazanç' : 'Bu Dönem Kazanç') + '</span><b class="pr-earned">' + fmt(mpActive() ? ((_mp && _mp.earnedTotal) || 0) : pr.runEarned) + ' ₺</b></div>'
      + '</div>'
      + '<div class="pr-progress"><div class="cap-bar"><div class="pr-prog-fill" style="width:0%"></div></div>'
        + '<div class="q-hint pr-prog-txt">Gereksinimler tamamlandığında bir sonraki Prestij seviyesine geçebilirsin.</div></div>'
    + '</div>';
  wrap.appendChild(hero);

  /* ---- 2) GEREKSİNİMLER ---- */
  const reqs = maxed ? [] : requirementsFor(lv);
  const reqHead = document.createElement('div');
  reqHead.className = 'shop-head';
  reqHead.innerHTML = '<span>📋 Gereksinimler</span><span class="pr-req-count">0 / ' + Math.max(1, reqs.length) + '</span>';
  wrap.appendChild(reqHead);

  const reqList = document.createElement('div');
  reqList.className = 'cap-rows pr-reqs';
  const reqEls = {};
  if (maxed) {
    const m = document.createElement('div');
    m.className = 'pr-maxed';
    m.innerHTML = '<span class="pr-maxed-ico">👑</span><div><b>MAKSİMUM PRESTİJ SEVİYESİ</b>'
      + '<div class="q-hint">En yüksek Prestij seviyesine ulaştın — kalıcı çarpanın ' + mulLabel(curMul) + '.</div></div>';
    reqList.appendChild(m);
  } else {
    for (const r of reqs) {
      const row = document.createElement('div');
      row.className = 'cap-row pr-req' + (r.done ? ' ok' : '');
      row.dataset.preq = r.id;
      row.innerHTML =
        '<span class="cr-lv pr-ico">' + r.icon + '</span>'
        + '<span class="cr-n"><span class="pr-req-t">' + esc(r.title) + '</span>'
          + '<div class="cr-d">' + esc(r.desc) + '</div>'
          + '<div class="pr-bar"><i style="width:' + Math.round(r.pct * 100) + '%"></i></div></span>'
        + '<span class="pr-val">' + reqValueText(r) + '</span>'
        + '<span class="pr-tick" aria-hidden="true">✔</span>';
      reqList.appendChild(row);
      reqEls[r.id] = row;
    }
  }
  wrap.appendChild(reqList);
/* ---- 3) SONRAKİ PRESTİJ ÖDÜLLERİ ---- */
  const rwHead = document.createElement('div');
  rwHead.className = 'shop-head';
  rwHead.innerHTML = '<span>🎁 Sonraki Prestij Ödülleri</span><span>' + (maxed ? 'Tamamlandı' : ('Prestij ' + (lv + 1))) + '</span>';
  wrap.appendChild(rwHead);
  const rwList = document.createElement('div');
  rwList.className = 'pr-rewards';
  if (!maxed) {
    for (const rw of rewardsFor(lv + 1)) {
      const card = document.createElement('div');
      card.className = 'pr-rw';
      card.innerHTML = '<span class="pr-rw-ico">' + rw.icon + '</span>'
        + '<div class="pr-rw-txt"><div class="pr-rw-n">' + esc(rw.name) + '</div>'
        + '<div class="pr-rw-d">' + esc(rw.desc) + '</div></div>'
        + '<span class="pr-rw-tag">Prestij ' + (lv + 1) + '</span>';
      rwList.appendChild(card);
    }
  } else {
    const done = document.createElement('div');
    done.className = 'q-hint';
    done.textContent = 'Tüm Prestij ödülleri açıldı.';
    rwList.appendChild(done);
  }
  wrap.appendChild(rwList);

  /* ---- 4) PRESTİJ BUTONU ---- */
  const cta = document.createElement('div');
  cta.className = 'pr-cta';
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'prDoBtn'; btn.className = 'pr-btn';
  btn.disabled = true;
  btn.innerHTML = '<span class="pr-btn-ico">✨</span><span class="pr-btn-txt">PRESTİJ YAP</span>';
  btn.addEventListener('click', () => { try { startPrestige(); } catch (_) {} });
  const hint = document.createElement('div');
  hint.className = 'q-hint pr-cta-hint';
  hint.textContent = maxed
    ? 'Maksimum Prestij seviyesine ulaştın.'
    : (mpActive()
      ? 'Çok oyunculu: Prestij ORTAKTIR. Para şartı tüm kaptanların toplam kazancıyla sayılır; gemi/yükseltme/kariyer/seviye şartlarını HER kaptan kendi hesabında ayrı ayrı karşılamalı. Başlatınca tüm kaptanlara onay isteği gider; herkes kabul ederse toplu prestij yapılır.'
      : 'Prestij yaptığında para, gemiler, yükseltmeler, envanter ve işçiler sıfırlanır; Prestij seviyen, puanların ve kalıcı çarpanın korunur.');
  cta.appendChild(btn); cta.appendChild(hint);
  wrap.appendChild(cta);
  host.appendChild(wrap);

  _ui = {
    host, root: wrap, btn, hint, maxed,
    reqEls, reqList,
    countEl: reqHead.querySelector('.pr-req-count'),
    heroFill: hero.querySelector('.pr-prog-fill'),
    heroTxt: hero.querySelector('.pr-prog-txt'),
    ptsEl: hero.querySelector('.pr-pts'),
    earnedEl: hero.querySelector('.pr-earned'),
    lvEl: hero.querySelector('.pr-lv-num'),
    timer: 0
  };
  refreshLive();
  _ui.timer = setInterval(refreshLive, 450);
}
function refreshLive() {
  if (!_ui || !profile) return;
  if (typeof document === 'undefined') return;
  if (!_ui.root || !_ui.root.isConnected) { stopLive(); return; }
  const pr = currentPR();
  const lv = pr.level;
  if (_ui.ptsEl) _ui.ptsEl.textContent = fmt(pr.points);
  if (_ui.earnedEl) _ui.earnedEl.textContent = fmt(mpActive() ? ((_mp && _mp.earnedTotal) || 0) : pr.runEarned) + ' ₺';
  if (mpActive() && _ui.hint && _mpAsked) _ui.hint.textContent = '⏳ Prestij isteği gönderildi — diğer kaptanların onayı bekleniyor…';
  if (_ui.lvEl) _ui.lvEl.textContent = String(lv);
  if (_ui.maxed) return;

  const reqs = requirementsFor(lv);
  let doneN = 0;
  let pctSum = 0;
  for (const r of reqs) {
    if (r.done) doneN++;
    pctSum += r.pct;
    const row = _ui.reqEls[r.id];
    if (!row) continue;
    row.classList.toggle('ok', r.done);
    const fill = row.querySelector('.pr-bar > i');
    if (fill) fill.style.width = Math.round(r.pct * 100) + '%';
    const val = row.querySelector('.pr-val');
    if (val) val.textContent = reqValueText(r);
  }
  if (_ui.countEl) _ui.countEl.textContent = doneN + ' / ' + reqs.length;
  const total = reqs.length ? (pctSum / reqs.length) : 0;
  if (_ui.heroFill) _ui.heroFill.style.width = Math.round(total * 100) + '%';
  if (_ui.heroTxt) {
    _ui.heroTxt.textContent = doneN >= reqs.length
      ? '✅ Tüm gereksinimler tamamlandı — Prestij yapmaya hazırsın!'
      : 'Gereksinimler tamamlandığında bir sonraki Prestij seviyesine geçebilirsin.';
  }
  const ready = doneN >= reqs.length && reqs.length > 0 && !pendingTx() && !_anim && !(mpActive() && _mpAsked);
  if (_ui.btn) {
    _ui.btn.disabled = !ready;
    _ui.btn.classList.toggle('ready', ready);
  }
  if (_ui.hint && ready) {
    _ui.hint.textContent = 'Tüm şartlar tamam! PRESTİJ YAP\'a basarak yeni dönemi başlat.';
  }
}

/* ============================================================
   FAZ 4 — PRESTİJ ANİMASYONU
   ============================================================ */
function qCount() {
  const q = (deps && deps.gfxQuality && deps.gfxQuality()) || 'high';
  return q === 'low' ? 18 : q === 'mid' ? 34 : q === 'ultra' ? 70 : 52;
}
function reducedMotion() {
  try { return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
}
function animRoot() {
  if (typeof document === 'undefined') return null;
  return document.getElementById('prestigeOverlay');
}
function setStageClass(stage) {
  const ov = animRoot(); if (!ov) return;
  ov.dataset.stage = String(stage);
}
function clearAnim() {
  if (!_anim) return;
  for (const t of _anim.timers) clearTimeout(t);
  _anim.timers = [];
  if (typeof document !== 'undefined') document.body.classList.remove('in-prestige');
}
function animLater(fn, ms) {
  if (!_anim) return 0;
  const id = setTimeout(() => { if (!_anim) return; fn(); }, ms);
  _anim.timers.push(id);
  return id;
}
function spawnConfetti(host, n) {
  if (!host || reducedMotion()) return;
  n = Math.max(0, n | 0);
  const cols = ['#ff6b3d', '#ffd24a', '#5cf3c1', '#4fc3e8', '#ff8fb1', '#c08cff'];
  let html = '';
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 100, d = (Math.random() * 1.6).toFixed(2), delay = (Math.random() * 0.9).toFixed(2);
    const r = ((Math.random() * 720) | 0) - 360, c = cols[(Math.random() * cols.length) | 0];
    const w = 5 + ((Math.random() * 5) | 0);
    html += '<i class="pr-conf" style="--x:' + x.toFixed(1) + '%;--d:' + d + 's;--dl:' + delay + 's;--r:' + r + 'deg;--c:' + c + ';--w:' + w + 'px"></i>';
  }
  const box = document.createElement('div');
  box.className = 'pr-confbox';
  box.innerHTML = html;
  host.appendChild(box);
  setTimeout(() => { try { box.remove(); } catch (_) {} }, 5200);
}
function spawnSparks(host, n) {
  if (!host || reducedMotion()) return;
  n = Math.max(0, n | 0);
  let html = '';
  for (let i = 0; i < n; i++) {
    const a = (Math.random() * 360).toFixed(1), dist = 70 + ((Math.random() * 150) | 0);
    const dl = (Math.random() * 0.5).toFixed(2), sz = 3 + ((Math.random() * 5) | 0);
    html += '<i class="pr-spark" style="--a:' + a + 'deg;--d:' + dist + 'px;--dl:' + dl + 's;--sz:' + sz + 'px"></i>';
  }
  const box = document.createElement('div');
  box.className = 'pr-sparkbox';
  box.innerHTML = html;
  host.appendChild(box);
  setTimeout(() => { try { box.remove(); } catch (_) {} }, 3600);
}

function openOverlay(tx, fromStage) {
  const ov = animRoot(); if (!ov) return;
  ov.innerHTML = '';
  ov.classList.add('open');
  ov.setAttribute('aria-hidden', 'false');
  ov.dataset.stage = String(fromStage);
  document.body.classList.add('in-prestige');
  _anim = { tx, timers: [], stage: fromStage, finished: false };

  if (fromStage <= 1) runStageReset(tx);
  else runStageLevelUp(tx);
}
function runStageReset(tx) {
  const ov = animRoot(); if (!ov) return;
  _anim.stage = 1; setStageClass(1);
  ov.innerHTML =
    '<div class="pr-stage pr-stage-1">'
      + '<div class="pr-stage-kicker">PRESTİJ ' + tx.to + '</div>'
      + '<div class="pr-stage-title">YENİ BİR DÖNEM BAŞLIYOR</div>'
      + '<div class="pr-stage-sub">Eski dönemin ilerlemesi güvenle kapatılıyor…</div>'
      + '<div class="pr-reset-list" id="prResetList"></div>'
    + '</div>';
  const list = document.getElementById('prResetList');
  const step = reducedMotion() ? 60 : 550;
  const tickDelay = reducedMotion() ? 200 : 3400;
  RESET_ITEMS.forEach((it, i) => {
    animLater(() => {
      if (!list) return;
      const row = document.createElement('div');
      row.className = 'pr-reset-item in';
      row.innerHTML = '<span class="pr-ri-ico">' + it.ico + '</span>'
        + '<span class="pr-ri-name">' + esc(it.name) + '</span>'
        + '<span class="pr-ri-tick" aria-hidden="true">✔</span>';
      list.appendChild(row);
      animLater(() => {
        row.classList.add('done');
        try { if (deps && deps.sfxTick) deps.sfxTick(); } catch (_) {}
      }, tickDelay);
    }, i * step);
  });
  const total = (RESET_ITEMS.length - 1) * step + tickDelay + (reducedMotion() ? 150 : 650);
  animLater(() => {
    completeResetAndGrant(tx);
    runStageLevelUp(tx);
  }, total);
}

function runStageLevelUp(tx) {
  const ov = animRoot(); if (!ov) return;
  _anim.stage = 2; setStageClass(2);
  const newMul = multiplierFor(tx.to);
  ov.innerHTML =
    '<div class="pr-stage pr-stage-2">'
      + '<div class="pr-burst" aria-hidden="true"></div>'
      + '<div class="pr-levels">'
        + '<div class="pr-old"><span>PRESTİJ</span><b>' + tx.from + '</b></div>'
        + '<div class="pr-arrow" aria-hidden="true">➜</div>'
        + '<div class="pr-new"><span>PRESTİJ</span><b>' + tx.to + '</b></div>'
      + '</div>'
      + '<div class="pr-up-label">PRESTİJ YÜKSELTİLDİ!</div>'
      + '<div class="pr-up-sub">Kalıcı para çarpanı ' + mulLabel(newMul) + ' oldu</div>'
    + '</div>';
  const st = ov.querySelector('.pr-stage-2');
  spawnSparks(st, qCount());
  spawnConfetti(st, Math.round(qCount() * 0.7));
  try { if (deps && deps.sfxPrestige) deps.sfxPrestige(); } catch (_) {}
  animLater(() => runStageRewards(tx), reducedMotion() ? 900 : 3300);
}

function runStageRewards(tx) {
  const ov = animRoot(); if (!ov) return;
  _anim.stage = 3; setStageClass(3);
  const rewards = rewardsFor(tx.to);
  ov.innerHTML =
    '<div class="pr-stage pr-stage-3">'
      + '<div class="pr-stage-kicker">PRESTİJ ' + tx.to + '</div>'
      + '<div class="pr-stage-title">YENİ ÖDÜLLER KAZANILDI!</div>'
      + '<div class="pr-rw-list" id="prRwList"></div>'
    + '</div>';
  const list = document.getElementById('prRwList');
  const step = reducedMotion() ? 250 : 3000;
  rewards.forEach((rw, i) => {
    animLater(() => {
      if (!list) return;
      const card = document.createElement('div');
      card.className = 'pr-rw pr-rw-anim';
      card.innerHTML = '<span class="pr-rw-ico">' + rw.icon + '</span>'
        + '<div class="pr-rw-txt"><div class="pr-rw-n">' + esc(rw.name) + '</div>'
        + '<div class="pr-rw-d">' + esc(rw.desc) + '</div></div>'
        + '<span class="pr-rw-new">YENİ</span>';
      list.appendChild(card);
      spawnSparks(card, 10);
      try { if (deps && deps.sfxTick) deps.sfxTick(); } catch (_) {}
    }, i * step);
  });
  const total = (rewards.length - 1) * step + (reducedMotion() ? 600 : 2400);
  animLater(() => runStageDone(tx), Math.max(900, total));
}

function runStageDone(tx) {
  const ov = animRoot(); if (!ov) return;
  _anim.stage = 4; setStageClass(4);
  const rewards = rewardsFor(tx.to);
  const opened = rewards.filter(r => r.icon !== '💸' && r.icon !== '⭐').map(r => r.name).join(' · ') || 'Yeni içerikler';
  ov.innerHTML =
    '<div class="pr-stage pr-stage-4">'
      + '<div class="pr-done-badge" aria-hidden="true">🏆</div>'
      + '<div class="pr-stage-title">PRESTİJ BAŞARILI!</div>'
      + '<div class="pr-summary">'
        + '<div class="pr-sum-row"><span>Yeni Prestij Seviyesi</span><b>' + tx.to + '</b></div>'
        + '<div class="pr-sum-row"><span>Kazanılan Prestij Puanı</span><b>+' + (tx.points | 0) + '</b></div>'
        + '<div class="pr-sum-row"><span>Yeni Para Çarpanı</span><b>' + mulLabel(multiplierFor(tx.to)) + '</b></div>'
        + '<div class="pr-sum-row"><span>Toplam Prestij Puanı</span><b>' + fmt(profile ? currentPR().points : tx.points) + '</b></div>'
        + '<div class="pr-sum-row pr-sum-wide"><span>Açılan içerikler</span><b>' + esc(opened) + '</b></div>'
      + '</div>'
      + '<button type="button" class="pr-btn pr-done-btn" id="prDoneBtn">TAMAM</button>'
    + '</div>';
  const st = ov.querySelector('.pr-stage-4');
  spawnConfetti(st, qCount() + 16);
  const b = document.getElementById('prDoneBtn');
  if (b) b.addEventListener('click', () => finishPrestigeAnimation(tx));
}

function finishPrestigeAnimation(tx) {
  if (!_anim) return;
  const ov = animRoot();
  clearAnim();
  _anim = null;
  if (ov) { ov.classList.remove('open'); ov.setAttribute('aria-hidden', 'true'); ov.innerHTML = ''; ov.dataset.stage = '0'; }
  try { if (deps && deps.onPrestigeDone) deps.onPrestigeDone(tx); } catch (_) {}
  try { if (deps && deps.toast) deps.toast('✨ Prestij ' + tx.to + '! Kalıcı para çarpanı ' + mulLabel(multiplierFor(tx.to)), 'success', 'sistem'); } catch (_) {}
}
/* ---- Atomik reset + ödül verme (idempotent) ---- */
function completeResetAndGrant(tx) {
  if (!profile || !tx) return;
  const prevPR = currentPR();
  if (tx.stage !== 'reset-done') {
    try { if (deps && deps.resetAllProgress) deps.resetAllProgress(); } catch (_) {}
    tx.stage = 'reset-done';
    const prNow = currentPR();
    if (prNow.pending) { prNow.pending.stage = 'reset-done'; saveProfileNow(); }
  }
  // Yeni dünyaya geçildiyse (SP prestij: "Yeni Dönem") yaşam boyu kazanç/geçmiş sayacı taşınır
  const curPR = currentPR();
  if (curPR !== prevPR) {
    curPR.lifetimeEarned = Math.max(curPR.lifetimeEarned | 0, prevPR.lifetimeEarned | 0);
    curPR.count = Math.max(curPR.count | 0, prevPR.count | 0);
  }
  applyGrant(tx);
}
function applyGrant(tx) {
  if (!profile || !tx) return false;
  const pr = currentPR();
  if (pr.level >= (tx.to | 0)) {                     // ödül zaten verilmiş → tekrar verme
    if (pr.pending && pr.pending.id === tx.id) { pr.pending = null; saveProfileNow(); }
    return false;
  }
  pr.level = tx.to | 0;
  pr.points += Math.max(0, tx.points | 0);
  pr.count = (pr.count | 0) + 1;
  pr.runEarned = 0;                                  // yeni dönem sayacı sıfırlanır
  pr.pending = null;
  unlockUpTo(pr.level);
  saveProfileNow();                                  // tek yazım: seviye + puan + pending temizliği
  try { if (deps && deps.onPrestigeApplied) deps.onPrestigeApplied(tx); } catch (_) {}
  return true;
}

/* ---- Prestij başlatma (çift başlatma korumalı) ---- */
function startPrestige() {
  if (!profile || _anim) return false;
  if (typeof document !== 'undefined' && !animRoot()) return false;
  const pr = currentPR();
  const mpJoined = !!(deps && deps.isMp && deps.isMp());
  if (mpJoined && !mpActive()) {
    try { deps && deps.toast && deps.toast('⏳ Çok oyunculu prestij verileri bekleniyor…', 'info', 'sistem'); } catch (_) {}
    return false;
  }
  if (mpActive()) {
    if (_mpAsked) { try { deps && deps.toast && deps.toast('⏳ Prestij onayı zaten bekleniyor…', 'info', 'sistem'); } catch (_) {} return false; }
    if (pr.level >= MAX_PRESTIGE) {
      try { deps && deps.toast && deps.toast('🏆 Maksimum prestij seviyesine ulaştın', 'info', 'sistem'); } catch (_) {}
      return false;
    }
    const reqsMp = requirementsFor(pr.level);
    if (!reqsMp.length || !reqsMp.every(r => r.done)) {
      try { deps && deps.toast && deps.toast('🔒 Önce tüm gereksinimleri tamamla (MP: her kaptan kendi şartlarını karşılamalı)', 'warn', 'sistem'); } catch (_) {}
      return false;
    }
    try {
      const ok = deps && deps.mpPrestigeAsk ? deps.mpPrestigeAsk() : false;
      if (ok) { _mpAsked = true; refreshLive(); try { if (deps && deps.onMpAskSent) deps.onMpAskSent(); } catch (_) {} }
      else { try { deps && deps.toast && deps.toast('⚠️ Prestij isteği gönderilemedi', 'warn', 'sistem'); } catch (_) {} }
      return !!ok;
    } catch (_) { return false; }
  }
  if (pr.pending) { resumePending(); return false; }       // yarım kalan işlem → güvenli devam
  if (pr.level >= MAX_PRESTIGE) {
    try { deps && deps.toast && deps.toast('🏆 Maksimum prestij seviyesine ulaştın', 'info', 'sistem'); } catch (_) {}
    return false;
  }
  const reqs = requirementsFor(pr.level);
  if (!reqs.length || !reqs.every(r => r.done)) {
    try { deps && deps.toast && deps.toast('🔒 Önce tüm gereksinimleri tamamla', 'warn', 'sistem'); } catch (_) {}
    return false;
  }
  const tx = {
    id: 'pr' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
    from: pr.level, to: pr.level + 1, points: pointsGain(pr.level + 1),
    at: Date.now(), stage: 'reset'
  };
  pr.pending = tx;
  saveProfileNow();                                        // niyet kaydı (çökme kurtarma)
  stopLive();
  openOverlay(tx, 1);
  return true;
}

/* ---- Sayfa yenilenip açıldığında yarım kalan prestij işlemini tamamla ---- */
function resumePending() {
  if (!profile) return false;
  const pr = currentPR();
  const tx = pr.pending;
  if (!tx) return false;
  if (typeof document === 'undefined' || !animRoot()) {
    // arayüz yoksa (ör. test): yalnız veriyi güvenle tamamla
    completeResetAndGrant(tx);
    return true;
  }
  if (tx.stage !== 'reset-done') {
    try { if (deps && deps.resetAllProgress) deps.resetAllProgress(); } catch (_) {}
    tx.stage = 'reset-done';
    pr.pending.stage = 'reset-done';
    saveProfileNow();
  }
  applyGrant(tx);
  stopLive();
  openOverlay(tx, 2);
  return true;
}

/* ============================================================
   BAŞLATMA / BOOT
   ============================================================ */
function init(d) {
  deps = d || {};
  migrateIfNeeded();
  if (typeof window !== 'undefined' && window.addEventListener) {
    const flushNow = () => { try { flush(); } catch (_) {} };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushNow(); });
  }
  return profile;
}
function afterBoot() {
  if (!profile) return;
  if (currentPR().pending) { resumePending(); return; }
  if (profile.notice && profile.notice.pending && !profile.notice.ack) showNotice();
}

/* ============================================================
   DIŞA AKTARIM
   ============================================================ */
export const Prestige = {
  init, afterBoot, flush,
  // ekonomi
  moneyMul, multiplierFor, mulLabel, gain, recordEarn, pointsGain,
  // durum
  level, points, addLevel, MAX_PRESTIGE, profile: () => profile, requirementsFor, rewardsFor, canPrestige, isBusy,
  // dünya bazlı + MP ortak prestij
  setWorld, runEarned, resetEarned, mpPeriod, applyMpShared, clearMp, resetMpAsk, applyMpPrestigeGo, mpActive, mpPlayers, currentPR: () => currentPR(),
  // kilitler
  shipReq, shipUnlocked, workerReq, workerUnlocked, ingotWorkerReq, ingotWorkerUnlocked,
  upgradeReq, upgradeUnlocked, workshopUnlocked, lockText,
  // arayüz
  renderScreen, refreshLive, stopLive, showNotice, hideNotice, ackNotice, startPrestige,
  // test kancaları
  _test: {
    PROFILE_KEY, SAVE_VERSION, BACKUP_PREFIX, WORLD_SAVE_PREFIX, WORLDS_KEY, LEGACY_SAVE_KEY, LASTW_KEY,
    MAX_PRESTIGE, MUL_TABLE, SHIP_PRESTIGE, WORKER_PRESTIGE, INGOT_PRESTIGE, REQ_TABLE, RESET_ITEMS,
    migrateIfNeeded, finishMigration, applyGrant, completeResetAndGrant, resumePending,
    requirementsFor, rewardsFor, multiplierFor, pointsGain, contentIdsForLevel, saveProfileNow,
    setDeps: d => { deps = d || {}; }, setProfile: p => { profile = normalizeProfile(p); }, getProfile: () => profile,
    normalizeProfile, defaultProfile, gain, canPrestige, isContentUnlocked, upgradeReq, addLevel,
    blankPR, normalizePR, ensureWorldPR, setWorld, applyMpShared, clearMp
  }
};
