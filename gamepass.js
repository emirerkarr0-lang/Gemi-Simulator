/* ============================================================
   AÇIK DENİZ — GAMEPASS SİSTEMİ (modül)
   ------------------------------------------------------------
   - 10 özel GamePass, ₺ ile satın alınır (10.000–60.000 ₺).
   - Satın alma şartı: en az Prestij 2 (prestige.js).
   - Sahiplik AYRI anahtarda tutulur: acikdeniz_gamepass_v1
     → Prestij sıfırlaması (dünya kayıtları) bu kaydı SİLMEZ.
   - Her GamePass mevcut oyun sistemlerine bağlanır:
       rollskip   → hazine cutscene/reel (script.js)
       money      → prestigeGain (para kazancı çarpanı ×1.3)
       stormshield→ updateShip fırtına hasarı
       smartauto  → otopilot hedefte durma
       nitro      → TURBO (BOOST_MUL ×1.5 + mavi ekran efekti)
       treasurere → Hazine Sıfırlama düğmesi (hız göstergesi üstü, basış 2000 ₺)
       cargo      → acceptCargoJob (+2 saat)
       workerfish → updateWorkers (dakikada 1 balık)
       weather    → setWeather süreleri (fırtına/sis/yağmur %50)
       fogvision  → updateEnvironment sis yoğunluğu (görüş +%50)
       alert      → multiplayer hedefe özel uyarı (multiplayer.js + server.js)
   ============================================================ */

const STORAGE_KEY = 'acikdeniz_gamepass_v1';
const MIN_PRESTIGE = 2;

const CATALOG = [
  { id: 'rollskip', name: 'Hazine Roll Atlaması', icon: '🎰', price: 20000, prestigeReq: MIN_PRESTIGE,
    desc: 'Hazine/varil açılışındaki ödül bandı animasyonunu atlar. Ödüller ve çevirme sayısı değişmez; içerik anında envantere eklenir.' },
  { id: 'money', name: 'Para Çarpanı', icon: '💰', price: 50000, prestigeReq: MIN_PRESTIGE,
    desc: 'Kazandığın tüm normal oyun parasına kalıcı 1.3× çarpan uygular. Prestij çarpanıyla çarpılarak birleşir, aynı kazanca iki kez uygulanmaz.' },
  { id: 'stormshield', name: 'Fırtına Koruması', icon: '🛡️', price: 30000, prestigeReq: MIN_PRESTIGE,
    desc: 'Yelkenli gemin fırtınalı havalarda gövde hasarı almaz. Çarpışma ve diğer hasar türleri normal çalışmaya devam eder.' },
  { id: 'smartauto', name: 'Akıllı Otopilot', icon: '🧭', price: 15000, prestigeReq: MIN_PRESTIGE,
    desc: 'Otopilot rotayı takip etmeye devam eder; hedefe ulaştığında gazı kesip gemiyi otomatik olarak durdurur. Manuel kontrol etkilenmez.' },
  { id: 'nitro', name: 'Nitro Turbo', icon: '⚡', price: 60000, prestigeReq: MIN_PRESTIGE,
    desc: 'Mevcut Turbo, Nitro\'ya dönüşür: aktifken Turbo hızının 1.5 katı hız sağlar ve ekran mavi nitro efektine bürünür. Süre/bekleme/durdurma aynıdır.' },
  { id: 'boostfill', name: 'Turbo/Nitro Doldurma', icon: '🔋', price: 30000, prestigeReq: MIN_PRESTIGE,
    desc: 'Turbo/Nitro göstergesine tıklayınca doldurma modu açılır. Gemiyi sürerken Ctrl tuşuna art arda basarak bekleme barını doldurur, Turbo/Nitro\'yu anında hazır hale getirirsin.' },
  { id: 'treasurereset', name: 'Hazine Sıfırlama', icon: '🔄', price: 45000, prestigeReq: MIN_PRESTIGE,
    desc: 'Hız göstergesinin üzerine bir düğme ekler. Her basışta 2000 ₺ ödeyerek dünyadaki tüm hazineleri sıfırlar; sandıklar yeniden doğar. Çok oyunculuda tüm kaptanlarda aynı anda sıfırlanır.' },
  { id: 'cargo', name: 'Kargo Süresi +2 Saat', icon: '📦', price: 25000, prestigeReq: MIN_PRESTIGE,
    desc: 'Kabul ettiğin her yeni kargo görevinin teslimat süresine +2 saat eklenir. Paket başına yalnız bir kez uygulanır.' },
  { id: 'workerfish', name: 'Gemi İşçileri Balık Tutma', icon: '🎣', price: 45000, prestigeReq: MIN_PRESTIGE,
    desc: 'Çalışan gemi işçilerin dakikada 1 rastgele balık yakalayıp envanterine ekler. Mevcut balık türleri kullanılır; çevrimdışı kazanç yoktur.' },
  { id: 'weather', name: 'Hava Durumu Süresi %50 Azaltma', icon: '🌦️', price: 40000, prestigeReq: MIN_PRESTIGE,
    desc: 'Fırtına, sis ve yağmurlu hava süreleri %50 kısalır. Diğer hava durumları ve geçiş animasyonları değişmez.' },
  { id: 'fogvision', name: 'Sisli Havada %50 Fazla Görüş', icon: '🌫️', price: 20000, prestigeReq: MIN_PRESTIGE,
    desc: 'Yalnızca sisli havada görüş mesafesi %50 artar (sis yoğunluğu azaltılır, atmosfer korunur). Diğer havaları etkilemez.' },
  { id: 'alert', name: 'Kaptan Uyarı Mesajı', icon: '📢', price: 35000, prestigeReq: MIN_PRESTIGE,
    desc: 'Çok oyunculuda kaptan listesinden seçtiğin oyuncuya özel uyarı mesajı gönderir. Mesaj yalnızca seçilen kaptana ulaşır.' }
];
const BY_ID = new Map(CATALOG.map(g => [g.id, g]));

let deps = null;
let store = { v: 1, owned: {} };
let _ui = null;              // mağaza ekranı DOM referansları
let _confirmId = null;       // açık onay penceresindeki GamePass
let _lastBought = null;      // satın alma animasyonu için
let _confirmBound = false;

const fmt = n => Math.round(+n || 0).toLocaleString('tr-TR');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---- localStorage ---- */
function LS() { return (deps && deps.storage) || (typeof localStorage !== 'undefined' ? localStorage : null); }
function load() {
  store = { v: 1, owned: {} };
  try {
    const raw = LS() && LS().getItem(STORAGE_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return;
    const o = (d.owned && typeof d.owned === 'object') ? d.owned : {};
    for (const id of Object.keys(o)) {
      if (!BY_ID.has(id)) continue;                 // bilinmeyen/eski girdileri yok say
      if (o[id]) store.owned[id] = (+o[id] || Date.now());
    }
  } catch (_) { store = { v: 1, owned: {} }; }
}
function save() {
  try { if (LS()) LS().setItem(STORAGE_KEY, JSON.stringify(store)); return true; }
  catch (_) { return false; }
}
function _toast(msg, type) { try { if (deps && deps.toast) deps.toast(msg, type || 'info', 'sistem'); } catch (_) {} }
function _click() { try { if (deps && deps.uiClick) deps.uiClick(); } catch (_) {} }
/* ============================================================
   API — sahiplik, satın alma, efektler
   ============================================================ */
function init(d) {
  deps = d || {};
  load();
  if (typeof document !== 'undefined' && !_confirmBound) {
    _confirmBound = true;
    const modal = document.getElementById('gpConfirm');
    if (modal) modal.addEventListener('click', e => {
      if (e.target === modal) closeConfirm();                    // arka plana tıkla → kapat
      const c = e.target && e.target.closest ? e.target.closest('[data-gpcancel]') : null;
      if (c) closeConfirm();
    });
    // ESC: onay penceresi açıkken menüyü kapatmasın (capture fazı)
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && _confirmId) { e.preventDefault(); e.stopPropagation(); closeConfirm(); }
    }, true);
  }
  return store;
}
function get(id) { return BY_ID.get(id) || null; }
function has(id) { return !!(store.owned && store.owned[id]); }
function ownedIds() { return CATALOG.filter(g => has(g.id)).map(g => g.id); }
function list() { return CATALOG.map(g => Object.assign({}, g, { owned: has(g.id) })); }
function prestigeLevel() { try { return (deps && deps.getPrestigeLevel) ? (deps.getPrestigeLevel() | 0) : 0; } catch (_) { return 0; } }
function money() { try { return (deps && deps.getMoney) ? Math.round(+deps.getMoney() || 0) : 0; } catch (_) { return 0; } }

/* Satın alma uygunluğu: { ok, reason, need, price, money } */
function canBuy(id) {
  const g = get(id);
  if (!g) return { ok: false, reason: 'unknown' };
  if (has(id)) return { ok: false, reason: 'owned' };
  const lvl = prestigeLevel(), need = g.prestigeReq | 0;
  if (lvl < need) return { ok: false, reason: 'prestige', need, level: lvl };
  const have = money();
  if (have < g.price) return { ok: false, reason: 'money', price: g.price, money: have };
  return { ok: true };
}
/* Satın alma: doğrular, parayı düşer, kalıcı kaydeder. Başarıda { ok:true, item } */
function buy(id) {
  const g = get(id);
  const c = canBuy(id);
  if (!c.ok) {
    if (c.reason === 'owned') _toast('✔ ' + (g ? g.name : 'GamePass') + ' zaten aktif', 'info');
    else if (c.reason === 'prestige') _toast('🔒 ' + g.name + ' için Prestij ' + c.need + ' gerekli', 'warn');
    else if (c.reason === 'money') { _toast('💰 Yeterli paran yok! (' + fmt(g.price) + ' ₺ gerekli)', 'warn'); try { if (deps && deps.moneyWarn) deps.moneyWarn(); } catch (_) {} }
    else _toast('⚠️ GamePass bulunamadı', 'warn');
    return c;
  }
  // Önce para düşülür; düşülemezse sahiplik yazılmaz
  if (deps && deps.spendMoney) {
    let spent = false;
    try { spent = deps.spendMoney(g.price) !== false; } catch (_) { spent = false; }
    if (!spent) { _toast('💰 Ödeme yapılamadı — yeterli paran yok', 'warn'); return { ok: false, reason: 'money' }; }
  }
  store.owned[g.id] = Date.now();
  if (!save()) _toast('⚠️ GamePass kaydı yazılamadı — tarayıcı depolaması kapalı olabilir', 'warn');
  _lastBought = g.id;
  try { if (deps && deps.onBuy) deps.onBuy(g); } catch (_) {}
  try { if (deps && deps.saveGame) deps.saveGame(); } catch (_) {}
  refreshShop();
  return { ok: true, item: g };
}

/* ---- Efekt API'si (script.js mevcut sistemlerine bağlanır) ---- */
function moneyMul() { return has('money') ? 1.3 : 1; }
function cargoBonusHours() { return has('cargo') ? 2 : 0; }
function weatherDuration(base, wxName) {
  base = Math.max(0, +base || 0);
  if (has('weather') && (wxName === 'storm' || wxName === 'fog' || wxName === 'rain')) return base * 0.5;
  return base;
}
function fogVisionMul(wxName) {
  if (!has('fogvision') || wxName !== 'fog') return 1;
  return 1 / 1.5;              // yoğunluk ↓ → sisli havada görüş mesafesi +%50
}
function cargoHours(baseHours) {
  baseHours = Math.max(1, Math.round(+baseHours || 4));
  return baseHours + cargoBonusHours();   // tek seferlik: çağıran değeri saklar, kaynak değeri değiştirmez
}
/* Nitro: mevcut Turbo çarpanını 1.5 katına çıkarır (sahiplik yoksa aynen döner).
   Tek çağrıda uygulanır → üst üste binmez. */
function nitroBoost(baseMul) {
  baseMul = +baseMul || 1;
  return has('nitro') ? baseMul * 1.5 : baseMul;
}
/* Gemi işçileri balık zamanlayıcısı: 60 sn dolunca catch=true; artan süre taşınmaz
   (dakikada en fazla 1 balık → aynı GamePass birden fazla balık üretmez). */
function workerFishStep(acc, dt, active) {
  if (!has('workerfish') || !active) return { acc: 0, catch: false };
  acc = Math.max(0, +acc || 0) + Math.max(0, +dt || 0);
  if (acc < 60) return { acc, catch: false };
  return { acc: acc % 60, catch: true };
}

/* ============================================================
   ARAYÜZ — MAĞAZA EKRANI (ESC → Mağaza → GamePass)
   ============================================================ */
function cardState(g) {
  const lvl = prestigeLevel(), need = g.prestigeReq | 0, have = money();
  if (has(g.id)) return { cls: 'owned', state: '✔ AKTİF', req: 'Prestij ' + need + ' · kalıcı', price: '✔ Satın alındı', note: '' };
  if (lvl < need) return { cls: 'locked', state: '🔒 KİLİTLİ', req: '🔒 Prestij ' + need + ' gerekli', price: fmt(g.price) + ' ₺', note: '' };
  if (have < g.price) return { cls: 'poor', state: 'Satın Al', req: 'Prestij ' + need + ' ✓', price: fmt(g.price) + ' ₺', note: 'yetersiz bakiye' };
  return { cls: 'buyable', state: 'Satın Al', req: 'Prestij ' + need + ' ✓', price: fmt(g.price) + ' ₺', note: '' };
}
function paintCard(card, g) {
  if (!card || !g) return;
  const st = cardState(g);
  card.className = 'gp-card gp-' + st.cls + (_lastBought === g.id ? ' just-bought' : '');
  card.dataset.state = st.cls;
  const q = sel => card.querySelector(sel);
  const sEl = q('.gp-state'), rEl = q('.gp-req'), pEl = q('.gp-price');
  if (sEl) sEl.textContent = st.state;
  if (rEl) rEl.textContent = st.req;
  if (pEl) pEl.textContent = st.price + (st.note ? ' · ' + st.note : '');
  card.title = has(g.id) ? 'Bu GamePass aktif — prestij sonrası da korunur'
    : (prestigeLevel() < g.prestigeReq ? 'Prestij ' + g.prestigeReq + ' seviyesinde açılır' : 'Satın almak için tıkla');
}
function renderShop(host) {
  if (!host) return;
  host.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'gp-wrap';

  const head = document.createElement('div');
  head.className = 'gp-head';
  head.innerHTML = '<div class="gp-headline"><span class="gp-title">GamePass</span>'
    + '<span class="gp-count"></span></div>'
    + '<div class="q-hint">Satın aldığın GamePass\'ler kalıcıdır — <b>prestij yaptığında silinmez</b>. '
    + 'Tümü ₺ ile alınır ve en az <b>Prestij ' + MIN_PRESTIGE + '</b> gerektirir.</div>';
  wrap.appendChild(head);

  const listEl = document.createElement('div');
  listEl.className = 'gp-list';
  const cards = {};
  for (const g of CATALOG) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'gp-card';
    card.dataset.gp = g.id;
    card.innerHTML =
      '<span class="gp-ico" aria-hidden="true">' + g.icon + '</span>'
      + '<span class="gp-main">'
        + '<span class="gp-top"><span class="gp-name">' + esc(g.name) + '</span>'
        + '<span class="gp-state"></span></span>'
        + '<span class="gp-desc">' + esc(g.desc) + '</span>'
        + '<span class="gp-meta"><span class="gp-req"></span><span class="gp-price"></span></span>'
      + '</span>';
    card.addEventListener('click', () => {
      _click();
      if (has(g.id)) { _toast('✔ ' + g.name + ' zaten aktif', 'info'); return; }
      const need = g.prestigeReq | 0, lvl = prestigeLevel();
      if (lvl < need) { _toast('🔒 ' + g.name + ' için Prestij ' + need + ' gerekli (şu an Prestij ' + lvl + ')', 'warn'); return; }
      openConfirm(g.id);
    });
    listEl.appendChild(card);
    cards[g.id] = card;
  }
  wrap.appendChild(listEl);

  const foot = document.createElement('div');
  foot.className = 'q-hint gp-foot';
  foot.textContent = 'GamePass avantajları satın alma anında aktifleşir. Bazı GamePass\'ler (Nitro, Kaptan Uyarı) ilgili ekranlarda ek seçenek açar.';
  wrap.appendChild(foot);

  host.appendChild(wrap);
  _ui = { host, wrap, cards, countEl: head.querySelector('.gp-count') };
  refreshShop();
}
function refreshShop() {
  if (!_ui || !_ui.cards) { refreshConfirm(); return; }
  if (typeof document !== 'undefined' && _ui.wrap && !_ui.wrap.isConnected) { _ui = null; return; }
  for (const id of Object.keys(_ui.cards)) paintCard(_ui.cards[id], get(id));
  if (_ui.countEl) _ui.countEl.textContent = ownedIds().length + ' / ' + CATALOG.length + ' aktif';
  refreshConfirm();
}
/* ============================================================
   ONAY PENCERESİ
   ============================================================ */
function openConfirm(id) {
  const g = get(id); if (!g) return;
  if (has(id)) { _toast('✔ ' + g.name + ' zaten aktif', 'info'); return; }
  const modal = (typeof document !== 'undefined') ? document.getElementById('gpConfirm') : null;
  if (!modal) { buy(id); return; }                     // HTML yoksa doğrudan dene (güvenli geri dönüş)
  _confirmId = id;
  const st = canBuy(id);
  const have = money();
  const can = st.ok;
  modal.innerHTML =
    '<div class="gp-confirm-card" role="dialog" aria-modal="true" aria-labelledby="gpConfirmTitle">'
      + '<div class="gp-confirm-ico" aria-hidden="true">' + g.icon + '</div>'
      + '<div class="gp-confirm-title" id="gpConfirmTitle">' + esc(g.name) + '</div>'
      + '<div class="gp-confirm-desc">' + esc(g.desc) + '</div>'
      + '<div class="gp-confirm-rows">'
        + '<div class="gp-crow"><span>Fiyat</span><b>' + fmt(g.price) + ' ₺</b></div>'
        + '<div class="gp-crow"><span>Kasan</span><b class="gp-cbal">' + fmt(have) + ' ₺</b></div>'
      + '</div>'
      + '<div class="gp-confirm-note">' + (can
          ? 'Bu GamePass kalıcıdır: prestij yaptığında normal ilerleme sıfırlansa da avantajın korunur.'
          : (st.reason === 'money' ? '⚠️ Yetersiz bakiye — ' + fmt(g.price - have) + ' ₺ daha gerekli.'
            : (st.reason === 'prestige' ? '🔒 Bu GamePass için Prestij ' + g.prestigeReq + ' gerekli.' : 'Şu an satın alınamaz.'))) + '</div>'
      + '<div class="gp-confirm-btns">'
        + '<button type="button" class="gp-cancel" data-gpcancel="1">Vazgeç</button>'
        + '<button type="button" class="pr-btn gp-ok" id="gpConfirmOk"' + (can ? '' : ' disabled') + '>'
          + (can ? 'Satın Al — ' + fmt(g.price) + ' ₺' : 'Satın Alınamaz') + '</button>'
      + '</div>'
    + '</div>';
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  const ok = modal.querySelector('#gpConfirmOk');
  if (ok) ok.addEventListener('click', () => {
    _click();
    const res = buy(id);
    if (res && res.ok) { closeConfirm(); animateBought(id); }
    else refreshConfirm();
  });
  try { if (ok && !ok.disabled) ok.focus(); } catch (_) {}
}
function refreshConfirm() {
  if (!_confirmId || typeof document === 'undefined') return;
  const modal = document.getElementById('gpConfirm');
  if (!modal || !modal.classList.contains('open')) return;
  const g = get(_confirmId); if (!g) return;
  const st = canBuy(_confirmId);
  const bal = modal.querySelector('.gp-cbal'); if (bal) bal.textContent = fmt(money()) + ' ₺';
  const ok = modal.querySelector('#gpConfirmOk');
  if (ok) {
    ok.disabled = !st.ok;
    ok.textContent = st.ok ? 'Satın Al — ' + fmt(g.price) + ' ₺' : 'Satın Alınamaz';
  }
}
function closeConfirm() {
  _confirmId = null;
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('gpConfirm');
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = '';
}
function animateBought(id) {
  const card = _ui && _ui.cards ? _ui.cards[id] : (typeof document !== 'undefined' ? document.querySelector('.gp-card[data-gp="' + id + '"]') : null);
  if (card) {
    card.classList.add('just-bought');
    try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
  }
  setTimeout(() => { _lastBought = null; if (card) card.classList.remove('just-bought'); }, 1500);
}

/* ============================================================
   DIŞA AKTARIM
   ============================================================ */
export const GamePass = {
  init, list, get, has, ownedIds, canBuy, buy, renderShop, refreshShop,
  closeConfirm, isConfirmOpen: () => !!_confirmId,
  // efektler
  moneyMul, cargoBonusHours, cargoHours, weatherDuration, fogVisionMul, nitroBoost, workerFishStep,
  // sabitler / test kancaları
  MIN_PRESTIGE, STORAGE_KEY, CATALOG,
  _test: {
    CATALOG, STORAGE_KEY, MIN_PRESTIGE, canBuy, buy, has, list, load, save,
    weatherDuration, fogVisionMul, moneyMul, cargoHours, cargoBonusHours, nitroBoost, workerFishStep,
    setDeps: d => { deps = d || {}; }, reload: () => { load(); },
    getStore: () => store, setConfirm: id => { _confirmId = id; }
  }
};